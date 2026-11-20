package hospitalmgt.project;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/appointments")
public class AppointmentController {

    // Statuses that can be set by hand. "Pending" and "Rejected" only come from booking and approve/reject.
    private static final List<String> STATUSES = List.of("Scheduled", "Completed", "Missed", "Cancelled");

    private static final String PENDING = "Pending";
    private static final String REJECTED = "Rejected";

    @Autowired
    private AppointmentRepository appointmentRepository;

    @Autowired
    private PatientRepository patientRepository;

    @Autowired
    private DoctorRepository doctorRepository;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private ReminderRepository reminderRepository;

    @Autowired
    private VisitingScheduleService visitingScheduleService;

    @GetMapping
    public List<Appointment> getAllAppointments() {
        return appointmentRepository.findAll();
    }

    @GetMapping("/mine")
    public List<Appointment> getMyAppointments(HttpServletRequest request) {
        String patientId = (String) request.getAttribute("patientId");
        return appointmentRepository.findByPatientId(patientId);
    }

    // Returns the list of already-booked time slots ("HH:mm") for a doctor on a given date ("yyyy-MM-dd").
    // Requests waiting for approval hold their slot too.
    @GetMapping("/availability")
    public List<String> getAvailability(@RequestParam String doctorId, @RequestParam String date) {
        return appointmentRepository.findByDoctorId(doctorId).stream()
                .filter(this::holdsSlot)
                .filter(a -> a.getAppointmentDate() != null && a.getAppointmentDate().startsWith(date))
                .map(a -> a.getAppointmentDate().length() >= 16 ? a.getAppointmentDate().substring(11, 16) : "")
                .filter(t -> !t.isEmpty())
                .toList();
    }

    // Patients ask for an appointment and wait for the admin to approve it.
    // Receptionists book for a patient and it is confirmed straight away. Administrators cannot book.
    @PostMapping
    public Appointment addAppointment(@RequestBody Appointment appointment, HttpServletRequest request) {
        String role = (String) request.getAttribute("role");

        if ("ADMIN".equals(role)) {
            throw new ApiException(403, "Administrators cannot book appointments.");
        }

        if ("PATIENT".equals(role)) {
            String ownPatientId = (String) request.getAttribute("patientId");
            appointment.setPatientId(ownPatientId);
        }

        if (isBlank(appointment.getPatientId()) || isBlank(appointment.getDoctorId())
                || isBlank(appointment.getAppointmentDate())) {
            throw new ApiException(400, "Patient, doctor, date and time are required.");
        }

        // No booking in the past: the day must be today or later, and today's time must still be ahead
        DateRules.requireNotInPast(appointment.getAppointmentDate());

        if (!patientRepository.existsById(appointment.getPatientId())) {
            throw new ApiException(404, "Patient not found.");
        }

        // Visiting doctors can only be booked inside their weekly schedule
        visitingScheduleService.checkBooking(appointment.getDoctorId(), appointment.getAppointmentDate());

        boolean clash = appointmentRepository.findByDoctorId(appointment.getDoctorId()).stream()
                .anyMatch(a -> holdsSlot(a)
                        && appointment.getAppointmentDate().equals(a.getAppointmentDate()));

        if (clash) {
            throw new ApiException(409, "This time slot is already booked for the selected doctor.");
        }

        // A patient's own booking is only a request until the admin approves it.
        // Whatever else the browser sent, a new booking starts unconfirmed.
        boolean needsApproval = "PATIENT".equals(role);
        appointment.setId(null);
        appointment.setStatus(needsApproval ? PENDING : "Scheduled");
        appointment.setAttendanceConfirmed(false);
        appointment.setCheckedInAt(null);
        appointment.setCheckedInBy(null);
        appointment.setReminderSent(false);
        appointment.setDecidedBy(null);
        appointment.setDecidedAt(null);
        appointment.setDecisionNote(null);

        if (needsApproval) {
            request.setAttribute("auditDetail", "Appointment requested for " + appointment.getAppointmentDate()
                    + " (waiting for admin approval)");
        }

        return appointmentRepository.save(appointment);
    }

