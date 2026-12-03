package app.openbacky.sync.notify

import app.openbacky.sync.state.*
import app.openbacky.sync.testContext
import kotlinx.coroutines.*
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class UploadBatchProgressTest {
    @Before fun reset() { testContext().getSharedPreferences("backup_notification_batch", 0).edit().clear().commit() }

    @Test fun journalReadsOnlyChangedRowsAndSurvivesRollbackDeletionAndOverflow() = runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            val repo=env.repository
            repeat(100) { repo.enqueue(sampleJob(id="job-$it",mediaId="$it",state=UploadJobState.QUEUED)) }
            val initial=repo.progressChanges(null,emptySet())
            assertTrue(initial.reset);assertEquals(100,initial.jobs.size)
            val first=UploadBatchProgress.read(testContext(),repo)
            repo.persistConfirmedOffset("job-0",100)
            val delta=repo.progressChanges(initial.revision,initial.jobs.map { it.id }.toSet())
            assertFalse(delta.reset);assertEquals(listOf("job-0"),delta.jobs.map { it.id })
            assertEquals(100L,UploadBatchProgress.read(testContext(),repo).totals.confirmedBytes)
            try { repo.withAutomaticBatch { repo.persistConfirmedOffset("job-1",200);error("rollback") } } catch (_: IllegalStateException) {}
            assertTrue(repo.progressChanges(delta.revision,emptySet()).jobs.isEmpty())
            assertEquals(100L,UploadBatchProgress.read(testContext(),repo).totals.confirmedBytes)
            repo.transition("job-0",UploadJobState.CANCELLED)
            assertEquals(99,UploadBatchProgress.read(testContext(),repo).totals.totalFiles)
            assertEquals(0L,UploadBatchProgress.read(testContext(),repo).totals.confirmedBytes)
            repeat(4100) { env.database.jobs().persistConfirmedOffset("job-1",it.toLong(),env.clock.nowMillis()) }
            assertTrue(repo.progressChanges(delta.revision,emptySet()).reset)
            val rebuilt=UploadBatchProgress.read(testContext(),repo)
            assertEquals(first.batchId,rebuilt.batchId);assertEquals(4099L,rebuilt.totals.confirmedBytes)
            env.database.jobs().deleteAll()
            assertEquals(0,UploadBatchProgress.read(testContext(),repo).totals.totalFiles)
        }
    }

    @Test fun reopeningDatabaseRebuildsSameBatchAndRestoresGroupedRoutes(): Unit = runBlocking {
        val name="progress-reopen-${java.util.UUID.randomUUID()}.db"
        var before:UploadBatchProgress?=null
        SyncEnvironment.onFile(testContext(),name).use { env ->
            env.repository.enqueue(sampleJob(id="persisted",state=UploadJobState.QUEUED))
            env.repository.persistConfirmedOffset("persisted",321)
            before=UploadBatchProgress.read(testContext(),env.repository)
            assertEquals(sampleJob().destination,before!!.groups.single().route.destination)
        }
        SyncEnvironment.onFile(testContext(),name).use { env ->
            assertEquals(before,UploadBatchProgress.read(testContext(),env.repository))
        }
        testContext().deleteDatabase(name)
    }

    @Test fun concurrentReadersCannotApplyAnOlderSnapshotAfterCompletion() = runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            val repo=env.repository
            repo.enqueue(sampleJob(id="first",mediaId="one",state=UploadJobState.QUEUED))
            repo.enqueue(sampleJob(id="last",mediaId="two",state=UploadJobState.QUEUED))
            val initial=UploadBatchProgress.read(testContext(),repo)
            driveToComplete(repo,"first","entry-first")
            val captured=CompletableDeferred<Unit>();val release=CompletableDeferred<Unit>()
            val stale=async { BackupBatch(testContext()).read { ids ->
                val jobs=repo.notificationJobs(ids);captured.complete(Unit);release.await();jobs
            } }
            captured.await()
            driveToComplete(repo,"last","entry-last")
            val fresh=async { UploadBatchProgress.read(testContext(),repo) }
            yield();assertFalse(fresh.isCompleted)
            release.complete(Unit);stale.await()
            val done=fresh.await()
            assertEquals(initial.batchId,done.batchId)
            assertEquals(2,done.totals.counts.complete)
            assertEquals(initial.totals.totalBytes,done.totals.confirmedBytes)
        }
    }

    @Test fun completionNextFileAndReopenedReaderKeepTheSameTotal() = runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            val repo = env.repository
            repo.enqueue(sampleJob(id="old",mediaId="old",state=UploadJobState.QUEUED))
            driveToComplete(repo,"old","old-entry")
            repeat(3) { repo.enqueue(sampleJob(id="job-$it",mediaId="new-$it",state=UploadJobState.QUEUED)) }
            val initial = UploadBatchProgress.read(testContext(),repo)
            assertEquals(3,initial.totals.totalFiles)
            driveToComplete(repo,"job-0","entry-0")
            val completed = UploadBatchProgress.read(testContext(),repo)
            assertEquals(initial.batchId,completed.batchId)
            assertEquals(initial.totals.totalBytes,completed.totals.totalBytes)
            assertEquals(initial.totals.totalBytes/3,completed.totals.confirmedBytes)
            repo.claimJob("job-1","worker",UploadJobState.QUEUED,UploadJobState.CREATING_SESSION)
            val next = UploadBatchProgress.read(testContext(),repo)
            assertEquals(completed.totals.confirmedBytes,next.totals.confirmedBytes)
            assertEquals(1,next.totals.counts.complete)
            assertEquals(1,next.totals.counts.active)
            assertEquals(next,UploadBatchProgress.read(testContext(),repo))
            assertEquals(next.totals,next.groups.single().totals)
        }
    }

    @Test fun blockedRetryAndPauseDoNotStartAnotherBatch() = runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            val repo=env.repository
            repo.enqueue(sampleJob(id="first",mediaId="one",state=UploadJobState.QUEUED))
            repo.enqueue(sampleJob(id="retry",mediaId="two",state=UploadJobState.QUEUED))
            val initial=UploadBatchProgress.read(testContext(),repo)
            driveToComplete(repo,"first","entry")
            repo.transition("retry",UploadJobState.BLOCKED_PERMISSION)
            assertEquals(initial.batchId,UploadBatchProgress.read(testContext(),repo).batchId)
            repo.updateSettings(repo.getSettings().copy(paused=true))
            val paused=UploadBatchProgress.read(testContext(),repo)
            repo.transition("retry",UploadJobState.QUEUED)
            val resumed=UploadBatchProgress.read(testContext(),repo)
            assertEquals(initial.batchId,resumed.batchId)
            assertEquals(paused.totals.confirmedBytes,resumed.totals.confirmedBytes)
            assertEquals(2,resumed.totals.totalFiles)
        }
    }

    @Test fun aFinishedBatchStaysVisibleUntilNewWorkAndCancellationIsExcluded() = runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            val repo=env.repository
            repo.enqueue(sampleJob(id="first",mediaId="one",state=UploadJobState.QUEUED))
            repo.enqueue(sampleJob(id="cancel",mediaId="two",state=UploadJobState.QUEUED))
            val first=UploadBatchProgress.read(testContext(),repo)
            repo.transition("cancel",UploadJobState.CANCELLED)
            driveToComplete(repo,"first","entry")
            val done=UploadBatchProgress.read(testContext(),repo)
            assertEquals(1,done.totals.totalFiles)
            assertEquals(done.totals.totalBytes,done.totals.confirmedBytes)
            assertEquals(done,UploadBatchProgress.read(testContext(),repo))
            repo.enqueue(sampleJob(id="new",mediaId="new",state=UploadJobState.QUEUED))
            val next=UploadBatchProgress.read(testContext(),repo)
            assertNotEquals(first.batchId,next.batchId)
            assertEquals(0L,next.totals.confirmedBytes)
            assertEquals(1,next.totals.totalFiles)
        }
    }
}
