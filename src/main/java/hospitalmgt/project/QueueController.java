package hospitalmgt.project;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.*;

import java.util.*;

/**
 * The waiting room. There is one shared queue for the whole hospital: reception adds a patient (with
 * optional triage vitals) and the next free doctor calls the next patient. Patients can follow their
 * own number.
 */
@RestController
public class QueueController {

    private static final String WAITING = "WAITING";
    private static final String CALLED = "CALLED";
    private static final String IN_CONSULTATION = "IN_CONSULTATION";
    private static final String DONE = "DONE";
    private static final String NO_SHOW = "NO_SHOW";

    // Emergency patients first, then in the order they joined
    private static final Comparator<QueueTicket> ORDER = Comparator
            .comparing((QueueTicket t) -> t.isEmergency() ? 0 : 1)
            .thenComparingInt(QueueTicket::getSequence);

    private final QueueTicketRepository tickets;
    private final PatientRepository patients;
    private final DoctorRepository doctors;

    public QueueController(QueueTicketRepository tickets, PatientRepository patients, DoctorRepository doctors) {
        this.tickets = tickets;
        this.patients = patients;
        this.doctors = doctors;
    }

    // ---------- reception: join, vitals, overview ----------

    @PostMapping("/api/queue/join")
    public Map<String, Object> join(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        String patientId = text(body.get("patientId"));
        if (patientId.isEmpty()) throw new ApiException(400, "Choose a patient.");
        String reason = text(body.get("reason"));
        if (reason.length() > 200) throw new ApiException(400, "The reason can be at most 200 characters.");

        Patient patient = patients.findById(patientId).orElseThrow(() -> new ApiException(404, "Patient not found."));

        String day = today();
        List<QueueTicket> todays = tickets.findByDay(day);
        for (QueueTicket t : todays) {
            if (patientId.equals(t.getPatientId()) && isActive(t)) {
                throw new ApiException(400, patient.getName() + " is already in the queue (" + t.getTicketNumber() + ").");
            }
        }

        int next = todays.stream().mapToInt(QueueTicket::getSequence).max().orElse(0) + 1;

        QueueTicket ticket = new QueueTicket();
        ticket.setDay(day);
        ticket.setSequence(next);
        ticket.setTicketNumber(String.format("Q-%03d", next));
        ticket.setPatientId(patient.getId());
        ticket.setPatientName(patient.getName());
        ticket.setPatientNumber(patient.getPatientNumber());
        ticket.setEmergency(patient.isEmergencyPatient());
        ticket.setReason(reason);
        ticket.setStatus(WAITING);
        ticket.setJoinedAt(DateRules.now().withNano(0));
        String username = (String) request.getAttribute("username");
        ticket.setAddedBy(username);

        applyVitals(ticket, body, username); // checks the numbers before anything is saved
        saveAllergies(patient, body);
        tickets.save(ticket);

        request.setAttribute("auditDetail", "Added " + patient.getName() + " to the queue (" + ticket.getTicketNumber() + ")");
        return row(ticket, new HashMap<>());
    }

    // Record or correct a waiting patient's vitals (admin, reception)
    @PutMapping("/api/frontdesk/queue/{id}/vitals")
    public Map<String, Object> updateVitals(@PathVariable String id, @RequestBody Map<String, Object> body,
                                            HttpServletRequest request) {
        QueueTicket t = find(id);
        if (!WAITING.equals(t.getStatus()) && !CALLED.equals(t.getStatus())) {
            throw new ApiException(400, "Vitals can only be changed while the patient is still waiting.");
        }
        applyVitals(t, body, (String) request.getAttribute("username"));
        patients.findById(t.getPatientId()).ifPresent(p -> saveAllergies(p, body));
        tickets.save(t);

        request.setAttribute("auditDetail", "Vitals recorded for " + t.getPatientName() + " (" + t.getTicketNumber() + ")");
        return row(t, new HashMap<>());
    }

