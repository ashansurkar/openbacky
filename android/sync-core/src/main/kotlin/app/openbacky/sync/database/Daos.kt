package app.openbacky.sync.database

import androidx.room.Dao
import androidx.room.Delete
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Update

@Dao
interface SyncProfileDao {
    @Query("SELECT * FROM sync_profiles LIMIT 1")
    suspend fun get(): SyncProfileEntity?

    @Query("SELECT * FROM sync_profiles WHERE deviceSessionId = :sessionId AND origin = :origin ORDER BY updatedAt DESC, id LIMIT 1")
    suspend fun getForSession(sessionId: String, origin: String): SyncProfileEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(profile: SyncProfileEntity)

    @Query("DELETE FROM sync_profiles WHERE id != :id")
    suspend fun deleteOthers(id: String)

    @Query("DELETE FROM sync_profiles")
    suspend fun deleteAll()
}

@Dao
interface SyncSettingsDao {
    @Query("SELECT * FROM sync_settings WHERE id = :id")
    suspend fun get(id: String): SyncSettingsEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(settings: SyncSettingsEntity)

    @Query("DELETE FROM sync_settings")
    suspend fun deleteAll()
}

@Dao
interface MediaRecordDao {
    @Query("SELECT * FROM media_records WHERE volume = :volume AND mediaId = :mediaId")
    suspend fun get(volume: String, mediaId: String): MediaRecordEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(record: MediaRecordEntity)

    @Query("SELECT * FROM media_records")
    suspend fun listAll(): List<MediaRecordEntity>

    @Query("DELETE FROM media_records")
    suspend fun deleteAll()
}

@Dao
interface UploadJobDao {
    @Insert(onConflict = OnConflictStrategy.ABORT)
    suspend fun insert(job: UploadJobEntity)

    @Update
    suspend fun update(job: UploadJobEntity)

    @Delete
    suspend fun delete(job: UploadJobEntity)

    @Query("""
        SELECT * FROM upload_jobs WHERE mediaKey = :mediaKey AND state = 'COMPLETE'
          AND entryId IS NOT NULL AND size = :size AND mime IS :mime
        ORDER BY completedAt DESC, createdAt DESC, id DESC LIMIT 1
    """)
    suspend fun previousBackup(mediaKey: String, size: Long, mime: String?): UploadJobEntity?

    @Query("SELECT * FROM upload_jobs WHERE id = :id")
    suspend fun get(id: String): UploadJobEntity?

    @Query(
        """
        SELECT * FROM upload_jobs
        WHERE mediaKey = :mediaKey AND sourceSignature = :sourceSignature
          AND state NOT IN ('COMPLETE', 'CANCELLED')
        LIMIT 1
        """,
    )
    suspend fun findActive(mediaKey: String, sourceSignature: String): UploadJobEntity?

    @Query(
        """
        SELECT * FROM upload_jobs
        WHERE mediaKey = :mediaKey AND sourceSignature = :sourceSignature AND state = 'COMPLETE'
        LIMIT 1
        """,
    )
    suspend fun findComplete(mediaKey: String, sourceSignature: String): UploadJobEntity?

    @Query(
        """
        UPDATE upload_jobs
        SET claimedBy = :workerId, claimedAt = :now, state = :toState, updatedAt = :now
        WHERE id = :id AND state = :fromState AND (claimedBy IS NULL OR claimedBy = :workerId)
        """,
    )
    suspend fun tryClaim(id: String, workerId: String, fromState: String, toState: String, now: Long): Int

    @Query("UPDATE upload_jobs SET updatedAt=:now, state='QUEUED', nextAttemptAt=NULL, errorCode=NULL WHERE id=:id AND state='FAILED_RETRYABLE' AND claimedBy IS NULL AND (nextAttemptAt IS NULL OR nextAttemptAt<=:now)")
    suspend fun requeueDueRetry(id: String, now: Long): Int

    @Query("UPDATE upload_jobs SET claimedBy=NULL, claimedAt=NULL WHERE claimedBy=:workerId")
    suspend fun releaseWorkerClaims(workerId: String): Int

    @Query("UPDATE upload_jobs SET claimedBy = NULL, claimedAt = NULL WHERE claimedBy IS NOT NULL")
    suspend fun releaseAllClaims(): Int

    @Query("UPDATE upload_jobs SET claimedBy = NULL, claimedAt = NULL WHERE id = :id AND claimedBy = :workerId")
    suspend fun releaseClaim(id: String, workerId: String): Int