    @GetMapping("/{id}")
    public Appointment getAppointmentById(@PathVariable String id) {
        return appointmentRepository.findById(id).orElse(null);
    }

    @DeleteMapping("/{id}")
    public String deleteAppointment(@PathVariable String id, HttpServletRequest request) {
        String role = (String) request.getAttribute("role");

        if ("PATIENT".equals(role)) {
            String ownPatientId = (String) request.getAttribute("patientId");
            Appointment appointment = appointmentRepository.findById(id).orElseThrow();
            if (!appointment.getPatientId().equals(ownPatientId)) {
                throw new ApiException(403, "You can only cancel your own appointments");
            }
        }

        appointmentRepository.deleteById(id);
        return "Appointment deleted successfully";
    }

    // The admin approves a patient's request. It becomes a normal Scheduled appointment.
    @PutMapping("/{id}/approve")
    public Appointment approve(@PathVariable String id, HttpServletRequest request) {
        Appointment appointment = findAppointment(id);
        requirePending(appointment);

        LocalDateTime when = parseDate(appointment.getAppointmentDate());
        if (when != null && when.isBefore(DateRules.now())) {
            throw new ApiException(409, "The requested time has already passed, so this request can't be approved. Reject it instead.");
        }

        // The doctor must still be available then (a visiting doctor's schedule may have changed since the request)
        visitingScheduleService.checkBooking(appointment.getDoctorId(), appointment.getAppointmentDate());

        appointment.setStatus("Scheduled");
        appointment.setDecidedBy((String) request.getAttribute("username"));
        appointment.setDecidedAt(DateRules.now().withNano(0));
        appointment.setDecisionNote(null);
        appointment.setReminderSent(false); // so the patient and the doctor get their usual reminder
        Appointment saved = appointmentRepository.save(appointment);

        notifyPatient(saved, "Good news: your appointment request for " + describe(saved) + " has been approved.");

        String name = patientRepository.findById(saved.getPatientId()).map(Patient::getName).orElse("Patient");
        request.setAttribute("auditDetail", "Appointment request from " + name + " approved for " + saved.getAppointmentDate());
        return saved;
    }

    // The admin turns a request down and tells the patient why
    @PutMapping("/{id}/reject")
    public Appointment reject(@PathVariable String id, @RequestBody Map<String, String> body,
                              HttpServletRequest request) {
        Appointment appointment = findAppointment(id);
        requirePending(appointment);

        String reason = body == null || body.get("reason") == null ? "" : body.get("reason").trim();
        if (reason.isEmpty()) {
            throw new ApiException(400, "Give the patient a reason for rejecting the request.");
        }
        if (reason.length() > 300) {
            throw new ApiException(400, "The reason can be at most 300 characters.");
        }

        appointment.setStatus(REJECTED);
        appointment.setDecidedBy((String) request.getAttribute("username"));
        appointment.setDecidedAt(DateRules.now().withNano(0));
        appointment.setDecisionNote(reason);
        Appointment saved = appointmentRepository.save(appointment);

        notifyPatient(saved, "Your appointment request for " + describe(saved) + " was not approved. Reason: "
                + reason + ". You are welcome to book another time or doctor.");

        String name = patientRepository.findById(saved.getPatientId()).map(Patient::getName).orElse("Patient");
        request.setAttribute("auditDetail", "Appointment request from " + name + " rejected (" + reason + ")");
        return saved;
    }

