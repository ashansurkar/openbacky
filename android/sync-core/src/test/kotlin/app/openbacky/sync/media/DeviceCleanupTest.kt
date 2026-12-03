package app.openbacky.sync.media

import app.openbacky.sync.state.*
import app.openbacky.sync.testContext
import app.openbacky.sync.upload.enroll
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.util.Calendar

@RunWith(RobolectricTestRunner::class)
class DeviceCleanupTest {
    private fun date(year: Int, month: Int, day: Int): Long = Calendar.getInstance().apply {
        clear(); set(year, month - 1, day)
    }.timeInMillis

    @Test fun preferencesAreValidatedAndResetForAnotherConnection(): Unit = runBlocking {
        val context = testContext()
        context.getSharedPreferences("device_cleanup",0).edit().clear().commit()
        SyncEnvironment.inMemory(context).use { env ->
            enroll(env,"https://staging.openbacky.com","synthetic-cleanup-secret")
            val runtime = app.openbacky.sync.SyncRuntime(context,env.clock,env.credentials,env.scheduler,env.database)
            val cleanup = DeviceCleanup(runtime)
            assertEquals(24,cleanup.settings().retentionMonths)
            assertEquals(DeviceCleanup.Settings(6,false),cleanup.update(6,false))
            assertEquals(DeviceCleanup.Settings(6,false),cleanup.settings())
            for (months in listOf(0,-1,1201)) try { cleanup.update(months,true); fail("Invalid rule accepted") } catch (_: IllegalArgumentException) {}
            cleanup.snooze()
            assertTrue(context.getSharedPreferences("device_cleanup",0).getLong("snoozedUntil",0)>env.clock.nowMillis())
            runtime.repository.clearControlledState()
            assertEquals(DeviceCleanup.Settings(),cleanup.settings())
        }
    }

    @Test fun reminderInvitesReviewAndRespectsDismissalAndDisable(): Unit = runBlocking {
        val context = testContext()
        context.getSharedPreferences("device_cleanup",0).edit().clear().commit()
        org.robolectric.Shadows.shadowOf(context as android.app.Application).grantPermissions(android.Manifest.permission.POST_NOTIFICATIONS)
        SyncEnvironment.inMemory(context).use { env ->
            enroll(env,"https://staging.openbacky.com","synthetic-cleanup-secret")
            val media = DiscoveredMedia("external","42","content://media/external/images/media/42",7,date(2020,1,1),date(2020,1,1),20,"image/jpeg","Camera",MediaKind.IMAGE,MediaObservedState.ACCESSIBLE,dateTaken=date(2020,1,1))
            val catalog = FakeMediaCatalog(mutableListOf(media))
            val library = DeviceLibrary(env.repository,catalog,FakeMediaPermissionReader(MediaAccess.FULL),env.clock)
            val selection = listOf(DeviceMediaSelection(media.mediaKey(),media.signature().encode()))
            val job = library.enqueue(selection,SyncDestination(null,null),false,false,"session-1").jobs.single()
            for (state in listOf(UploadJobState.CREATING_SESSION,UploadJobState.UPLOADING_PARTS,UploadJobState.COMPLETING)) env.repository.transition(job.id,state)
            env.repository.transition(job.id,UploadJobState.COMPLETE,entryId="remote-copy")
            val runtime = app.openbacky.sync.SyncRuntime(context,env.clock,env.credentials,env.scheduler,env.database)
            val cleanup = DeviceCleanup(runtime,library)
            val manager = context.getSystemService(android.content.Context.NOTIFICATION_SERVICE) as android.app.NotificationManager
            cleanup.refreshReminder()
            val notification = org.robolectric.Shadows.shadowOf(manager).getNotification(DeviceCleanup.ID)
            assertNotNull(notification)
            assertTrue(notification.extras.getString(android.app.Notification.EXTRA_TITLE)!!.contains("review"))
            assertEquals("openbacky://app/device-cleanup",org.robolectric.Shadows.shadowOf(notification.contentIntent).savedIntent.data.toString())
            cleanup.cancelNotification();cleanup.refreshReminder()
            assertNull(org.robolectric.Shadows.shadowOf(manager).getNotification(DeviceCleanup.ID))
            cleanup.snooze()
            env.clock.advance(java.util.concurrent.TimeUnit.DAYS.toMillis(8))
            cleanup.refreshReminder()
            assertNotNull(org.robolectric.Shadows.shadowOf(manager).getNotification(DeviceCleanup.ID))
            cleanup.update(6,false);cleanup.refreshReminder()
            assertNull(org.robolectric.Shadows.shadowOf(manager).getNotification(DeviceCleanup.ID))
            try { cleanup.resolve(selection,"other-session",6); fail("Another session accepted") } catch (_: IllegalArgumentException) {}
            try { cleanup.resolve(selection,"session-1",24); fail("Stale rule accepted") } catch (_: IllegalArgumentException) {}
            assertEquals(1,cleanup.resolve(selection,"session-1",6).size)
            catalog.replaceAll(listOf(media.copy(generation=8)))
            try { cleanup.resolve(selection,"session-1",6); fail("Stale revision accepted") } catch (_: IllegalArgumentException) {}
        }
    }