    @Query(
        """
        SELECT * FROM upload_jobs
        WHERE state IN ('QUEUED', 'CREATING_SESSION', 'UPLOADING_PARTS', 'COMPLETING')
           OR (state = 'FAILED_RETRYABLE' AND (nextAttemptAt IS NULL OR nextAttemptAt <= :now))
        ORDER BY createdAt ASC, id ASC
        """,
    )
    suspend fun listActionable(now: Long): List<UploadJobEntity>

    @Query("""
        SELECT * FROM upload_jobs
        WHERE claimedBy IS NULL
          AND (state IN ('QUEUED','CREATING_SESSION','UPLOADING_PARTS','COMPLETING')
            OR (state='FAILED_RETRYABLE' AND (nextAttemptAt IS NULL OR nextAttemptAt<=:now)))
          AND (:pickedOnly=0 OR substr(mediaKey,1,7) = 'picked:')
          AND (:requireOrganization=0 OR organization IS NOT NULL OR substr(mediaKey,1,7) = 'picked:')
        ORDER BY createdAt ASC,id ASC LIMIT 16
    """)
    suspend fun claimCandidates(now: Long, pickedOnly: Boolean, requireOrganization: Boolean): List<UploadJobEntity>

    @Query(
        """
        SELECT * FROM upload_jobs
        WHERE mediaKey = :mediaKey AND state NOT IN ('COMPLETE', 'CANCELLED')
        ORDER BY createdAt ASC, id ASC
        """,
    )
    suspend fun listActiveByMediaKey(mediaKey: String): List<UploadJobEntity>

    @Query("SELECT * FROM upload_jobs WHERE state NOT IN ('COMPLETE', 'CANCELLED') AND mediaKey NOT LIKE 'picked:%'")
    suspend fun listPendingAutomatic(): List<UploadJobEntity>

    @Query(
        """
        SELECT * FROM upload_jobs
        WHERE state IN (:states)
          AND (:updatedAfter IS NULL OR updatedAt >= :updatedAfter)
          AND (createdAt > :afterCreatedAt OR (createdAt = :afterCreatedAt AND id > :afterId))
        ORDER BY createdAt ASC, id ASC
        LIMIT :limit
        """,
    )
    suspend fun page(states: List<String>, afterCreatedAt: Long, afterId: String, limit: Int, updatedAfter: Long? = null): List<UploadJobEntity>

    @Query("SELECT * FROM upload_jobs WHERE mediaKey = :key UNION SELECT * FROM upload_jobs WHERE localSourceSignature = :signature")
    suspend fun localCandidates(key: String, signature: String): List<UploadJobEntity>

    @Query("SELECT DISTINCT localSourceSignature FROM upload_jobs WHERE entryId = :entryId AND state = 'COMPLETE' AND localSourceSignature IS NOT NULL")
    suspend fun completedSources(entryId: String): List<String>

    @Query("SELECT revision FROM upload_progress_clock WHERE id=1")
    suspend fun progressRevision(): Long?

    @Query("SELECT id FROM upload_progress_changes WHERE revision > :after")
    suspend fun progressChangedIds(after:Long): List<String>


    @Query("SELECT errorCode FROM upload_jobs WHERE errorCode IS NOT NULL AND errorCode != '' ORDER BY updatedAt DESC,id DESC LIMIT 1")
    suspend fun latestError(): String?

    @Query("SELECT * FROM upload_jobs")
    suspend fun listAll(): List<UploadJobEntity>

    @Query(
        """
        SELECT * FROM upload_jobs
        WHERE state NOT IN ('COMPLETE', 'CANCELLED')
        ORDER BY createdAt ASC, id ASC
        """,
    )
    suspend fun listNotificationCandidates(): List<UploadJobEntity>

    @Query("SELECT * FROM upload_jobs WHERE id IN (:ids)")
    suspend fun getBatch(ids: List<String>): List<UploadJobEntity>

    @Query("SELECT COUNT(*) FROM upload_jobs WHERE state IN (:states)")
    suspend fun countIn(states: List<String>): Int

    // TOTAL cannot overflow on provider-reported sizes. Only send totals JS can represent exactly.
    @Query(
        """
        SELECT COUNT(*) AS count,
               CASE WHEN TOTAL(size) BETWEEN 0 AND 9007199254740991 THEN CAST(TOTAL(size) AS INTEGER) END AS bytes
        FROM upload_jobs WHERE state IN (:states)
        """,
    )
    suspend fun summarizeQueue(states: List<String>): QueueSummary

