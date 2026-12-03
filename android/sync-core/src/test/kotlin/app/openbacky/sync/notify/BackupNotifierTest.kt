package app.openbacky.sync.notify

import android.Manifest
import android.app.Application
import android.app.Notification
import app.openbacky.sync.SyncRuntime
import app.openbacky.sync.scheduler.SyncWorkerOverrides
import app.openbacky.sync.scheduler.ScheduleKind
import app.openbacky.sync.scheduler.BackupReschedule
import app.openbacky.sync.state.DiagnosticSanitizer
import app.openbacky.sync.state.SyncEnvironment
import app.openbacky.sync.state.UploadJobState
import app.openbacky.sync.state.sampleJob
import app.openbacky.sync.state.driveToComplete
import app.openbacky.sync.testContext
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows
import java.util.concurrent.atomic.AtomicInteger

@RunWith(RobolectricTestRunner::class)
class BackupNotifierTest {
    @Before
    fun reset() {
        SyncRuntime.resetForTests()
        SyncWorkerOverrides.reset()
        testContext().getSharedPreferences("backup_notification_batch", 0).edit().clear().commit()
    }

    @After
    fun cleanup() {
        SyncRuntime.resetForTests()
        SyncWorkerOverrides.reset()
    }

    @Test
    fun inFlightTextNeverClaimsComplete() {
        val uploading = BackupProgress(queued = 1, active = 1, complete = 4, waiting = 0, blocked = 0, failed = 0, confirmedBytes = 100, totalBytes = 1_000, paused = false)
        val completing = uploading.copy(queued = 0, active = 1, complete = 0, confirmedBytes = 1_000, totalBytes = 1_000)
        for (progress in listOf(uploading, completing, BackupProgress.ACTIVE, BackupProgress.SCANNING.copy(queued = 2))) {
            val title: String = BackupNotificationCopy.title(progress)
            val text: String = BackupNotificationCopy.text(progress)
            assertFalse("$title $text".contains("complete", ignoreCase = true))
            assertFalse(text.contains("backed up", ignoreCase = true))
            assertFalse(BackupNotificationCopy.claimsComplete(progress))
        }
    }

    @Test
    fun backedUpOnlyWhenJobsAreCompleteAndIdle() {
        val done = BackupProgress(queued = 0, active = 0, complete = 3, waiting = 0, blocked = 0, failed = 0, confirmedBytes = 30, totalBytes = 30, paused = false)
        assertTrue(BackupNotificationCopy.claimsComplete(done))
        assertTrue(BackupNotificationCopy.text(done).contains("backed up"))
        assertFalse(BackupNotificationCopy.text(done).contains("complete", ignoreCase = true))
    }