    @Test fun calendarCutoffClampsMonthEndsAndRejectsInvalidRules() {
        assertEquals(date(2024,2,29), DeviceCleanup.cutoff(1,date(2024,3,31)))
        assertEquals(date(2025,2,28), DeviceCleanup.cutoff(1,date(2025,3,31)))
        assertEquals(date(2024,10,20), DeviceCleanup.cutoff(24,date(2026,10,20)))
        for (months in listOf(0,-1,1201)) try { DeviceCleanup.cutoff(months,date(2026,10,20)); fail("Invalid age accepted") } catch (_: IllegalArgumentException) {}
    }

    @Test fun onlyOldUnchangedCompletedRevisionsAreCleanupCandidates(): Unit = runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            enroll(env,"https://example.com","synthetic-cleanup-secret")
            val media = DiscoveredMedia("external","42","content://media/external/images/media/42",7,date(2020,1,1),date(2020,1,1),20,"image/jpeg","Camera",MediaKind.IMAGE,MediaObservedState.ACCESSIBLE,dateTaken=date(2020,1,1))
            val catalog = FakeMediaCatalog(mutableListOf(media))
            val library = DeviceLibrary(env.repository,catalog,FakeMediaPermissionReader(MediaAccess.FULL),env.clock)
            val selection = listOf(DeviceMediaSelection(media.mediaKey(),media.signature().encode()))
            assertFalse(DeviceCleanup.candidate(library.items().single(),24,date(2026,10,20)))
            val job = library.enqueue(selection,SyncDestination(null,null),false,false,"session-1").jobs.single()
            for (state in listOf(UploadJobState.CREATING_SESSION,UploadJobState.UPLOADING_PARTS,UploadJobState.COMPLETING)) env.repository.transition(job.id,state)
            assertFalse(DeviceCleanup.candidate(library.items().single(),24,date(2026,10,20)))
            env.repository.transition(job.id,UploadJobState.COMPLETE,entryId="remote-copy")
            val complete = library.items().single()
            assertTrue(DeviceCleanup.candidate(complete,24,date(2026,10,20)))
            assertFalse(DeviceCleanup.candidate(complete.copy(media=media.copy(dateTaken=null)),24,date(2026,10,20)))
            assertFalse(DeviceCleanup.candidate(complete.copy(media=media.copy(dateModified=date(2026,10,20))),24,date(2026,10,20)))
            catalog.replaceAll(listOf(media.copy(generation=8)))
            assertFalse(DeviceCleanup.candidate(library.items().single(),24,date(2026,10,20)))
        }
    }
}