    @Query("SELECT COUNT(*) FROM upload_jobs WHERE state IN (:states) AND mediaKey NOT LIKE 'picked:%'")
    suspend fun countBackupIn(states: List<String>): Int

    @Query("SELECT COALESCE(SUM(confirmedOffset), 0) FROM upload_jobs WHERE state != 'CANCELLED'")
    suspend fun sumConfirmedOffset(): Long

    @Query("SELECT state AS name, COUNT(*) AS total FROM upload_jobs GROUP BY state")
    suspend fun countsByState(): List<NamedCount>

    @Query(
        """
        SELECT COALESCE(errorCode, 'UNKNOWN') AS name, COUNT(*) AS total
        FROM upload_jobs
        WHERE state IN ('FAILED_RETRYABLE', 'FAILED_PERMANENT')
        GROUP BY errorCode
        """,
    )
    suspend fun countsByError(): List<NamedCount>

    @Query(
        """
        UPDATE upload_jobs SET confirmedOffset = :offset, updatedAt = :now
        WHERE id = :id
        """,
    )
    suspend fun persistConfirmedOffset(id: String, offset: Long, now: Long): Int

    @Query("DELETE FROM upload_jobs WHERE state = 'CANCELLED' AND updatedAt < :olderThan")
    suspend fun deleteOldCancelled(olderThan: Long): Int

    @Query("DELETE FROM upload_jobs")
    suspend fun deleteAll()
}

@Dao
interface SyncRunDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(run: SyncRunEntity)

    @Query("SELECT * FROM sync_runs ORDER BY startedAt DESC, id DESC LIMIT :limit")
    suspend fun latest(limit: Int): List<SyncRunEntity>

    @Query(
        """
        DELETE FROM sync_runs WHERE id NOT IN (
          SELECT id FROM sync_runs ORDER BY startedAt DESC, id DESC LIMIT :keep
        )
        """,
    )
    suspend fun pruneKeepingLatest(keep: Int): Int

    @Query("DELETE FROM sync_runs")
    suspend fun deleteAll()
}

data class QueueSummary(val count: Int, val bytes: Long?)

data class NamedCount(
    val name: String,
    val total: Int,
)

@Dao
interface DeviceStatusCacheDao {
    @Query("SELECT * FROM device_status_cache WHERE accountId=:accountId AND origin=:origin AND deviceSessionId=:sessionId AND mediaKey IN (:keys) AND checkedAt>CASE WHEN state='not-backed-up' THEN :missingAfter ELSE :after END AND checkedAt<=:now")
    suspend fun get(accountId: String, origin: String, sessionId: String, keys: List<String>, after: Long, missingAfter: Long, now: Long): List<DeviceStatusCacheEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(items: List<DeviceStatusCacheEntity>)

    @Query("DELETE FROM device_status_cache WHERE checkedAt<=CASE WHEN state='not-backed-up' THEN :missingAfter ELSE :after END OR checkedAt>:now")
    suspend fun prune(after: Long, missingAfter: Long, now: Long)

    @Query("DELETE FROM device_status_cache")
    suspend fun deleteAll()
}

@Dao
interface BackupMatchResultDao {
    @Query("SELECT * FROM backup_match_results WHERE accountId=:accountId AND origin=:origin AND deviceSessionId=:sessionId")
    suspend fun list(accountId: String, origin: String, sessionId: String): List<BackupMatchResultEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(items: List<BackupMatchResultEntity>)

    @Query("DELETE FROM backup_match_results")
    suspend fun deleteAll()
}

@Dao
interface MatchingCacheDao {
    @Query("SELECT * FROM device_fingerprints WHERE accountId=:account AND origin=:origin AND deviceSessionId=:session")
    suspend fun fingerprints(account:String,origin:String,session:String):List<DeviceFingerprintEntity>
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun saveFingerprints(items:List<DeviceFingerprintEntity>)
    @Query("SELECT * FROM matching_catalogs WHERE accountId=:account AND origin=:origin AND deviceSessionId=:session")
    suspend fun catalog(account:String,origin:String,session:String):MatchingCatalogEntity?
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun saveCatalog(value:MatchingCatalogEntity)
    @Query("DELETE FROM device_fingerprints") suspend fun clearFingerprints()
    @Query("DELETE FROM matching_catalogs") suspend fun clearCatalogs()
}
