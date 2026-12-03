package app.openbacky.sync.state

import app.openbacky.sync.auth.DeviceCredential
import app.openbacky.sync.auth.DeviceCredentialStore
import app.openbacky.sync.auth.InMemoryDeviceCredentialStore
import app.openbacky.sync.scheduler.SyncScheduler
import app.openbacky.sync.testContext
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.File
import java.util.UUID
import java.util.concurrent.CyclicBarrier
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

@RunWith(RobolectricTestRunner::class)
class SyncRepositoryTest {
    private fun memory(credentials: InMemoryDeviceCredentialStore = InMemoryDeviceCredentialStore()) =
        SyncEnvironment.inMemory(testContext(), credentials = credentials)

    @Test fun explicitExistingScanCanSuppressImmediateSettingsScanWithoutLosingPeriodicRecovery() = runBlocking {
        memory().use { env ->
            val settings=env.repository.getSettings().copy(enabled=true,paused=false)
            env.repository.updateSettings(settings,scheduleScan=false)
            assertTrue(env.scheduler.periodicScanScheduled)
            assertTrue(env.scheduler.scheduled.none { it.kind==app.openbacky.sync.scheduler.ScheduleKind.SCAN })
            env.repository.updateSettings(settings)
            assertEquals(1,env.scheduler.scheduled.count { it.kind==app.openbacky.sync.scheduler.ScheduleKind.SCAN })
        }
    }

    @Test fun automaticBatchesScheduleOnlyAfterCommitAndRollbackCleanly(): Unit = runBlocking {
        memory().use { env ->
            env.repository.withAutomaticBatch {
                repeat(32) { env.repository.enqueue(sampleJob(id="batch-$it",mediaId="$it",state=UploadJobState.QUEUED)) }
                assertTrue(env.scheduler.scheduled.isEmpty())
            }
            assertEquals(1,env.scheduler.scheduled.size)
            assertEquals(32,env.repository.actionableQueue().size)
            try {
                env.repository.withAutomaticBatch {
                    env.repository.enqueue(sampleJob(id="rollback",mediaId="rollback",state=UploadJobState.QUEUED))
                    error("rollback")
                }
            } catch (_: IllegalStateException) {}
            assertNull(env.repository.getJob("rollback"))
            assertEquals(1,env.scheduler.scheduled.size)
        }
    }

    @Test
    fun overlappingEnrollmentsKeepTheActiveCredentialAndProfilePaired() = runBlocking {
        val firstSaved = CompletableDeferred<Unit>()
        val finishFirst = CompletableDeferred<Unit>()
        val secondSaved = CompletableDeferred<Unit>()
        val store = InMemoryDeviceCredentialStore()
        val credentials = object : DeviceCredentialStore by store {
            override suspend fun save(credential: DeviceCredential) {
                store.save(credential)
                if (credential.deviceSessionId == "first") {
                    firstSaved.complete(Unit)
                    finishFirst.await()
                } else {
                    secondSaved.complete(Unit)
                }
            }
        }
        SyncEnvironment.inMemory(testContext(), credentials = credentials).use { env ->
            val first = DeviceCredential("first", "https://app.openbacky.com", "test-secret", listOf("device.upload"), 1, null)
            val second = first.copy(deviceSessionId = "second", createdAt = 2)
            val firstEnrollment = async { env.repository.enroll(first) }
            firstSaved.await()
            val secondEnrollment = async(start = CoroutineStart.UNDISPATCHED) { env.repository.enroll(second) }
            try {
                assertFalse(secondSaved.isCompleted)
                assertEquals("first", env.repository.snapshot().deviceSessionId)
            } finally {
                finishFirst.complete(Unit)
            }
            firstEnrollment.await()
            secondEnrollment.await()
            assertEquals(second, env.repository.loadCredential())
            assertEquals("second", env.repository.snapshot().deviceSessionId)
            assertEquals("second", env.database.profiles().get()?.deviceSessionId)
            val receipt = env.repository.recordVerifiedCopy(sampleJob().source, "entry", SyncDestination(null, null), "second")
            assertEquals(UploadJobState.COMPLETE, receipt.state)
        }
    }