    @Test
    fun deniedPermissionDoesNotPostOrCorruptQueue() {
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                val job = env.repository.enqueue(sampleJob(state = UploadJobState.QUEUED))
                val posts = AtomicInteger(0)
                val notifier = BackupNotifier(
                    context = testContext(),
                    permission = { NotificationAccess.DENIED },
                    post = { _, _ -> posts.incrementAndGet() },
                )
                assertFalse(notifier.canPost())
                notifier.notifyProgress(notifier.progress(env.repository))
                notifier.foregroundInfo(notifier.progress(env.repository))
                assertEquals(0, posts.get())
                assertEquals(UploadJobState.QUEUED, env.repository.listJobs().jobs.single().state)
                assertEquals(job.id, env.repository.listJobs().jobs.single().id)
            }
        }
    }

    @Test
    fun finishedBackupUsesASeparateNotificationFromTheForegroundProgress() {
        Shadows.shadowOf(testContext() as Application).grantPermissions(Manifest.permission.POST_NOTIFICATIONS)
        val posted = mutableListOf<Int>()
        val cancelled = mutableListOf<Int>()
        val notifier = BackupNotifier(
            context = testContext(),
            permission = { NotificationAccess.GRANTED },
            post = { id, _ -> posted += id },
            cancelNotification = { cancelled += it },
        )
        notifier.notifyProgress(BackupProgress(queued = 0, active = 1, complete = 0, waiting = 0, blocked = 0, failed = 0, confirmedBytes = 10, totalBytes = 100, paused = false))
        notifier.notifyProgress(BackupProgress(queued = 0, active = 0, complete = 1, waiting = 0, blocked = 0, failed = 0, confirmedBytes = 100, totalBytes = 100, paused = false))
        assertEquals(listOf(BackupNotifier.NOTIFICATION_ID, BackupNotifier.RESULT_NOTIFICATION_ID), posted)
        assertTrue(BackupNotifier.NOTIFICATION_ID in cancelled)
    }

    @Test
    fun pauseKeepsResumeNotificationAfterForegroundWorkIsCancelled() {
        Shadows.shadowOf(testContext() as Application).grantPermissions(Manifest.permission.POST_NOTIFICATIONS)
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                val original = sampleJob(state = UploadJobState.QUEUED)
                env.repository.enqueue(original.copy(source = original.source.copy(volume = "picked")))
                assertFalse(env.repository.getSettings().enabled)
                val posted = mutableListOf<Pair<Int, Notification>>()
                val cancelled = mutableListOf<Int>()
                val notifier = BackupNotifier(
                    context = testContext(),
                    permission = { NotificationAccess.GRANTED },
                    post = { id, notification -> posted += id to notification },
                    cancelNotification = { cancelled += it },
                )

                applyBackupAction(BackupActionReceiver.ACTION_PAUSE, env.repository, env.scheduler, notifier)
                assertTrue(env.repository.getSettings().paused)
                assertEquals(1, env.scheduler.cancelAllCount)
                val (id, pausedNotification) = posted.single()
                assertEquals(BackupNotifier.PAUSED_NOTIFICATION_ID, id)
                assertTrue(id != BackupNotifier.NOTIFICATION_ID)
                assertTrue(BackupNotifier.NOTIFICATION_ID in cancelled)
                assertEquals("Uploads paused", pausedNotification.extras.getString(Notification.EXTRA_TITLE))
                assertEquals("Resume uploads", pausedNotification.actions.single().title.toString())

                applyBackupAction(BackupActionReceiver.ACTION_RESUME, env.repository, env.scheduler, notifier)
                assertFalse(env.repository.getSettings().paused)
                assertTrue(BackupNotifier.PAUSED_NOTIFICATION_ID in cancelled)
                assertTrue(env.scheduler.scheduled.any { it.kind == ScheduleKind.PICKED_TRANSFER })
            }
        }
    }

    @Test
    fun openingPausedAppRestoresResumeNotification() {
        Shadows.shadowOf(testContext() as Application).grantPermissions(Manifest.permission.POST_NOTIFICATIONS)
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                env.repository.enqueue(sampleJob(state = UploadJobState.QUEUED))
                env.repository.updateSettings(env.repository.getSettings().copy(paused = true))
                env.scheduler.cancelAll()
                val runtime = SyncRuntime(testContext(), env.clock, env.credentials, env.scheduler, env.database)
                val posted = mutableListOf<Int>()
                val notifier = BackupNotifier(
                    context = testContext(),
                    permission = { NotificationAccess.GRANTED },
                    post = { id, _ -> posted += id },
                    cancelNotification = {},
                )
                BackupReschedule.afterBoot(runtime, notifier)
                assertEquals(listOf(BackupNotifier.PAUSED_NOTIFICATION_ID), posted)
                assertTrue(env.scheduler.scheduled.isEmpty())
            }
        }
    }

    @Test
    fun notificationResumeSchedulesAutomaticScanWhenEnabled() {
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                env.repository.updateSettings(env.repository.getSettings().copy(enabled = true, paused = true))
                val notifier = BackupNotifier(testContext(), permission = { NotificationAccess.DENIED }, cancelNotification = {})
                applyBackupAction(BackupActionReceiver.ACTION_RESUME, env.repository, env.scheduler, notifier)
                assertFalse(env.repository.getSettings().paused)
                assertTrue(env.scheduler.scheduled.any { it.kind == ScheduleKind.SCAN })
            }
        }
    }

    @Test
    fun cancelCurrentBackupKeepsFutureAutomaticScans() {
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                env.repository.updateSettings(env.repository.getSettings().copy(enabled = true))
                val job = env.repository.enqueue(sampleJob(state = UploadJobState.QUEUED))
                val notifier = BackupNotifier(testContext(), permission = { NotificationAccess.DENIED }, cancelNotification = {})
                applyBackupAction(BackupActionReceiver.ACTION_CANCEL, env.repository, env.scheduler, notifier)
                assertEquals(UploadJobState.CANCELLED, env.repository.listJobs().jobs.single().state)
                assertEquals(job.id, env.repository.listJobs().jobs.single().id)
                assertTrue(env.scheduler.periodicScanScheduled)
            }
        }
    }

    @Test
    fun copyHasNoSecretsOrFilenames() {
        val text: String = BackupNotificationCopy.text(
            BackupProgress(1, 1, 0, 0, 0, 0, 8, 100, false),
        )
        assertFalse(DiagnosticSanitizer.containsForbidden(text))
        assertFalse(text.contains("content://"))
        assertFalse(text.contains("IMG_"))
        assertEquals("openbacky.backup", BackupNotificationCopy.CHANNEL_BACKUP)
        assertEquals("openbacky.inbox", BackupNotificationCopy.CHANNEL_INBOX)
        assertTrue(BackupNotificationCopy.CHANNEL_BACKUP != BackupNotificationCopy.CHANNEL_INBOX)
    }

    @Test
    fun notificationBatchExcludesEarlierCompletedFilesAndResetsForNextRun() {
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                val repository = env.repository
                repeat(3) { index ->
                    val id = "old-$index"
                    repository.enqueue(sampleJob(id = id, mediaId = "old-$index", state = UploadJobState.QUEUED))
                    driveToComplete(repository, id, "entry-old-$index")
                }
                repeat(3) { index ->
                    repository.enqueue(sampleJob(id = "new-$index", mediaId = "new-$index", state = UploadJobState.QUEUED))
                }
                val notifier = BackupNotifier(testContext())
                val started = notifier.progress(repository)
                assertEquals(3, started.remaining)
                assertEquals(0, started.complete)
                assertEquals(0L, started.confirmedBytes)
                assertEquals(3, started.files.size)

                repeat(3) { index -> driveToComplete(repository, "new-$index", "entry-new-$index") }
                val done = notifier.progress(repository)
                assertEquals(3, done.complete)
                assertEquals("3 items backed up", BackupNotificationCopy.text(done))

                repository.enqueue(sampleJob(id = "next", mediaId = "next", state = UploadJobState.QUEUED))
                val next = BackupNotifier(testContext()).progress(repository)
                assertEquals(1, next.remaining)
                assertEquals(0, next.complete)
                assertEquals(0L, next.confirmedBytes)
            }
        }
    }

    @Test
    fun completionIsNotRepostedAfterDismissalOrWorkerRestartAndNextBatchStillNotifies() {
        Shadows.shadowOf(testContext() as Application).grantPermissions(Manifest.permission.POST_NOTIFICATIONS)
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                val posts = mutableListOf<Int>()
                fun notifier() = BackupNotifier(testContext(), permission = { NotificationAccess.GRANTED },
                    post = { id, _ -> posts += id }, cancelNotification = {})
                env.repository.enqueue(sampleJob(id = "first", mediaId = "first", state = UploadJobState.QUEUED))
                val first = notifier()
                first.progress(env.repository)
                driveToComplete(env.repository, "first", "entry-first")
                first.notifyProgress(first.progress(env.repository))
                first.notifyProgress(first.progress(env.repository))
                val restarted = notifier()
                restarted.notifyProgress(restarted.progress(env.repository))
                assertEquals(1, posts.count { it == BackupNotifier.RESULT_NOTIFICATION_ID })

                env.repository.enqueue(sampleJob(id = "next", mediaId = "next", state = UploadJobState.QUEUED))
                restarted.progress(env.repository)
                driveToComplete(env.repository, "next", "entry-next")
                restarted.notifyProgress(restarted.progress(env.repository))
                assertEquals(2, posts.count { it == BackupNotifier.RESULT_NOTIFICATION_ID })
            }
        }
    }

    @Test
    fun upgradingDoesNotAnnounceLegacyFinishedBatch() {
        Shadows.shadowOf(testContext() as Application).grantPermissions(Manifest.permission.POST_NOTIFICATIONS)
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                env.repository.enqueue(sampleJob(id = "old", mediaId = "old", state = UploadJobState.QUEUED))
                driveToComplete(env.repository, "old", "entry-old")
                testContext().getSharedPreferences("backup_notification_batch", 0).edit()
                    .putStringSet("ids", setOf("old")).putBoolean("finished", true).commit()
                val posts = mutableListOf<Int>()
                val notifier = BackupNotifier(testContext(), permission = { NotificationAccess.GRANTED },
                    post = { id, _ -> posts += id }, cancelNotification = {})
                notifier.notifyProgress(notifier.progress(env.repository))
                assertTrue(posts.isEmpty())
            }
        }
    }

    @Test
    fun legacyActiveCompletionSurvivesDeniedPermissionAndFailedPost() {
        Shadows.shadowOf(testContext() as Application).grantPermissions(Manifest.permission.POST_NOTIFICATIONS)
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                env.repository.enqueue(sampleJob(id = "active", mediaId = "active", state = UploadJobState.QUEUED))
                testContext().getSharedPreferences("backup_notification_batch", 0).edit()
                    .putStringSet("ids", setOf("active")).putBoolean("finished", false).commit()
                driveToComplete(env.repository, "active", "entry-active")
                val denied = BackupNotifier(testContext(), permission = { NotificationAccess.DENIED },
                    post = { _, _ -> throw AssertionError("must not post") }, cancelNotification = {})
                denied.notifyProgress(denied.progress(env.repository))
                val failing = BackupNotifier(testContext(), permission = { NotificationAccess.GRANTED },
                    post = { _, _ -> throw IllegalStateException("synthetic post failure") }, cancelNotification = {})
                failing.notifyProgress(failing.progress(env.repository))
                val posts = mutableListOf<Int>()
                val recovered = BackupNotifier(testContext(), permission = { NotificationAccess.GRANTED },
                    post = { id, _ -> posts += id }, cancelNotification = {})
                recovered.notifyProgress(recovered.progress(env.repository))
                recovered.notifyProgress(recovered.progress(env.repository))
                assertEquals(listOf(BackupNotifier.RESULT_NOTIFICATION_ID), posts)
            }
        }
    }

    @Test
    fun unfinishedBatchKeepsBlockedAndFailedFilesWhenMoreWorkArrives() {
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                val repository = env.repository
                repository.enqueue(sampleJob(id = "old-blocked", mediaId = "old-blocked", state = UploadJobState.QUEUED))
                repository.enqueue(sampleJob(id = "old-failed", mediaId = "old-failed", state = UploadJobState.QUEUED))
                val notifier = BackupNotifier(testContext())
                assertEquals(2, notifier.progress(repository).remaining)
                repository.transition("old-blocked", UploadJobState.BLOCKED_PERMISSION)
                repository.claimJob("old-failed", "w1", UploadJobState.QUEUED, UploadJobState.CREATING_SESSION)
                repository.transition("old-failed", UploadJobState.FAILED_PERMANENT)
                assertEquals(2, notifier.progress(repository).files.size)

                repeat(3) { index ->
                    repository.enqueue(sampleJob(id = "fresh-$index", mediaId = "fresh-$index", state = UploadJobState.QUEUED))
                }
                val fresh = BackupNotifier(testContext()).progress(repository)
                assertEquals(3, fresh.remaining)
                assertEquals(1, fresh.blocked)
                assertEquals(1, fresh.failed)
                assertEquals(5, fresh.files.size)
                assertEquals(0L, fresh.confirmedBytes)
            }
        }
    }

    @Test
    fun expandedNotificationShowsPerFileProgressWithoutNames() {
        Shadows.shadowOf(testContext() as Application).grantPermissions(Manifest.permission.POST_NOTIFICATIONS)
        var posted: Notification? = null
        val notifier = BackupNotifier(testContext(), permission = { NotificationAccess.GRANTED }, post = { _, value -> posted = value })
        notifier.notifyProgress(
            BackupProgress(0, 2, 0, 0, 0, 0, 25, 200, false, listOf(
                BackupFileProgress(UploadJobState.UPLOADING_PARTS, 25, 100, "image/jpeg"),
                BackupFileProgress(UploadJobState.QUEUED, 0, 100, "video/mp4"),
            )),
        )
        val lines = posted!!.extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)!!.map { it.toString() }
        assertEquals(listOf("Photo 1 · 25% uploaded", "Video 2 · Queued"), lines)
        assertFalse(lines.joinToString().contains("content://"))
    }
    @Test
    fun notificationCopyReflectsActualJobStatesAndRecovery() {
        val idle = BackupProgress(0, 0, 0, 0, 0, 0, 0, 0, false)
        val failed = idle.copy(failed = 1, files = listOf(BackupFileProgress(UploadJobState.FAILED_PERMANENT, 0, 100, "application/pdf")))
        assertEquals("Uploads need attention", BackupNotificationCopy.title(failed))
        assertFalse(BackupNotificationCopy.text(failed).contains("retry"))
        val retry = failed.copy(files = listOf(BackupFileProgress(UploadJobState.FAILED_RETRYABLE, 0, 100, null)))
        assertEquals("1 file will retry automatically.", BackupNotificationCopy.text(retry))
        assertEquals("Uploads queued", BackupNotificationCopy.title(idle.copy(queued = 1)))
        assertEquals("Waiting to upload", BackupNotificationCopy.title(idle.copy(waiting = 1)))
        assertEquals("Paused", BackupNotificationCopy.fileStatus(BackupFileProgress(UploadJobState.UPLOADING_PARTS, 25, 100, "image/jpeg"), true))
        assertEquals("Retry paused", BackupNotificationCopy.fileStatus(BackupFileProgress(UploadJobState.FAILED_RETRYABLE, 0, 100, null), true))
        assertEquals("Queued", BackupNotificationCopy.fileStatus(BackupFileProgress(UploadJobState.QUEUED, 0, 100, null), false))
        assertEquals("Finishing upload", BackupNotificationCopy.fileStatus(BackupFileProgress(UploadJobState.COMPLETING, 100, 100, null), false))
        assertEquals("Document", BackupNotificationCopy.fileKind("application/pdf"))
        assertEquals("File", BackupNotificationCopy.fileKind(null))
        assertEquals("File", BackupNotificationCopy.fileKind("application/octet-stream"))
        assertEquals("1 item backed up", BackupNotificationCopy.text(idle.copy(complete = 1)))
        assertFalse(BackupNotificationCopy.claimsComplete(idle.copy(complete = 1, failed = 1)))
        for (state in listOf(UploadJobState.BLOCKED_AUTH, UploadJobState.BLOCKED_PERMISSION, UploadJobState.NEEDS_DESTINATION)) {
            assertTrue(BackupNotificationCopy.text(idle.copy(blocked = 1, files = listOf(BackupFileProgress(state, 0, 100, null)))).contains("Device backup"))
        }
    }

    @Test
    fun completedNotificationsOnlyOfferViewingAndActiveActionsExplainTheirScope() {
        Shadows.shadowOf(testContext() as Application).grantPermissions(Manifest.permission.POST_NOTIFICATIONS)
        var posted: Notification? = null
        val notifier = BackupNotifier(testContext(), permission = { NotificationAccess.GRANTED }, post = { _, value -> posted = value })
        val idle = BackupProgress(0, 0, 1, 0, 0, 0, 100, 100, false)
        notifier.notifyProgress(idle)
        assertEquals(listOf("View backups"), posted!!.actions.map { it.title.toString() })
        notifier.notifyProgress(idle.copy(complete = 0, queued = 1))
        assertEquals(listOf("Pause all uploads", "Cancel all uploads"), posted!!.actions.map { it.title.toString() })
        assertEquals("Cancellation does not turn off automatic backup", posted!!.extras.getString(Notification.EXTRA_SUB_TEXT))
    }

    @Test
    fun cancelAllUploadsCoversMoreThanOnePage() {
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                for (index in 1..205) env.repository.enqueue(sampleJob(id = java.util.UUID.randomUUID().toString(), mediaId = index.toString(), state = UploadJobState.QUEUED))
                val notifier = BackupNotifier(testContext(), permission = { NotificationAccess.DENIED }, cancelNotification = {})
                applyBackupAction(BackupActionReceiver.ACTION_CANCEL, env.repository, env.scheduler, notifier)
                assertTrue(env.repository.actionableQueue().isEmpty())
                assertEquals(UploadJobState.CANCELLED, env.repository.listJobs().jobs.first().state)
                assertFalse(env.repository.getSettings().enabled)
            }
        }
    }

}
