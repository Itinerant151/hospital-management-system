package hospitalmgt.project;

import org.bson.Document;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.data.mongodb.core.FindAndModifyOptions;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.stereotype.Service;

/** Hands out patient numbers: 1001, 1002, 1003 ... Each number is given out once, even when requests overlap. */
@Service
public class PatientNumberService {

    private static final String COLLECTION = "counters";
    private static final String COUNTER_ID = "patientNumber";
    private static final int FIRST_NUMBER = 1001;

    private final MongoTemplate mongo;

    public PatientNumberService(MongoTemplate mongo) {
        this.mongo = mongo;
    }

    public int next() {
        Query query = Query.query(Criteria.where("_id").is(COUNTER_ID));
        try {
            // Makes sure the counter exists, starting just below the first number
            mongo.upsert(query, new Update().setOnInsert("seq", FIRST_NUMBER - 1), COLLECTION);
        } catch (DuplicateKeyException ignored) {
            // Another request created the counter at the same moment, which is fine
        }
        // Adding one is a single step in the database, so two patients can never get the same number
        Document updated = mongo.findAndModify(query, new Update().inc("seq", 1),
                FindAndModifyOptions.options().returnNew(true), Document.class, COLLECTION);
        if (updated == null) {
            throw new IllegalStateException("Could not create the next patient number.");
        }
        return ((Number) updated.get("seq")).intValue();
    }
}