    @Test
    fun existingReconnectRowsUseTheCredentialProfileAndKeepBackupState() = runBlocking {
        memory().use { env ->
            val origin = "https://app.openbacky.com"
            val old = SyncProfile("old-session", origin, "old-session", true, 1, 1)
            val current = old.copy(id = "current-session", deviceSessionId = "current-session", updatedAt = 2)
            val credential = DeviceCredential(current.deviceSessionId, origin, "test-secret", listOf("device.upload"), 2, null)
            for (profile in listOf(old, current)) {
                env.database.profiles().upsert(app.openbacky.sync.database.SyncProfileEntity.from(profile))
            }
            env.repository.saveCredential(credential)
            val settings = env.repository.updateSettings(DefaultSyncSettings.VALUE.copy(paused = true))
            val source = sampleJob().source
            val prior = env.repository.enqueue(sampleJob())

            assertEquals(current, env.repository.getProfile())
            assertEquals(current.deviceSessionId, env.repository.snapshot().deviceSessionId)
            val receipt = env.repository.recordVerifiedCopy(source, "entry", SyncDestination(null, null), current.deviceSessionId)
            assertEquals(UploadJobState.COMPLETE, receipt.state)

            val next = current.copy(id = "next-session", deviceSessionId = "next-session", updatedAt = 3)
            env.repository.saveCredential(credential.copy(deviceSessionId = next.deviceSessionId))
            env.repository.upsertProfile(next)
            assertEquals(next, env.database.profiles().get()?.toModel())
            assertEquals(next, env.repository.getProfile())
            assertEquals(settings, env.repository.getSettings())
            assertEquals(setOf(prior.id, receipt.id), env.repository.localUploadHistory().map { it.id }.toSet())
        }
    }

    @Test
    fun backupCountsExcludePickedUploadsIncludingCompletedHistory() {
        memory().use { env -> runBlocking {
            fun row(id: String, key: String, state: String) = app.openbacky.sync.database.UploadJobEntity(
                id, key, "signature", state, 0, 100, "image/jpeg", 0, null, null, null, null, null, null, null, 1, 1, null,
            )
            env.database.jobs().insert(row("backup", "external:1", "QUEUED"))
            env.database.jobs().insert(row("picked", "picked:1", "QUEUED"))
            env.database.jobs().insert(row("saved", "external:2", "COMPLETE"))
            env.database.jobs().insert(row("saved-picked", "picked:2", "COMPLETE"))
            assertEquals(2, env.repository.counts().queued)
            assertEquals(1, env.repository.counts(backupOnly = true).queued)
            assertEquals(2, env.repository.counts().complete)
            assertEquals(1, env.repository.counts(backupOnly = true).complete)
        } }
    }

    @Test
    fun queuedBytesFollowCombinedQueueStatesAndSchedulerDeferral() = runBlocking {
        memory().use { env ->
            val repository = env.repository
            assertEquals(0L, repository.snapshot().counts.queuedBytes)
            val automatic = sampleJob()
            repository.enqueue(automatic)
            val picked = sampleJob(id = "picked-upload", state = UploadJobState.QUEUED)
            repository.enqueue(picked.copy(source = picked.source.copy(volume = PICKED_VOLUME, size = 3_221_225_472L)))
            val active = repository.enqueue(sampleJob(id = "active-upload", mediaId = "10002", state = UploadJobState.QUEUED))
            repository.claimJob(active.id, "worker", UploadJobState.QUEUED, UploadJobState.CREATING_SESSION)

            val counts = repository.snapshot().counts
            assertEquals(2, counts.queued)
            assertEquals(1, counts.active)
            assertEquals(3_233_808_384L, counts.queuedBytes)
            assertEquals(1, repository.counts(backupOnly = true).queued)

            val deferred = object : SyncScheduler by env.scheduler {
                override fun constraintDeferred() = true
            }
            val waiting = SyncRepository(env.database, env.clock, deferred, env.credentials).snapshot().counts
            assertEquals(0, waiting.queued)
            assertEquals(2, waiting.waiting)
            assertEquals(0L, waiting.queuedBytes)

            val oversized = picked.copy(id = "oversized-upload", source = picked.source.copy(
                volume = PICKED_VOLUME, mediaId = "oversized", size = Long.MAX_VALUE,
            ))
            repository.enqueue(oversized)
            val snapshot = repository.snapshot()
            assertFalse(snapshot.stopped)
            assertEquals(3, snapshot.counts.queued)
            assertNull(snapshot.counts.queuedBytes)
        }
    }

