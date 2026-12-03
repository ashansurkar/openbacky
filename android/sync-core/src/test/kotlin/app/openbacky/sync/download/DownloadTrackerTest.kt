package app.openbacky.sync.download

import android.app.DownloadManager
import android.net.Uri
import app.openbacky.sync.testContext
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows

@RunWith(RobolectricTestRunner::class)
class DownloadTrackerTest {
    private val context = testContext()
    private val manager = context.getSystemService(android.content.Context.DOWNLOAD_SERVICE) as DownloadManager
    private val tracker = DownloadTracker(context)
    @Before fun reset() { tracker.clear() }
    private fun enqueue() = manager.enqueue(DownloadManager.Request(Uri.parse("https://example.test/fixture")))

    @Test fun scopesSurviveReloadAndUnknownOrOtherAccountIdsCannotBeChanged() {
        val a = enqueue(); val b = enqueue(); val unknown = enqueue()
        tracker.track(a, "a.jpg", "account-a"); tracker.track(b, "b.jpg", "account-b")
        assertEquals(listOf("a.jpg"), DownloadTracker(context).list("account-a").map { it.name })
        assertTrue(tracker.list(null).isEmpty())
        assertFalse(tracker.cancel(b.toString(), "account-a"))
        assertFalse(tracker.cancel(unknown.toString(), "account-a"))
        assertFalse(tracker.cancel("../$a", "account-a"))
        assertNull(tracker.openIntent(b.toString(), "account-a"))
        assertNotNull(Shadows.shadowOf(manager).getRequest(b))
    }
    @Test fun reportsRealBytesAndCancelsOnlyAnOwnedUnfinishedRequest() {
        val id=enqueue();tracker.track(id,"a.jpg","owner")
        val request=Shadows.shadowOf(Shadows.shadowOf(manager).getRequest(id))
        request.setStatus(DownloadManager.STATUS_RUNNING);request.setBytesSoFar(26);request.setTotalSize(100)
        val item=tracker.list("owner").single()
        assertEquals("running",item.state);assertEquals(26L,item.received);assertEquals(100L,item.total)
        assertTrue(tracker.cancel(id.toString(),"owner"));assertTrue(tracker.list("owner").isEmpty())
    }
    @Test fun completedFileIsNeverRemovedAndLogoutClearsOnlyMetadata() {
        val id=enqueue();tracker.track(id,"finished.pdf","owner")
        Shadows.shadowOf(Shadows.shadowOf(manager).getRequest(id)).setStatus(DownloadManager.STATUS_SUCCESSFUL)
        assertEquals("complete",tracker.list("owner").single().state)
        assertFalse(tracker.cancel(id.toString(),"owner"));assertNotNull(Shadows.shadowOf(manager).getRequest(id))
        tracker.clear();assertTrue(tracker.list("owner").isEmpty());assertNotNull(Shadows.shadowOf(manager).getRequest(id))
    }
}
