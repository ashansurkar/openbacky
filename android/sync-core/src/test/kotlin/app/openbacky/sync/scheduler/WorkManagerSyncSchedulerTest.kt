package app.openbacky.sync.scheduler

import androidx.work.Configuration
import androidx.work.NetworkType
import androidx.work.WorkInfo
import androidx.work.WorkManager
import androidx.work.testing.SynchronousExecutor
import androidx.work.testing.WorkManagerTestInitHelper
import androidx.work.ListenableWorker
import androidx.work.testing.TestListenableWorkerBuilder
import app.openbacky.sync.SyncRuntime
import app.openbacky.sync.notify.BackupNotifier
import app.openbacky.sync.notify.NotificationAccess
import app.openbacky.sync.state.BackupConstraint
import app.openbacky.sync.state.DiagnosticSanitizer
import app.openbacky.sync.state.NewSyncRun
import app.openbacky.sync.state.SourceSignature
import app.openbacky.sync.state.SyncEnvironment
import app.openbacky.sync.state.SyncRepository
import app.openbacky.sync.state.UploadJob
import app.openbacky.sync.state.UploadJobState
import app.openbacky.sync.state.sampleJob
import app.openbacky.sync.testContext
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.util.UUID
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

@RunWith(RobolectricTestRunner::class)
class WorkManagerSyncSchedulerTest {
    @Before
    fun setup() {
        SyncRuntime.resetForTests()
        SyncWorkerOverrides.reset()
        UserInitiatedPickedWork.clear()
        val config = Configuration.Builder()
            .setExecutor(SynchronousExecutor())
            .setTaskExecutor(SynchronousExecutor())
            .setMinimumLoggingLevel(android.util.Log.DEBUG)
            .build()
        WorkManagerTestInitHelper.initializeTestWorkManager(testContext(), config)
        SyncWorkerOverrides.reconcile = {}
        SyncWorkerOverrides.processNext = { null }
        SyncWorkerOverrides.notifier = BackupNotifier(
            testContext(),
            permission = { NotificationAccess.DENIED },
            post = { _, _ -> },
        )
    }

    @After
    fun tearDown() {
        SyncRuntime.resetForTests()
        SyncWorkerOverrides.reset()
        UserInitiatedPickedWork.clear()
    }

    @Test
    fun foreignOriginBlocksScanTransferAndRebootRecoveryWithoutRequeueing() {
        SyncEnvironment.inMemory(testContext()).use { env -> runBlocking {
            env.credentials.save(app.openbacky.sync.auth.DeviceCredential(
                "fixture-session", "https://app.openbacky.com", "fixture-secret", listOf("device:upload"), 1, null,
            ))
            env.repository.upsertProfile(app.openbacky.sync.state.SyncProfile(
                "fixture-session", "https://app.openbacky.com", "fixture-session", true, 1, 1,
            ))
            env.repository.updateSettings(env.repository.getSettings().copy(enabled = true, paused = false))
            env.repository.enqueue(sampleJob(state = UploadJobState.QUEUED))
            val actions = AtomicInteger(0)
            SyncWorkerOverrides.reconcile = { actions.incrementAndGet() }
            SyncWorkerOverrides.processNext = { actions.incrementAndGet(); null }
            val runtime = SyncRuntime(testContext(), env.clock, env.credentials, env.scheduler, env.database)
            SyncRuntime.installForTests(runtime)
            assertEquals(ListenableWorker.Result.failure(), TestListenableWorkerBuilder<ScanWorker>(testContext()).build().doWork())
            assertEquals(ListenableWorker.Result.failure(), TestListenableWorkerBuilder<TransferWorker>(testContext()).build().doWork())
            assertEquals(ListenableWorker.Result.failure(), TestListenableWorkerBuilder<PickedTransferWorker>(testContext()).build().doWork())
            val scheduled = env.scheduler.scheduled.size
            runtime.recoverScheduledWork()
            assertEquals(scheduled, env.scheduler.scheduled.size)
            assertEquals(0, actions.get())
            assertTrue(runtime.repository.snapshot().stopped)
            assertEquals(1, env.database.jobs().listAll().size)
        } }
    }