    @Test
    fun defaultSettingsMatchLockedContract() {
        memory().use { env ->
            runBlocking {
                assertEquals(DefaultSyncSettings.VALUE, env.repository.getSettings())
                val plugin: String = fixture("plugin-responses.json")
                assertTrue(plugin.contains("\"enabled\": false"))
                assertTrue(plugin.contains("\"includeExisting\": false"))
                assertTrue(plugin.contains("\"unmetered\""))
            }
        }
    }

    @Test
    fun jobPagesIncludeOriginalNamesForBackupAndPickedSources() {
        memory().use { env -> runBlocking {
            val source = sampleJob(state = UploadJobState.QUEUED)
            val record = MediaRecord("external", "10001", "content://media/external/images/media/10001",
                7, 1_789_718_000_000L, 12_582_912, "image/jpeg", "Camera", MediaObservedState.ACCESSIBLE,
                env.clock.nowMillis(), "IMG_family & friends.jpg")
            env.repository.upsertMediaRecord(record)
            env.repository.enqueue(source)
            env.repository.upsertMediaRecord(record.copy(volume = PICKED_VOLUME, displayName = "Birthday.mp4"))
            env.repository.enqueue(source.copy(id = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
                source = source.source.copy(volume = PICKED_VOLUME)))
            env.repository.enqueue(sampleJob(id = "cccccccc-cccc-4ccc-8ccc-cccccccccccc", mediaId = "missing"))
            val first = env.repository.listJobs(JobQuery(limit = 1))
            assertEquals("IMG_family & friends.jpg", first.jobs.single().name)
            val second = env.repository.listJobs(JobQuery(cursor = first.nextCursor, limit = 1))
            assertEquals("Birthday.mp4", second.jobs.single().name)
            val third = env.repository.listJobs(JobQuery(cursor = second.nextCursor, limit = 1))
            assertNull(third.jobs.single().name)
            env.repository.upsertMediaRecord(record.copy(displayName = "   "))
            assertNull(env.repository.listJobs(JobQuery(limit = 1)).jobs.single().name)
        } }
    }

    @Test
    fun jobSummariesKeepFolderProvenanceForManualAndAutomaticUploads() {
        memory().use { env -> runBlocking {
            val organization = org.json.JSONObject().put("sourceKey", "external:Pictures/Holidays")
                .put("path", "Pictures/Holidays").put("localSource", "private-internal-signature").toString()
            val automatic = env.repository.enqueue(sampleJob(state = UploadJobState.QUEUED).copy(organization = organization))
            val picked = env.repository.enqueue(sampleJob(id = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
                state = UploadJobState.QUEUED).copy(source = automatic.source.copy(volume = PICKED_VOLUME), organization = organization))
            val summaries = env.repository.listJobs().jobs.associateBy { it.id }
            assertEquals(UploadSourceFolder("external:Pictures/Holidays", "Pictures/Holidays"), summaries[automatic.id]?.sourceFolder)
            assertEquals(summaries[automatic.id]?.sourceFolder, summaries[picked.id]?.sourceFolder)
            assertNull(automatic.copy(organization = null).toSummary().sourceFolder)
            assertNull(automatic.copy(organization = "{broken").toSummary().sourceFolder)
        } }
    }

    @Test
    fun completedHistorySupportsInclusiveIncrementalPages() {
        memory().use { env -> runBlocking {
            for (index in 1..3) {
                val job = env.repository.enqueue(sampleJob(id = UUID.randomUUID().toString(), mediaId = index.toString()))
                val row = env.database.jobs().get(job.id)!!
                env.database.jobs().update(row.copy(state = "COMPLETE", updatedAt = if (index == 1) 10 else 20))
            }
            val first = env.repository.listJobs(JobQuery(states = listOf(UploadJobState.COMPLETE), limit = 1, updatedAfter = 20))
            assertEquals(20L, first.jobs.single().updatedAt)
            assertNotNull(first.nextCursor)
            val second = env.repository.listJobs(JobQuery(states = listOf(UploadJobState.COMPLETE), cursor = first.nextCursor, limit = 1, updatedAfter = 20))
            assertEquals(20L, second.jobs.single().updatedAt)
            assertNotEquals(first.jobs.single().id, second.jobs.single().id)
            assertNull(second.nextCursor)
            assertTrue(env.repository.listJobs(JobQuery(updatedAfter = 21)).jobs.isEmpty())
        } }
    }