    // Everyone in today's queue: active tickets first (emergencies on top), finished ones after
    @GetMapping("/api/queue/today")
    public List<Map<String, Object>> todayAll() {
        List<QueueTicket> active = new ArrayList<>();
        List<QueueTicket> finished = new ArrayList<>();
        for (QueueTicket t : tickets.findByDay(today())) (isActive(t) ? active : finished).add(t);
        active.sort(ORDER);
        finished.sort(Comparator.comparingInt(QueueTicket::getSequence));

        Map<String, Patient> cache = new HashMap<>();
        List<Map<String, Object>> out = new ArrayList<>();
        for (QueueTicket t : active) out.add(row(t, cache));
        for (QueueTicket t : finished) out.add(row(t, cache));
        return out;
    }

    @DeleteMapping("/api/queue/{id}")
    public Map<String, String> remove(@PathVariable String id, HttpServletRequest request) {
        QueueTicket t = find(id);
        if (!WAITING.equals(t.getStatus()) && !CALLED.equals(t.getStatus())) {
            throw new ApiException(400, "Only a patient who is still waiting can be removed from the queue.");
        }
        tickets.delete(t);
        request.setAttribute("auditDetail", "Removed " + t.getPatientName() + " from the queue (" + t.getTicketNumber() + ")");
        return Map.of("message", "Removed from the queue.");
    }

    // ---------- doctor ----------

    @GetMapping("/api/queue/doctor")
    public Map<String, Object> doctorQueue(HttpServletRequest request) {
        String doctorId = ownDoctorId(request);
        Map<String, Patient> cache = new HashMap<>();

        List<Map<String, Object>> current = new ArrayList<>();
        int finished = 0;
        int noShows = 0;
        for (QueueTicket t : tickets.findByDayAndDoctorId(today(), doctorId)) {
            if (DONE.equals(t.getStatus())) finished++;
            else if (NO_SHOW.equals(t.getStatus())) noShows++;
            else current.add(row(t, cache));
        }

        // The waiting list is shared by every doctor
        List<QueueTicket> waitingTickets = new ArrayList<>();
        for (QueueTicket t : tickets.findByDay(today())) {
            if (WAITING.equals(t.getStatus())) waitingTickets.add(t);
        }
        waitingTickets.sort(ORDER);
        List<Map<String, Object>> waiting = new ArrayList<>();
        for (QueueTicket t : waitingTickets) waiting.add(row(t, cache));

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("current", current);
        result.put("waiting", waiting);
        result.put("finished", finished);
        result.put("noShows", noShows);
        result.put("busy", !current.isEmpty());
        return result;
    }

    // The next patient in line goes to the doctor who pressed the button
    @PutMapping("/api/queue/call-next")
    public Map<String, Object> callNext(HttpServletRequest request) {
        String doctorId = ownDoctorId(request);
        requireFree(doctorId, null);

        List<QueueTicket> waiting = new ArrayList<>();
        for (QueueTicket t : tickets.findByDay(today())) {
            if (WAITING.equals(t.getStatus())) waiting.add(t);
        }
        if (waiting.isEmpty()) throw new ApiException(404, "Nobody is waiting.");
        waiting.sort(ORDER);
        return call(waiting.get(0), doctorId, request);
    }

    @PutMapping("/api/queue/{id}/call")
    public Map<String, Object> callOne(@PathVariable String id, HttpServletRequest request) {
        String doctorId = ownDoctorId(request);
        QueueTicket t = find(id);

        boolean ownCalled = CALLED.equals(t.getStatus()) && doctorId.equals(t.getDoctorId());
        if (!WAITING.equals(t.getStatus()) && !ownCalled) {
            throw new ApiException(400, "This patient cannot be called now. Another doctor may already have them.");
        }
        requireFree(doctorId, t.getId());
        return call(t, doctorId, request);
    }

