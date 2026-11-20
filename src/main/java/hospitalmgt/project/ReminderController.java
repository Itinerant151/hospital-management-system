package hospitalmgt.project;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/reminders")
public class ReminderController {

    @Autowired
    private ReminderRepository reminderRepository;

    @Autowired
    private ReminderScheduler reminderScheduler;

    // Manually trigger reminder generation now (handy for testing without waiting on the schedule)
    @PostMapping("/generate")
    public ResponseEntity<String> generateNow() {
        int created = reminderScheduler.runNow();
        return ResponseEntity.ok(created + " reminder(s) generated");
    }

    @GetMapping
    public List<Reminder> getAll() {
        return reminderRepository.findAll();
    }

    // "Inbox" for a given recipient (the username). You can only open your own, unless you are an admin.
    @GetMapping("/inbox/{email}")
    public List<Reminder> getInbox(@PathVariable String email, HttpServletRequest request) {
        requireOwnerOrAdmin(email, request);
        return reminderRepository.findByRecipientEmailOrderBySentAtDesc(email);
    }

    // Manually create a reminder (handy for testing without waiting on the schedule)
    @PostMapping
    public Reminder create(@RequestBody Reminder reminder) {
        return reminderRepository.save(reminder);
    }

    @PutMapping("/{id}/read")
    public ResponseEntity<Reminder> markRead(@PathVariable String id, HttpServletRequest request) {
        return reminderRepository.findById(id).map(r -> {
            requireOwnerOrAdmin(r.getRecipientEmail(), request);
            r.setRead(true);
            return ResponseEntity.ok(reminderRepository.save(r));
        }).orElse(ResponseEntity.notFound().build());
    }

    private void requireOwnerOrAdmin(String recipient, HttpServletRequest request) {
        String role = (String) request.getAttribute("role");
        String username = (String) request.getAttribute("username");
        if ("ADMIN".equals(role)) return;
        if (username == null || recipient == null || !recipient.equalsIgnoreCase(username)) {
            throw new ApiException(403, "You can only see your own notifications.");
        }
    }
}