    @Test
    fun forbiddenRepositoryTransitionKeepsJobUnchanged() {
        memory().use { env ->
            runBlocking {
                val job: UploadJob = env.repository.enqueue(sampleJob(state = UploadJobState.QUEUED))
                try {
                    env.repository.transition(job.id, UploadJobState.COMPLETE)
                    fail("COMPLETE from QUEUED must fail")
                } catch (error: InvalidTransitionException) {
                    assertEquals(UploadJobState.QUEUED, error.from)
                    assertEquals(UploadJobState.COMPLETE, error.to)
                }
                val stored: UploadJobSummary = env.repository.listJobs().jobs.single()
                assertEquals(UploadJobState.QUEUED, stored.state)
                assertEquals(0L, stored.confirmedOffset)
            }
        }
    }

    @Test
    fun persistsOnlyServerConfirmedOffsetsAndStableRetryMetadata() {
        memory().use { env ->
            runBlocking {
                val job: UploadJob = env.repository.enqueue(sampleJob(state = UploadJobState.QUEUED))
                env.repository.claimJob(job.id, "w1", UploadJobState.QUEUED, UploadJobState.CREATING_SESSION)
                env.repository.transition(job.id, UploadJobState.UPLOADING_PARTS)
                env.repository.persistConfirmedOffset(job.id, 8_388_608)
                env.repository.transition(job.id, UploadJobState.FAILED_RETRYABLE, NativeErrorCode.UPLOAD_INCOMPLETE)
                val stored: UploadJobSummary = env.repository.listJobs().jobs.single()
                assertEquals(8_388_608L, stored.confirmedOffset)
                assertEquals(1, stored.attempts)
                assertNotNull(stored.nextAttemptAt)
                assertEquals(NativeErrorCode.UPLOAD_INCOMPLETE, stored.errorCode)
            }
        }
    }

