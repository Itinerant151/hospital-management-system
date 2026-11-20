package hospitalmgt.project;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDateTime;
import java.util.*;

/**
 * Family accounts. Staff (admin, reception) manage families and the family HMO plan under
 * /api/frontdesk/families. A patient sees their own family under /account/family.
 */
@RestController
public class FamilyController {

    private static final List<String> RELATIONSHIPS = List.of("Spouse", "Child", "Parent", "Sibling", "Other");
    private static final int MAX_MEMBERS = 12;

    private final FamilyRepository families;
    private final PatientRepository patients;
    private final BillRepository bills;
    private final BillingSyncService billingSync;

    public FamilyController(FamilyRepository families, PatientRepository patients,
                            BillRepository bills, BillingSyncService billingSync) {
        this.families = families;
        this.patients = patients;
        this.bills = bills;
        this.billingSync = billingSync;
    }

    // ---------- staff: list and open ----------

    @GetMapping("/api/frontdesk/families")
    public List<Map<String, Object>> list() {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Family f : families.findAll()) {
            List<String> ids = new ArrayList<>();
            for (Family.Member m : f.getMembers()) ids.add(m.getPatientId());

            Map<String, Object> row = new LinkedHashMap<>();
            row.put("id", f.getId());
            row.put("name", f.getName());
            row.put("headName", patientName(f.getHeadPatientId()));
            row.put("memberCount", f.getMembers().size());
            row.put("memberIds", ids);
            row.put("hasPlan", hasPlan(f));
            row.put("hmoProvider", f.getHmoProvider());
            row.put("hmoCoveragePercent", f.getHmoCoveragePercent());
            out.add(row);
        }
        out.sort(Comparator.comparing(r -> String.valueOf(r.get("name")).toLowerCase()));
        return out;
    }

    @GetMapping("/api/frontdesk/families/{id}")
    public Map<String, Object> detail(@PathVariable String id) {
        return detailOf(find(id), true);
    }

    // ---------- staff: create, change, dissolve ----------

    @PostMapping("/api/frontdesk/families")
    public Map<String, Object> create(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        String name = text(body.get("name"));
        if (name.isEmpty()) throw new ApiException(400, "Give the family a name.");
        if (name.length() > 80) throw new ApiException(400, "The family name can be at most 80 characters.");

        String headId = text(body.get("headPatientId"));
        Patient head = patients.findById(headId).orElseThrow(() -> new ApiException(404, "Choose the head of the family."));
        requireNotInFamily(head);

        Family family = new Family();
        family.setName(name);
        family.setHeadPatientId(head.getId());
        family.getMembers().add(new Family.Member(head.getId(), "Head"));
        family.setCreatedAt(LocalDateTime.now());
        family.setCreatedBy((String) request.getAttribute("username"));
        families.save(family);

        request.setAttribute("auditDetail", "Family \"" + name + "\" created with " + head.getName() + " as head");
        return detailOf(family, true);
    }

    // Rename, change the head, or set/clear the family HMO plan
    @PutMapping("/api/frontdesk/families/{id}")
    public Map<String, Object> update(@PathVariable String id, @RequestBody Map<String, Object> body,
                                      HttpServletRequest request) {
        Family family = find(id);
        List<String> changes = new ArrayList<>();

        String name = text(body.get("name"));
        if (!name.isEmpty() && !name.equals(family.getName())) {
            if (name.length() > 80) throw new ApiException(400, "The family name can be at most 80 characters.");
            family.setName(name);
            changes.add("renamed");
        }

        String newHead = text(body.get("headPatientId"));
        if (!newHead.isEmpty() && !newHead.equals(family.getHeadPatientId())) {
            Family.Member target = member(family, newHead);
            if (target == null) throw new ApiException(400, "The head must be a member of the family.");
            Family.Member old = member(family, family.getHeadPatientId());
            if (old != null) old.setRelationship("Other");
            target.setRelationship("Head");
            family.setHeadPatientId(newHead);
            changes.add("new head " + patientName(newHead));
        }

        if (body.containsKey("hmoCoveragePercent")) {
            double percent = toDouble(body.get("hmoCoveragePercent"));
            if (Double.isNaN(percent)) percent = 0;
            percent = Bill.round(percent);
            String provider = text(body.get("hmoProvider"));
            String policy = text(body.get("hmoPolicyNumber"));
            if (percent < 0 || percent > 100) {
                throw new ApiException(400, "The HMO coverage must be between 0% and 100%.");
            }
            if (percent > 0 && (provider.isEmpty() || policy.isEmpty())) {
                throw new ApiException(400, "Enter the HMO provider and the policy number.");
            }
            if (provider.length() > 120 || policy.length() > 60) {
                throw new ApiException(400, "The provider or policy number is too long.");
            }
            if (percent > 0) {
                family.setHmoProvider(provider);
                family.setHmoPolicyNumber(policy);
                family.setHmoCoveragePercent(percent);
                changes.add("HMO plan set");
            } else {
                family.setHmoProvider(null);
                family.setHmoPolicyNumber(null);
                family.setHmoCoveragePercent(0);
                changes.add("HMO plan removed");
            }
        }

        families.save(family);
        request.setAttribute("auditDetail", "Family \"" + family.getName() + "\" updated: "
                + (changes.isEmpty() ? "no changes" : String.join(", ", changes)));
        return detailOf(family, true);
    }

    @PostMapping("/api/frontdesk/families/{id}/members")
    public Map<String, Object> addMember(@PathVariable String id, @RequestBody Map<String, Object> body,
                                         HttpServletRequest request) {
        Family family = find(id);
        if (family.getMembers().size() >= MAX_MEMBERS) {
            throw new ApiException(400, "A family can have at most " + MAX_MEMBERS + " members.");
        }
        String relationship = text(body.get("relationship"));
        if (!RELATIONSHIPS.contains(relationship)) {
            throw new ApiException(400, "Choose how this person is related to the head.");
        }
        Patient patient = patients.findById(text(body.get("patientId")))
                .orElseThrow(() -> new ApiException(404, "Choose a patient to add."));
        requireNotInFamily(patient);

        family.getMembers().add(new Family.Member(patient.getId(), relationship));
        families.save(family);

        request.setAttribute("auditDetail", patient.getName() + " added to the " + family.getName() + " family as " + relationship);
        return detailOf(family, true);
    }

    @DeleteMapping("/api/frontdesk/families/{id}/members/{patientId}")
    public Map<String, Object> removeMember(@PathVariable String id, @PathVariable String patientId,
                                            HttpServletRequest request) {
        Family family = find(id);
        if (patientId.equals(family.getHeadPatientId())) {
            throw new ApiException(400, "The head cannot be removed. Make someone else the head first, or dissolve the family.");
        }
        boolean removed = family.getMembers().removeIf(m -> patientId.equals(m.getPatientId()));
        if (removed) {
            families.save(family);
            request.setAttribute("auditDetail", patientName(patientId) + " removed from the " + family.getName() + " family");
        }
        return detailOf(family, true);
    }

    @DeleteMapping("/api/frontdesk/families/{id}")
    public Map<String, String> dissolve(@PathVariable String id, HttpServletRequest request) {
        Family family = find(id);
        families.delete(family);
        request.setAttribute("auditDetail", "Family \"" + family.getName() + "\" dissolved");
        return Map.of("message", "Family removed. Existing bills are not changed.");
    }

    // Put the family HMO plan on a member's running bill (same rules as adding an HMO share by hand)
    @PostMapping("/api/frontdesk/families/{id}/members/{patientId}/apply-plan")
    public Map<String, String> applyPlan(@PathVariable String id, @PathVariable String patientId,
                                         HttpServletRequest request) {
        Family family = find(id);
        if (member(family, patientId) == null) {
            throw new ApiException(404, "That patient is not in this family.");
        }
        if (!hasPlan(family)) {
            throw new ApiException(400, "Set the family HMO plan first.");
        }
        if (!patients.existsById(patientId)) {
            throw new ApiException(404, "Patient not found.");
        }

        Bill bill = billingSync.sync(patientId, new ArrayList<>()).bill();
        if (bill == null) {
            throw new ApiException(400, "There is no bill for this patient yet, so there is nothing to cover.");
        }

        String claim = bill.getClaimStatus() == null ? "NONE" : bill.getClaimStatus();
        boolean hasPayments = bill.getAmountPaid() > 0.005
                || (bill.getPayments() != null && !bill.getPayments().isEmpty());
        if ("PAID".equals(bill.getStatus()) || bill.isHmoPaid() || hasPayments
                || !(claim.equals("NONE") || claim.equals("PENDING"))) {
            throw new ApiException(409, "The plan was not applied: this bill already has a payment or a decided claim.");
        }

        double percent = family.getHmoCoveragePercent();
        bill.setHmoProvider(family.getHmoProvider());
        bill.setHmoMemberNumber(family.getHmoPolicyNumber());
        bill.setHmoCoveragePercent(percent);
        bill.setHmoCoveredAmount(Bill.round(bill.getTotal() * percent / 100.0));
        bill.setClaimStatus("PENDING");
        bill.setHmoApprovedAmount(0);
        bill.setHmoApprovedPercent(0);
        bill.setClaimNote(null);
        bill.setClaimUpdatedAt(LocalDateTime.now());
        bill.recalculateStatus();
        bills.save(bill);

        request.setAttribute("auditDetail", "Family HMO plan (" + family.getHmoProvider() + ", "
                + pct(percent) + "%) applied to the bill of " + patientName(patientId));
        return Map.of("message", "Family plan applied. The HMO now covers " + pct(percent)
                + "% of this bill, as a pending claim.");
    }

    // ---------- patient: my family ----------

    @GetMapping("/account/family")
    public Map<String, Object> mine(HttpServletRequest request) {
        if (!"PATIENT".equals(request.getAttribute("role"))) {
            throw new ApiException(403, "Only patients have a family page.");
        }
        String patientId = (String) request.getAttribute("patientId");
        Map<String, Object> out = new LinkedHashMap<>();
        Family family = patientId == null ? null : families.findByMembersPatientId(patientId);
        if (family == null) {
            out.put("hasFamily", false);
            return out;
        }

        boolean head = patientId.equals(family.getHeadPatientId());
        Family.Member me = member(family, patientId);

        out.put("hasFamily", true);
        out.put("familyName", family.getName());
        out.put("isHead", head);
        out.put("headName", patientName(family.getHeadPatientId()));
        out.put("myRelationship", me == null ? null : me.getRelationship());
        out.put("hasPlan", hasPlan(family));
        out.put("hmoProvider", family.getHmoProvider());
        out.put("hmoPolicyNumber", family.getHmoPolicyNumber());
        out.put("hmoCoveragePercent", family.getHmoCoveragePercent());

        // Only the head sees the family's money. Other members only see who is in the family.
        Map<String, Object> full = detailOf(family, head);
        out.put("members", full.get("members"));
        return out;
    }

    // ---------- helpers ----------

    private Map<String, Object> detailOf(Family family, boolean withMoney) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", family.getId());
        out.put("name", family.getName());
        out.put("headPatientId", family.getHeadPatientId());
        out.put("hasPlan", hasPlan(family));
        out.put("hmoProvider", family.getHmoProvider());
        out.put("hmoPolicyNumber", family.getHmoPolicyNumber());
        out.put("hmoCoveragePercent", family.getHmoCoveragePercent());

        List<Map<String, Object>> members = new ArrayList<>();
        for (Family.Member m : family.getMembers()) {
            Patient p = patients.findById(m.getPatientId()).orElse(null);
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("patientId", m.getPatientId());
            row.put("name", p == null ? "Unknown patient" : p.getName());
            row.put("patientNumber", p == null ? null : p.getPatientNumber());
            row.put("relationship", m.getRelationship());
            row.put("head", m.getPatientId().equals(family.getHeadPatientId()));
            if (withMoney) {
                double total = 0;
                double hmo = 0;
                double balance = 0;
                int count = 0;
                for (Bill b : bills.findByPatientId(m.getPatientId())) {
                    total += b.getTotal();
                    hmo += b.getHmoAmount();
                    balance += b.getBalance();
                    count++;
                }
                row.put("billCount", count);
                row.put("billTotal", Bill.round(total));
                row.put("hmoCovers", Bill.round(hmo));
                row.put("balance", Bill.round(balance));
            }
            members.add(row);
        }
        out.put("members", members);
        return out;
    }

    private boolean hasPlan(Family f) {
        return f.getHmoCoveragePercent() > 0
                && f.getHmoProvider() != null && !f.getHmoProvider().isBlank()
                && f.getHmoPolicyNumber() != null && !f.getHmoPolicyNumber().isBlank();
    }

    private Family find(String id) {
        return families.findById(id).orElseThrow(() -> new ApiException(404, "Family not found."));
    }

    private Family.Member member(Family family, String patientId) {
        for (Family.Member m : family.getMembers()) {
            if (m.getPatientId().equals(patientId)) return m;
        }
        return null;
    }

    private void requireNotInFamily(Patient patient) {
        Family existing = families.findByMembersPatientId(patient.getId());
        if (existing != null) {
            throw new ApiException(409, patient.getName() + " is already in the " + existing.getName() + " family.");
        }
    }

    private String patientName(String patientId) {
        if (patientId == null) return "";
        return patients.findById(patientId).map(Patient::getName).orElse("Unknown patient");
    }

    private String text(Object value) {
        return value == null ? "" : value.toString().trim();
    }

    private double toDouble(Object value) {
        if (value == null) return Double.NaN;
        if (value instanceof Number) return ((Number) value).doubleValue();
        try {
            return Double.parseDouble(value.toString().trim());
        } catch (NumberFormatException e) {
            return Double.NaN;
        }
    }

    private String pct(double value) {
        return value == Math.rint(value) ? String.valueOf((long) value) : String.valueOf(value);
    }
}