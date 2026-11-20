package hospitalmgt.project;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDateTime;
import java.util.*;

/**
 * Passport photos for ID cards: upload, approval by admin or reception, and removal.
 * Photos are kept in their own collection so patient and staff lists stay light.
 */
@RestController
@RequestMapping("/api/id-cards")
public class ProfilePhotoController {

    private static final String PATIENT = "PATIENT";
    private static final String STAFF = "STAFF";

    private final ProfilePhotoRepository photos;
    private final PatientRepository patients;
    private final UserRepository users;
    private final ReminderRepository reminders;

    public ProfilePhotoController(ProfilePhotoRepository photos, PatientRepository patients,
                                  UserRepository users, ReminderRepository reminders) {
        this.photos = photos;
        this.patients = patients;
        this.users = users;
        this.reminders = reminders;
    }

    // ---------- upload ----------

    // Your own photo. An admin's own photo is approved at once; everyone else's waits for approval.
    @PostMapping("/photo/me")
    public Map<String, String> uploadMine(@RequestBody Map<String, String> body, HttpServletRequest request) {
        String role = role(request);
        String username = (String) request.getAttribute("username");
        String image = PhotoRules.clean(body.get("image"));

        String type;
        String ownerId;
        String name;
        if (PATIENT.equals(role)) {
            ownerId = (String) request.getAttribute("patientId");
            if (ownerId == null) throw new ApiException(400, "No patient record is linked to this account.");
            type = PATIENT;
            name = patients.findById(ownerId).map(Patient::getName).orElse("Patient");
        } else {
            User user = username == null ? null : users.findByUsername(username);
            if (user == null) throw new ApiException(401, "Please log in again.");
            type = STAFF;
            ownerId = user.getId();
            name = displayName(user);
        }
        return save(type, ownerId, image, username, "ADMIN".equals(role), name, request);
    }

    // Admin or reception uploads for a patient standing in front of them. It is approved at once.
    @PostMapping("/photo/patient/{id}")
    public Map<String, String> uploadForPatient(@PathVariable String id, @RequestBody Map<String, String> body,
                                                HttpServletRequest request) {
        requireDesk(request);
        Patient patient = patients.findById(id).orElseThrow(() -> new ApiException(404, "Patient not found."));
        String image = PhotoRules.clean(body.get("image"));
        return save(PATIENT, id, image, (String) request.getAttribute("username"), true, patient.getName(), request);
    }

    private Map<String, String> save(String type, String ownerId, String image, String uploader,
                                     boolean approveNow, String name, HttpServletRequest request) {
        ProfilePhoto photo = photos.findByOwnerTypeAndOwnerId(type, ownerId);
        if (photo == null) {
            photo = new ProfilePhoto();
            photo.setOwnerType(type);
            photo.setOwnerId(ownerId);
        }

        LocalDateTime now = DateRules.now().withNano(0);
        if (approveNow) {
            photo.setApprovedImage(image);
            photo.setApprovedBy(uploader);
            photo.setApprovedAt(now);
            photo.setPendingImage(null);
            photo.setPendingBy(null);
            photo.setPendingAt(null);
        } else {
            photo.setPendingImage(image);
            photo.setPendingBy(uploader);
            photo.setPendingAt(now);
        }
        photo.setRejectionReason(null);
        photos.save(photo);

        // Keep the admin notifications in step with what is really waiting
        clearPhotoReminders(type, ownerId);
        if (!approveNow) {
            notifyAdmins(type, ownerId, name);
        }

        request.setAttribute("auditDetail", approveNow
                ? "Passport photo saved for " + name
                : "Passport photo uploaded for " + name + " (waiting for approval)");

        Map<String, String> result = new LinkedHashMap<>();
        result.put("status", approveNow ? "APPROVED" : "PENDING");
        result.put("message", approveNow
                ? "Photo saved. It is now on the card."
                : "Photo sent for approval. It will appear on the card once "
                + (PATIENT.equals(type) ? "an administrator or receptionist" : "an administrator") + " approves it.");
        return result;
    }

    // ---------- removal ----------

