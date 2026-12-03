package app.openbacky.sync.media

import app.openbacky.sync.state.MediaObservedState
import app.openbacky.sync.state.MediaRecord
import app.openbacky.sync.state.NewSyncRun
import app.openbacky.sync.state.NewUploadJob
import app.openbacky.sync.state.PICKED_VOLUME
import app.openbacky.sync.state.SourceSignature
import app.openbacky.sync.state.SyncClock
import app.openbacky.sync.state.SyncRepository
import app.openbacky.sync.state.SyncRun
import app.openbacky.sync.state.SyncSettings
import app.openbacky.sync.state.UploadJob
import app.openbacky.sync.state.UploadJobState
import app.openbacky.sync.state.mediaKey
import app.openbacky.sync.upload.UploadNames
import java.util.UUID
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

class MediaReconciler(
    private val repository: SyncRepository,
    private val catalog: MediaCatalog,
    private val permissions: MediaPermissionReader,
    private val clock: SyncClock,
    private val newId: () -> String = { UUID.randomUUID().toString() },
) {
    private val scanLock = Mutex()
    suspend fun reconcile(reason: String, includeExisting: Boolean = false, mediaTypes: Set<app.openbacky.sync.state.MediaKind>? = null): SyncRun = scanLock.withLock {
        reconcileLocked(reason,includeExisting,mediaTypes)
    }

    private suspend fun reconcileLocked(reason: String, includeExisting: Boolean, mediaTypes: Set<app.openbacky.sync.state.MediaKind>?): SyncRun {
        val started: Long = clock.nowMillis()
        var settings: SyncSettings = repository.getSettings()
        if (!settings.enabled || settings.paused) {
            return repository.recordRun(
                NewSyncRun(id = newId(), reason = reason, startedAt = started, finishedAt = clock.nowMillis()),
            )
        }
        if (settings.baselineAt == null && !settings.includeExisting) {
            settings = repository.updateSettings(settings.copy(baselineAt = started), scheduleScan = false)
        }
        // An explicit subset scan must not change the persistent automatic selection.
        settings = settings.copy(includeExisting = settings.includeExisting || includeExisting,
            mediaTypes = settings.mediaTypes.filter { mediaTypes == null || it in mediaTypes })
        val access: MediaAccess = permissions.current()
        val visible: List<DiscoveredMedia> = catalog.query(access, settings.mediaTypes.toSet())
        val known: Map<String, MediaRecord> = repository.listMediaRecords().associateBy { it.mediaKey() }
        val seen: MutableSet<String> = mutableSetOf()
        var discovered = 0
        var queued = 0
        var blocked = 0
        // Keep the first durable batch small so transfers overlap the rest of discovery.
        for (chunk in visible.chunked(32)) repository.withAutomaticBatch {
        for (item in chunk) {
            seen += item.mediaKey()
            persistRecord(item,known[item.mediaKey()])
            discovered += 1
            repository.classifyLegacyAutomaticJobs(item.mediaKey(), item.folderKey(),
                org.json.JSONObject().put("sourceKey", item.folderKey())
                    .put("preserveFolders", false).put("createAlbums", false).toString())
            if (settings.sourceFolders != null && item.folderKey() !in settings.sourceFolders) continue
            if (!(if (item.kind == app.openbacky.sync.state.MediaKind.DOCUMENT) DocumentMediaCatalog.isDocumentMime(item.mime) else UploadNames.acceptableMime(item.mime))) {
                blocked += 1
                continue
            }
            if (item.observedState != MediaObservedState.ACCESSIBLE) {
                blocked += 1
                continue
            }
            if (!passesBaseline(item, settings, started)) continue
            queued += enqueueRevision(item, settings)
        }
        }
        val lost: MediaObservedState = when (access.missingItemsMean()) {
            LostMediaReason.PERMISSION_LOST -> MediaObservedState.PERMISSION_LOST
            LostMediaReason.UNAVAILABLE -> MediaObservedState.UNAVAILABLE
        }
        for (record in known.values) {
            if (record.mediaKey() in seen || record.volume == PICKED_VOLUME) continue
            val kind = when {
                record.mime?.startsWith("image/") == true -> app.openbacky.sync.state.MediaKind.IMAGE
                record.mime?.startsWith("video/") == true -> app.openbacky.sync.state.MediaKind.VIDEO
                else -> app.openbacky.sync.state.MediaKind.DOCUMENT
            }
            if (kind !in settings.mediaTypes) continue
            if(record.observedState != lost) repository.upsertMediaRecord(record.copy(observedState = lost, updatedAt = clock.nowMillis()))
        }
        return repository.recordRun(
            NewSyncRun(
                id = newId(),
                reason = reason,
                startedAt = started,
                finishedAt = clock.nowMillis(),
                discovered = discovered,
                queued = queued,
                blocked = blocked,
                diagnostics = mapOf(
                    "access" to access.level.name,
                    "reason" to reason,
                ),
            ),
        )
    }

    private suspend fun persistRecord(item: DiscoveredMedia, previous: MediaRecord?): MediaRecord {
        val next = MediaRecord(
                volume = item.volume,
                mediaId = item.mediaId,
                uri = item.uri,
                generation = item.generation,
                dateModified = item.dateModified,
                size = item.size,
                mime = item.mime,
                bucket = item.bucket,
                observedState = item.observedState,
                updatedAt = clock.nowMillis(),
                displayName = item.displayName,
            )
        if(previous != null && previous.copy(updatedAt=next.updatedAt)==next) return previous
        return repository.upsertMediaRecord(next)
    }

    private fun passesBaseline(item: DiscoveredMedia, settings: SyncSettings, now: Long): Boolean {
        if (settings.includeExisting) return true
        val baseline: Long = settings.baselineAt ?: now
        return item.dateAdded > baseline
    }

    private suspend fun enqueueRevision(item: DiscoveredMedia, settings: SyncSettings): Int {
        val source = SourceSignature(
            volume = item.volume,
            mediaId = item.mediaId,
            generation = item.generation,
            size = item.size,
            dateModified = item.dateModified,
            mime = item.mime,
        )
        val mediaKey: String = mediaKey(item.volume, item.mediaId)
        for (active: UploadJob in repository.listActiveJobsForMedia(mediaKey)) {
            if (active.source.encode() == source.encode()) return 0
            if (active.entryId == null) repository.transition(active.id, UploadJobState.CANCELLED)
        }
        val destination = settings.destination
        val created: UploadJob = repository.enqueueAutomatic(
            NewUploadJob(
                id = newId(),
                source = source,
                destination = destination,
                initialState = UploadJobState.QUEUED,
                organization = org.json.JSONObject()
                    .put("sourceKey", item.folderKey()).put("volume", item.volume)
                    .put("path", item.folderPath()).put("preserveFolders", settings.preserveFolders)
                    .put("createAlbums", settings.createAlbums && item.kind != app.openbacky.sync.state.MediaKind.DOCUMENT).toString(),
            ),
            item.folderKey(),
            allowCancelled = settings.includeExisting,
        ) ?: return 0
        if (created.source.encode() != source.encode() || created.state != UploadJobState.QUEUED) return 0
        if (destination == null) {
            repository.transition(created.id, UploadJobState.NEEDS_DESTINATION)
            return 0
        }
        return 1
    }
}
