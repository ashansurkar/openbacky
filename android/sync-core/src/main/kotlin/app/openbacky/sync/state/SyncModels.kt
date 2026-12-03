package app.openbacky.sync.state

enum class UploadJobState {
    DISCOVERED,
    QUEUED,
    WAITING_CONSTRAINTS,
    BLOCKED_PERMISSION,
    BLOCKED_AUTH,
    NEEDS_DESTINATION,
    CREATING_SESSION,
    UPLOADING_PARTS,
    COMPLETING,
    COMPLETE,
    FAILED_RETRYABLE,
    FAILED_PERMANENT,
    CANCELLED,
}

enum class MediaObservedState {
    ACCESSIBLE,
    PENDING,
    TRASHED,
    UNAVAILABLE,
    PERMISSION_LOST,
    ZERO_BYTE,
    CLOUD_PLACEHOLDER,
}

enum class NativeErrorCode {
    DEVICE_AUTH_REQUIRED,
    DEVICE_AUTH_INVALID,
    DEVICE_AUTH_REVOKED,
    DEVICE_AUTH_EXPIRED,
    DEVICE_SCOPE_DENIED,
    DEVICE_ENROLLMENT_INVALID,
    DEVICE_ENROLLMENT_USED,
    DEVICE_ENROLLMENT_EXPIRED,
    DEVICE_ENROLLMENT_MISMATCH,
    DEVICE_SESSION_LIMIT,
    DEVICE_ORIGIN_DENIED,
    DEVICE_CLEARTEXT_DENIED,
    DEVICE_ACCOUNT_DISABLED,
    PUSH_UNAVAILABLE,
    PUSH_TOKEN_INVALID,
    PUSH_PERMISSION_DENIED,
    UPLOAD_SESSION_EXPIRED,
    UPLOAD_OFFSET_CHANGED,
    UPLOAD_SOURCE_CHANGED,
    UPLOAD_CHECKSUM_MISMATCH,
    UPLOAD_QUOTA_EXCEEDED,
    UPLOAD_LIMIT_EXCEEDED,
    UPLOAD_INCOMPLETE,
    UPLOAD_PROVIDER_UNCONFIRMED,
    DESTINATION_UNAVAILABLE,
    GRANT_REVOKED,
    PERMISSION_REQUIRED,
    MEDIA_UNAVAILABLE,
    SYNC_PAUSED,
    SYNC_BLOCKED_AUTH,
    SYNC_BLOCKED_PERMISSION,
    SYNC_NEEDS_DESTINATION,
    SYNC_STOPPED,
}

enum class MediaKind(val wire: String) {
    IMAGE("image"),
    VIDEO("video"),
    DOCUMENT("document");
    companion object {
        fun fromWire(value: String): MediaKind = entries.first { it.wire == value }
    }
}

enum class BackupConstraint(val wire: String) {
    UNMETERED("unmetered"),
    CHARGING("charging"),
    BATTERY_NOT_LOW("battery_not_low"),
    STORAGE_NOT_LOW("storage_not_low");
    companion object {
        fun fromWire(value: String): BackupConstraint = entries.first { it.wire == value }
    }
}

/** Album targets are picked-upload only; the server chooses the album's own destination folder. */
data class SyncDestination(
    val connectorId: String?,
    val parentId: String?,
    val albumId: String? = null,
    val albumShareId: String? = null,
) {
    val album: Boolean get() = albumId != null || albumShareId != null
}

data class SyncSettings(
    val enabled: Boolean,
    val paused: Boolean,
    val mediaTypes: List<MediaKind>,
    val destination: SyncDestination?,
    val constraints: List<BackupConstraint>,
    val baselineAt: Long?,
    val includeExisting: Boolean,
    val sourceFolders: List<String>? = null,
    val preserveFolders: Boolean = false,
    val createAlbums: Boolean = false,
)

data class SyncProfile(
    val id: String,
    val origin: String,
    val deviceSessionId: String,
    val enabled: Boolean,
    val createdAt: Long,
    val updatedAt: Long,
)

data class SourceSignature(
    val volume: String,
    val mediaId: String,
    val generation: Long?,
    val size: Long,
    val dateModified: Long,
    val mime: String?,
) {
    fun mediaKey(): String = mediaKey(volume, mediaId)
    fun encode(): String = listOf(
        volume,
        mediaId,
        generation?.toString().orEmpty(),
        size.toString(),
        dateModified.toString(),
        mime.orEmpty(),
    ).joinToString("\u001f")

    companion object {
        fun decode(raw: String): SourceSignature {
            val parts: List<String> = raw.split('\u001f')
            require(parts.size == 6) { "Invalid source signature" }
            return SourceSignature(
                volume = parts[0],
                mediaId = parts[1],
                generation = parts[2].ifEmpty { null }?.toLong(),
                size = parts[3].toLong(),
                dateModified = parts[4].toLong(),
                mime = parts[5].ifEmpty { null },
            )
        }
    }
}

