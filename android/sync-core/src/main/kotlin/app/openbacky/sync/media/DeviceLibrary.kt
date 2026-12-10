package app.openbacky.sync.media

import app.openbacky.sync.state.*
import app.openbacky.sync.database.DeviceStatusCacheEntity
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import org.json.JSONObject
import java.util.UUID

/** Only catalog-owned content URIs cross into Android operations; the web supplies identity and revision. */
data class DeviceMediaSelection(val id: String, val revision: String)
data class DeviceMediaItem(val media: DiscoveredMedia, val revision: String, val backups: List<UploadJob>)
data class DeviceUploadResult(val jobs: List<UploadJob>, val skipped: Int)

fun DiscoveredMedia.signature() = SourceSignature(volume, mediaId, generation, size, dateModified, mime)

internal suspend fun matchesCopyDigests(size: Long, digests: List<String>, open: () -> java.io.InputStream): Boolean {
    val work = currentCoroutineContext()
    val chunkSize = 8 * 1024 * 1024
    require(digests.size <= 4096 && digests.size.toLong() == (size + chunkSize - 1) / chunkSize &&
        digests.all { it.matches(Regex("^[a-f0-9]{64}$")) }) { "Invalid copy checksums." }
    var remaining = size
    open().use { input ->
        val buffer = ByteArray(64 * 1024)
        for (expected in digests) {
            var partRemaining = minOf(remaining, chunkSize.toLong())
            val digest = java.security.MessageDigest.getInstance("SHA-256")
            while (partRemaining > 0) {
                work.ensureActive()
                val count = input.read(buffer, 0, minOf(buffer.size.toLong(), partRemaining).toInt())
                require(count > 0) { "Device file changed during comparison." }
                digest.update(buffer, 0, count)
                partRemaining -= count
                remaining -= count
            }
            if (app.openbacky.sync.upload.ContentPartReader.hex(digest.digest()) != expected) return false
        }
        require(input.read() == -1) { "Device file changed during comparison." }
    }
    return true
}

