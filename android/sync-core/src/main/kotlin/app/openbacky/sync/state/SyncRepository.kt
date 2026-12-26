package app.openbacky.sync.state

import app.openbacky.sync.auth.DeviceCredential
import app.openbacky.sync.auth.DeviceCredentialStore
import app.openbacky.sync.database.DeviceStatusCacheEntity
import app.openbacky.sync.database.DeviceFingerprintEntity
import app.openbacky.sync.database.MatchingCatalogEntity
import app.openbacky.sync.database.BackupMatchResultEntity
import app.openbacky.sync.database.MediaRecordEntity
import app.openbacky.sync.database.SyncDatabase
import app.openbacky.sync.database.SyncDatabaseMigrations
import app.openbacky.sync.database.SyncProfileEntity
import app.openbacky.sync.database.SyncRunEntity
import app.openbacky.sync.database.SyncSettingsEntity
import app.openbacky.sync.database.UploadJobEntity
import app.openbacky.sync.network.RequestCorrelation
import app.openbacky.sync.network.ApiException
import app.openbacky.sync.scheduler.SyncScheduler
import app.openbacky.sync.scheduler.SyncWork
import androidx.room.withTransaction
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.withContext
import kotlinx.coroutines.NonCancellable
import kotlin.coroutines.AbstractCoroutineContextElement
import kotlin.coroutines.CoroutineContext
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