    @Test
    fun completeJobPreventsReEnqueueOfSameRevision() {
        memory().use { env ->
            runBlocking {
                val first: NewUploadJob = sampleJob(id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa")
                val created: UploadJob = env.repository.enqueue(first.copy(initialState = UploadJobState.QUEUED))
                driveToComplete(env.repository, created.id, "entry-1")
                val second: UploadJob = env.repository.enqueue(first.copy(id = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"))
                assertEquals(created.id, second.id)
                assertEquals(UploadJobState.COMPLETE, second.state)
                assertEquals("entry-1", second.entryId)
            }
        }
    }

    @Test
    fun mediaIdentityIsVolumeAndMediaIdNotFilesystemPath() {
        memory().use { env ->
            runBlocking {
                val first = MediaRecord(
                    volume = "external",
                    mediaId = "10001",
                    uri = "content://media/external/images/media/10001",
                    generation = 7,
                    dateModified = 1_789_718_000_000L,
                    size = 12_582_912,
                    mime = "image/jpeg",
                    bucket = "Camera",
                    observedState = MediaObservedState.ACCESSIBLE,
                    updatedAt = env.clock.nowMillis(),
                )
                env.repository.upsertMediaRecord(first)
                env.repository.upsertMediaRecord(first.copy(uri = "/sdcard/DCIM/evil.jpg", bucket = "Other"))
                val stored: MediaRecord = checkNotNull(env.repository.getMediaRecord("external", "10001"))
                assertEquals("external:10001", stored.mediaKey())
                assertEquals("/sdcard/DCIM/evil.jpg", stored.uri)
                assertNotEquals(stored.mediaKey(), stored.uri)
            }
        }
    }

    @Test
    fun twoConcurrentClaimersCannotOwnTheSameJob() {
        memory().use { env ->
            val job: UploadJob = runBlocking {
                env.repository.enqueue(sampleJob(state = UploadJobState.QUEUED))
            }
            val barrier = CyclicBarrier(2)
            val claims: Array<JobClaim?> = arrayOfNulls(2)
            val pool = Executors.newFixedThreadPool(2)
            repeat(2) { index ->
                pool.submit {
                    barrier.await(5, TimeUnit.SECONDS)
                    claims[index] = runBlocking {
                        env.repository.claimJob(job.id, "worker-$index", UploadJobState.QUEUED, UploadJobState.CREATING_SESSION)
                    }
                }
            }
            pool.shutdown()
            assertTrue(pool.awaitTermination(15, TimeUnit.SECONDS))
            val winners: List<JobClaim> = claims.filterNotNull()
            assertEquals(1, winners.size)
            assertEquals(UploadJobState.CREATING_SESSION, winners.single().job.state)
            runBlocking {
                val stored: UploadJob = env.repository.actionableQueue().single()
                assertEquals(winners.single().workerId, stored.claimedBy)
            }
        }
    }

    @Test
    fun boundedClaimCandidatesSkipAlreadyClaimedJobs() = runBlocking {
        memory().use { env ->
            repeat(20) { index ->
                val job = env.repository.enqueue(sampleJob(id = "claimed-$index", mediaId = "$index", state = UploadJobState.QUEUED))
                env.repository.claimJob(job.id, "other-$index", UploadJobState.QUEUED, UploadJobState.CREATING_SESSION)
            }
            env.repository.enqueue(sampleJob(id = "available", mediaId = "available", state = UploadJobState.QUEUED))
            assertEquals("available", env.repository.claimNext("next")?.job?.id)
            assertNull(env.repository.claimNext("empty"))
        }
    }

    @Test
    fun concurrentClaimNextAlsoSerializes() {
        memory().use { env ->
            runBlocking {
                env.repository.enqueue(sampleJob(state = UploadJobState.QUEUED))
                val claims: List<JobClaim?> = kotlinx.coroutines.coroutineScope {
                    listOf("a", "b").map { worker ->
                        async(Dispatchers.IO) { env.repository.claimNext(worker) }
                    }.awaitAll()
                }
                assertEquals(1, claims.count { it != null })
            }
        }
    }

    @Test
    fun repositoryRecreateAfterProcessDeathRestoresActionableQueue() {
        val name = "openbacky-restore-${UUID.randomUUID()}.db"
        testContext().deleteDatabase(name)
        SyncEnvironment.onFile(testContext(), name).use { env ->
            runBlocking {
                env.repository.enqueue(sampleJob(id = "job-queued", state = UploadJobState.QUEUED))
                val uploading: UploadJob = env.repository.enqueue(
                    sampleJob(id = "job-uploading", mediaId = "10002", state = UploadJobState.QUEUED),
                )
                env.repository.claimJob(uploading.id, "w1", UploadJobState.QUEUED, UploadJobState.CREATING_SESSION)
                env.repository.transition(uploading.id, UploadJobState.UPLOADING_PARTS)
                env.repository.persistConfirmedOffset(uploading.id, 4_194_304)
            }
        }
        SyncEnvironment.onFile(testContext(), name).use { restored ->
            runBlocking {
                val queue: List<UploadJob> = restored.repository.actionableQueue()
                assertEquals(setOf("job-queued", "job-uploading"), queue.map { it.id }.toSet())
                val uploading: UploadJob = queue.single { it.id == "job-uploading" }
                assertEquals(UploadJobState.UPLOADING_PARTS, uploading.state)
                assertEquals(4_194_304L, uploading.confirmedOffset)
                assertNull(uploading.claimedBy)
                assertNotNull(
                    restored.repository.claimJob(
                        uploading.id,
                        "w2",
                        UploadJobState.UPLOADING_PARTS,
                        UploadJobState.UPLOADING_PARTS,
                    ),
                )
            }
        }
    }

    @Test
    fun credentialsStayOutOfRoomAndLogoutClearsControlledState() {
        val credentials = InMemoryDeviceCredentialStore()
        memory(credentials).use { env ->
            runBlocking {
                env.repository.upsertProfile(
                    SyncProfile("profile-1", "https://app.openbacky.com", "session-1", true, 1, 1),
                )
                env.repository.saveCredential(
                    DeviceCredential(
                        deviceSessionId = "session-1",
                        origin = "https://app.openbacky.com",
                        secret = "super-secret-token",
                        scopes = listOf("device.upload"),
                        createdAt = 1,
                        label = "Pixel",
                    ),
                )
                env.repository.enqueue(sampleJob(state = UploadJobState.QUEUED))
                val run: SyncRun = env.repository.recordRun(
                    NewSyncRun(
                        id = UUID.randomUUID().toString(),
                        reason = "scan",
                        startedAt = env.clock.nowMillis(),
                        finishedAt = env.clock.nowMillis(),
                        diagnostics = mapOf(
                            "state" to "QUEUED",
                            "filename" to "secret.jpg",
                            "token" to "Bearer abc",
                            "attempts" to 0,
                        ),
                    ),
                )
                assertFalse(run.sanitizedOutcome.orEmpty().contains("secret.jpg"))
                assertFalse(run.sanitizedOutcome.orEmpty().contains("Bearer"))
                assertFalse(run.sanitizedOutcome.orEmpty().contains("super-secret-token"))
                env.repository.clearControlledState()
                assertNull(env.repository.getProfile())
                assertEquals(DefaultSyncSettings.VALUE, env.repository.getSettings())
                assertTrue(env.repository.listJobs().jobs.isEmpty())
                assertNull(credentials.load())
                assertEquals(1, env.scheduler.cancelAllCount)
            }
        }
    }

    @Test
    fun diagnosticsExportOmitsSecretsAndCountsConfirmedBytes() {
        memory().use { env ->
            runBlocking {
                env.repository.enqueue(sampleJob(state = UploadJobState.QUEUED))
                env.repository.claimJob("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "w1", UploadJobState.QUEUED, UploadJobState.CREATING_SESSION)
                env.repository.transition("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", UploadJobState.UPLOADING_PARTS)
                env.repository.persistConfirmedOffset("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", 8_388_608)
                env.repository.transition("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", UploadJobState.FAILED_RETRYABLE, NativeErrorCode.UPLOAD_INCOMPLETE)
                val export: DiagnosticExport = env.repository.diagnostics(pushMode = "hosted-fcm", pushRegistered = true)
                assertEquals(8_388_608L, export.confirmedBytes)
                assertEquals(1, export.retriesByCategory["UPLOAD_INCOMPLETE"])
                val encoded: String = export.asMap().toString()
                assertFalse(DiagnosticSanitizer.containsForbidden(encoded))
                assertFalse(encoded.contains("secret.jpg"))
                assertFalse(encoded.contains("content://"))
                assertEquals("hosted-fcm", export.pushMode)
                assertEquals(true, export.pushRegistered)
            }
        }
    }

    @Test
    fun corruptJobStateStopsWithoutMarkingComplete() {
        memory().use { env ->
            runBlocking {
                env.repository.enqueue(sampleJob(state = UploadJobState.QUEUED))
                env.database.openHelper.writableDatabase.execSQL(
                    "UPDATE upload_jobs SET state = 'NOT_A_STATE' WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'",
                )
                val page = env.repository.listJobs()
                assertTrue(env.repository.isStopped())
                assertTrue(page.jobs.isEmpty())
                val snapshot: LocalSyncSnapshot = env.repository.snapshot()
                assertEquals(NativeErrorCode.SYNC_STOPPED, snapshot.lastErrorCode)
                assertTrue(snapshot.stopped)
                val stored = env.database.jobs().listAll()
                assertEquals(listOf("NOT_A_STATE"), stored.map { it.state })
                assertFalse(stored.any { it.state == "COMPLETE" })
            }
        }
    }

    @Test
    fun sourcesDoNotImportCapacitor() {
        val root = File("src/main")
        val hits: List<String> = root.walkTopDown()
            .filter { it.isFile && it.extension == "kt" }
            .flatMap { file ->
                file.readLines().mapIndexedNotNull { index, line ->
                    // Resource filenames are allowed; SDK imports and qualified uses are not.
                    if (line.contains("com.getcapacitor", ignoreCase = true)) "${file.path}:${index + 1}" else null
                }
            }
            .toList()
        assertEquals(emptyList<String>(), hits)
    }
}

fun sampleJob(
    id: String = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    mediaId: String = "10001",
    state: UploadJobState = UploadJobState.DISCOVERED,
): NewUploadJob = NewUploadJob(
    id = id,
    source = SourceSignature(
        volume = "external",
        mediaId = mediaId,
        generation = 7,
        size = 12_582_912,
        dateModified = 1_789_718_000_000L,
        mime = "image/jpeg",
    ),
    destination = SyncDestination(null, "33333333-3333-4333-8333-333333333333"),
    initialState = state,
)

internal suspend fun driveToComplete(repository: SyncRepository, id: String, entryId: String) {
    repository.claimJob(id, "w1", UploadJobState.QUEUED, UploadJobState.CREATING_SESSION)
    repository.transition(id, UploadJobState.UPLOADING_PARTS)
    repository.persistConfirmedOffset(id, 12_582_912)
    repository.transition(id, UploadJobState.COMPLETING)
    repository.transition(id, UploadJobState.COMPLETE, entryId = entryId)
}