    @DeleteMapping("/photo/me")
    public Map<String, String> removeMine(HttpServletRequest request) {
        String role = role(request);
        String type;
        String ownerId;
        if (PATIENT.equals(role)) {
            type = PATIENT;
            ownerId = (String) request.getAttribute("patientId");
        } else {
            String username = (String) request.getAttribute("username");
            User user = username == null ? null : users.findByUsername(username);
            type = STAFF;
            ownerId = user == null ? null : user.getId();
        }
        return remove(type, ownerId, request);
    }

    @DeleteMapping("/photo/patient/{id}")
    public Map<String, String> removeForPatient(@PathVariable String id, HttpServletRequest request) {
        requireDesk(request);
        return remove(PATIENT, id, request);
    }

    private Map<String, String> remove(String type, String ownerId, HttpServletRequest request) {
        ProfilePhoto photo = ownerId == null ? null : photos.findByOwnerTypeAndOwnerId(type, ownerId);
        if (photo != null) {
            photos.delete(photo);
            clearPhotoReminders(type, ownerId);
            request.setAttribute("auditDetail", "Passport photo removed for " + describe(type, ownerId));
        }
        return Map.of("message", "Photo removed.");
    }

    // ---------- approval ----------

    // Photos waiting for approval. Reception sees patients' photos; admin sees patients' and staff photos.
    @GetMapping("/photos/pending")
    public List<Map<String, Object>> pending(HttpServletRequest request) {
        requireDesk(request);
        boolean admin = "ADMIN".equals(role(request));

        List<Map<String, Object>> out = new ArrayList<>();
        for (ProfilePhoto photo : photos.findByPendingImageNotNull()) {
            boolean forPatient = PATIENT.equals(photo.getOwnerType());
            if (!forPatient && !admin) continue;

            String name;
            String label;
            if (forPatient) {
                Patient patient = patients.findById(photo.getOwnerId()).orElse(null);
                if (patient == null) continue;
                name = patient.getName();
                label = patient.getPatientNumber() == null ? "Patient" : "Patient " + patient.getPatientNumber();
            } else {
                User user = users.findById(photo.getOwnerId()).orElse(null);
                if (user == null) continue;
                name = displayName(user);
                label = roleLabel(user.getRole());
            }

            Map<String, Object> row = new LinkedHashMap<>();
            row.put("ownerType", photo.getOwnerType());
            row.put("ownerId", photo.getOwnerId());
            row.put("name", name);
            row.put("label", label);
            row.put("image", photo.getPendingImage());
            row.put("uploadedBy", photo.getPendingBy());
            row.put("uploadedAt", photo.getPendingAt());
            out.add(row);
        }
        out.sort(Comparator.comparing(r -> String.valueOf(r.get("uploadedAt"))));
        return out;
    }

    @PutMapping("/photos/{ownerType}/{ownerId}/approve")
    public Map<String, String> approve(@PathVariable String ownerType, @PathVariable String ownerId,
                                       HttpServletRequest request) {
        String type = cleanType(ownerType);
        requireReviewer(type, request);
        ProfilePhoto photo = waitingPhoto(type, ownerId);

        photo.setApprovedImage(photo.getPendingImage());
        photo.setApprovedBy((String) request.getAttribute("username"));
        photo.setApprovedAt(DateRules.now().withNano(0));
        photo.setPendingImage(null);
        photo.setPendingBy(null);
        photo.setPendingAt(null);
        photo.setRejectionReason(null);
        photos.save(photo);
        clearPhotoReminders(type, ownerId);

        request.setAttribute("auditDetail", "Passport photo approved for " + describe(type, ownerId));
        return Map.of("message", "Photo approved. It is now on the card.");
    }

