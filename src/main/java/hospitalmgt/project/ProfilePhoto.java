package hospitalmgt.project;

import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.mapping.Document;

import java.time.LocalDateTime;

/**
 * The passport photo for one person's ID card. The approved photo is the one printed on the card.
 * A new upload waits in pendingImage until it is approved, so the old photo stays on the card meanwhile.
 */
@Document(collection = "profile_photos")
public class ProfilePhoto {

    @Id
    private String id;
    private String ownerType;   // PATIENT or STAFF
    private String ownerId;     // the patient's id, or the staff member's user id

    private String approvedImage;   // data URL of the photo shown on the card
    private String approvedBy;
    private LocalDateTime approvedAt;

    private String pendingImage;    // data URL of a photo waiting for approval
    private String pendingBy;
    private LocalDateTime pendingAt;

    private String rejectionReason; // why the last upload was turned down

    public ProfilePhoto() {}

    // NONE, PENDING, REJECTED or APPROVED
    public String status() {
        if (pendingImage != null) return "PENDING";
        if (rejectionReason != null) return "REJECTED";
        if (approvedImage != null) return "APPROVED";
        return "NONE";
    }

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getOwnerType() { return ownerType; }
    public void setOwnerType(String ownerType) { this.ownerType = ownerType; }
    public String getOwnerId() { return ownerId; }
    public void setOwnerId(String ownerId) { this.ownerId = ownerId; }
    public String getApprovedImage() { return approvedImage; }
    public void setApprovedImage(String approvedImage) { this.approvedImage = approvedImage; }
    public String getApprovedBy() { return approvedBy; }
    public void setApprovedBy(String approvedBy) { this.approvedBy = approvedBy; }
    public LocalDateTime getApprovedAt() { return approvedAt; }
    public void setApprovedAt(LocalDateTime approvedAt) { this.approvedAt = approvedAt; }
    public String getPendingImage() { return pendingImage; }
    public void setPendingImage(String pendingImage) { this.pendingImage = pendingImage; }
    public String getPendingBy() { return pendingBy; }
    public void setPendingBy(String pendingBy) { this.pendingBy = pendingBy; }
    public LocalDateTime getPendingAt() { return pendingAt; }
    public void setPendingAt(LocalDateTime pendingAt) { this.pendingAt = pendingAt; }
    public String getRejectionReason() { return rejectionReason; }
    public void setRejectionReason(String rejectionReason) { this.rejectionReason = rejectionReason; }
}