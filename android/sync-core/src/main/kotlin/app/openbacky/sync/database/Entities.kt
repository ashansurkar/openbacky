package app.openbacky.sync.database

import androidx.room.Entity
import androidx.room.ColumnInfo
import androidx.room.Index
import androidx.room.PrimaryKey
import app.openbacky.sync.state.BackupConstraint
import app.openbacky.sync.state.DefaultSyncSettings
import app.openbacky.sync.state.MediaKind
import app.openbacky.sync.state.MediaObservedState
import app.openbacky.sync.state.MediaRecord
import app.openbacky.sync.state.NativeErrorCode
import app.openbacky.sync.state.SourceSignature
import app.openbacky.sync.state.SyncDestination
import app.openbacky.sync.state.SyncProfile
import app.openbacky.sync.state.SyncRun
import app.openbacky.sync.state.SyncSettings
import app.openbacky.sync.state.UploadJob
import app.openbacky.sync.state.UploadJobState

@Entity(tableName = "sync_profiles")
data class SyncProfileEntity(
    @PrimaryKey val id: String,
    val origin: String,
    val deviceSessionId: String,
    val enabled: Boolean,
    val createdAt: Long,
    val updatedAt: Long,
) {
    fun toModel(): SyncProfile = SyncProfile(id, origin, deviceSessionId, enabled, createdAt, updatedAt)

    companion object {
        fun from(model: SyncProfile): SyncProfileEntity = SyncProfileEntity(
            id = model.id,
            origin = model.origin,
            deviceSessionId = model.deviceSessionId,
            enabled = model.enabled,
            createdAt = model.createdAt,
            updatedAt = model.updatedAt,
        )
    }
}

@Entity(tableName = "sync_settings")
data class SyncSettingsEntity(
    @PrimaryKey val id: String,
    val enabled: Boolean,
    val paused: Boolean,
    val mediaTypes: String,
    val destinationConnectorId: String?,
    val destinationParentId: String?,
    val constraints: String,
    val baselineAt: Long?,
    val includeExisting: Boolean,
    val updatedAt: Long,
    val sourceFolders: String? = null,
    @ColumnInfo(defaultValue = "0") val preserveFolders: Boolean = false,
    @ColumnInfo(defaultValue = "0") val createAlbums: Boolean = false,
    @ColumnInfo(defaultValue = "0") val destinationConfigured: Boolean = false,
) {
    fun toModel(): SyncSettings = SyncSettings(
        enabled = enabled,
        paused = paused,
        mediaTypes = decodeList(mediaTypes) { MediaKind.fromWire(it) }.ifEmpty { DefaultSyncSettings.VALUE.mediaTypes },
        destination = if (!destinationConfigured && destinationConnectorId == null && destinationParentId == null) null
        else SyncDestination(destinationConnectorId, destinationParentId),
        constraints = decodeList(constraints) { BackupConstraint.fromWire(it) },
        baselineAt = baselineAt,
        includeExisting = includeExisting,
        sourceFolders = sourceFolders?.let { raw -> org.json.JSONArray(raw).let { array -> (0 until array.length()).map { array.getString(it) } } },
        preserveFolders = preserveFolders,
        createAlbums = createAlbums,
    )

    companion object {
        fun from(id: String, model: SyncSettings, updatedAt: Long): SyncSettingsEntity = SyncSettingsEntity(
            id = id,
            enabled = model.enabled,
            paused = model.paused,
            mediaTypes = model.mediaTypes.joinToString(",") { it.wire },
            destinationConnectorId = model.destination?.connectorId,
            destinationParentId = model.destination?.parentId,
            constraints = model.constraints.joinToString(",") { it.wire },
            baselineAt = model.baselineAt,
            includeExisting = model.includeExisting,
            updatedAt = updatedAt,
            sourceFolders = model.sourceFolders?.let { org.json.JSONArray(it).toString() },
            preserveFolders = model.preserveFolders,
            createAlbums = model.createAlbums,
            destinationConfigured = model.destination != null,
        )
    }
}

@Entity(tableName = "media_records", primaryKeys = ["volume", "mediaId"])
data class MediaRecordEntity(
    val volume: String,
    val mediaId: String,
    val uri: String,
    val generation: Long?,
    val dateModified: Long,
    val size: Long,
    val mime: String?,
    val bucket: String?,
    val observedState: String,
    val updatedAt: Long,
    val displayName: String? = null,
) {
    fun toModel(): MediaRecord = MediaRecord(
        volume = volume,
        mediaId = mediaId,
        uri = uri,
        generation = generation,
        dateModified = dateModified,
        size = size,
        mime = mime,
        bucket = bucket,
        observedState = MediaObservedState.valueOf(observedState),
        updatedAt = updatedAt,
        displayName = displayName,
    )

    companion object {
        fun from(model: MediaRecord): MediaRecordEntity = MediaRecordEntity(
            volume = model.volume,
            mediaId = model.mediaId,
            uri = model.uri,
            generation = model.generation,
            dateModified = model.dateModified,
            size = model.size,
            mime = model.mime,
            bucket = model.bucket,
            observedState = model.observedState.name,
            updatedAt = model.updatedAt,
            displayName = model.displayName,
        )
    }
}

