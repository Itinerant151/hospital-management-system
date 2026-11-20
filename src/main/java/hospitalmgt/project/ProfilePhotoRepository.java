package hospitalmgt.project;

import org.springframework.data.mongodb.repository.MongoRepository;

import java.util.List;

public interface ProfilePhotoRepository extends MongoRepository<ProfilePhoto, String> {
    ProfilePhoto findByOwnerTypeAndOwnerId(String ownerType, String ownerId);
    List<ProfilePhoto> findByPendingImageNotNull();
}