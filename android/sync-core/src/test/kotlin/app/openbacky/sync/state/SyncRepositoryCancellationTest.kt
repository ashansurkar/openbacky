package app.openbacky.sync.state

import app.openbacky.sync.auth.DeviceCredential
import app.openbacky.sync.auth.DeviceCredentialStore
import app.openbacky.sync.auth.InMemoryDeviceCredentialStore
import app.openbacky.sync.testContext
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class SyncRepositoryCancellationTest {
    @Test fun cancellingSettingsReadKeepsBackupRunning() = cancelledRead(1) { getSettings() }
    @Test fun cancellingStatusReadKeepsBackupRunning() = cancelledRead(2) { snapshot() }
    @Test fun cancellingDiagnosticsReadKeepsBackupRunning() = cancelledRead(3) { diagnostics() }

    private fun cancelledRead(loads: Int, read: suspend SyncRepository.() -> Any) {
        val credentials = PausingCredentials()
        SyncEnvironment.inMemory(testContext(), credentials = credentials).use { env -> runBlocking {
            val settings = env.repository.updateSettings(DefaultSyncSettings.VALUE.copy(
                enabled = true, destination = SyncDestination(null, "camera-backup"),
                sourceFolders = listOf("DCIM/Camera"),
            ))
            env.repository.upsertProfile(SyncProfile("profile", "https://app.openbacky.com", "session", true, 1, 1))
            env.repository.saveCredential(DeviceCredential("session", "https://app.openbacky.com", "test-secret", listOf("device.upload"), 1, "Test phone"))
            env.repository.enqueue(NewUploadJob(
                id = "pending-camera-photo", source = SourceSignature("external", "1", null, 100, 1, "image/jpeg"),
                destination = settings.destination, initialState = UploadJobState.QUEUED,
                organization = """{"sourceKey":"DCIM/Camera"}""",
            ))
            val scheduled = env.scheduler.scheduled.toList()
            credentials.pauseAfter(loads)
            val reader = launch { env.repository.read() }
            credentials.waiting.await()
            reader.cancelAndJoin()

            assertFalse("Cancelling one caller must not stop the process-wide engine", env.repository.isStopped())
            assertEquals(0, env.scheduler.cancelAllCount)
            assertEquals(scheduled, env.scheduler.scheduled.toList())
            val snapshot = env.repository.snapshot()
            assertTrue(snapshot.enrolled)
            assertFalse(snapshot.stopped)
            assertEquals(settings, snapshot.settings)
            assertEquals(1, snapshot.counts.queued)
            val claim = env.repository.claimNext("next-worker")
            assertNotNull("The pending photo must remain claimable without a reconnect", claim)
            assertEquals("pending-camera-photo", claim!!.job.id)
        } }
    }

    private class PausingCredentials : DeviceCredentialStore {
        private val delegate = InMemoryDeviceCredentialStore()
        val waiting = CompletableDeferred<Unit>()
        private var remaining = 0
        fun pauseAfter(loads: Int) { remaining = loads }
        override suspend fun load(): DeviceCredential? {
            if (remaining > 0 && --remaining == 0) {
                waiting.complete(Unit)
                awaitCancellation()
            }
            return delegate.load()
        }
        override suspend fun save(credential: DeviceCredential) = delegate.save(credential)
        override suspend fun clear() = delegate.clear()
    }
}