class SyncRepository(
    private val database: SyncDatabase,
    private val clock: SyncClock,
    private val scheduler: SyncScheduler,
    private val credentials: DeviceCredentialStore,
    private val validateOrigin: (String) -> Unit = {},
) {
    private val sessionEpoch = java.util.concurrent.atomic.AtomicLong()
    private val recoverLock: Mutex = Mutex()
    private val sessionLock: Mutex = Mutex()
    @Volatile private var recovered: Boolean = false
    @Volatile private var stopped: Boolean = false
    @Volatile private var stopCode: NativeErrorCode = NativeErrorCode.SYNC_STOPPED

    fun isStopped(): Boolean = stopped

    fun markStopped(code: NativeErrorCode = NativeErrorCode.SYNC_STOPPED) {
        sessionEpoch.incrementAndGet()
        stopped = true
        stopCode = code
        runCatching { scheduler.cancelAll() }
    }

    suspend fun recoverFromProcessDeath() {
        if (recovered) return
        recoverLock.withLock {
            if (recovered) return
            database.jobs().releaseAllClaims()
            recovered = true
        }
    }

    class MatchingSession internal constructor(private val current: () -> Boolean,private val refresh:suspend()->Unit) {
        fun isCurrent() = current()
        fun check() { require(isCurrent()) { "Device connection changed during matching." } }
        suspend fun verify(){check();refresh();check()}
    }

    /** One authenticated snapshot; revocation/profile mutations invalidate the hot-loop guard immediately. */
    suspend fun matchingSession(sessionId: String, origin: String): MatchingSession = sessionLock.withLock {
        ensureOpen()
        val credential=credentials.load();val profile=profileFor(credential)
        require(credential?.deviceSessionId==sessionId && credential.origin==origin && profile?.deviceSessionId==sessionId && profile.origin==origin) { "Device connection changed during matching." }
        val epoch=sessionEpoch.get()
        MatchingSession({ !stopped && sessionEpoch.get()==epoch }) {
            sessionLock.withLock {
                ensureOpen();val current=credentials.load();val live=profileFor(current)
                require(sessionEpoch.get()==epoch && current?.deviceSessionId==sessionId && current.origin==origin && live?.deviceSessionId==sessionId && live.origin==origin) { "Device connection changed during matching." }
            }
        }
    }

    suspend fun getProfile(): SyncProfile? {
        ensureOpen()
        return profileFor(credentials.load())?.toModel()
    }

    private suspend fun profileFor(credential: DeviceCredential?): SyncProfileEntity? =
        if (credential == null) database.profiles().get()
        else database.profiles().getForSession(credential.deviceSessionId, credential.origin)

    private suspend fun hasSession(sessionId: String): Boolean {
        val credential = credentials.load() ?: return false
        return credential.deviceSessionId == sessionId && profileFor(credential) != null
    }

    suspend fun enroll(credential: DeviceCredential) = sessionLock.withLock {
        ensureOpen()
        validateOrigin(credential.origin)
        val profile = SyncProfile(credential.deviceSessionId, credential.origin, credential.deviceSessionId,
            true, credential.createdAt, clock.nowMillis())
        // Both profiles must be readable until the credential changes. A failed
        // credential write can then leave the previous enrollment usable.
        database.profiles().upsert(SyncProfileEntity.from(profile))
        sessionEpoch.incrementAndGet()
        credentials.save(credential)
        database.withTransaction {
            database.deviceStatuses().deleteAll()
            database.backupMatches().deleteAll()
            database.matchingCache().clearFingerprints()
            database.matchingCache().clearCatalogs()
            database.profiles().deleteOthers(profile.id)
        }
    }

    suspend fun upsertProfile(profile: SyncProfile): SyncProfile = sessionLock.withLock {
        ensureOpen()
        require(profile.id.isNotBlank()) { "profile id required" }
        require(profile.origin.isNotBlank()) { "origin required" }
        validateOrigin(profile.origin)
        require(profile.deviceSessionId.isNotBlank()) { "deviceSessionId required" }
        sessionEpoch.incrementAndGet()
        database.withTransaction {
            val previous = profileFor(credentials.load())
            if (previous == null || previous.origin != profile.origin || previous.deviceSessionId != profile.deviceSessionId) {
                database.deviceStatuses().deleteAll()
                database.backupMatches().deleteAll()
            database.matchingCache().clearFingerprints()
            database.matchingCache().clearCatalogs()
            }
            database.profiles().upsert(SyncProfileEntity.from(profile))
            database.profiles().deleteOthers(profile.id)
        }
        profile
    }

    suspend fun getSettings(): SyncSettings {
        ensureOpen()
        return database.settings().get(SyncDatabaseMigrations.SETTINGS_ROW_ID)?.toModel()
            ?: DefaultSyncSettings.VALUE
    }

    suspend fun updateSettings(settings: SyncSettings, scheduleScan: Boolean = true): SyncSettings {
        ensureOpen()
        val saved = if (settings.enabled && settings.baselineAt == null && !settings.includeExisting)
            settings.copy(baselineAt = clock.nowMillis()) else settings
        val cancelled = database.withTransaction {
            val previous = database.settings().get(SyncDatabaseMigrations.SETTINGS_ROW_ID)?.toModel()
                ?: DefaultSyncSettings.VALUE
            val ids = mutableListOf<String>()
            val selected = saved.sourceFolders?.toSet()
            if (selected != null && selected != previous.sourceFolders?.toSet() || saved.mediaTypes.toSet() != previous.mediaTypes.toSet()) {
                for (job in database.jobs().listPendingAutomatic()) {
                    // An entryId means the remote file is already committed; let its album retry finish.
                    if (job.entryId != null) continue
                    val folder = runCatching { org.json.JSONObject(job.organization ?: "").optString("sourceKey") }
                        .getOrNull()?.takeIf { it.isNotBlank() }
                    val kind = when {
                        job.mime?.startsWith("image/") == true -> MediaKind.IMAGE
                        job.mime?.startsWith("video/") == true -> MediaKind.VIDEO
                        else -> MediaKind.DOCUMENT
                    }
                    if ((selected == null || folder == null || folder in selected) && kind in saved.mediaTypes) continue
                    database.jobs().update(job.copy(
                        state = UploadJobState.CANCELLED.name,
                        claimedBy = null,
                        claimedAt = null,
                        updatedAt = clock.nowMillis(),
                    ))
                    ids += job.id
                }
            }
            database.settings().upsert(
                SyncSettingsEntity.from(SyncDatabaseMigrations.SETTINGS_ROW_ID, saved, clock.nowMillis()),
            )
            ids
        }
        cancelled.forEach(scheduler::cancelTransfer)
        if (!saved.paused && saved.enabled) {
            scheduler.schedulePeriodicScan()
            if(scheduleScan) scheduler.scheduleScan(0)
        } else {
            scheduler.cancelPeriodicScan()
        }
        return saved
    }

    suspend fun upsertMediaRecord(record: MediaRecord): MediaRecord {
        ensureOpen()
        require(record.volume.isNotBlank()) { "volume required" }
        require(record.mediaId.isNotBlank()) { "mediaId required" }
        database.media().upsert(MediaRecordEntity.from(record))
        return record
    }

    suspend fun getMediaRecord(volume: String, mediaId: String): MediaRecord? {
        ensureOpen()
        return database.media().get(volume, mediaId)?.toModel()
    }

    suspend fun enqueue(job: NewUploadJob, userInitiated: Boolean = false, reuseComplete: Boolean = true): UploadJob =
        checkNotNull(enqueueJob(job, userInitiated, null, reuseComplete))

    /** Serialize checked device imports with logout/enrollment and insert their source atomically. */
    suspend fun enqueueDeviceMedia(job: NewUploadJob, record: MediaRecord, deviceSessionId: String, userInitiated: Boolean, reuseComplete: Boolean = false): UploadJob = sessionLock.withLock {
        require(deviceSessionId.isNotBlank()) { "Reconnect this device before uploading." }
        checkNotNull(enqueueJob(job, userInitiated, null, reuseComplete=reuseComplete, deviceSessionId=deviceSessionId, mediaRecord=record))
    }

    /** Rechecks the current selection atomically with insertion when a scan overlaps settings changes. */
    suspend fun enqueueAutomatic(job: NewUploadJob, sourceFolderKey: String, allowCancelled: Boolean = false): UploadJob? {
        require(sourceFolderKey.isNotBlank())
        return enqueueJob(job, userInitiated = false, sourceFolderKey = sourceFolderKey, allowCancelled = allowCancelled)
    }

    private suspend fun enqueueJob(job: NewUploadJob, userInitiated: Boolean, sourceFolderKey: String?, reuseComplete: Boolean = true,
        deviceSessionId: String? = null, mediaRecord: MediaRecord? = null, allowCancelled: Boolean = false): UploadJob? {
        ensureOpen()
        require(job.id.isNotBlank()) { "upload id required" }
        require(
            job.initialState == UploadJobState.DISCOVERED || job.initialState == UploadJobState.QUEUED,
        ) { "new jobs must start DISCOVERED or QUEUED" }
        val signature: String = job.source.encode()
        val mediaKey: String = job.source.mediaKey()
        val created: UploadJob? = database.withTransaction {
            if (deviceSessionId != null) require(hasSession(deviceSessionId)) { "Device connection changed. Refresh before uploading." }
            if (sourceFolderKey != null) {
                val current = database.settings().get(SyncDatabaseMigrations.SETTINGS_ROW_ID)?.toModel()
                    ?: DefaultSyncSettings.VALUE
                val kind = when {
                    job.source.mime?.startsWith("image/") == true -> MediaKind.IMAGE
                    job.source.mime?.startsWith("video/") == true -> MediaKind.VIDEO
                    else -> MediaKind.DOCUMENT
                }
                if (!current.enabled || current.paused ||
                    kind !in current.mediaTypes ||
                    (current.sourceFolders != null && sourceFolderKey !in current.sourceFolders)) {
                    return@withTransaction null
                }
            }
            if (sourceFolderKey != null && !allowCancelled && database.settings().get(SyncDatabaseMigrations.SETTINGS_ROW_ID)?.includeExisting != true) {
                val cancelled = database.jobs().localCandidates(mediaKey, job.source.encode())
                    .any { it.toModel().localSource() == job.source && it.state == UploadJobState.CANCELLED.name }
                if (cancelled) return@withTransaction null
            }
            val localSource = if (isPickedMediaKey(mediaKey)) runCatching {
                org.json.JSONObject(job.organization ?: "").optString("localSource").takeIf { it.isNotBlank() }?.let(SourceSignature::decode)
            }.getOrNull() else job.source
            // Join manual imports and automatic backup atomically: a simultaneous scan cannot duplicate them.
            val linked = localSource?.let { source -> database.jobs().localCandidates(source.mediaKey(), source.encode()).firstOrNull { row ->
                val previous = row.toModel()
                previous.localSource() == source && previous.state != UploadJobState.CANCELLED &&
                    previous.state != UploadJobState.FAILED_PERMANENT &&
                    (reuseComplete || previous.state != UploadJobState.COMPLETE) &&
                    (!isPickedMediaKey(mediaKey) || previous.destination == job.destination && runCatching {
                        val before = org.json.JSONObject(previous.organization ?: "{}")
                        val after = org.json.JSONObject(job.organization ?: "{}")
                        before.optBoolean("preserveFolders") == after.optBoolean("preserveFolders") &&
                            before.optBoolean("createAlbums") == after.optBoolean("createAlbums")
                    }.getOrDefault(false))
            } }
            val existing: UploadJobEntity? = linked ?: database.jobs().findActive(mediaKey, signature)
                ?: if (reuseComplete) database.jobs().findComplete(mediaKey, signature) else null
            if (existing != null) return@withTransaction existing.toModel()
            val now: Long = clock.nowMillis()
            val entity = UploadJobEntity(
                id = job.id,
                mediaKey = mediaKey,
                sourceSignature = signature,
                state = job.initialState.name,
                confirmedOffset = 0,
                size = job.source.size,
                mime = job.source.mime,
                attempts = 0,
                nextAttemptAt = null,
                destinationConnectorId = job.destination?.connectorId,
                destinationParentId = job.destination?.parentId,
                entryId = null,
                errorCode = null,
                claimedBy = null,
                claimedAt = null,
                createdAt = now,
                updatedAt = now,
                completedAt = null,
                organization = job.organization,
                destinationConfigured = job.destination != null,
                destinationAlbumId = job.destination?.albumId,
                destinationAlbumShareId = job.destination?.albumShareId,
            )
            mediaRecord?.let { database.media().upsert(MediaRecordEntity.from(it)) }
            database.jobs().insert(entity)
            entity.toModel()
        }
        if (created != null && created.id != job.id && userInitiated) {
            if (created.state == UploadJobState.FAILED_RETRYABLE || created.state == UploadJobState.BLOCKED_PERMISSION || created.state == UploadJobState.NEEDS_DESTINATION)
                return transition(created.id, UploadJobState.QUEUED)
            if (created.state == UploadJobState.QUEUED) scheduleTransfer(created.id, created.mediaKey, 0)
        }
        if (created != null && created.id == job.id && created.state == UploadJobState.QUEUED) {
            if (userInitiated && isPickedMediaKey(created.mediaKey)) {
                scheduler.scheduleUserPickedTransfer(SyncWork.QUEUE_JOB_ID)
            } else {
                scheduleTransfer(created.id, created.mediaKey, 0)
            }
        }
        return created
    }

    private class EnqueueBatch : AbstractCoroutineContextElement(Key) {
        companion object Key : CoroutineContext.Key<EnqueueBatch>
        var automatic = false
    }

    /** Commit a small discovery batch before waking the queue; no scheduler calls escape a rollback. */
    suspend fun <T> withAutomaticBatch(block: suspend () -> T): T {
        val batch = EnqueueBatch()
        val result = withContext(batch) { database.withTransaction { block() } }
        if (batch.automatic) withContext(NonCancellable) { scheduler.scheduleTransfer(SyncWork.QUEUE_JOB_ID, 0) }
        return result
    }

    private suspend fun scheduleTransfer(jobId: String, mediaKey: String, delayMs: Long) {
        val batch = currentCoroutineContext()[EnqueueBatch]
        if (batch != null && !isPickedMediaKey(mediaKey) && delayMs == 0L) { batch.automatic = true; return }

        if (isPickedMediaKey(mediaKey)) scheduler.schedulePickedTransfer(jobId, delayMs)
        else scheduler.scheduleTransfer(jobId, delayMs)
    }

    suspend fun transition(
        jobId: String,
        to: UploadJobState,
        errorCode: NativeErrorCode? = null,
        entryId: String? = null,
    ): UploadJob {
        ensureOpen()
        val result = database.withTransaction {
            val current: UploadJobEntity = requireJob(jobId)
            val from: UploadJobState = UploadJobState.valueOf(current.state)
            UploadStateMachine.requireTransition(from, to)
            val now: Long = clock.nowMillis()
            val attempts: Int = if (to == UploadJobState.FAILED_RETRYABLE) current.attempts + 1 else current.attempts
            val nextAttemptAt: Long? = when (to) {
                UploadJobState.FAILED_RETRYABLE -> now + retryBackoffMs(attempts)
                UploadJobState.QUEUED -> null
                else -> current.nextAttemptAt
            }
            val mappedError: NativeErrorCode? = when (to) {
                UploadJobState.QUEUED, UploadJobState.CREATING_SESSION, UploadJobState.UPLOADING_PARTS, UploadJobState.COMPLETING, UploadJobState.COMPLETE -> null
                else -> errorCode ?: current.errorCode?.let { NativeErrorCode.valueOf(it) }
            }
            val updated: UploadJobEntity = current.copy(
                state = to.name,
                attempts = attempts,
                nextAttemptAt = nextAttemptAt,
                errorCode = mappedError?.name,
                entryId = entryId ?: current.entryId,
                claimedBy = if (UploadStateMachine.isInFlight(to)) current.claimedBy else null,
                claimedAt = if (UploadStateMachine.isInFlight(to)) current.claimedAt else null,
                completedAt = if (to == UploadJobState.COMPLETE) now else current.completedAt,
                updatedAt = now,
            )
            database.jobs().update(updated)
            updated.toModel()
        }
        if (to == UploadJobState.QUEUED) scheduleTransfer(jobId, result.mediaKey, 0)
        if (to == UploadJobState.FAILED_RETRYABLE) scheduleTransfer(jobId, result.mediaKey,
            ((result.nextAttemptAt ?: clock.nowMillis()) - clock.nowMillis()).coerceAtLeast(1))
        return result
    }

    /** Remember server confirmation before optional album membership; retries no longer need the phone file. */
    suspend fun persistCommittedEntry(jobId: String, entryId: String) {
        ensureOpen()
        database.withTransaction {
            val current = requireJob(jobId)
            require(current.state == UploadJobState.COMPLETING.name)
            require(entryId.isNotBlank())
            database.jobs().update(current.copy(entryId = entryId, updatedAt = clock.nowMillis()))
        }
    }

    suspend fun claimJob(jobId: String, workerId: String, from: UploadJobState, to: UploadJobState): JobClaim? {
        ensureOpen()
        require(workerId.isNotBlank()) { "workerId required" }
        if (from != to) UploadStateMachine.requireTransition(from, to)
        val now: Long = clock.nowMillis()
        val updated: Int = database.jobs().tryClaim(jobId, workerId, from.name, to.name, now)
        if (updated != 1) return null
        val job: UploadJob = requireJob(jobId).toModel()
        return JobClaim(job = job, workerId = workerId, claimedAt = now)
    }

    suspend fun claimNext(workerId: String, scope: ClaimScope = ClaimScope.ALL): JobClaim? {
        ensureOpen()
        detectCorruptQueue()
        if (stopped) throw SyncStoppedException(stopCode)
        for (candidate in database.jobs().claimCandidates(clock.nowMillis(), scope == ClaimScope.PICKED, getSettings().sourceFolders != null)) {
            if (scope == ClaimScope.PICKED && !isPickedMediaKey(candidate.mediaKey)) continue
            if (candidate.organization == null && !isPickedMediaKey(candidate.mediaKey) &&
                getSettings().sourceFolders != null) continue
            val state: UploadJobState = runCatching { UploadJobState.valueOf(candidate.state) }.getOrNull()
                ?: run { markStopped(); continue }
            val target: UploadJobState = when (state) {
                UploadJobState.QUEUED -> UploadJobState.CREATING_SESSION
                UploadJobState.CREATING_SESSION, UploadJobState.UPLOADING_PARTS, UploadJobState.COMPLETING -> state
                UploadJobState.FAILED_RETRYABLE -> {
                    // Claim and clear the expired backoff together. A competing drain cannot take it twice.
                    val now = clock.nowMillis()
                    val retry = database.withTransaction {
                        if (database.jobs().requeueDueRetry(candidate.id, now) == 0) null
                        else claimJob(candidate.id, workerId, UploadJobState.QUEUED, UploadJobState.CREATING_SESSION)
                    }
                    if (retry != null) return retry
                    continue
                }
                else -> continue
            }
            val claim: JobClaim? = claimJob(candidate.id, workerId, state, target)
            if (claim != null) return claim
        }
        return null
    }

    suspend fun releaseWorkerClaims(workerId: String) { database.jobs().releaseWorkerClaims(workerId) }

    suspend fun releaseClaim(jobId: String, workerId: String) {
        ensureOpen()
        database.jobs().releaseClaim(jobId, workerId)
    }

    suspend fun persistConfirmedOffset(jobId: String, offset: Long) {
        ensureOpen()
        require(offset >= 0) { "confirmed offset must be >= 0" }
        val current: UploadJobEntity = requireJob(jobId)
        database.jobs().persistConfirmedOffset(jobId, offset, clock.nowMillis())
        check(current.id == jobId)
    }

    /** A full-byte comparison found an existing remote copy. This is a receipt, never scheduled work. */
    suspend fun recordVerifiedCopy(source: SourceSignature, entryId: String, destination: SyncDestination, deviceSessionId: String): UploadJob =
        recordVerifiedCopies(listOf(VerifiedCopy(source, entryId, destination)), deviceSessionId).single()

    data class VerifiedCopy(val source: SourceSignature, val entryId: String, val destination: SyncDestination)

    /** One transaction for a batch of verified copies, so a cold match scan does not pay a lock and commit per file. */
    suspend fun recordVerifiedCopies(copies: List<VerifiedCopy>, deviceSessionId: String): List<UploadJob> = sessionLock.withLock {
        ensureOpen()
        database.withTransaction {
            require(hasSession(deviceSessionId)) { "Device connection changed during verification." }
            val now = clock.nowMillis()
            copies.map { (source, entryId, destination) ->
                val id = java.util.UUID.randomUUID().toString()
                val organization = org.json.JSONObject().put("localSource", source.encode()).put("verifiedCopy", true).toString()
                val receipt = UploadJobEntity(id, mediaKey(PICKED_VOLUME, id), source.copy(volume=PICKED_VOLUME,mediaId=id).encode(),
                    UploadJobState.COMPLETE.name, source.size, source.size, source.mime, 0, null,
                    destination.connectorId, destination.parentId, entryId, null, null, null, now, now, now, organization, true)
                database.jobs().insert(receipt)
                receipt.toModel()
            }
        }
    }

    suspend fun cachedDeviceStatuses(accountId: String, keys: List<String>): List<DeviceStatusCacheEntity> = sessionLock.withLock {
        ensureOpen()
        val credential = credentials.load() ?: return@withLock emptyList()
        val profile = profileFor(credential) ?: return@withLock emptyList()
        val now = clock.nowMillis()
        keys.chunked(500).flatMap { batch ->
            database.deviceStatuses().get(accountId, profile.origin, profile.deviceSessionId, batch,
                now - app.openbacky.sync.media.BackupMatchEngine.MAX_AGE_MS,
                now - app.openbacky.sync.media.BackupMatchEngine.MISSING_MAX_AGE_MS, now)
        }
    }

    suspend fun cacheDeviceStatuses(items: List<DeviceStatusCacheEntity>) = sessionLock.withLock {
        ensureOpen()
        database.withTransaction {
            val credential = credentials.load()
            val profile = profileFor(credential)
            require(profile != null && credential != null) { "Device connection changed during status check." }
            require(items.size in 1..100 && items.all { it.accountId.isNotBlank() && it.accountId.length <= 200 &&
                it.origin == profile.origin && it.deviceSessionId == profile.deviceSessionId &&
                it.origin == credential.origin && it.deviceSessionId == credential.deviceSessionId }) { "Device connection changed during status check." }
            val now = clock.nowMillis()
            database.deviceStatuses().prune(now - app.openbacky.sync.media.BackupMatchEngine.MAX_AGE_MS, now - app.openbacky.sync.media.BackupMatchEngine.MISSING_MAX_AGE_MS, now)
            database.deviceStatuses().upsert(items.map { it.copy(checkedAt = now) })
        }
    }

    suspend fun localUploadHistory(): List<UploadJob> {
        ensureOpen()
        return database.jobs().listAll().map { it.toModel() }
    }

    suspend fun completedSources(entryId: String): List<SourceSignature> {
        ensureOpen()
        return database.jobs().completedSources(entryId).map(SourceSignature::decode)
    }

    suspend fun matchingFingerprints(account:String):List<DeviceFingerprintEntity> = sessionLock.withLock {
        ensureOpen();val c=credentials.load();val p=profileFor(c)?:return@withLock emptyList()
        database.matchingCache().fingerprints(account,p.origin,p.deviceSessionId)
    }
    suspend fun saveMatchingFingerprints(items:List<DeviceFingerprintEntity>) = sessionLock.withLock {
        ensureOpen();val c=credentials.load();val p=profileFor(c)
        require(c!=null && p!=null && items.size in 1..100 && items.all { it.accountId.isNotBlank() && it.accountId.length<=200 && it.origin==c.origin && it.deviceSessionId==c.deviceSessionId && it.origin==p.origin && it.deviceSessionId==p.deviceSessionId && it.fingerprint.matches(Regex("[a-f0-9]{64}")) }) { "Device connection changed during matching." }
        database.matchingCache().saveFingerprints(items)
    }
    suspend fun matchingCatalog(account:String):MatchingCatalogEntity? = sessionLock.withLock {
        ensureOpen();val c=credentials.load();val p=profileFor(c)?:return@withLock null
        database.matchingCache().catalog(account,p.origin,p.deviceSessionId)
    }
    suspend fun saveMatchingCatalog(value:MatchingCatalogEntity) = sessionLock.withLock {
        ensureOpen();val c=credentials.load();val p=profileFor(c)
        require(c!=null && p!=null && value.accountId.isNotBlank() && value.accountId.length<=200 && value.entries.length<=500_000 && value.revision.matches(Regex("[a-f0-9]{64}")) && value.origin==c.origin && value.deviceSessionId==c.deviceSessionId && value.origin==p.origin && value.deviceSessionId==p.deviceSessionId) { "Device connection changed during matching." }
        database.matchingCache().saveCatalog(value)
    }

    suspend fun backupMatchResults(accountId: String): List<BackupMatchResultEntity> = sessionLock.withLock {
        ensureOpen()
        val credential = credentials.load() ?: return@withLock emptyList()
        val profile = profileFor(credential) ?: return@withLock emptyList()
        database.backupMatches().list(accountId, profile.origin, profile.deviceSessionId)
    }

    suspend fun saveBackupMatchResults(items: List<BackupMatchResultEntity>) = sessionLock.withLock {
        ensureOpen()
        val credential = credentials.load()
        val profile = profileFor(credential)
        require(credential != null && profile != null && items.size in 1..100 && items.all {
            it.accountId.isNotBlank() && it.accountId.length <= 200 && it.deviceSessionId == profile.deviceSessionId &&
                it.origin == profile.origin && it.deviceSessionId == credential.deviceSessionId && it.origin == credential.origin &&
                (it.entryId == null) == (it.entryRevision == null)
        }) { "Device connection changed during matching." }
        database.backupMatches().upsert(items)
    }

    suspend fun listMediaRecords(): List<MediaRecord> {
        ensureOpen()
        return database.media().listAll().map { it.toModel() }
    }

    suspend fun previousBackup(job: UploadJob): UploadJob? {
        ensureOpen()
        return database.jobs().previousBackup(job.mediaKey, job.size, job.mime)?.toModel()
    }

    /** Keep the original upload receipt when a new MediaStore revision has the same verified bytes. */
    suspend fun reuseVerifiedBackup(claim: JobClaim, previous: UploadJob, sessionId: String): UploadJob = sessionLock.withLock {
        ensureOpen()
        database.withTransaction {
            if (!hasSession(sessionId)) throw CancellationException("Device connection changed during verification.")
            val pending = requireJob(claim.job.id)
            if (pending.claimedBy != claim.workerId || pending.state != UploadJobState.CREATING_SESSION.name) {
                return@withTransaction pending.toModel()
            }
            val receipt = requireJob(previous.id)
            check(receipt.state == UploadJobState.COMPLETE.name && receipt.entryId == previous.entryId &&
                receipt.mediaKey == pending.mediaKey && receipt.size == pending.size)
            val updated = receipt.copy(sourceSignature = pending.sourceSignature,
                localSourceSignature = pending.sourceSignature, updatedAt = clock.nowMillis())
            database.jobs().update(updated)
            database.jobs().delete(pending)
            updated.toModel()
        }
    }

    suspend fun listActiveJobsForMedia(mediaKey: String): List<UploadJob> {
        ensureOpen()
        return database.jobs().listActiveByMediaKey(mediaKey).map { it.toModel() }
    }

    /** Classify jobs created before source folders were stored on every upload. */
    suspend fun classifyLegacyAutomaticJobs(mediaKey: String, sourceKey: String, organization: String) {
        ensureOpen()
        database.withTransaction {
            val selected = database.settings().get(SyncDatabaseMigrations.SETTINGS_ROW_ID)
                ?.toModel()?.sourceFolders?.toSet()
            for (job in database.jobs().listActiveByMediaKey(mediaKey)) {
                if (job.organization != null || job.entryId != null) continue
                if (selected != null && sourceKey !in selected) {
                    database.jobs().update(job.copy(state = UploadJobState.CANCELLED.name,
                        claimedBy = null, claimedAt = null, updatedAt = clock.nowMillis()))
                } else {
                    database.jobs().update(job.copy(organization = organization, updatedAt = clock.nowMillis()))
                }
            }
        }
    }

    suspend fun listJobs(query: JobQuery = JobQuery()): JobPage {
        ensureOpen()
        detectCorruptQueue()
        if (stopped) return JobPage(jobs = emptyList(), nextCursor = null)
        val limit: Int = query.limit.coerceIn(1, 200)
        val states: List<String> = (query.states ?: UploadJobState.entries.toList()).map { it.name }
        val (afterCreatedAt: Long, afterId: String) = decodeCursor(query.cursor)
        val rows: List<UploadJob> = database.jobs().page(states, afterCreatedAt, afterId, limit + 1, query.updatedAfter).mapNotNull { toSafeJob(it) }
        val page: List<UploadJob> = rows.take(limit)
        val next: String? = if (rows.size > limit) encodeCursor(page.last()) else null
        return JobPage(jobs = page.map { job ->
            val name = database.media().get(job.source.volume, job.source.mediaId)?.displayName
            job.toSummary().copy(name = name?.takeIf { it.isNotBlank() })
        }, nextCursor = next)
    }

    /** Current runnable jobs plus the notification batch's completed or blocked jobs. */
    suspend fun notificationJobs(batchIds: Set<String>): List<UploadJobSummary> {
        ensureOpen()
        detectCorruptQueue()
        if (stopped) return emptyList()
        val candidates = database.jobs().listNotificationCandidates()
        val candidateIds = candidates.mapTo(mutableSetOf()) { it.id }
        val previous = mutableListOf<UploadJobEntity>()
        for (ids in (batchIds - candidateIds).toList().chunked(400)) previous += database.jobs().getBatch(ids)
        return (candidates + previous).sortedWith(compareBy<UploadJobEntity> { it.createdAt }.thenBy { it.id })
            .mapNotNull { toSafeJob(it)?.toSummary() }
    }

    data class ProgressChanges(val revision:Long,val reset:Boolean,val jobs:List<UploadJobSummary>,val removed:Set<String>)
    suspend fun progressChanges(after:Long?, batchIds:Set<String>): ProgressChanges {
        ensureOpen()
        return database.withTransaction {
            val revision=database.jobs().progressRevision() ?: 0L
            if(after == null || after > revision || after < revision-app.openbacky.sync.database.UploadProgressJournal.WINDOW) {
                ProgressChanges(revision,true,notificationJobs(batchIds),emptySet())
            } else {
                val ids=database.jobs().progressChangedIds(after)
                val rows=ids.chunked(400).flatMap { database.jobs().getBatch(it) }
                val jobs=rows.mapNotNull { toSafeJob(it)?.toSummary() }
                ProgressChanges(revision,false,jobs,ids.toSet()-rows.map { it.id }.toSet())
            }
        }
    }

    suspend fun actionableQueue(): List<UploadJob> {
        ensureOpen()
        return database.jobs().listActionable(clock.nowMillis()).mapNotNull { toSafeJob(it) }
    }

    suspend fun getJob(jobId: String): UploadJob? {
        ensureOpen()
        return database.jobs().get(jobId)?.let { toSafeJob(it) }
    }

    suspend fun hasActionablePicked(): Boolean {
        ensureOpen()
        return database.jobs().listActionable(clock.nowMillis()).any { isPickedMediaKey(it.mediaKey) }
    }

    suspend fun counts(backupOnly: Boolean = false): SyncCounts {
        ensureOpen()
        suspend fun count(states: List<String>): Int = if (backupOnly) database.jobs().countBackupIn(states) else database.jobs().countIn(states)
        val queuedStates = listOf(UploadJobState.DISCOVERED.name, UploadJobState.QUEUED.name)
        val queue = if (backupOnly) null else database.jobs().summarizeQueue(queuedStates)
        val queuedLive: Int = queue?.count ?: count(queuedStates)
        val waitingState: Int = count(listOf(UploadJobState.WAITING_CONSTRAINTS.name))
        val deferred: Boolean = scheduler.constraintDeferred()
        return SyncCounts(
            queued = if (deferred) 0 else queuedLive,
            queuedBytes = queue?.let { if (deferred) 0L else it.bytes },
            active = count(
                listOf(
                    UploadJobState.CREATING_SESSION.name,
                    UploadJobState.UPLOADING_PARTS.name,
                    UploadJobState.COMPLETING.name,
                ),
            ),
            complete = count(listOf(UploadJobState.COMPLETE.name)),
            waiting = waitingState + if (deferred) queuedLive else 0,
            blocked = count(
                listOf(
                    UploadJobState.BLOCKED_PERMISSION.name,
                    UploadJobState.BLOCKED_AUTH.name,
                    UploadJobState.NEEDS_DESTINATION.name,
                ),
            ),
            failed = count(
                listOf(UploadJobState.FAILED_RETRYABLE.name, UploadJobState.FAILED_PERMANENT.name),
            ),
        )
    }

    suspend fun snapshot(): LocalSyncSnapshot {
        if (stopped) return stoppedSnapshot()
        return try {
            liveSnapshot()
        } catch (error: CancellationException) {
            throw error
        } catch (_: Exception) {
            if (!stopped) markStopped()
            stoppedSnapshot()
        }
    }

    suspend fun diagnostics(pushMode: String? = null, pushRegistered: Boolean? = null): DiagnosticExport {
        if (stopped) return DiagnosticExport.empty(clock.nowMillis(), stopCode).copy(
            pushMode = pushMode,
            pushRegistered = pushRegistered,
            requestIds = RequestCorrelation.recent(),
        )
        return try {
            ensureOpen()
            val snapshot: LocalSyncSnapshot = liveSnapshot()
            val latest: List<app.openbacky.sync.database.SyncRunEntity> = database.runs().latest(1)
            val lastRun = latest.firstOrNull()?.toModel()
            DiagnosticExport(
                contractVersion = 1,
                generatedAt = clock.nowMillis(),
                enrolled = snapshot.enrolled,
                enabled = snapshot.settings.enabled,
                paused = snapshot.settings.paused,
                stopped = false,
                lastRunAt = snapshot.lastRunAt,
                lastErrorCode = snapshot.lastErrorCode,
                counts = snapshot.counts,
                discovered = lastRun?.discovered ?: 0,
                confirmedBytes = database.jobs().sumConfirmedOffset(),
                retriesByCategory = database.jobs().countsByError().associate { it.name to it.total },
                blockedByState = database.jobs().countsByState()
                    .filter { it.name in BLOCKED_STATES }
                    .associate { it.name to it.total },
                lastReconciliationAt = lastRun?.finishedAt ?: lastRun?.startedAt,
                pushMode = pushMode,
                pushRegistered = pushRegistered,
                requestIds = RequestCorrelation.recent(),
            )
        } catch (error: CancellationException) {
            throw error
        } catch (_: Exception) {
            markStopped()
            DiagnosticExport.empty(clock.nowMillis(), stopCode).copy(
                pushMode = pushMode,
                pushRegistered = pushRegistered,
            )
        }
    }

    suspend fun recordRun(run: NewSyncRun): SyncRun {
        ensureOpen()
        val entity = SyncRunEntity(
            id = run.id,
            reason = run.reason,
            startedAt = run.startedAt,
            finishedAt = run.finishedAt,
            discovered = run.discovered,
            queued = run.queued,
            completed = run.completed,
            failed = run.failed,
            blocked = run.blocked,
            sanitizedOutcome = DiagnosticSanitizer.encode(run.diagnostics),
        )
        database.runs().insert(entity)
        database.runs().pruneKeepingLatest(SyncDatabaseMigrations.MAX_SYNC_RUNS)
        return entity.toModel()
    }

    suspend fun prune() {
        ensureOpen()
        database.runs().pruneKeepingLatest(SyncDatabaseMigrations.MAX_SYNC_RUNS)
        database.jobs().deleteOldCancelled(clock.nowMillis() - SyncDatabaseMigrations.CANCELLED_RETENTION_MS)
    }

    suspend fun saveCredential(credential: DeviceCredential) = sessionLock.withLock {
        ensureOpen()
        validateOrigin(credential.origin)
        sessionEpoch.incrementAndGet()
        credentials.save(credential)
    }

    suspend fun loadCredential(): DeviceCredential? { ensureOpen(); return credentials.load() }

    fun sanitizeDiagnostics(raw: Map<String, Any?>): Map<String, Any?> = DiagnosticSanitizer.sanitize(raw)

    /**
     * What a plain sign-out can keep, read even when sync has stopped: the profile, the settings, and the Auto
     * Backup uploads not yet committed (oldest first) for the current destination. BackupResume checks the
     * profile against the owner the server named at activation before keeping anything.
     */
    suspend fun signOutSnapshot(): SignOutSnapshot = sessionLock.withLock {
        val profile = (runCatching { profileFor(credentials.load()) }.getOrNull() ?: database.profiles().get())?.toModel()
        val settings = database.settings().get(SyncDatabaseMigrations.SETTINGS_ROW_ID)?.toModel() ?: DefaultSyncSettings.VALUE
        val destination = settings.destination
        val pending = database.jobs().listPendingAutomatic()
            .filter { it.entryId == null && it.state != UploadJobState.FAILED_PERMANENT.name }
            .filter { job -> (job.destinationConnectorId == null && job.destinationParentId == null) ||
                (destination != null && job.destinationConnectorId == destination.connectorId && job.destinationParentId == destination.parentId) }
            .sortedWith(compareBy({ it.createdAt }, { it.id }))
            .mapNotNull { job ->
                val sourceKey = runCatching { org.json.JSONObject(job.organization ?: "").optString("sourceKey") }.getOrNull()?.takeIf { it.isNotBlank() }
                sourceKey?.let { PendingAutomatic(job.sourceSignature, job.organization, it) }
            }
        SignOutSnapshot(profile, settings, pending)
    }

    suspend fun clearControlledState() = sessionLock.withLock {
        sessionEpoch.incrementAndGet()
        runCatching {
            recoverFromProcessDeath()
            database.withTransaction {
                database.deviceStatuses().deleteAll()
                database.backupMatches().deleteAll()
            database.matchingCache().clearFingerprints()
            database.matchingCache().clearCatalogs()
                database.jobs().deleteAll()
                database.media().deleteAll()
                database.runs().deleteAll()
                database.settings().deleteAll()
                database.profiles().deleteAll()
            }
        }
        sessionEpoch.incrementAndGet()
        credentials.clear()
        scheduler.cancelAll()
        stopped = false
    }

    private suspend fun ensureOpen() {
        if (stopped) throw SyncStoppedException(stopCode)
        try {
            recoverFromProcessDeath()
            val credential = credentials.load()
            credential?.let { validateOrigin(it.origin) }
            (profileFor(credential) ?: database.profiles().get())?.let { validateOrigin(it.origin) }
        } catch (error: CancellationException) {
            // A cancelled worker/status caller does not invalidate shared backup state.
            throw error
        } catch (error: ApiException) {
            markStopped(error.code ?: NativeErrorCode.SYNC_STOPPED)
            throw SyncStoppedException(stopCode)
        } catch (_: Exception) {
            markStopped()
            throw SyncStoppedException(stopCode)
        }
    }

    private suspend fun liveSnapshot(): LocalSyncSnapshot {
        ensureOpen()
        detectCorruptQueue()
        if (stopped) throw SyncStoppedException(stopCode)
        val credential: DeviceCredential? = credentials.load()
        val profile: SyncProfile? = profileFor(credential)?.toModel()
        val lastRun: SyncRun? = database.runs().latest(1).firstOrNull()?.toModel()
        val lastJobError: NativeErrorCode? = database.jobs().latestError()?.let { raw -> NativeErrorCode.entries.firstOrNull { it.name == raw } }
        return LocalSyncSnapshot(
            enrolled = credential != null && profile != null,
            origin = profile?.origin,
            deviceSessionId = profile?.deviceSessionId,
            settings = getSettings(),
            counts = counts(),
            lastRunAt = lastRun?.finishedAt ?: lastRun?.startedAt,
            lastErrorCode = lastRun?.sanitizedOutcome?.let { outcomeError(it) } ?: lastJobError,
            stopped = false,
        )
    }

    private suspend fun stoppedSnapshot(): LocalSyncSnapshot {
        val credential: DeviceCredential? = runCatching { credentials.load() }.getOrNull()
        val profile: SyncProfile? = runCatching { profileFor(credential)?.toModel() }.getOrNull()
        return LocalSyncSnapshot(
            enrolled = credential != null && profile != null,
            origin = profile?.origin,
            deviceSessionId = profile?.deviceSessionId ?: credential?.deviceSessionId,
            settings = runCatching { getSettings() }.getOrDefault(DefaultSyncSettings.VALUE.copy(paused = true)),
            counts = SyncCounts(0, 0, 0, 0, 0, 0),
            lastRunAt = null,
            lastErrorCode = stopCode,
            stopped = true,
        )
    }

    private fun toSafeJob(entity: UploadJobEntity): UploadJob? {
        val model: UploadJob? = runCatching { entity.toModel() }.getOrNull()
        if (model == null) markStopped()
        return model
    }

    private suspend fun detectCorruptQueue() {
        if (stopped) return
        val knownStates: Set<String> = UploadJobState.entries.map { it.name }.toSet()
        if (database.jobs().countsByState().any { it.name !in knownStates }) {
            markStopped()
            return
        }
        val knownErrors: Set<String> = NativeErrorCode.entries.map { it.name }.toSet() + setOf("UNKNOWN")
        if (database.jobs().countsByError().any { it.name.isNotEmpty() && it.name !in knownErrors }) {
            markStopped()
        }
    }

    private suspend fun requireJob(jobId: String): UploadJobEntity =
        database.jobs().get(jobId) ?: error("Unknown upload job $jobId")

    companion object {
        private val BLOCKED_STATES: Set<String> = setOf(
            UploadJobState.BLOCKED_PERMISSION.name,
            UploadJobState.BLOCKED_AUTH.name,
            UploadJobState.NEEDS_DESTINATION.name,
        )

        fun retryBackoffMs(attempts: Int): Long {
            val shift: Int = (attempts - 1).coerceIn(0, 8)
            return (30_000L shl shift).coerceAtMost(6L * 60 * 60 * 1000)
        }

        fun encodeCursor(job: UploadJob): String = "${job.createdAt}:${job.id}"

        fun decodeCursor(cursor: String?): Pair<Long, String> {
            if (cursor.isNullOrBlank()) return -1L to ""
            val split: Int = cursor.indexOf(':')
            require(split > 0) { "invalid job cursor" }
            return cursor.substring(0, split).toLong() to cursor.substring(split + 1)
        }

        private fun outcomeError(outcome: String): NativeErrorCode? {
            val match: MatchResult = Regex("\"errorCode\":\"([A-Z_]+)\"").find(outcome) ?: return null
            return runCatching { NativeErrorCode.valueOf(match.groupValues[1]) }.getOrNull()
        }
    }
}