    private Map<String, Object> call(QueueTicket t, String doctorId, HttpServletRequest request) {
        t.setDoctorId(doctorId);
        t.setDoctorName(doctors.findById(doctorId).map(Doctor::getName).orElse("Doctor"));
        t.setStatus(CALLED);
        t.setCalledAt(DateRules.now().withNano(0));
        tickets.save(t);
        request.setAttribute("auditDetail", "Called " + t.getPatientName() + " (" + t.getTicketNumber() + ")");
        return row(t, new HashMap<>());
    }

    @PutMapping("/api/queue/{id}/start")
    public Map<String, Object> start(@PathVariable String id, HttpServletRequest request) {
        QueueTicket t = ownTicket(id, request);
        if (!CALLED.equals(t.getStatus())) {
            throw new ApiException(400, "Call the patient first.");
        }
        t.setStatus(IN_CONSULTATION);
        t.setStartedAt(DateRules.now().withNano(0));
        tickets.save(t);
        request.setAttribute("auditDetail", "Started consultation with " + t.getPatientName() + " (" + t.getTicketNumber() + ")");
        return row(t, new HashMap<>());
    }

    @PutMapping("/api/queue/{id}/done")
    public Map<String, Object> done(@PathVariable String id, HttpServletRequest request) {
        QueueTicket t = ownTicket(id, request);
        if (!IN_CONSULTATION.equals(t.getStatus())) {
            throw new ApiException(400, "Start the consultation first.");
        }
        t.setStatus(DONE);
        t.setFinishedAt(DateRules.now().withNano(0));
        tickets.save(t);
        request.setAttribute("auditDetail", "Finished consultation with " + t.getPatientName() + " (" + t.getTicketNumber() + ")");
        return row(t, new HashMap<>());
    }

    // Doctor, admin or reception: the patient did not come when called
    @PutMapping("/api/queue/{id}/no-show")
    public Map<String, Object> noShow(@PathVariable String id, HttpServletRequest request) {
        QueueTicket t = find(id);
        if ("DOCTOR".equals(role(request))) {
            String own = ownDoctorId(request);
            if (t.getDoctorId() != null && !own.equals(t.getDoctorId())) {
                throw new ApiException(403, "This patient is with another doctor.");
            }
        }
        if (!WAITING.equals(t.getStatus()) && !CALLED.equals(t.getStatus())) {
            throw new ApiException(400, "This ticket cannot be marked as a no-show.");
        }
        t.setStatus(NO_SHOW);
        t.setFinishedAt(DateRules.now().withNano(0));
        tickets.save(t);
        request.setAttribute("auditDetail", t.getPatientName() + " marked as a no-show (" + t.getTicketNumber() + ")");
        return row(t, new HashMap<>());
    }

    // ---------- patient ----------

    @GetMapping("/api/queue/mine")
    public Map<String, Object> mine(HttpServletRequest request) {
        String patientId = (String) request.getAttribute("patientId");
        if (patientId == null) throw new ApiException(400, "No patient record is linked to this account.");

        List<QueueTicket> todays = tickets.findByDay(today());
        QueueTicket latest = null;
        for (QueueTicket t : todays) {
            if (patientId.equals(t.getPatientId()) && (latest == null || t.getSequence() > latest.getSequence())) {
                latest = t;
            }
        }
        Map<String, Object> result = new LinkedHashMap<>();
        if (latest == null) {
            result.put("inQueue", false);
            return result;
        }

        long ahead = 0;
        QueueTicket serving = null;
        for (QueueTicket o : todays) {
            if (WAITING.equals(latest.getStatus()) && WAITING.equals(o.getStatus()) && ORDER.compare(o, latest) < 0) ahead++;
            boolean live = CALLED.equals(o.getStatus()) || IN_CONSULTATION.equals(o.getStatus());
            if (live && (serving == null || o.getSequence() > serving.getSequence())) serving = o;
        }

        result.put("inQueue", true);
        result.put("ticketNumber", latest.getTicketNumber());
        result.put("status", latest.getStatus());
        result.put("doctorName", latest.getDoctorName());
        result.put("peopleAhead", ahead);
        result.put("nowServing", serving == null ? null : serving.getTicketNumber());
        result.put("emergency", latest.isEmergency());
        result.put("joinedAt", latest.getJoinedAt());
        return result;
    }

