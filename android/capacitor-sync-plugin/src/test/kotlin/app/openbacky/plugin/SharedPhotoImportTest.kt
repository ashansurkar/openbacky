package app.openbacky.plugin

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.appcompat.app.AppCompatActivity
import kotlinx.coroutines.async
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class SharedPhotoImportTest {
    private fun activity(): AppCompatActivity {
        val controller = Robolectric.buildActivity(AppCompatActivity::class.java)
        controller.get().setTheme(androidx.appcompat.R.style.Theme_AppCompat)
        return controller.setup().get()
    }

    @Test fun pendingSelectionSurvivesActivityRecreationAndStaysBehindAppLock() {
        val uri = Uri.parse("content://gallery/photo/1")
        var opened = 0
        var unlocked = false
        val first = SharedPhotoImport(activity(), openChooser = { opened++ }) { unlocked }
        assertTrue(first.accept(Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM, uri)))
        val state = Bundle()
        first.saveState(state)
        assertNotNull(state.getString("openbacky.share-batch"))
        first.destroy()
        val recreated = SharedPhotoImport(activity(), openChooser = { opened++ }) { unlocked }
        recreated.restoreState(state)
        recreated.resume()
        assertEquals(0, opened)
        unlocked = true
        recreated.resume()
        assertEquals(1, opened)
        val savedAgain = Bundle()
        recreated.saveState(savedAgain)
        assertEquals(state.getString("openbacky.share-batch"), savedAgain.getString("openbacky.share-batch"))
        @Suppress("DEPRECATION")
        assertEquals(listOf(uri), savedAgain.getParcelableArrayList<Uri>("openbacky.pending-share"))
        recreated.destroy()
    }

    @Test fun cancellationRejectsStaleBatchAndDoesNotConsumeANewerSelection() {
        val importer = SharedPhotoImport(activity()) { false }
        val uri = Uri.parse("content://gallery/photo/2")
        importer.accept(Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM, uri))
        val state = Bundle(); importer.saveState(state)
        val id = state.getString("openbacky.share-batch")!!
        assertTrue(runCatching { importer.cancel("stale-batch") }.isFailure)
        importer.cancel(id)
        importer.accept(Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM, uri))
        val newer = Bundle(); importer.saveState(newer)
        assertNotEquals(id, newer.getString("openbacky.share-batch"))
        assertTrue(runCatching { importer.cancel(id) }.isFailure)
        val retained = Bundle(); importer.saveState(retained)
        assertEquals(newer.getString("openbacky.share-batch"), retained.getString("openbacky.share-batch"))
    }

    @Test fun uploadClaimsBatchBeforeLookupSoConcurrentCallsAndSavedStateCannotReplay() = kotlinx.coroutines.runBlocking {
        val host = activity()
        val entered = kotlinx.coroutines.CompletableDeferred<Unit>()
        val release = kotlinx.coroutines.CompletableDeferred<Unit>()
        var block = false
        val store = object : app.openbacky.sync.auth.DeviceCredentialStore {
            var value: app.openbacky.sync.auth.DeviceCredential? = null
            override suspend fun load(): app.openbacky.sync.auth.DeviceCredential? {
                if (block) { entered.complete(Unit); release.await() }
                return value
            }
            override suspend fun save(credential: app.openbacky.sync.auth.DeviceCredential) { value = credential }
            override suspend fun clear() { value = null }
        }
        val env = app.openbacky.sync.state.SyncEnvironment.inMemory(host)
        val runtime = app.openbacky.sync.SyncRuntime(host, env.clock, store, env.scheduler, env.database)
        app.openbacky.sync.SyncRuntime.installForTests(runtime)
        try {
            val origin = "https://staging.openbacky.com"
            runtime.repository.upsertProfile(app.openbacky.sync.state.SyncProfile("profile", origin, "session", true, 1, 1))
            runtime.repository.saveCredential(app.openbacky.sync.auth.DeviceCredential("session", origin, "synthetic-test-token", listOf("device.upload"), 1, "Test"))
            val importer = SharedPhotoImport(host) { true }
            importer.accept(Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM, Uri.parse("content://unavailable.gallery/photo/1")))
            val info = importer.getPending().getJSONObject("pending")
            val id = info.getString("batchId")
            block = true
            val first = async { importer.upload(id, "session", app.openbacky.sync.state.SyncDestination(null, null), alsoSaveToMyStorage = false) }
            entered.await()
            try {
                val saved = Bundle(); importer.saveState(saved)
                assertNull(saved.getString("openbacky.share-batch"))
                @Suppress("DEPRECATION")
                assertTrue(saved.getParcelableArrayList<Uri>("openbacky.pending-share")!!.isEmpty())
                assertTrue(runCatching { importer.upload(id, "session", app.openbacky.sync.state.SyncDestination(null, null), alsoSaveToMyStorage = false) }.isFailure)
                assertTrue(runCatching { importer.cancel(id) }.isFailure)
                val recreated = SharedPhotoImport(host) { true }
                recreated.restoreState(saved)
                assertTrue(recreated.getPending().isNull("pending"))
            } finally { release.complete(Unit) }
            assertEquals(0, first.await().getInt("accepted"))
        } finally { release.complete(Unit); app.openbacky.sync.SyncRuntime.resetForTests(); env.close() }
    }

    @Test fun emptySavedStateDoesNotReplayTheOriginalShare() {
        val importer = SharedPhotoImport(activity()) { false }
        importer.restoreState(Bundle())
        val saved = Bundle()
        importer.saveState(saved)
        @Suppress("DEPRECATION")
        assertTrue(saved.getParcelableArrayList<Uri>("openbacky.pending-share")!!.isEmpty())
        importer.destroy()
    }
}
