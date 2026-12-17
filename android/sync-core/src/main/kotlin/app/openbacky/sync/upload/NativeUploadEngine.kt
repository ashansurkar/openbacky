package app.openbacky.sync.upload

import android.content.ContentResolver
import android.net.Uri
import app.openbacky.sync.auth.DeviceCredential
import app.openbacky.sync.media.DeviceMatchingApi
import app.openbacky.sync.media.matchesCopyDigests
import app.openbacky.sync.network.ApiException
import app.openbacky.sync.network.DeviceApiClient
import app.openbacky.sync.network.RetryPolicy
import app.openbacky.sync.network.toJobState
import app.openbacky.sync.state.ClaimScope
import app.openbacky.sync.state.JobClaim
import app.openbacky.sync.state.InvalidTransitionException
import app.openbacky.sync.state.MediaRecord
import app.openbacky.sync.state.NativeErrorCode
import app.openbacky.sync.state.SyncDestination
import app.openbacky.sync.state.SyncRepository
import app.openbacky.sync.state.UploadJob
import app.openbacky.sync.state.UploadJobState
import app.openbacky.sync.state.UploadStateMachine
import app.openbacky.sync.state.isPickedMediaKey
import app.openbacky.sync.state.localSource
import app.openbacky.sync.route.RouteProvider
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlin.coroutines.AbstractCoroutineContextElement
import kotlin.coroutines.CoroutineContext
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.withContext
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONObject
import java.io.FileNotFoundException
import kotlin.math.min

fun interface UploadTracer {
    fun event(name: String, detail: Map<String, Any?>)
    companion object {
        val NONE: UploadTracer = UploadTracer { _, _ -> }
    }
}

fun interface TransferHook {
    fun onBoundary(boundary: TransferBoundary)
    companion object {
        val NONE: TransferHook = TransferHook { }
    }
}

enum class TransferBoundary {
    CREATE_BEFORE, CREATE_AFTER,
    GET_BEFORE, GET_AFTER,
    PATCH_BEFORE, PATCH_AFTER,
    GRANT_BEFORE, GRANT_AFTER,
    PUT_BEFORE, PUT_AFTER,
    CONFIRM_BEFORE, CONFIRM_AFTER,
    COMPLETE_BEFORE, COMPLETE_AFTER,
}

class InterruptedTransferException(val boundary: TransferBoundary) : Exception(boundary.name)

/**
 * Two-lane resumable uploader. Room confirmedOffset advances only after API confirmation.
 * Job.id is the client upload UUID and must already be persisted via enqueue.
 */
