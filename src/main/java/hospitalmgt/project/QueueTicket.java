package hospitalmgt.project;

import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.mapping.Document;

import java.time.LocalDateTime;

/** One place in the hospital waiting-room queue for one day. */
@Document(collection = "queue_tickets")
public class QueueTicket {

    @Id
    private String id;

    private String day;          // e.g. 2026-11-19 (Lagos date)
    private int sequence;        // 1, 2, 3 ... for the day
    private String ticketNumber; // e.g. Q-001

    // Empty until a doctor calls the patient
    private String doctorId;
    private String doctorName;

    private String patientId;
    private String patientName;
    private Integer patientNumber;
    private boolean emergency;
    private String reason;

    // WAITING, CALLED, IN_CONSULTATION, DONE or NO_SHOW
    private String status;

    private LocalDateTime joinedAt;
    private LocalDateTime calledAt;
    private LocalDateTime startedAt;
    private LocalDateTime finishedAt;
    private String addedBy;

    // Triage vitals taken at the front desk (all optional)
    private Double temperature;  // degrees Celsius
    private Integer systolic;    // top blood pressure number
    private Integer diastolic;   // bottom blood pressure number
    private Integer pulse;       // beats per minute
    private Integer oxygen;      // oxygen saturation, percent
    private Double weight;       // kg
    private String vitalsBy;
    private LocalDateTime vitalsAt;

    public QueueTicket() {}

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getDay() { return day; }
    public void setDay(String day) { this.day = day; }
    public int getSequence() { return sequence; }
    public void setSequence(int sequence) { this.sequence = sequence; }
    public String getTicketNumber() { return ticketNumber; }
    public void setTicketNumber(String ticketNumber) { this.ticketNumber = ticketNumber; }
    public String getDoctorId() { return doctorId; }
    public void setDoctorId(String doctorId) { this.doctorId = doctorId; }
    public String getDoctorName() { return doctorName; }
    public void setDoctorName(String doctorName) { this.doctorName = doctorName; }
    public String getPatientId() { return patientId; }
    public void setPatientId(String patientId) { this.patientId = patientId; }
    public String getPatientName() { return patientName; }
    public void setPatientName(String patientName) { this.patientName = patientName; }
    public Integer getPatientNumber() { return patientNumber; }
    public void setPatientNumber(Integer patientNumber) { this.patientNumber = patientNumber; }
    public boolean isEmergency() { return emergency; }
    public void setEmergency(boolean emergency) { this.emergency = emergency; }
    public String getReason() { return reason; }
    public void setReason(String reason) { this.reason = reason; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public LocalDateTime getJoinedAt() { return joinedAt; }
    public void setJoinedAt(LocalDateTime joinedAt) { this.joinedAt = joinedAt; }
    public LocalDateTime getCalledAt() { return calledAt; }
    public void setCalledAt(LocalDateTime calledAt) { this.calledAt = calledAt; }
    public LocalDateTime getStartedAt() { return startedAt; }
    public void setStartedAt(LocalDateTime startedAt) { this.startedAt = startedAt; }
    public LocalDateTime getFinishedAt() { return finishedAt; }
    public void setFinishedAt(LocalDateTime finishedAt) { this.finishedAt = finishedAt; }
    public String getAddedBy() { return addedBy; }
    public void setAddedBy(String addedBy) { this.addedBy = addedBy; }
    public Double getTemperature() { return temperature; }
    public void setTemperature(Double temperature) { this.temperature = temperature; }
    public Integer getSystolic() { return systolic; }
    public void setSystolic(Integer systolic) { this.systolic = systolic; }
    public Integer getDiastolic() { return diastolic; }
    public void setDiastolic(Integer diastolic) { this.diastolic = diastolic; }
    public Integer getPulse() { return pulse; }
    public void setPulse(Integer pulse) { this.pulse = pulse; }
    public Integer getOxygen() { return oxygen; }
    public void setOxygen(Integer oxygen) { this.oxygen = oxygen; }
    public Double getWeight() { return weight; }
    public void setWeight(Double weight) { this.weight = weight; }
    public String getVitalsBy() { return vitalsBy; }
    public void setVitalsBy(String vitalsBy) { this.vitalsBy = vitalsBy; }
    public LocalDateTime getVitalsAt() { return vitalsAt; }
    public void setVitalsAt(LocalDateTime vitalsAt) { this.vitalsAt = vitalsAt; }
}