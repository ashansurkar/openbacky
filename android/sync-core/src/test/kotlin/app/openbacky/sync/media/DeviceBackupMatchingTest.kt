package app.openbacky.sync.media

import android.Manifest
import android.app.Application
import androidx.work.*
import androidx.work.testing.SynchronousExecutor
import androidx.work.testing.WorkManagerTestInitHelper
import app.openbacky.sync.SyncRuntime
import app.openbacky.sync.auth.DeviceCredential
import app.openbacky.sync.auth.NativeOriginPolicy
import app.openbacky.sync.state.*
import app.openbacky.sync.testContext
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows

@RunWith(RobolectricTestRunner::class)
class DeviceBackupMatchingTest {
    private val origin="https://example.test"
    @Before fun setup(){
        testContext().getSharedPreferences("backup_matching",0).edit().clear().commit()
        WorkManagerTestInitHelper.initializeTestWorkManager(testContext(),Configuration.Builder().setExecutor(SynchronousExecutor()).setTaskExecutor(SynchronousExecutor()).build())
        Shadows.shadowOf(testContext() as Application).grantPermissions(Manifest.permission.READ_MEDIA_IMAGES)
    }
    private fun runtime(env:SyncEnvironment)=SyncRuntime(testContext(),env.clock,env.credentials,env.scheduler,env.database,NativeOriginPolicy(origin,false))
    private fun pending()=WorkManager.getInstance(testContext()).getWorkInfosForUniqueWork(DeviceBackupMatching.WORK).get().filterNot { it.state.isFinished }
    @Test fun permissionAndEnrollmentQueueOneNetworkConstrainedReadEvenWhenUploadsAreOff():Unit=runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            val runtime=runtime(env)
            runtime.backupMatching.request();assertTrue(pending().isEmpty())
            runtime.repository.enroll(DeviceCredential("session",origin,"fixture-secret",listOf("device:upload"),1,null))
            runtime.backupMatching.request();runtime.backupMatching.request(force=true)
            assertEquals(1,pending().size);assertEquals(NetworkType.UNMETERED,pending().single().constraints.requiredNetworkType)
            assertFalse(runtime.repository.getSettings().enabled);assertTrue(runtime.repository.listJobs().jobs.isEmpty())
            assertEquals("queued",runtime.backupMatching.status().state)
            // Recreate the coordinator as an Activity/process would: persisted work and state survive.
            val recreated=DeviceBackupMatching(runtime);assertEquals("queued",recreated.status().state)
            assertEquals("session",recreated.status().deviceSessionId)
            val first=pending().single().id
            runtime.repository.updateSettings(runtime.repository.getSettings().copy(constraints=emptyList()))
            recreated.request(force=true);assertEquals(1,pending().size)
            assertNotEquals(first,pending().single().id);assertEquals(NetworkType.CONNECTED,pending().single().constraints.requiredNetworkType)
            recreated.stop();assertTrue(pending().isEmpty());assertEquals("idle",recreated.status().state)
        }
    }
    @Test fun revokedPermissionAndStaleWorkerScopeCannotContinueMatching():Unit=runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            val runtime=runtime(env);runtime.repository.enroll(DeviceCredential("session",origin,"fixture-secret",listOf("device:upload"),1,null))
            runtime.backupMatching.request()
            assertEquals(ListenableWorker.Result.success(),runtime.backupMatching.run("other-session@$origin"))
            Shadows.shadowOf(testContext() as Application).denyPermissions(Manifest.permission.READ_MEDIA_IMAGES)
            runtime.backupMatching.request();assertTrue(pending().isEmpty());assertEquals("unavailable",runtime.backupMatching.status().state)
            assertEquals(NativeErrorCode.PERMISSION_REQUIRED,runtime.backupMatching.status().errorCode)
        }
    }
    @Test fun onlyVisibleRequestsMarkTheScanForForegroundAndTheMarkIsOneUse():Unit=runBlocking {
        UserInitiatedMatching.clear()
        SyncEnvironment.inMemory(testContext()).use { env ->
            val runtime=runtime(env);runtime.repository.enroll(DeviceCredential("session",origin,"fixture-secret",listOf("device:upload"),1,null))
            // Refreshes, retries and post-upload requests stay ordinary background work.
            runtime.backupMatching.request(force=true);assertFalse(UserInitiatedMatching.consume())
            runtime.backupMatching.request(force=true,userInitiated=true);assertEquals(1,pending().size)
            assertTrue(UserInitiatedMatching.consume());assertFalse(UserInitiatedMatching.consume())
            runtime.backupMatching.request(force=true,userInitiated=true);runtime.backupMatching.stop();assertFalse(UserInitiatedMatching.consume())
        }
    }
}