@Entity(
    tableName = "upload_jobs",
    indices = [
        Index("mediaKey"),
        Index("state"),
        Index("claimedBy"),
        Index("localSourceSignature"),
        Index(value = ["mediaKey", "sourceSignature"]),
    ],
)
data class UploadJobEntity(
    @PrimaryKey val id: String,
    val mediaKey: String,
    val sourceSignature: String,
    val state: String,
    val confirmedOffset: Long,
    val size: Long,
    val mime: String?,
    val attempts: Int,
    val nextAttemptAt: Long?,
    val destinationConnectorId: String?,
    val destinationParentId: String?,
    val entryId: String?,
    val errorCode: String?,
    val claimedBy: String?,
    val claimedAt: Long?,
    val createdAt: Long,
    val updatedAt: Long,
    val completedAt: Long?,
    val organization: String? = null,
    @ColumnInfo(defaultValue = "0") val destinationConfigured: Boolean = false,
    val destinationAlbumId: String? = null,
    val destinationAlbumShareId: String? = null,
    val localSourceSignature: String? = if (mediaKey.startsWith("picked:")) runCatching {
        org.json.JSONObject(organization ?: "{}").optString("localSource").takeIf { it.isNotBlank() }
    }.getOrNull() else sourceSignature,
) {
    fun toModel(): UploadJob = UploadJob(
        id = id,
        mediaKey = mediaKey,
        source = SourceSignature.decode(sourceSignature),
        state = UploadJobState.valueOf(state),
        confirmedOffset = confirmedOffset,
        size = size,
        mime = mime,
        attempts = attempts,
        nextAttemptAt = nextAttemptAt,
        destination = if (!destinationConfigured && destinationConnectorId == null && destinationParentId == null) null
        else SyncDestination(destinationConnectorId, destinationParentId, destinationAlbumId, destinationAlbumShareId),
        entryId = entryId,
        errorCode = errorCode?.let { NativeErrorCode.valueOf(it) },
        claimedBy = claimedBy,
        claimedAt = claimedAt,
        createdAt = createdAt,
        updatedAt = updatedAt,
        completedAt = completedAt,
        organization = organization,
    )
}

@Entity(tableName = "sync_runs")
data class SyncRunEntity(
    @PrimaryKey val id: String,
    val reason: String,
    val startedAt: Long,
    val finishedAt: Long?,
    val discovered: Int,
    val queued: Int,
    val completed: Int,
    val failed: Int,
    val blocked: Int,
    val sanitizedOutcome: String?,
) {
    fun toModel(): SyncRun = SyncRun(
        id, reason, startedAt, finishedAt, discovered, queued, completed, failed, blocked, sanitizedOutcome,
    )
}

private fun <T> decodeList(raw: String, parse: (String) -> T): List<T> =
    raw.split(',').map { it.trim() }.filter { it.isNotEmpty() }.map(parse)

/** Display hints only. A cached badge never authorizes device cleanup. */
@Entity(tableName = "device_status_cache", primaryKeys = ["accountId", "origin", "deviceSessionId", "mediaKey"])
data class DeviceStatusCacheEntity(
    val accountId: String,
    val origin: String,
    val deviceSessionId: String,
    val mediaKey: String,
    val revision: String,
    val receiptStamp: String,
    val state: String,
    val entryId: String?,
    val checkedAt: Long,
)

/** Durable matching results; display/reuse only, never authority to delete device media. */
@Entity(tableName = "backup_match_results", primaryKeys = ["accountId", "origin", "deviceSessionId", "mediaKey"])
data class BackupMatchResultEntity(
    val accountId: String,
    val origin: String,
    val deviceSessionId: String,
    val mediaKey: String,
    val revision: String,
    val entryId: String?,
    val entryRevision: String?,
    val candidateRevision: String,
    val checkedAt: Long,
)

/** Content identity for an unchanged local source; never deletion authority. */
@Entity(tableName = "device_fingerprints", primaryKeys = ["accountId", "origin", "deviceSessionId", "mediaKey"])
data class DeviceFingerprintEntity(val accountId:String,val origin:String,val deviceSessionId:String,val mediaKey:String,val revision:String,val fingerprint:String,val firstDigest:String)

/** A versioned remote metadata snapshot, containing no names, object keys or credentials. */
@Entity(tableName = "matching_catalogs", primaryKeys = ["accountId", "origin", "deviceSessionId"])
data class MatchingCatalogEntity(val accountId:String,val origin:String,val deviceSessionId:String,val revision:String,val entries:String)

@Entity(tableName = "upload_progress_clock")
data class UploadProgressClockEntity(@PrimaryKey val id:Int,val revision:Long)
@Entity(tableName = "upload_progress_changes", indices=[Index("revision")])
data class UploadProgressChangeEntity(@PrimaryKey val id:String,val revision:Long)
