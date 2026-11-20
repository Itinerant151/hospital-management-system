package hospitalmgt.project;

import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.mapping.Document;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

/** A family account: a head, the members, and one HMO plan that covers the family. */
@Document(collection = "families")
public class Family {

    @Id
    private String id;

    private String name;
    private String headPatientId;
    private List<Member> members = new ArrayList<>();

    // The family HMO plan (all empty when the family has no plan)
    private String hmoProvider;
    private String hmoPolicyNumber;
    private double hmoCoveragePercent;

    private LocalDateTime createdAt;
    private String createdBy;

    public static class Member {
        private String patientId;
        private String relationship; // Head, Spouse, Child, Parent, Sibling or Other

        public Member() {}

        public Member(String patientId, String relationship) {
            this.patientId = patientId;
            this.relationship = relationship;
        }

        public String getPatientId() { return patientId; }
        public void setPatientId(String patientId) { this.patientId = patientId; }
        public String getRelationship() { return relationship; }
        public void setRelationship(String relationship) { this.relationship = relationship; }
    }

    public Family() {}

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public String getHeadPatientId() { return headPatientId; }
    public void setHeadPatientId(String headPatientId) { this.headPatientId = headPatientId; }
    public List<Member> getMembers() { return members; }
    public void setMembers(List<Member> members) { this.members = members; }
    public String getHmoProvider() { return hmoProvider; }
    public void setHmoProvider(String hmoProvider) { this.hmoProvider = hmoProvider; }
    public String getHmoPolicyNumber() { return hmoPolicyNumber; }
    public void setHmoPolicyNumber(String hmoPolicyNumber) { this.hmoPolicyNumber = hmoPolicyNumber; }
    public double getHmoCoveragePercent() { return hmoCoveragePercent; }
    public void setHmoCoveragePercent(double hmoCoveragePercent) { this.hmoCoveragePercent = hmoCoveragePercent; }
    public LocalDateTime getCreatedAt() { return createdAt; }
    public void setCreatedAt(LocalDateTime createdAt) { this.createdAt = createdAt; }
    public String getCreatedBy() { return createdBy; }
    public void setCreatedBy(String createdBy) { this.createdBy = createdBy; }
}