class NativeUploadEngine(
    private val repository: SyncRepository,
    private val resolver: ContentResolver,
    private val cleartextAllowed: Boolean,
    private val retry: RetryPolicy = RetryPolicy.DEFAULT,
    private val sleeper: suspend (Long) -> Unit = { kotlinx.coroutines.delay(it) },
    private val random: () -> Double = { kotlin.random.Random.nextDouble() },
    private val tracer: UploadTracer = UploadTracer.NONE,
    private val hook: TransferHook = TransferHook.NONE,
    private val releaseGrant: (Uri) -> Unit = { uri -> PickedUploads.releaseGrant(resolver, uri) },
    private val cleartextOrigin: String? = null,
    /** The verified home-network route, if any; see docs/HOME_NETWORK.md. */
    private val routes: RouteProvider = RouteProvider.NONE,
    /** Refreshes and verifies the home route before a run. Failures never block an upload. */
    private val prepareRoute: suspend (DeviceCredential) -> Unit = {},
    private val clientFactory: (DeviceCredential) -> DeviceApiClient = { credential ->
        DeviceApiClient(
            origin = credential.origin,
            secret = credential.secret,
            cleartextAllowed = cleartextAllowed,
            retry = retry,
            sleeper = sleeper,
            random = random,
            cleartextOrigin = cleartextOrigin,
            route = routes,
        )
    },
) {
    private val cancellationMutex: Mutex = Mutex()
    private val lanes = Semaphore(2)
    private class ActiveUpload(val id: String, val owner: String) : AbstractCoroutineContextElement(Key) {
        companion object Key : CoroutineContext.Key<ActiveUpload>
    }

    suspend fun processNext(
        workerId: String,
        scope: ClaimScope = ClaimScope.ALL,
        onConfirmed: suspend (confirmed: Long, total: Long) -> Unit = { _, _ -> },
    ): UploadJob? = lanes.withPermit {
        val credential: DeviceCredential = repository.loadCredential() ?: return null
        val settings = repository.getSettings()
        if (settings.paused) return null
        try {
            val claim = repository.claimNext(workerId, scope) ?: return null
            useHomeRoute(credential)
            runClaimed(claim, credential, onConfirmed)
        } catch (error: CancellationException) {
            // Cancellation can land immediately after the claim transaction commits.
            withContext(NonCancellable) { repository.releaseWorkerClaims(workerId) }
            throw error
        }
    }

    suspend fun processClaimed(claim: JobClaim): UploadJob = lanes.withPermit {
        val credential: DeviceCredential = repository.loadCredential()
            ?: return fail(claim.job, NativeErrorCode.DEVICE_AUTH_REQUIRED)
        useHomeRoute(credential)
        runClaimed(claim, credential) { _, _ -> }
    }

    private suspend fun useHomeRoute(credential: DeviceCredential) {
        try {
            prepareRoute(credential)
        } catch (error: CancellationException) {
            throw error
        } catch (_: Exception) {
            // The public origin always works; a broken home route must never stop a backup.
        }
    }

    suspend fun cancel(jobId: String) {
        // Preserve the existing cancellation boundary: no in-flight request may race the remote cancel.
        cancellationMutex.withLock {
            lanes.withPermit { lanes.withPermit {
                repository.loadCredential()?.let { credential ->
                    runCatching { UploadProtocol(clientFactory(credential)).cancel(jobId) }
                }
                runCatching { repository.transition(jobId, UploadJobState.CANCELLED) }
            } }
        }
    }

    private suspend fun runClaimed(
        claim: JobClaim,
        credential: DeviceCredential,
        onConfirmed: suspend (confirmed: Long, total: Long) -> Unit,
    ): UploadJob = withContext(ActiveUpload(claim.job.id, "${credential.origin}|${credential.deviceSessionId}")) {
        var job: UploadJob = claim.job
        try {
            ensureNotCancelled()
            val client = clientFactory(credential)
            val protocol = UploadProtocol(client)
            // Album retries refer to the already committed file even if the phone source or upload session is gone.
            val committedEntry = job.entryId
            if (job.organization != null && committedEntry != null) {
                if (job.state == UploadJobState.CREATING_SESSION) job = repository.transition(job.id, UploadJobState.UPLOADING_PARTS)
                if (job.state == UploadJobState.UPLOADING_PARTS) job = repository.transition(job.id, UploadJobState.COMPLETING)
                return@withContext finish(job, protocol, committedEntry)
            }
            when (job.state) {
                UploadJobState.CREATING_SESSION, UploadJobState.UPLOADING_PARTS -> {
                    val session = existingSession(job, protocol) ?: run {
                        if (job.state == UploadJobState.CREATING_SESSION) {
                            verifiedPreviousBackup(claim, client, credential)?.let { return@withContext it }
                        }
                        createSession(job, protocol)
                    }
                    applyConfirmed(job.id, session.offset)
                    onConfirmed(session.offset, session.size)
                    if (job.state == UploadJobState.CREATING_SESSION) {
                        job = repository.transition(job.id, UploadJobState.UPLOADING_PARTS)
                    }
                    job = uploadParts(job, protocol, session, onConfirmed)
                    complete(job, protocol)
                }
                UploadJobState.COMPLETING -> complete(job, protocol)
                else -> job
            }
        } catch (_: DeselectedSourceException) {
            repository.releaseClaim(job.id, claim.workerId)
            repository.getJob(job.id) ?: job
        } catch (error: InvalidTransitionException) {
            val current = repository.getJob(job.id)
            if (current?.state == UploadJobState.CANCELLED) current else throw error
        } catch (error: InterruptedTransferException) {
            repository.releaseClaim(job.id, claim.workerId)
            throw error
        } catch (error: CancellationException) {
            withContext(NonCancellable) { repository.releaseClaim(job.id, claim.workerId) }
            throw error
        } catch (_: FileNotFoundException) {
            val current = repository.getJob(job.id)
            if (current?.state == UploadJobState.CANCELLED) current else fail(job, NativeErrorCode.MEDIA_UNAVAILABLE)
        } catch (_: SecurityException) {
            val current = repository.getJob(job.id)
            if (current?.state == UploadJobState.CANCELLED) current else fail(job, NativeErrorCode.PERMISSION_REQUIRED)
        } catch (error: ApiException) {
            val current = repository.getJob(job.id)
            if (current?.state == UploadJobState.CANCELLED) current
            else fail(job, albumAccessLost(job, error) ?: error.code ?: NativeErrorCode.UPLOAD_INCOMPLETE, error.retryable)
        }
    }

    private suspend fun verifiedPreviousBackup(claim: JobClaim, client: DeviceApiClient, credential: DeviceCredential): UploadJob? {
        val job = claim.job
        if (isPickedMediaKey(job.mediaKey) || !UploadNames.acceptableMime(job.mime)) return null
        val previous = repository.previousBackup(job) ?: return null
        val entryId = previous.entryId ?: return null
        if (previous.destination != job.destination || organizationBody(previous)?.toString() != organizationBody(job)?.toString()) return null

        // MediaStore also advances the generation for changes such as toggling a favourite.
        // A receipt identifies which copy to check. Only matching bytes can prove this revision.
        val proof = try {
            DeviceMatchingApi(client).fingerprint(entryId)
        } catch (_: org.json.JSONException) {
            return null
        } catch (_: IllegalArgumentException) {
            return null
        } catch (error: ApiException) {
            if (error.status == 413 || error.code == NativeErrorCode.DEVICE_SCOPE_DENIED) return null
            if (error.status == 409) throw ApiException.network(error)
            throw error
        } ?: return null
        if (proof.entry.id != entryId || proof.entry.size != job.size) return null
        val uri = mediaUri(job)
        val matches = try {
            matchesCopyDigests(job.size, proof.digests) { resolver.openInputStream(uri) ?: throw FileNotFoundException() }
        } catch (_: IllegalArgumentException) {
            throw sourceChanged()
        }
        mediaRecord(job, verifyLocalRevision = true)
        if (!matches) return null
        ensureNotCancelled()
        return repository.reuseVerifiedBackup(claim, previous, credential.deviceSessionId)
    }

    private fun savesPersonalCopy(job: UploadJob): Boolean =
        job.destination?.album == true && job.organization?.let { JSONObject(it).optBoolean("alsoSaveToMyStorage") } == true

    private suspend fun existingSession(job: UploadJob, protocol: UploadProtocol): RemoteUploadSession? {
        val existing = try {
            boundary(TransferBoundary.GET_BEFORE)
            val session: RemoteUploadSession = protocol.get(job.id)
            boundary(TransferBoundary.GET_AFTER)
            session
        } catch (error: ApiException) {
            if (error.code == NativeErrorCode.UPLOAD_SESSION_EXPIRED || error.status == 404) null else throw error
        }
        if (existing != null) {
            if (existing.size != job.size) throw sourceChanged()
            if (savesPersonalCopy(job) != existing.alsoSaveToMyStorage) throw ApiException.origin(NativeErrorCode.DESTINATION_UNAVAILABLE)
        }
        return existing
    }

    private suspend fun createSession(job: UploadJob, protocol: UploadProtocol): RemoteUploadSession {
        val personalCopy = savesPersonalCopy(job)
        val picked: Boolean = isPickedMediaKey(job.mediaKey)
        val baseDestination: SyncDestination = job.destination
            ?: (if (picked) MANAGED_ROOT else repository.getSettings().destination)
            ?: throw ApiException(
                status = 0,
                code = NativeErrorCode.SYNC_NEEDS_DESTINATION,
                retryable = false,
                message = NativeErrorCode.SYNC_NEEDS_DESTINATION.name,
            )
        val destination = organizationBody(job)?.let { sharedBackupTarget(protocol, it) } ?: baseDestination
        val record: MediaRecord = mediaRecord(job)
        val snapshot: SourceSnapshot = ContentPartReader.snapshot(resolver, Uri.parse(record.uri))
        if (snapshot.size != job.size) throw sourceChanged()
        val mimeOk: Boolean = when {
            destination.album -> picked && UploadNames.acceptableMime(job.mime)
            picked -> UploadNames.acceptablePickedMime(job.mime)
            job.source.volume.startsWith("documents-") -> app.openbacky.sync.media.DocumentMediaCatalog.isDocumentMime(job.mime)
            else -> UploadNames.acceptableMime(job.mime)
        }
        if (!mimeOk) {
            throw ApiException(0, NativeErrorCode.MEDIA_UNAVAILABLE, false, NativeErrorCode.MEDIA_UNAVAILABLE.name)
        }
        val name: String = UploadNames.sourceName(record.displayName, job.id, job.mime)
        val body = JSONObject()
            .put("id", job.id)
            .put("size", job.size)
            .put("mime", job.mime ?: "application/octet-stream")
        if (destination.album) job.organization?.let { raw ->
            org.json.JSONObject(raw).optString("notificationBatchId").takeIf { it.isNotBlank() }?.let { body.put("notificationBatchId", it) }
        }
        if (personalCopy) body.put("alsoSaveToMyStorage", true)
        if (destination.albumShareId != null) body.put("albumShareId", destination.albumShareId)
        else if (destination.albumId != null) body.put("albumId", destination.albumId)
        else body
            .put("parent", destination.parentId ?: JSONObject.NULL)
            .put("connectorId", destination.connectorId ?: JSONObject.NULL)
        val maxAttempts: Int = UploadNames.MAX_NAME_ATTEMPTS + if (picked) 0 else 1
        var attempt = 1
        while (true) {
            val candidate: String = if (attempt <= UploadNames.MAX_NAME_ATTEMPTS) UploadNames.numbered(name, attempt)
            else UploadNames.uniqueBackupName(name, job.id)
            body.put("name", candidate)
            try {
                boundary(TransferBoundary.CREATE_BEFORE)
                val created: RemoteUploadSession = protocol.create(body)
                boundary(TransferBoundary.CREATE_AFTER)
                if (created.size != job.size) throw sourceChanged()
                if (personalCopy && !created.alsoSaveToMyStorage) {
                    protocol.cancel(job.id)
                    throw ApiException.origin(NativeErrorCode.DESTINATION_UNAVAILABLE)
                }
                return created
            } catch (error: ApiException) {
                if (!error.nameInUse || attempt >= maxAttempts) throw error
                attempt += 1
            }
        }
    }

    private suspend fun uploadParts(
        job: UploadJob,
        protocol: UploadProtocol,
        initial: RemoteUploadSession,
        onConfirmed: suspend (confirmed: Long, total: Long) -> Unit,
    ): UploadJob {
        var session: RemoteUploadSession = initial
        var current: UploadJob = job
        val mediaUri: Uri = mediaUri(job)
        while (session.offset < session.size) {
            val remaining: Long = session.size - session.offset
            val length: Int = min(session.partSize, remaining).toInt()
            val live: SourceSnapshot = ContentPartReader.snapshot(resolver, mediaUri)
            if (live.size != job.size) throw sourceChanged()
            val hashed: HashedPart = ContentPartReader.preparePart(resolver, mediaUri, session.offset, length)
            session = sendPart(protocol, session, hashed, mediaUri)
            applyConfirmed(job.id, session.offset)
            tracer.event("part_confirmed", mapOf("confirmedOffset" to session.offset, "state" to "UPLOADING_PARTS"))
            current = current.copy(confirmedOffset = session.offset)
            onConfirmed(session.offset, session.size)
        }
        return repository.transition(job.id, UploadJobState.COMPLETING)
    }

    private suspend fun sendPart(
        protocol: UploadProtocol,
        session: RemoteUploadSession,
        part: HashedPart,
        uri: Uri,
    ): RemoteUploadSession {
        return try {
            if (session.direct) sendDirect(protocol, session, part, uri) else sendRelay(protocol, session, part, uri)
        } catch (error: ApiException) {
            if (error.code == NativeErrorCode.UPLOAD_OFFSET_CHANGED || error.status == 0 || error.retryable) {
                boundary(TransferBoundary.GET_BEFORE)
                val latest: RemoteUploadSession = protocol.get(session.id)
                boundary(TransferBoundary.GET_AFTER)
                if (latest.offset > session.offset) return latest
                if (latest.parts.any { it.offset == part.offset && it.size == part.size.toLong() && it.digest == part.digest }) {
                    return latest.copy(offset = maxOf(latest.offset, part.offset + part.size))
                }
                if (error.code == NativeErrorCode.UPLOAD_OFFSET_CHANGED) return latest
            }
            if (
                session.direct &&
                error.code != NativeErrorCode.UPLOAD_CHECKSUM_MISMATCH &&
                error.code != NativeErrorCode.UPLOAD_SOURCE_CHANGED &&
                error.code?.name?.startsWith("DEVICE_") != true
            ) {
                return sendRelay(protocol, session, part, uri, fallback = true)
            }
            throw error
        }
    }

    private suspend fun sendRelay(
        protocol: UploadProtocol,
        session: RemoteUploadSession,
        part: HashedPart,
        uri: Uri,
        fallback: Boolean = false,
    ): RemoteUploadSession {
        val headers: Map<String, String> = if (session.connectorId != null) {
            mapOf(
                "X-Openbacky-Upload-Transport" to if (fallback) "relay-fallback" else "relay",
                "X-Openbacky-Direct-Failure" to if (fallback) "control_or_provider" else "none",
            )
        } else emptyMap()
        boundary(TransferBoundary.PATCH_BEFORE)
        val next: RemoteUploadSession = protocol.relayPart(session.id, part.offset, part.digest, part.size, headers) { out ->
            if (part.bytes != null) out.write(part.bytes) else ContentPartReader.copyPart(resolver, uri, part.offset, part.size, out)
        }
        boundary(TransferBoundary.PATCH_AFTER)
        return next
    }

    private suspend fun sendDirect(
        protocol: UploadProtocol,
        session: RemoteUploadSession,
        part: HashedPart,
        uri: Uri,
    ): RemoteUploadSession {
        boundary(TransferBoundary.GRANT_BEFORE)
        val grant: DirectGrantResult = protocol.grantDirectPart(session.id, part.offset, part.size, part.digest)
        boundary(TransferBoundary.GRANT_AFTER)
        when (grant) {
            is DirectGrantResult.Replay -> {
                val replayed: RemoteUploadSession = grant.session
                return if (replayed.size > 0) replayed else session.copy(offset = replayed.offset, status = replayed.status)
            }
            is DirectGrantResult.Grant -> {
                try {
                    boundary(TransferBoundary.PUT_BEFORE)
                    protocol.putStorage(grant.grant.url, part.size) { out ->
                        if (part.bytes != null) out.write(part.bytes) else ContentPartReader.copyPart(resolver, uri, part.offset, part.size, out)
                    }
                    boundary(TransferBoundary.PUT_AFTER)
                } catch (error: ApiException) {
                    if (error.status == 0 || error.retryable) {
                        boundary(TransferBoundary.GET_BEFORE)
                        val latest: RemoteUploadSession = protocol.get(session.id)
                        boundary(TransferBoundary.GET_AFTER)
                        if (latest.offset > session.offset) return latest
                    }
                    throw error
                }
                return try {
                    boundary(TransferBoundary.CONFIRM_BEFORE)
                    val confirmed: RemoteUploadSession = protocol.confirmDirectPart(
                        session.id, grant.grant.partNumber, part.offset, part.size, part.digest,
                    )
                    boundary(TransferBoundary.CONFIRM_AFTER)
                    confirmed
                } catch (error: ApiException) {
                    if (error.code == NativeErrorCode.UPLOAD_OFFSET_CHANGED || error.status == 0 || error.retryable) {
                        boundary(TransferBoundary.GET_BEFORE)
                        val latest: RemoteUploadSession = protocol.get(session.id)
                        boundary(TransferBoundary.GET_AFTER)
                        if (latest.offset >= part.offset + part.size) return latest
                    }
                    throw error
                }
            }
        }
    }

    private suspend fun complete(job: UploadJob, protocol: UploadProtocol): UploadJob {
        val mediaUri: Uri = mediaUri(job)
        val live: SourceSnapshot = ContentPartReader.snapshot(resolver, mediaUri)
        if (live.size != job.size) throw sourceChanged()
        val done: UploadJob = commit(job, protocol)
        if (isPickedMediaKey(job.mediaKey)) releaseGrant(mediaUri)
        return done
    }

    private suspend fun commit(job: UploadJob, protocol: UploadProtocol): UploadJob {
        val favourite = sourceFavourite(job)
        return try {
            boundary(TransferBoundary.COMPLETE_BEFORE)
            val result: CompleteResult = protocol.complete(job.id, favourite)
            boundary(TransferBoundary.COMPLETE_AFTER)
            tracer.event("complete", mapOf("state" to "COMPLETE", "confirmedOffset" to job.size))
            finish(job, protocol, result.entryId)
        } catch (error: ApiException) {
            if (error.status == 0 || error.retryable || error.code == NativeErrorCode.UPLOAD_INCOMPLETE) {
                boundary(TransferBoundary.GET_BEFORE)
                val latest: RemoteUploadSession = try {
                    protocol.get(job.id)
                } catch (getError: ApiException) {
                    if (getError.code == NativeErrorCode.UPLOAD_SESSION_EXPIRED) throw getError
                    throw error
                }
                boundary(TransferBoundary.GET_AFTER)
                if (latest.complete) {
                    val retry: CompleteResult = protocol.complete(job.id, favourite)
                    return finish(job, protocol, retry.entryId)
                }
            }
            throw error
        }
    }

    /** Favorite metadata is optional: document and photo-picker providers may not expose it. */
    private suspend fun sourceFavourite(job: UploadJob): Boolean {
        if (android.os.Build.VERSION.SDK_INT < 30) return false
        val uri = mediaUri(job)
        return try {
            resolver.query(uri, arrayOf("is_favorite"), null, null, null)?.use { cursor ->
                val index = cursor.getColumnIndex("is_favorite")
                cursor.moveToFirst() && index >= 0 && !cursor.isNull(index) && cursor.getInt(index) == 1
            } ?: false
        } catch (_: SecurityException) {
            false
        } catch (_: IllegalArgumentException) {
            false
        } catch (_: UnsupportedOperationException) {
            false
        } catch (_: android.database.SQLException) {
            false
        }
    }

    private val targetLock = Mutex()
    private val targetRequests = mutableMapOf<String, kotlinx.coroutines.CompletableDeferred<SyncDestination>>()

    /** Coalesce only simultaneous folder resolution. Do not retain targets after permission/path changes. */
    private suspend fun sharedBackupTarget(protocol: UploadProtocol, body: JSONObject): SyncDestination {
        val owner = currentCoroutineContext()[ActiveUpload]?.owner.orEmpty()
        val key = owner + "|" + body.toString()
        var leader = false
        val result = targetLock.withLock {
            targetRequests[key] ?: kotlinx.coroutines.CompletableDeferred<SyncDestination>().also {
                targetRequests[key] = it; leader = true
            }
        }
        if (!leader) return result.await()
        try {
            return protocol.backupTarget(body).also { result.complete(it) }
        } catch (error: Throwable) {
            result.completeExceptionally(error)
            throw error
        } finally {
            withContext(NonCancellable) { targetLock.withLock { targetRequests.remove(key) } }
        }
    }

    private fun organizationBody(job: UploadJob): JSONObject? {
        val raw = job.organization ?: return null
        val organization = JSONObject(raw)
        if (!organization.optBoolean("preserveFolders") && !organization.optBoolean("createAlbums")) return null
        val destination = job.destination ?: return null
        return organization.put("destination", JSONObject()
            .put("connectorId", destination.connectorId ?: JSONObject.NULL)
            .put("parentId", destination.parentId ?: JSONObject.NULL))
    }

    private suspend fun finish(job: UploadJob, protocol: UploadProtocol, entryId: String): UploadJob {
        ensureNotCancelled()
        if (job.organization != null) repository.persistCommittedEntry(job.id, entryId)
        ensureNotCancelled()
        organizationBody(job)?.takeIf { it.optBoolean("createAlbums") }?.let { protocol.addBackupAlbumItem(it, entryId) }
        ensureNotCancelled()
        return repository.transition(job.id, UploadJobState.COMPLETE, entryId = entryId)
    }

    private suspend fun applyConfirmed(jobId: String, offset: Long) {
        if (offset > 0) repository.persistConfirmedOffset(jobId, offset)
    }

    private suspend fun mediaUri(job: UploadJob): Uri = Uri.parse(mediaRecord(job).uri)

    private suspend fun mediaRecord(job: UploadJob, verifyLocalRevision: Boolean = false): MediaRecord {
        val split: Int = job.mediaKey.indexOf(':')
        if (split <= 0) throw ApiException(0, NativeErrorCode.MEDIA_UNAVAILABLE, false, NativeErrorCode.MEDIA_UNAVAILABLE.name)
        val record = repository.getMediaRecord(job.mediaKey.substring(0, split), job.mediaKey.substring(split + 1))
            ?: throw ApiException(0, NativeErrorCode.MEDIA_UNAVAILABLE, false, NativeErrorCode.MEDIA_UNAVAILABLE.name)
        if (record.size != job.source.size || record.generation != job.source.generation) throw sourceChanged()
        // Recheck provider metadata before accepting a byte match or using a revision-bound import.
        if (verifyLocalRevision || isPickedMediaKey(job.mediaKey) || job.source.volume.startsWith("documents-")) job.localSource()?.let { source ->
            val document = source.volume.startsWith("documents-")
            val modifiedColumn = if (document) android.provider.DocumentsContract.Document.COLUMN_LAST_MODIFIED else android.provider.MediaStore.MediaColumns.DATE_MODIFIED
            val columns = mutableListOf(android.provider.MediaStore.MediaColumns.SIZE, modifiedColumn)
            if (!document && android.os.Build.VERSION.SDK_INT >= 30) columns += "generation_modified"
            val matches = resolver.query(Uri.parse(record.uri), columns.toTypedArray(), null, null, null)?.use { cursor ->
                if (!cursor.moveToFirst()) return@use false
                val sizeIndex = cursor.getColumnIndex(android.provider.MediaStore.MediaColumns.SIZE)
                val modifiedIndex = cursor.getColumnIndex(modifiedColumn)
                val generationIndex = cursor.getColumnIndex("generation_modified")
                sizeIndex >= 0 && modifiedIndex >= 0 && cursor.getLong(sizeIndex) == source.size &&
                    (if (document) cursor.getLong(modifiedIndex) else app.openbacky.sync.media.MediaStoreCatalog.epochToMillis(cursor.getLong(modifiedIndex))) == source.dateModified &&
                    (source.generation == null || generationIndex >= 0 && cursor.getLong(generationIndex) == source.generation)
            } ?: false
            if (!matches) throw sourceChanged()
        }
        return record
    }

    private suspend fun fail(job: UploadJob, code: NativeErrorCode, retryable: Boolean = false): UploadJob {
        val preferred: UploadJobState = if (retryable) UploadJobState.FAILED_RETRYABLE else code.toJobState()
        val to: UploadJobState = when {
            UploadStateMachine.canTransition(job.state, preferred) -> preferred
            !retryable && UploadStateMachine.canTransition(job.state, UploadJobState.FAILED_PERMANENT) ->
                UploadJobState.FAILED_PERMANENT
            UploadStateMachine.canTransition(job.state, UploadJobState.FAILED_RETRYABLE) ->
                UploadJobState.FAILED_RETRYABLE
            else -> preferred
        }
        tracer.event("failed", mapOf("state" to to.name, "errorCode" to code.name, "confirmedOffset" to job.confirmedOffset))
        return repository.transition(job.id, to, errorCode = code)
    }

    /** A revoked, view-only, archived or deleted album is a lost grant, not a device sign-in problem. */
    private fun albumAccessLost(job: UploadJob, error: ApiException): NativeErrorCode? {
        if (job.destination?.album != true || error.retryable || error.nameInUse) return null
        val lost: Boolean = when (error.status) {
            403 -> error.code == NativeErrorCode.DEVICE_SCOPE_DENIED || error.code == NativeErrorCode.DESTINATION_UNAVAILABLE
            404 -> error.code == null
            409 -> error.code == null
            else -> false
        }
        return if (lost) NativeErrorCode.GRANT_REVOKED else null
    }

    private fun sourceChanged(): ApiException =
        ApiException(0, NativeErrorCode.UPLOAD_SOURCE_CHANGED, false, NativeErrorCode.UPLOAD_SOURCE_CHANGED.name)

    private suspend fun boundary(boundary: TransferBoundary) {
        ensureNotCancelled()
        hook.onBoundary(boundary)
        ensureNotCancelled()
    }

    private suspend fun ensureNotCancelled() {
        val jobId = currentCoroutineContext()[ActiveUpload]?.id ?: return
        if (repository.getJob(jobId)?.state == UploadJobState.CANCELLED) throw DeselectedSourceException()
    }

    private class DeselectedSourceException : Exception()

    private companion object {
        /** Legacy Room rows stored an explicit picked managed root as an unset destination. */
        val MANAGED_ROOT: SyncDestination = SyncDestination(connectorId = null, parentId = null)
    }
}