    @PutMapping("/photos/{ownerType}/{ownerId}/reject")
    public Map<String, String> reject(@PathVariable String ownerType, @PathVariable String ownerId,
                                      @RequestBody Map<String, String> body, HttpServletRequest request) {
        String type = cleanType(ownerType);
        requireReviewer(type, request);
        ProfilePhoto photo = waitingPhoto(type, ownerId);

        String reason = body.get("reason") == null ? "" : body.get("reason").trim();
        if (reason.isEmpty()) throw new ApiException(400, "Give a reason so the person knows what to fix.");
        if (reason.length() > 200) throw new ApiException(400, "The reason can be at most 200 characters.");

        photo.setPendingImage(null);
        photo.setPendingBy(null);
        photo.setPendingAt(null);
        photo.setRejectionReason(reason);
        photos.save(photo);
        clearPhotoReminders(type, ownerId);

        request.setAttribute("auditDetail", "Passport photo rejected for " + describe(type, ownerId) + " (" + reason + ")");
        return Map.of("message", "Photo rejected. The person will see the reason.");
    }

    // ---------- admin notifications ----------

    private String reminderKey(String type, String ownerId) {
        return "PHOTO:" + type + ":" + ownerId;
    }

    // One unread notification for every admin: a photo is waiting for approval
    private void notifyAdmins(String type, String ownerId, String name) {
        try {
            String message = "A passport photo for " + name + " is waiting for approval.";
            for (User user : users.findAll()) {
                if (!"ADMIN".equals(user.getRole()) || user.getUsername() == null) continue;
                reminders.save(new Reminder(user.getUsername(), "ADMIN", message, reminderKey(type, ownerId)));
            }
        } catch (Exception e) {
            // A failed notification must never block the photo upload
        }
    }

    // Marks the "waiting for approval" notifications for this photo as read once it is dealt with
    private void clearPhotoReminders(String type, String ownerId) {
        try {
            if (ownerId == null) return;
            List<Reminder> open = new ArrayList<>();
            for (Reminder r : reminders.findByRelatedAppointmentId(reminderKey(type, ownerId))) {
                if (!r.isRead()) {
                    r.setRead(true);
                    open.add(r);
                }
            }
            if (!open.isEmpty()) reminders.saveAll(open);
        } catch (Exception e) {
            // ignore
        }
    }

    // ---------- helpers ----------

    private ProfilePhoto waitingPhoto(String type, String ownerId) {
        ProfilePhoto photo = photos.findByOwnerTypeAndOwnerId(type, ownerId);
        if (photo == null || photo.getPendingImage() == null) {
            throw new ApiException(404, "There is no photo waiting for approval.");
        }
        return photo;
    }

    private String cleanType(String raw) {
        String type = raw == null ? "" : raw.toUpperCase();
        if (!type.equals(PATIENT) && !type.equals(STAFF)) {
            throw new ApiException(400, "Unknown photo type.");
        }
        return type;
    }

    private String role(HttpServletRequest request) {
        return (String) request.getAttribute("role");
    }

    private void requireDesk(HttpServletRequest request) {
        String role = role(request);
        if (!"ADMIN".equals(role) && !"RECEPTIONIST".equals(role)) {
            throw new ApiException(403, "Only the administrator or reception can do this.");
        }
    }

    // Admin reviews everything; reception reviews patients' photos only
    private void requireReviewer(String type, HttpServletRequest request) {
        String role = role(request);
        boolean allowed = "ADMIN".equals(role) || ("RECEPTIONIST".equals(role) && PATIENT.equals(type));
        if (!allowed) {
            throw new ApiException(403, "You are not allowed to review this photo.");
        }
    }

    private String describe(String type, String ownerId) {
        if (ownerId == null) return "someone";
        if (PATIENT.equals(type)) {
            return patients.findById(ownerId).map(Patient::getName).orElse("a patient");
        }
        return users.findById(ownerId).map(this::displayName).orElse("a staff member");
    }

    private String displayName(User user) {
        return user.getFullName() != null && !user.getFullName().isBlank() ? user.getFullName() : user.getUsername();
    }

    private String roleLabel(String role) {
        if (role == null) return "Staff";
        switch (role) {
            case "ADMIN": return "Administrator";
            case "DOCTOR": return "Doctor";
            case "RECEPTIONIST": return "Receptionist";
            case "LAB_STAFF": return "Laboratory Staff";
            case "PHARMACIST": return "Pharmacist";
            default: return role;
        }
    }
}