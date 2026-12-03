package app.openbacky.sync.upload

import android.content.ContentResolver
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import app.openbacky.sync.state.MediaObservedState
import app.openbacky.sync.state.MediaRecord
import app.openbacky.sync.state.NewUploadJob
import app.openbacky.sync.state.PICKED_VOLUME
import app.openbacky.sync.state.SourceSignature
import app.openbacky.sync.state.SyncClock
import app.openbacky.sync.state.SyncDestination
import app.openbacky.sync.state.SyncRepository
import app.openbacky.sync.state.UploadJobState
import app.openbacky.sync.state.isPickedMediaKey
import java.util.UUID

data class PickedEnqueueResult(val accepted: Int, val skipped: Int)

/**
 * Turns files chosen in the system picker into durable upload jobs. A source is only
 * queued once its read grant is persisted, so the transfer survives the WebView and process.
 */
class PickedUploads(
    private val repository: SyncRepository,
    private val resolver: ContentResolver,
    private val clock: SyncClock,
    private val newId: () -> String = { UUID.randomUUID().toString() },
    private val releaseSource: (Uri) -> Unit = { uri -> releaseGrant(resolver, uri) },
    private val persistGrant: (Uri) -> Boolean = { uri -> persistReadGrant(resolver, uri) },
) {
    suspend fun enqueue(uris: List<Uri>, destination: SyncDestination, deviceSessionId: String? = null, alsoSaveToMyStorage: Boolean = false): PickedEnqueueResult {
        require(!alsoSaveToMyStorage || destination.album) { "A personal copy requires an album destination." }
        val chosen: List<Uri> = uris.distinct()
        val organization = org.json.JSONObject().put("notificationBatchId", UUID.randomUUID().toString())
        if (alsoSaveToMyStorage) organization.put("alsoSaveToMyStorage", true)
        val metadata = organization.toString()
        var accepted = 0
        var skipped: Int = (chosen.size - MAX_PER_PICK).coerceAtLeast(0)
        for (uri in chosen.take(MAX_PER_PICK)) {
            if (queue(uri, destination, metadata, userInitiated = accepted == 0, deviceSessionId = deviceSessionId)) accepted += 1 else skipped += 1
        }
        return PickedEnqueueResult(accepted, skipped)
    }

    /** Drops the persisted read grant once a picked job can no longer need its source. */
    suspend fun releaseForJob(jobId: String) {
        val job = repository.getJob(jobId) ?: return
        if (!isPickedMediaKey(job.mediaKey)) return
        val record = repository.getMediaRecord(PICKED_VOLUME, job.source.mediaId) ?: return
        releaseSource(Uri.parse(record.uri))
    }

    private suspend fun queue(uri: Uri, destination: SyncDestination, organization: String, userInitiated: Boolean, deviceSessionId: String?): Boolean {
        if (uri.scheme != ContentResolver.SCHEME_CONTENT) return false
        if (!persistGrant(uri)) return false
        val size: Long? = runCatching { ContentPartReader.snapshot(resolver, uri).size }.getOrNull()?.takeIf { it >= 0 }
        if (size == null) {
            releaseSource(uri)
            return false
        }
        val mime: String? = runCatching { resolver.getType(uri) }.getOrNull()?.takeIf { UploadNames.acceptablePickedMime(it) }
        if (destination.album && !UploadNames.acceptableMime(mime)) {
            releaseSource(uri)
            return false
        }
        val now: Long = clock.nowMillis()
        val mediaId: String = newId()
        val record = MediaRecord(
            volume = PICKED_VOLUME,
            mediaId = mediaId,
            uri = uri.toString(),
            generation = null,
            dateModified = now,
            size = size,
            mime = mime,
            bucket = null,
            observedState = MediaObservedState.ACCESSIBLE,
            updatedAt = now,
            displayName = displayName(uri),
        )
        val job = NewUploadJob(
            id = newId(),
            source = SourceSignature(PICKED_VOLUME, mediaId, null, size, now, mime),
            destination = destination,
            initialState = UploadJobState.QUEUED,
            organization = organization,
        )
        if (deviceSessionId == null) {
            repository.upsertMediaRecord(record)
            repository.enqueue(job, userInitiated = userInitiated)
        } else try {
            repository.enqueueDeviceMedia(job, record, deviceSessionId, userInitiated)
        } catch (_: Exception) {
            // Scheduling can throw after insertion. Never discard a source already owned by a job.
            if (repository.getJob(job.id) == null) {
                releaseSource(uri)
                return false
            }
        }
        return true
    }

    private fun displayName(uri: Uri): String? = runCatching {
        resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
            val index: Int = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
            if (cursor.moveToFirst() && index >= 0 && !cursor.isNull(index)) cursor.getString(index) else null
        }
    }.getOrNull()

    companion object {
        /** Stays under the server's 100 unfinished sessions and Android's persisted-grant limit. */
        const val MAX_PER_PICK: Int = 100

        fun persistReadGrant(resolver: ContentResolver, uri: Uri): Boolean = try {
            resolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
            true
        } catch (_: SecurityException) {
            false
        }

        fun releaseGrant(resolver: ContentResolver, uri: Uri) {
            runCatching { resolver.releasePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION) }
        }
    }
}