    // Reception confirms the patient came for the appointment. Only attended visits are charged.
    @PutMapping("/{id}/check-in")
    public Appointment checkIn(@PathVariable String id, HttpServletRequest request) {
        Appointment appointment = appointmentRepository.findById(id)
                .orElseThrow(() -> new ApiException(404, "Appointment not found."));

        if ("Cancelled".equals(appointment.getStatus())) {
            throw new ApiException(409, "This appointment was cancelled.");
        }
        if (PENDING.equals(appointment.getStatus())) {
            throw new ApiException(409, "This appointment request has not been approved yet.");
        }
        if (REJECTED.equals(appointment.getStatus())) {
            throw new ApiException(409, "This appointment request was rejected.");
        }
        if (appointment.isAttendanceConfirmed()) {
            throw new ApiException(409, "This patient has already been checked in.");
        }

        // Appointment times are Lagos times, so compare them with Lagos "now"
        LocalDateTime now = DateRules.now();
        LocalDateTime when = parseDate(appointment.getAppointmentDate());
        if (when != null && when.toLocalDate().isAfter(DateRules.today())) {
            throw new ApiException(409, "This appointment is on a later day. Check the patient in on the day of the appointment.");
        }

        appointment.setAttendanceConfirmed(true);
        appointment.setCheckedInAt(now.withNano(0));
        appointment.setCheckedInBy((String) request.getAttribute("username"));

        // If the time has already passed (even if it was marked Missed), the visit is now complete
        if (!"Scheduled".equals(appointment.getStatus()) || (when != null && when.isBefore(now))) {
            appointment.setStatus("Completed");
        }

        String name = patientRepository.findById(appointment.getPatientId()).map(Patient::getName).orElse("Patient");
        request.setAttribute("auditDetail", name + " checked in for the appointment on " + appointment.getAppointmentDate());
        return appointmentRepository.save(appointment);
    }

    @PutMapping("/{id}/status")
    public Appointment updateStatus(@PathVariable String id, @RequestBody Map<String, String> body,
                                    HttpServletRequest request) {
        String status = body.get("status");
        if (status == null || !STATUSES.contains(status)) {
            throw new ApiException(400, "Status must be Scheduled, Completed, Missed or Cancelled.");
        }
        Appointment appointment = appointmentRepository.findById(id)
                .orElseThrow(() -> new ApiException(404, "Appointment not found."));

        if (PENDING.equals(appointment.getStatus())) {
            throw new ApiException(409, "This request is waiting for approval. Approve or reject it first.");
        }
        if (REJECTED.equals(appointment.getStatus())) {
            throw new ApiException(409, "This request was rejected and can't be changed.");
        }

        // A checked-in patient has been (or is about to be) charged, so the visit stays Completed
        if (appointment.isAttendanceConfirmed() && !"Completed".equals(status)) {
            throw new ApiException(409, "This patient has been checked in, so the appointment can only stay Completed.");
        }

        // Marking a visit Completed by hand means the patient attended
        if ("Completed".equals(status) && !appointment.isAttendanceConfirmed()) {
            appointment.setAttendanceConfirmed(true);
            appointment.setCheckedInAt(DateRules.now().withNano(0));
            appointment.setCheckedInBy((String) request.getAttribute("username"));
        }

        appointment.setStatus(status);
        return appointmentRepository.save(appointment);
    }

    // A cancelled or rejected appointment no longer holds its time slot
    private boolean holdsSlot(Appointment a) {
        return !"Cancelled".equals(a.getStatus()) && !REJECTED.equals(a.getStatus());
    }

    private Appointment findAppointment(String id) {
        return appointmentRepository.findById(id)
                .orElseThrow(() -> new ApiException(404, "Appointment not found."));
    }

    private void requirePending(Appointment appointment) {
        if (!PENDING.equals(appointment.getStatus())) {
            throw new ApiException(409, "This request has already been dealt with.");
        }
    }

    // "2026-11-18 10:00 with Dr Ada"
    private String describe(Appointment appointment) {
        String doctor = doctorRepository.findById(appointment.getDoctorId()).map(Doctor::getName).orElse("the doctor");
        String when = appointment.getAppointmentDate() == null ? "" : appointment.getAppointmentDate().replace('T', ' ');
        return when + " with " + doctor;
    }

    // Leaves a notification in the patient's inbox (Notifications page)
    private void notifyPatient(Appointment appointment, String text) {
        User patientUser = userRepository.findByPatientId(appointment.getPatientId());
        if (patientUser == null) return;
        reminderRepository.save(new Reminder(patientUser.getUsername(), "PATIENT", text, appointment.getId()));
    }

    private LocalDateTime parseDate(String value) {
        if (value == null || value.length() < 16) return null;
        try {
            return LocalDateTime.parse(value.substring(0, 16));
        } catch (Exception e) {
            return null;
        }
    }

    private boolean isBlank(String value) {
        return value == null || value.isBlank();
    }
}