class DeviceLibrary(
    private val repository: SyncRepository,
    private val catalog: MediaCatalog,
    private val permissions: MediaPermissionReader,
    private val clock: SyncClock,
) {
    private val enqueueLock = Mutex()
    fun accessible(): List<DiscoveredMedia> = catalog.query(permissions.current(), setOf(MediaKind.IMAGE, MediaKind.VIDEO))
        .filter { it.observedState == MediaObservedState.ACCESSIBLE }

    suspend fun items(keys: Set<String>? = null): List<DeviceMediaItem> {
        val current = if (keys == null) accessible() else catalog.find(permissions.current(), setOf(MediaKind.IMAGE, MediaKind.VIDEO), keys)
            .filter { it.observedState == MediaObservedState.ACCESSIBLE }
        return withHistory(current).sortedWith(compareByDescending<DeviceMediaItem> { it.media.dateAdded }.thenBy { it.media.mediaKey() })
    }

    private suspend fun withHistory(media: List<DiscoveredMedia>): List<DeviceMediaItem> {
        val history = try { uploadHistory() } catch (_: SyncStoppedException) { emptyMap() }
        return media.map { source ->
            val signature = source.signature()
            DeviceMediaItem(source, signature.encode(), history[source.mediaKey()].orEmpty()
                .filter { it.localSource() == signature && it.state != UploadJobState.CANCELLED }
                .sortedByDescending { it.updatedAt })
        }
    }

    private fun receiptStamp(backups: List<UploadJob>) = DocumentMediaCatalog.digest(backups.sortedBy { it.id }
        .joinToString("\n") { "${it.id}:${it.state}:${it.entryId}:${it.destination}" })

    suspend fun cachedStatuses(items: List<DeviceMediaItem>, accountId: String?): Map<String, DeviceStatusCacheEntity> {
        if (accountId.isNullOrBlank() || items.isEmpty()) return emptyMap()
        val current = items.associateBy { it.media.mediaKey() }
        val cached = try { repository.cachedDeviceStatuses(accountId, current.keys.toList()) } catch (_: SyncStoppedException) { emptyList() }
        return cached.filter { cache ->
            current[cache.mediaKey]?.let { it.revision == cache.revision && receiptStamp(it.backups) == cache.receiptStamp } == true
        }.associateBy { it.mediaKey }
    }

    data class StatusHint(val selection: DeviceMediaSelection, val state: String, val entryId: String?)
    /** Upload receipts by source file; a long scan loads this once and passes it to cacheStatuses instead of rereading every job per batch. */
    suspend fun uploadHistory(): Map<String?, List<UploadJob>> = repository.localUploadHistory().groupBy { it.localSource()?.mediaKey() }

    suspend fun cacheStatuses(accountId: String, origin: String, deviceSessionId: String, hints: List<StatusHint>, knownHistory: Map<String?, List<UploadJob>>? = null) {
        val media = resolve(hints.map { it.selection })
        val history = knownHistory ?: uploadHistory()
        val records = hints.zip(media).map { (hint, item) ->
            require(hint.state in setOf("backed-up", "not-backed-up")) { "Invalid display status." }
            val backups = history[item.mediaKey()].orEmpty().filter { it.localSource() == item.signature() && it.state != UploadJobState.CANCELLED }
            require(if (hint.state == "backed-up") backups.any { it.state == UploadJobState.COMPLETE && it.entryId != null && it.entryId == hint.entryId } else hint.entryId == null) { "A display hint needs a current upload receipt." }
            DeviceStatusCacheEntity(accountId, origin, deviceSessionId, item.mediaKey(), item.signature().encode(),
                receiptStamp(backups), hint.state, hint.entryId, clock.nowMillis())
        }
        repository.cacheDeviceStatuses(records)
    }

    fun resolve(selection: List<DeviceMediaSelection>): List<DiscoveredMedia> {
        require(selection.isNotEmpty() && selection.size <= 100 && selection.map { it.id }.distinct().size == selection.size) { "Select 1–100 files." }
        val current = catalog.find(permissions.current(), setOf(MediaKind.IMAGE, MediaKind.VIDEO), selection.map { it.id }.toSet())
            .filter { it.observedState == MediaObservedState.ACCESSIBLE }.associateBy { it.mediaKey() }
        return selection.map { selected ->
            val media = current[selected.id] ?: throw IllegalArgumentException("A selected file is no longer accessible. Refresh This device.")
            require(media.signature().encode() == selected.revision) { "A selected file changed. Refresh This device before continuing." }
            media
        }
    }

    data class Fingerprint(val key:String,val firstDigest:String)
    /** Look up only sources with a completed receipt for this exact remote entry. */
    suspend fun originalMedia(entryId: String, kind: MediaKind): DiscoveredMedia? {
        val sources = repository.completedSources(entryId).toSet()
        val access = permissions.current()
        for (keys in sources.map { it.mediaKey() }.distinct().chunked(100)) {
            val current = catalog.find(access, setOf(kind), keys.toSet())
            current.firstOrNull { it.kind == kind && it.observedState == MediaObservedState.ACCESSIBLE && it.signature() in sources }?.let { return it }
        }
        return null
    }

    suspend fun fingerprint(selection:DeviceMediaSelection,open:(String)->java.io.InputStream,copyTo:java.io.OutputStream?=null):Fingerprint {
        val media=resolve(listOf(selection)).single();val work=currentCoroutineContext();val digests=mutableListOf<String>();var remaining=media.size
        require((remaining+8*1024*1024-1)/(8*1024*1024)<=4096) { "File is too large to fingerprint." }
        open(media.uri).use { input ->
            val buffer=ByteArray(64*1024)
            while(remaining>0){val digest=java.security.MessageDigest.getInstance("SHA-256");var chunk=minOf(remaining,8L*1024*1024)
                while(chunk>0){work.ensureActive();val count=input.read(buffer,0,minOf(chunk,buffer.size.toLong()).toInt());require(count>0){"Device file changed during comparison."};digest.update(buffer,0,count);copyTo?.write(buffer,0,count);chunk-=count;remaining-=count}
                digests+=app.openbacky.sync.upload.ContentPartReader.hex(digest.digest())
            }
            require(input.read()==-1){"Device file changed during comparison."}
        }
        resolve(listOf(selection));return Fingerprint(fingerprintKey(media.size,digests),digests.firstOrNull().orEmpty())
    }
    /** SHA-256 of the first 8 MiB chunk only. Never stored as a fingerprint and never proof of a match. */
    suspend fun firstDigest(selection:DeviceMediaSelection,open:(String)->java.io.InputStream):String {
        val media=resolve(listOf(selection)).single();val work=currentCoroutineContext();val digest=java.security.MessageDigest.getInstance("SHA-256");var remaining=minOf(media.size,8L*1024*1024)
        open(media.uri).use { input -> val buffer=ByteArray(64*1024)
            while(remaining>0){work.ensureActive();val count=input.read(buffer,0,minOf(remaining,buffer.size.toLong()).toInt());require(count>0){"Device file changed during comparison."};digest.update(buffer,0,count);remaining-=count}
        }
        resolve(listOf(selection));return app.openbacky.sync.upload.ContentPartReader.hex(digest.digest())
    }
    suspend fun recordMatchingCopy(selection:DeviceMediaSelection,copy:BackupCopy,session:String) { recordMatchingCopies(listOf(selection to copy),session) }

    /** One media-store lookup and one transaction per 100 verified copies; any changed file rejects its whole chunk. */
    suspend fun recordMatchingCopies(matches:List<Pair<DeviceMediaSelection,BackupCopy>>,session:String):List<UploadJob> {
        val recorded=mutableListOf<UploadJob>()
        for(chunk in matches.chunked(100)){
            val media=resolve(chunk.map { it.first })
            val copies=media.zip(chunk).map { (item,match) ->
                require(item.size==match.second.size){"Device file changed during comparison."}
                SyncRepository.VerifiedCopy(item.signature(),match.second.id,match.second.destination)
            }
            currentCoroutineContext().ensureActive();recorded+=repository.recordVerifiedCopies(copies,session)
        }
        return recorded
    }

    suspend fun verifyCopy(selection: DeviceMediaSelection, entryId: String, destination: SyncDestination,
        deviceSessionId: String, digests: List<String>, open: (String) -> java.io.InputStream): Boolean {
        val media = resolve(listOf(selection)).single()
        if (!matchesCopyDigests(media.size, digests) { open(media.uri) }) return false
        resolve(listOf(selection)) // Reject an edit during the comparison, even if metadata stayed the same size.
        currentCoroutineContext().ensureActive()
        repository.recordVerifiedCopy(media.signature(), entryId, destination, deviceSessionId)
        return true
    }

    data class FolderUploads(val images: Int, val videos: Int, val documents: Int)

    /** Fresh, revision-bound background results; never authority for cleanup. */
    suspend fun matchedFolderUploads(accountId: String, deviceSessionId: String): Map<String, FolderUploads> {
        require(repository.snapshot().deviceSessionId == deviceSessionId) { "Device connection changed. Refresh backup." }
        val results=repository.backupMatchResults(accountId).associateBy { it.mediaKey };val now=clock.nowMillis()
        val counts=mutableMapOf<String,FolderUploads>()
        for((folder,media) in items().groupBy { it.media.folderKey() }){
            val current=media.map { item -> results[item.media.mediaKey()]?.takeIf { result ->
                result.revision==item.revision && now-result.checkedAt in 0 until BackupMatchEngine.maxAge(result.entryId) &&
                    (result.entryId==null||item.backups.any { it.state==UploadJobState.COMPLETE&&it.entryId==result.entryId })
            } }
            if(current.any { it==null })continue
            val uploaded=media.zip(current).filter { it.second?.entryId!=null }.map { it.first.media }
            counts[folder]=FolderUploads(uploaded.count { it.kind==MediaKind.IMAGE },uploaded.count { it.kind==MediaKind.VIDEO },0)
        }
        require(repository.snapshot().deviceSessionId==deviceSessionId){"Device connection changed. Refresh backup."}
        return counts
    }

    /** Count fresh display hints across all accessible photos and videos, including unloaded pages. */
    suspend fun cachedFolderUploads(media: List<DiscoveredMedia>, accountId: String, deviceSessionId: String): Map<String, FolderUploads> {
        require(deviceSessionId.isNotBlank() && repository.snapshot().deviceSessionId == deviceSessionId) { "Device connection changed. Refresh backup." }
        val candidates = withHistory(media.filter { it.kind != MediaKind.DOCUMENT }).filter { item ->
            item.backups.any { it.state == UploadJobState.COMPLETE && it.entryId != null }
        }
        val cache = cachedStatuses(candidates, accountId)
        val uploaded = candidates.filter { cache[it.media.mediaKey()]?.state == "backed-up" }
        require(repository.snapshot().deviceSessionId == deviceSessionId) { "Device connection changed. Refresh backup." }
        return uploaded.groupBy { it.media.folderKey() }.mapValues { (_, items) ->
            FolderUploads(items.count { it.media.kind == MediaKind.IMAGE }, items.count { it.media.kind == MediaKind.VIDEO }, 0)
        }
    }

    /** Completed receipts for current source revisions at this destination, never a cleanup authorization. */
    suspend fun folderUploads(destination: SyncDestination, deviceSessionId: String): Map<String, FolderUploads> {
        require(deviceSessionId.isNotBlank() && repository.snapshot().deviceSessionId == deviceSessionId) { "Device connection changed. Refresh backup." }
        val complete = repository.localUploadHistory().filter {
            it.state == UploadJobState.COMPLETE && it.entryId != null && it.destination == destination
        }.mapNotNull { it.localSource() }.toSet()
        val result = catalog.query(permissions.current(), MediaKind.entries.toSet())
            .filter { it.observedState == MediaObservedState.ACCESSIBLE }.distinctBy { it.mediaKey() }
            .groupBy { it.folderKey() }.mapValues { (_, items) ->
                val uploaded = items.filter { it.signature() in complete }
                FolderUploads(uploaded.count { it.kind == MediaKind.IMAGE }, uploaded.count { it.kind == MediaKind.VIDEO }, uploaded.count { it.kind == MediaKind.DOCUMENT })
            }
        require(repository.snapshot().deviceSessionId == deviceSessionId) { "Device connection changed. Refresh backup." }
        return result
    }

    data class FolderPreview(val count: Int, val size: Long, val revision: String)
    private fun folderItems(folderId: String, kinds: Set<MediaKind>): List<DiscoveredMedia> {
        require(folderId.isNotBlank() && folderId.length <= 1024 && kinds.isNotEmpty())
        return catalog.query(permissions.current(), kinds).filter { it.folderKey() == folderId && it.observedState == MediaObservedState.ACCESSIBLE }
            .sortedBy { it.mediaKey() }
    }
    private fun preview(items: List<DiscoveredMedia>) = FolderPreview(items.size, items.sumOf { it.size },
        DocumentMediaCatalog.digest(items.joinToString("\n") { it.signature().encode() }))
    fun previewFolder(folderId: String, kinds: Set<MediaKind>): FolderPreview = preview(folderItems(folderId, kinds))

    suspend fun enqueueFolder(folderId: String, kinds: Set<MediaKind>, revision: String, destination: SyncDestination,
        preserveFolders: Boolean, createAlbums: Boolean, deviceSessionId: String): DeviceUploadResult = enqueueLock.withLock {
        val items = folderItems(folderId, kinds)
        require(items.isNotEmpty() && preview(items).revision == revision) { "This folder changed. Review its files and confirm again." }
        enqueueMedia(items, destination, preserveFolders, createAlbums, deviceSessionId, reuseComplete = true)
    }

    suspend fun enqueue(selection: List<DeviceMediaSelection>, destination: SyncDestination, preserveFolders: Boolean, createAlbums: Boolean,
        deviceSessionId: String): DeviceUploadResult = enqueueLock.withLock {
        enqueueMedia(resolve(selection), destination, preserveFolders, createAlbums, deviceSessionId)
    }

    private suspend fun enqueueMedia(media: List<DiscoveredMedia>, destination: SyncDestination, preserveFolders: Boolean, createAlbums: Boolean,
        deviceSessionId: String, reuseComplete: Boolean = false): DeviceUploadResult {
        val jobs = mutableListOf<UploadJob>()
        for (item in media) {
            val localSource = item.signature()
            val id = UUID.randomUUID().toString()
            val source = localSource.copy(volume = PICKED_VOLUME, mediaId = id)
            val record = MediaRecord(PICKED_VOLUME, id, item.uri, item.generation,
                item.dateModified, item.size, item.mime, item.bucket, item.observedState, clock.nowMillis(), item.displayName)
            val organization = JSONObject().put("localSource", localSource.encode())
                .put("sourceKey", item.folderKey()).put("volume", item.volume).put("path", item.folderPath())
                .put("preserveFolders", preserveFolders).put("createAlbums", createAlbums && item.kind != MediaKind.DOCUMENT).toString()
            jobs += repository.enqueueDeviceMedia(NewUploadJob(id, source, destination, UploadJobState.QUEUED, organization),
                record, deviceSessionId, userInitiated = jobs.isEmpty(), reuseComplete = reuseComplete)
        }
        return DeviceUploadResult(jobs.distinctBy { it.id }, 0)
    }
}
