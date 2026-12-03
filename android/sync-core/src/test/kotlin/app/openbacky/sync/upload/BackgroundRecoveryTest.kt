package app.openbacky.sync.upload

import app.openbacky.sync.testContext
import app.openbacky.sync.state.*
import kotlinx.coroutines.*
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class BackgroundRecoveryTest {
    @Test fun cancelAfterFirstConfirmedPart() = runBlocking {
        installFakeMediaProvider()
        val server = FakeOpenBackyServer().start()
        try { SyncEnvironment.inMemory(testContext()).use { env ->
            enroll(env,server.origin(),server.secret)
            val (uri,bytes) = seedBytes(size = 64000)
            enqueueMediaJob(env,uri,bytes.size.toLong(),mime="video/mp4")
            val engine = NativeUploadEngine(env.repository,testContext().contentResolver,true)
            val boundary = CompletableDeferred<Unit>()
            val first = launch { engine.processNext("old") { offset, _ ->
                if (offset > 0) { boundary.complete(Unit); awaitCancellation() }
            } }
            withTimeout(15000) { boundary.await() }
            first.cancelAndJoin()
            assertNull(env.database.jobs().get(TEST_JOB_ID)!!.claimedBy)
            assertEquals(UploadJobState.COMPLETE,engine.processNext("replacement")!!.state)
        } } finally { server.stop() }
    }
    @Test fun retryBecomesClaimableOnlyAfterBackoff() = runBlocking {
        installFakeMediaProvider()
        SyncEnvironment.inMemory(testContext()).use { env ->
            val (uri,bytes) = seedBytes()
            enqueueMediaJob(env,uri,bytes.size.toLong(),mime="video/mp4")
            env.repository.claimNext("first")!!
            env.repository.transition(TEST_JOB_ID,UploadJobState.FAILED_RETRYABLE)
            assertNull(env.repository.claimNext("early"))
            env.clock.advance(86400000)
            assertEquals(TEST_JOB_ID, env.repository.actionableQueue().single().id)
            assertEquals(UploadJobState.CREATING_SESSION,env.repository.claimNext("replacement")!!.job.state)
            assertNull(env.repository.claimNext("competitor"))
        }
    }
}
