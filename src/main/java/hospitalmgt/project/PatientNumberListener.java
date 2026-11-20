package hospitalmgt.project;

import org.springframework.context.annotation.Lazy;
import org.springframework.data.mongodb.core.mapping.event.AbstractMongoEventListener;
import org.springframework.data.mongodb.core.mapping.event.BeforeConvertEvent;
import org.springframework.stereotype.Component;

/** Gives every patient a number the moment they are saved without one, however they were created. */
@Component
public class PatientNumberListener extends AbstractMongoEventListener<Patient> {

    private final PatientNumberService numbers;

    public PatientNumberListener(@Lazy PatientNumberService numbers) {
        this.numbers = numbers;
    }

    @Override
    public void onBeforeConvert(BeforeConvertEvent<Patient> event) {
        Patient patient = event.getSource();
        if (patient.getPatientNumber() == null || patient.getPatientNumber() <= 0) {
            patient.setPatientNumber(numbers.next());
        }
    }
}