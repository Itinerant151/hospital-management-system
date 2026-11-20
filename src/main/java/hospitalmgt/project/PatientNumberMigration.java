package hospitalmgt.project;

import org.springframework.boot.CommandLineRunner;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Component;

/** Runs when the backend starts and numbers the patients who do not have a number yet, oldest first. */
@Component
public class PatientNumberMigration implements CommandLineRunner {

    private final PatientRepository patientRepository;

    public PatientNumberMigration(PatientRepository patientRepository) {
        this.patientRepository = patientRepository;
    }

    @Override
    public void run(String... args) {
        int given = 0;
        for (Patient patient : patientRepository.findAll(Sort.by("id"))) {
            if (patient.getPatientNumber() == null || patient.getPatientNumber() <= 0) {
                patientRepository.save(patient); // PatientNumberListener gives it the next number
                given++;
            }
        }
        if (given > 0) {
            System.out.println(given + " existing patients were given a patient number.");
        }
    }
}