    // ---------- vitals ----------

    private void applyVitals(QueueTicket t, Map<String, Object> body, String username) {
        Double temperature = number(body.get("temperature"), "Temperature", 30, 45);
        Integer systolic = whole(body.get("systolic"), "The top blood pressure number", 50, 260);
        Integer diastolic = whole(body.get("diastolic"), "The bottom blood pressure number", 30, 160);
        Integer pulse = whole(body.get("pulse"), "Pulse", 20, 250);
        Integer oxygen = whole(body.get("oxygen"), "Oxygen level", 50, 100);
        Double weight = number(body.get("weight"), "Weight", 1, 400);

        if ((systolic == null) != (diastolic == null)) {
            throw new ApiException(400, "Enter both blood pressure numbers, or leave both empty.");
        }
        if (systolic != null && systolic <= diastolic) {
            throw new ApiException(400, "The top blood pressure number must be higher than the bottom one.");
        }

        t.setTemperature(temperature);
        t.setSystolic(systolic);
        t.setDiastolic(diastolic);
        t.setPulse(pulse);
        t.setOxygen(oxygen);
        t.setWeight(weight);

        boolean any = temperature != null || systolic != null || pulse != null || oxygen != null || weight != null;
        t.setVitalsBy(any ? username : null);
        t.setVitalsAt(any ? DateRules.now().withNano(0) : null);
    }

    // A filled-in allergies box is saved on the patient's record, so the doctor and the ID card see it too
    private void saveAllergies(Patient patient, Map<String, Object> body) {
        String allergies = text(body.get("allergies"));
        if (allergies.isEmpty()) return;
        if (allergies.length() > 300) throw new ApiException(400, "Allergies can be at most 300 characters.");
        if (!allergies.equals(patient.getAllergies())) {
            patient.setAllergies(allergies);
            patients.save(patient);
        }
    }

    // Adult warning levels. These are guides for the doctor, not a diagnosis.
    private List<String> alerts(QueueTicket t) {
        List<String> out = new ArrayList<>();
        if (t.getTemperature() != null) {
            if (t.getTemperature() >= 38.0) out.add("Fever");
            else if (t.getTemperature() <= 35.0) out.add("Low temperature");
        }
        if (t.getSystolic() != null && t.getDiastolic() != null) {
            int s = t.getSystolic();
            int d = t.getDiastolic();
            if (s >= 180 || d >= 120) out.add("Very high blood pressure");
            else if (s >= 140 || d >= 90) out.add("High blood pressure");
            else if (s < 90 || d < 60) out.add("Low blood pressure");
        }
        if (t.getPulse() != null) {
            if (t.getPulse() > 100) out.add("Fast pulse");
            else if (t.getPulse() < 60) out.add("Slow pulse");
        }
        if (t.getOxygen() != null) {
            if (t.getOxygen() < 90) out.add("Very low oxygen");
            else if (t.getOxygen() < 95) out.add("Low oxygen");
        }
        return out;
    }

    private boolean critical(QueueTicket t) {
        boolean bp = t.getSystolic() != null && t.getDiastolic() != null
                && (t.getSystolic() >= 180 || t.getDiastolic() >= 120);
        boolean o2 = t.getOxygen() != null && t.getOxygen() < 90;
        boolean heart = t.getPulse() != null && (t.getPulse() > 130 || t.getPulse() < 40);
        boolean temp = t.getTemperature() != null && t.getTemperature() >= 40.0;
        return bp || o2 || heart || temp;
    }