data class MediaRecord(
    val volume: String,
    val mediaId: String,
    val uri: String,
    val generation: Long?,
    val dateModified: Long,
    val size: Long,
    val mime: String?,
    val bucket: String?,
    val observedState: MediaObservedState,
    val updatedAt: Long,
    val displayName: String? = null,
) {
    fun mediaKey(): String = mediaKey(volume, mediaId)
}

data class UploadJob(
    val id: String,
    val mediaKey: String,
    val source: SourceSignature,
    val state: UploadJobState,
    val confirmedOffset: Long,
    val size: Long,
    val mime: String?,
    val attempts: Int,
    val nextAttemptAt: Long?,
    val destination: SyncDestination?,
    val entryId: String?,
    val errorCode: NativeErrorCode?,
    val claimedBy: String?,
    val claimedAt: Long?,
    val createdAt: Long,
    val updatedAt: Long,
    val completedAt: Long?,
    val organization: String? = null,
)

data class UploadSourceFolder(val id: String, val name: String)

data class UploadJobSummary(
    val id: String,
    val state: UploadJobState,
    val mediaKey: String,
    val mime: String?,
    val size: Long,
    val confirmedOffset: Long,
    val attempts: Int,
    val nextAttemptAt: Long?,
    val errorCode: NativeErrorCode?,
    val destination: SyncDestination?,
    val entryId: String?,
    val name: String? = null,
    val sourceFolder: UploadSourceFolder? = null,
    val updatedAt: Long = 0,
)

data class JobPage(
    val jobs: List<UploadJobSummary>,
    val nextCursor: String?,
)

data class JobQuery(
    val states: List<UploadJobState>? = null,
    val cursor: String? = null,
    val limit: Int = 50,
    val updatedAfter: Long? = null,
)

data class SyncCounts(
    val queued: Int,
    val active: Int,
    val complete: Int,
    val waiting: Int,
    val blocked: Int,
    val failed: Int,
    val queuedBytes: Long? = null,
)

data class SyncRun(
    val id: String,
    val reason: String,
    val startedAt: Long,
    val finishedAt: Long?,
    val discovered: Int,
    val queued: Int,
    val completed: Int,
    val failed: Int,
    val blocked: Int,
    val sanitizedOutcome: String?,
)

data class NewUploadJob(
    val id: String,
    val source: SourceSignature,
    val destination: SyncDestination?,
    val initialState: UploadJobState = UploadJobState.DISCOVERED,
    val organization: String? = null,
)

data class NewSyncRun(
    val id: String,
    val reason: String,
    val startedAt: Long,
    val finishedAt: Long?,
    val discovered: Int = 0,
    val queued: Int = 0,
    val completed: Int = 0,
    val failed: Int = 0,
    val blocked: Int = 0,
    val diagnostics: Map<String, Any?> = emptyMap(),
)

data class LocalSyncSnapshot(
    val enrolled: Boolean,
    val origin: String?,
    val deviceSessionId: String?,
    val settings: SyncSettings,
    val counts: SyncCounts,
    val lastRunAt: Long?,
    val lastErrorCode: NativeErrorCode?,
    val stopped: Boolean = false,
)

object DefaultSyncSettings {
    val VALUE: SyncSettings = SyncSettings(
        enabled = false,
        paused = false,
        mediaTypes = listOf(MediaKind.IMAGE, MediaKind.VIDEO),
        destination = null,
        constraints = listOf(BackupConstraint.UNMETERED),
        baselineAt = null,
        includeExisting = false,
    )
}

fun mediaKey(volume: String, mediaId: String): String = "$volume:$mediaId"

/** Files the user chose in the in-app picker. Never part of MediaStore reconciliation. */
const val PICKED_VOLUME: String = "picked"

fun isPickedMediaKey(mediaKey: String): Boolean = mediaKey.startsWith("$PICKED_VOLUME:")

/** PICKED workers run on any network, so they must never claim constrained backup jobs. */
enum class ClaimScope { ALL, PICKED }

/** Local-library imports retain the original MediaStore revision in durable organization metadata. */
fun UploadJob.localSource(): SourceSignature? = if (!isPickedMediaKey(mediaKey)) source else
    runCatching { org.json.JSONObject(organization ?: "").optString("localSource").takeIf { it.isNotBlank() }?.let(SourceSignature::decode) }.getOrNull()

fun UploadJob.toSummary(): UploadJobSummary = UploadJobSummary(
    id = id,
    state = state,
    mediaKey = mediaKey,
    mime = mime,
    size = size,
    confirmedOffset = confirmedOffset,
    attempts = attempts,
    nextAttemptAt = nextAttemptAt,
    errorCode = errorCode,
    destination = destination,
    entryId = entryId,
    updatedAt = updatedAt,
    sourceFolder = runCatching {
        val saved = org.json.JSONObject(organization ?: "")
        val id = saved.optString("sourceKey").takeIf { it.isNotBlank() } ?: return@runCatching null
        val path = saved.optString("path").takeIf { it.isNotBlank() } ?: return@runCatching null
        UploadSourceFolder(id, path)
    }.getOrNull(),
)
