package hospitalmgt.project;

import org.springframework.data.mongodb.repository.MongoRepository;

public interface FamilyRepository extends MongoRepository<Family, String> {
    // A patient belongs to at most one family
    Family findByMembersPatientId(String patientId);
}