    // ---------- helpers ----------

    private String text(Object value) {
        return value == null ? "" : value.toString().trim();
    }

    private Double number(Object value, String label, double min, double max) {
        String s = text(value);
        if (s.isEmpty()) return null;
        double d;
        try {
            d = Double.parseDouble(s);
        } catch (NumberFormatException e) {
            throw new ApiException(400, label + " must be a number.");
        }
        if (d < min || d > max) {
            throw new ApiException(400, label + " looks wrong. Please check it (expected " + show(min) + " to " + show(max) + ").");
        }
        return d;
    }

    private Integer whole(Object value, String label, int min, int max) {
        Double d = number(value, label, min, max);
        return d == null ? null : (int) Math.round(d);
    }

    private String show(double d) {
        return d == Math.floor(d) ? String.valueOf((long) d) : String.valueOf(d);
    }

    private String today() {
        return DateRules.now().toLocalDate().toString();
    }

    private boolean isActive(QueueTicket t) {
        return WAITING.equals(t.getStatus()) || CALLED.equals(t.getStatus()) || IN_CONSULTATION.equals(t.getStatus());
    }

    private String role(HttpServletRequest request) {
        return (String) request.getAttribute("role");
    }

    private String ownDoctorId(HttpServletRequest request) {
        String doctorId = (String) request.getAttribute("doctorId");
        if (doctorId == null) throw new ApiException(400, "No doctor record is linked to this account.");
        return doctorId;
    }

    // A doctor can only take a new patient once they have finished with the one they have
    private void requireFree(String doctorId, String exceptTicketId) {
        for (QueueTicket t : tickets.findByDayAndDoctorId(today(), doctorId)) {
            boolean live = CALLED.equals(t.getStatus()) || IN_CONSULTATION.equals(t.getStatus());
            if (live && !t.getId().equals(exceptTicketId)) {
                throw new ApiException(400, "Finish with " + t.getPatientName() + " (" + t.getTicketNumber()
                        + ") first, or mark them as a no-show.");
            }
        }
    }

    private QueueTicket find(String id) {
        return tickets.findById(id).orElseThrow(() -> new ApiException(404, "Queue ticket not found."));
    }

    // Starting and finishing a consultation is only for the doctor who called the patient
    private QueueTicket ownTicket(String id, HttpServletRequest request) {
        QueueTicket t = find(id);
        if (!ownDoctorId(request).equals(t.getDoctorId())) {
            throw new ApiException(403, "This patient is not assigned to you.");
        }
        return t;
    }

    private Map<String, Object> row(QueueTicket t, Map<String, Patient> cache) {
        Patient p = cache.computeIfAbsent(t.getPatientId(), pid -> patients.findById(pid).orElse(null));
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", t.getId());
        m.put("ticketNumber", t.getTicketNumber());
        m.put("patientId", t.getPatientId());
        m.put("patientName", t.getPatientName());
        m.put("patientNumber", t.getPatientNumber());
        m.put("doctorId", t.getDoctorId());
        m.put("doctorName", t.getDoctorName());
        m.put("emergency", t.isEmergency());
        m.put("reason", t.getReason());
        m.put("status", t.getStatus());
        m.put("joinedAt", t.getJoinedAt());
        m.put("calledAt", t.getCalledAt());
        m.put("startedAt", t.getStartedAt());
        m.put("finishedAt", t.getFinishedAt());
        m.put("allergies", p == null ? null : p.getAllergies());
        m.put("temperature", t.getTemperature());
        m.put("systolic", t.getSystolic());
        m.put("diastolic", t.getDiastolic());
        m.put("pulse", t.getPulse());
        m.put("oxygen", t.getOxygen());
        m.put("weight", t.getWeight());
        m.put("vitalsAt", t.getVitalsAt());
        m.put("alerts", alerts(t));
        m.put("critical", critical(t));
        return m;
    }
}