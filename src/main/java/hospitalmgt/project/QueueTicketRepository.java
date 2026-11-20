package hospitalmgt.project;

import org.springframework.data.mongodb.repository.MongoRepository;

import java.util.List;

public interface QueueTicketRepository extends MongoRepository<QueueTicket, String> {
    List<QueueTicket> findByDay(String day);
    List<QueueTicket> findByDayAndDoctorId(String day, String doctorId);
}