    @Test fun cameraDeliveryPersistsOneConstrainedScanWithoutAnActivityAndHonoursPause() = runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            val scheduler = WorkManagerSyncScheduler(testContext(), env.database)
            SyncRuntime.installForTests(SyncRuntime(testContext(), env.clock, env.credentials, scheduler, env.database))
            env.repository.updateSettings(env.repository.getSettings().copy(enabled = true, constraints = listOf(BackupConstraint.CHARGING)))
            CameraChangeJob.deliver(testContext())
            CameraChangeJob.deliver(testContext())
            val pending = infos(SyncWork.CAMERA_SCAN).filterNot { it.state.isFinished }
            assertEquals(1, pending.size)
            assertTrue(pending.single().constraints.requiresCharging())
            env.repository.updateSettings(env.repository.getSettings().copy(paused = true))
            scheduler.cancelPeriodicScan()
            CameraChangeJob.deliver(testContext())
            assertTrue(infos(SyncWork.CAMERA_SCAN).all { it.state.isFinished })
        }
    }

    @Test fun automaticScanArmsSystemCameraWatchAndPauseRemovesIt() {
        SyncEnvironment.inMemory(testContext()).use { env ->
            val scheduler = WorkManagerSyncScheduler(testContext(), env.database)
            val system = testContext().getSystemService(android.app.job.JobScheduler::class.java)
            scheduler.schedulePeriodicScan()
            val job = system.getPendingJob(CameraChangeJob.ID)!!
            assertTrue(job.triggerContentUris!!.any { it.uri.authority == "media" && it.flags != 0 })
            scheduler.cancelPeriodicScan()
            assertNull(system.getPendingJob(CameraChangeJob.ID))
        }
    }

    @Test
    fun duplicateScheduleScanAndTransferStayUnique() {
        SyncEnvironment.inMemory(testContext()).use { env ->
            val scheduler = WorkManagerSyncScheduler(testContext(), env.database, notificationsAllowed = { false })
            scheduler.scheduleScan(0)
            scheduler.scheduleScan(0)
            scheduler.scheduleTransfer("job-a", 0)
            scheduler.scheduleTransfer("job-b", 0)
            assertEquals(1, infos(SyncWork.SCAN).size)
            assertEquals(1, infos(SyncWork.TRANSFER).size)
            val scanState = infos(SyncWork.SCAN).single().state
            assertTrue(scanState.isFinished || scanState == WorkInfo.State.ENQUEUED || scanState == WorkInfo.State.RUNNING)
            assertEquals(WorkInfo.State.ENQUEUED, infos(SyncWork.TRANSFER).single().state)
            assertTrue(scheduler.constraintDeferred())
        }
    }

    @Test
    fun queuedJobsCountAsWaitingWhileWorkIsConstraintDeferred() {
        SyncEnvironment.inMemory(testContext()).use { env ->
            val scheduler = WorkManagerSyncScheduler(testContext(), env.database, notificationsAllowed = { false })
            val runtime = SyncRuntime(testContext(), env.clock, env.credentials, scheduler, env.database)
            runBlocking {
                runtime.repository.updateSettings(runtime.repository.getSettings().copy(enabled = true, paused = false))
                runtime.repository.enqueue(sampleJob(state = UploadJobState.QUEUED))
                val counts = runtime.repository.counts()
                assertEquals(0, counts.queued)
                assertEquals(1, counts.waiting)
            }
        }
    }

    @Test
    fun pickedTransferNeedsOnlyAConnectionEvenWhenBackupIsWifiOnly() {
        SyncEnvironment.inMemory(testContext()).use { env ->
            val scheduler = WorkManagerSyncScheduler(testContext(), env.database, notificationsAllowed = { false })
            scheduler.scheduleScan(0)
            scheduler.scheduleTransfer("backup", 0)
            scheduler.schedulePickedTransfer("picked-a", 0)
            scheduler.schedulePickedTransfer("picked-b", 0)
            assertEquals(NetworkType.NOT_REQUIRED, infos(SyncWork.SCAN).single().constraints.requiredNetworkType)
            assertEquals(NetworkType.UNMETERED, infos(SyncWork.TRANSFER).single().constraints.requiredNetworkType)
            val picked = infos(SyncWork.PICKED_TRANSFER)
            assertEquals(1, picked.size)
            assertEquals(NetworkType.CONNECTED, picked.single().constraints.requiredNetworkType)
            assertFalse(picked.single().constraints.requiresCharging())
            scheduler.cancelAll()
            assertTrue(infos(SyncWork.PICKED_TRANSFER).single().state.isFinished)
        }
    }

    @Test
    fun automaticWorkCannotPromoteAndPickerPromotionIsOneShot() {
        SyncEnvironment.inMemory(testContext()).use { env ->
            val scheduler = WorkManagerSyncScheduler(testContext(), env.database, notificationsAllowed = { true })
            scheduler.scheduleScan(0)
            scheduler.scheduleTransfer("backup", 0)
            scheduler.schedulePickedTransfer(SyncWork.QUEUE_JOB_ID, 0)
            assertFalse(UserInitiatedPickedWork.consume(infos(SyncWork.SCAN).single().id))
            assertFalse(UserInitiatedPickedWork.consume(infos(SyncWork.TRANSFER).single().id))
            assertFalse(UserInitiatedPickedWork.consume(infos(SyncWork.PICKED_TRANSFER).single().id))

            scheduler.cancelAll()
            scheduler.scheduleUserPickedTransfer(SyncWork.QUEUE_JOB_ID)
            val pickerId = infos(SyncWork.PICKED_TRANSFER).first { !it.state.isFinished }.id
            assertTrue(UserInitiatedPickedWork.consume(pickerId))
            assertFalse(UserInitiatedPickedWork.consume(pickerId))
            UserInitiatedPickedWork.mark(pickerId)
            UserInitiatedPickedWork.clear() // Process death or boot loses promotion eligibility.
            assertFalse(UserInitiatedPickedWork.consume(pickerId))
        }
    }

    @Test
    fun delayedRetryReplacesPerJobWork() {
        SyncEnvironment.inMemory(testContext()).use { env ->
            val scheduler = WorkManagerSyncScheduler(testContext(), env.database, notificationsAllowed = { false })
            scheduler.scheduleTransfer("job-retry", 60_000)
            val first: UUID = infos(SyncWork.transferName("job-retry")).single().id
            scheduler.scheduleTransfer("job-retry", 120_000)
            val retry = infos(SyncWork.transferName("job-retry"))
            assertEquals(1, retry.size)
            assertNotEquals(first, retry.single().id)
            assertEquals(WorkInfo.State.ENQUEUED, retry.single().state)
        }
    }

    @Test
    fun cancelTransferAndCancelAllFinishWork() {
        SyncEnvironment.inMemory(testContext()).use { env ->
            val scheduler = WorkManagerSyncScheduler(testContext(), env.database, notificationsAllowed = { false })
            scheduler.scheduleTransfer("job-cancel", 60_000)
            scheduler.scheduleScan(0)
            scheduler.cancelTransfer("job-cancel")
            assertTrue(infos(SyncWork.transferName("job-cancel")).single().state.isFinished)
            scheduler.cancelAll()
            assertTrue(infos(SyncWork.SCAN).single().state.isFinished)
        }
    }

    @Test
    fun constraintsBlockUntilMetThenWorkerRuns() {
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                env.repository.updateSettings(
                    env.repository.getSettings().copy(
                        enabled = true,
                        paused = false,
                        constraints = listOf(
                            BackupConstraint.UNMETERED,
                            BackupConstraint.CHARGING,
                            BackupConstraint.BATTERY_NOT_LOW,
                            BackupConstraint.STORAGE_NOT_LOW,
                        ),
                    ),
                )
            }
            val scans = AtomicInteger(0)
            SyncWorkerOverrides.reconcile = { scans.incrementAndGet() }
            val runtime = SyncRuntime(testContext(), env.clock, env.credentials, env.scheduler, env.database)
            SyncRuntime.installForTests(runtime)
            val scheduler = WorkManagerSyncScheduler(testContext(), env.database, notificationsAllowed = { false })
            scheduler.scheduleScan(0)
            val id: UUID = infos(SyncWork.SCAN).single().id
            assertEquals(WorkInfo.State.ENQUEUED, infos(SyncWork.SCAN).single().state)
            assertEquals(0, scans.get())
            val driver = requireNotNull(WorkManagerTestInitHelper.getTestDriver(testContext()))
            driver.setAllConstraintsMet(id)
            val result: ListenableWorker.Result = runBlocking {
                TestListenableWorkerBuilder<ScanWorker>(testContext()).build().doWork()
            }
            assertEquals(ListenableWorker.Result.success(), result)
            assertTrue(scans.get() >= 1)
            val state: WorkInfo.State = infos(SyncWork.SCAN).single().state
            assertTrue(state == WorkInfo.State.ENQUEUED || state.isFinished || state == WorkInfo.State.RUNNING)
        }
    }

    @Test
    fun pausedSettingsSkipTransferWork() {
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                env.repository.updateSettings(env.repository.getSettings().copy(enabled = true, paused = true))
                env.repository.enqueue(sampleJob(state = UploadJobState.QUEUED))
                val processed = AtomicInteger(0)
                SyncWorkerOverrides.processNext = {
                    processed.incrementAndGet()
                    null
                }
                SyncRuntime.installForTests(SyncRuntime(testContext(), env.clock, env.credentials, env.scheduler, env.database))
                val result: ListenableWorker.Result = TestListenableWorkerBuilder<TransferWorker>(testContext()).build().doWork()
                assertEquals(ListenableWorker.Result.success(), result)
                assertEquals(0, processed.get())
                assertEquals(UploadJobState.QUEUED, env.repository.listJobs().jobs.single().state)
            }
        }
    }

    @Test
    fun resumeSchedulesScanWhenEnabled() {
        SyncEnvironment.inMemory(testContext()).use { env ->
            val scheduler = WorkManagerSyncScheduler(testContext(), env.database, notificationsAllowed = { false })
            val runtime = SyncRuntime(testContext(), env.clock, env.credentials, scheduler, env.database)
            SyncRuntime.installForTests(runtime)
            runBlocking {
                runtime.repository.updateSettings(runtime.repository.getSettings().copy(enabled = true, paused = true))
                assertEquals(0, infos(SyncWork.SCAN).size)
                runtime.repository.updateSettings(runtime.repository.getSettings().copy(enabled = true, paused = false))
            }
            assertEquals(1, infos(SyncWork.SCAN).size)
        }
    }

    @Test
    fun automaticBackupRetainsPeriodicScanWithoutOpeningApp() {
        SyncEnvironment.inMemory(testContext()).use { env ->
            val scheduler = WorkManagerSyncScheduler(testContext(), env.database, notificationsAllowed = { false })
            val runtime = SyncRuntime(testContext(), env.clock, env.credentials, scheduler, env.database)
            runBlocking {
                runtime.repository.updateSettings(runtime.repository.getSettings().copy(enabled = true, paused = false))
                assertEquals(1, infos(SyncWork.PERIODIC_SCAN).size)
                assertEquals(WorkInfo.State.ENQUEUED, infos(SyncWork.PERIODIC_SCAN).single().state)
                assertEquals(NetworkType.NOT_REQUIRED, infos(SyncWork.PERIODIC_SCAN).single().constraints.requiredNetworkType)
                assertEquals(1, infos(SyncWork.SCAN).size)
                runtime.recoverScheduledWork()
                assertEquals(1, infos(SyncWork.PERIODIC_SCAN).count { !it.state.isFinished })

                runtime.repository.updateSettings(runtime.repository.getSettings().copy(paused = true))
                assertTrue(infos(SyncWork.PERIODIC_SCAN).single().state.isFinished)

                runtime.repository.updateSettings(runtime.repository.getSettings().copy(paused = false))
                assertEquals(1, infos(SyncWork.PERIODIC_SCAN).count { !it.state.isFinished })

                runtime.repository.updateSettings(runtime.repository.getSettings().copy(enabled = false))
                assertTrue(infos(SyncWork.PERIODIC_SCAN).all { it.state.isFinished })
            }
        }
    }

    @Test
    fun rebootReconstructionClearsClaimsAndReenqueues() {
        SyncEnvironment.inMemory(testContext()).use { env ->
            val scheduler = WorkManagerSyncScheduler(testContext(), env.database, notificationsAllowed = { false })
            val runtime = SyncRuntime(testContext(), env.clock, env.credentials, scheduler, env.database)
            SyncRuntime.installForTests(runtime)
            runBlocking {
                runtime.repository.updateSettings(runtime.repository.getSettings().copy(enabled = true, paused = false))
                val job: UploadJob = runtime.repository.enqueue(sampleJob(state = UploadJobState.QUEUED))
                val claim = runtime.repository.claimJob(job.id, "dead-worker", UploadJobState.QUEUED, UploadJobState.CREATING_SESSION)
                assertEquals("dead-worker", claim?.workerId)
                val revived = SyncRepository(env.database, env.clock, scheduler, env.credentials)
                revived.listJobs()
                assertNull(env.database.jobs().get(job.id)?.claimedBy)
                assertEquals(UploadJobState.CREATING_SESSION, revived.listJobs().jobs.single().state)
                BackupReschedule.afterBoot(runtime)
            }
            assertEquals(1, infos(SyncWork.SCAN).size)
            scheduler.scheduleTransfer(SyncWork.QUEUE_JOB_ID, 0)
            assertEquals(1, infos(SyncWork.TRANSFER).size)
        }
    }

    @Test
    fun forceStopDoesNotNeedStopCallbackToRecover() {
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                val job = env.repository.enqueue(sampleJob(state = UploadJobState.QUEUED))
                env.repository.claimJob(job.id, "killed", UploadJobState.QUEUED, UploadJobState.CREATING_SESSION)
                assertEquals("killed", env.database.jobs().get(job.id)?.claimedBy)
                val revived = SyncRepository(env.database, env.clock, env.scheduler, env.credentials)
                revived.listJobs()
                assertNull(env.database.jobs().get(job.id)?.claimedBy)
                val scheduler = WorkManagerSyncScheduler(testContext(), env.database, notificationsAllowed = { false })
                scheduler.scheduleTransfer(job.id, 0)
                assertEquals(1, infos(SyncWork.TRANSFER).size)
            }
        }
    }

    @Test
    fun drainStopsWithoutAssumingOnStopped() {
        val stopped = AtomicBoolean(false)
        val calls = AtomicInteger(0)
        val processed = runBlocking {
            TransferWorker.drain(
                workerId = "w1",
                isStopped = { stopped.get() },
                processNext = {
                    val n: Int = calls.incrementAndGet()
                    if (n > 1) error("must not process after stop")
                    stopped.set(true)
                    envJob()
                },
            )
        }
        assertEquals(1, processed)
        assertEquals(1, calls.get())
    }

    @Test
    fun retryDelayIsHonoredUntilTestDriverAdvances() {
        SyncEnvironment.inMemory(testContext()).use { env ->
            val scheduler = WorkManagerSyncScheduler(testContext(), env.database, notificationsAllowed = { false })
            scheduler.scheduleTransfer("job-delay", 45_000)
            val id: UUID = infos(SyncWork.transferName("job-delay")).single().id
            assertEquals(WorkInfo.State.ENQUEUED, infos(SyncWork.transferName("job-delay")).single().state)
            val driver = requireNotNull(WorkManagerTestInitHelper.getTestDriver(testContext()))
            driver.setInitialDelayMet(id)
            val state: WorkInfo.State = infos(SyncWork.transferName("job-delay")).single().state
            assertTrue(state == WorkInfo.State.ENQUEUED || state.isFinished)
        }
    }

    @Test
    fun stopReasonIsSanitizedIntoSyncRun() {
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                val reason: String = AndroidStopReasons.name(WorkInfo.STOP_REASON_CONSTRAINT_CONNECTIVITY)
                assertEquals("constraint", reason)
                env.repository.recordRun(
                    NewSyncRun(
                        id = "run-stop",
                        reason = "transfer",
                        startedAt = env.clock.nowMillis(),
                        finishedAt = env.clock.nowMillis(),
                        diagnostics = mapOf(
                            "androidStopReason" to reason,
                            "token" to "secret-token",
                            "contentUri" to "content://media/external/images/media/1",
                        ),
                    ),
                )
                val outcome: String = requireNotNull(env.database.runs().latest(1).single().sanitizedOutcome)
                assertTrue(outcome.contains("constraint"))
                assertFalse(DiagnosticSanitizer.containsForbidden(outcome))
                assertFalse(outcome.contains("secret-token"))
                assertFalse(outcome.contains("content://"))
            }
        }
    }

    @Test
    fun deniedNotificationsStillEnqueueWork() {
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking { env.repository.enqueue(sampleJob(state = UploadJobState.QUEUED)) }
            val scheduler = WorkManagerSyncScheduler(testContext(), env.database, notificationsAllowed = { false })
            scheduler.scheduleTransfer("queued", 0)
            assertEquals(1, infos(SyncWork.TRANSFER).size)
            runBlocking {
                assertEquals(UploadJobState.QUEUED, env.repository.listJobs().jobs.single().state)
            }
        }
    }
}

private fun infos(name: String): List<WorkInfo> =
    WorkManager.getInstance(testContext()).getWorkInfosForUniqueWork(name).get(5, TimeUnit.SECONDS)

private fun envJob(): UploadJob = UploadJob(
    id = "job-1",
    mediaKey = "external:1",
    source = SourceSignature("external", "1", 1, 10, 1, "image/jpeg"),
    state = UploadJobState.QUEUED,
    confirmedOffset = 0,
    size = 10,
    mime = "image/jpeg",
    attempts = 0,
    nextAttemptAt = null,
    destination = null,
    entryId = null,
    errorCode = null,
    claimedBy = null,
    claimedAt = null,
    createdAt = 1,
    updatedAt = 1,
    completedAt = null,
)
