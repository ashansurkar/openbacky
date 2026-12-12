package app.openbacky.plugin

import android.app.Activity
import android.content.Intent
import android.os.Looper
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf

class ShareSheetHostActivity : Activity(), ShareSheetHost {
    var allowed = true
    var failure: RuntimeException? = null
    val checkedOnMainThread = mutableListOf<Boolean>()
    override fun shareSheetAllowed(): Boolean { checkedOnMainThread += Looper.myLooper() == Looper.getMainLooper(); return allowed }
    override fun startActivity(intent: Intent?) { failure?.let { throw it }; super.startActivity(intent) }
}

@RunWith(RobolectricTestRunner::class)
class ShareSheetTest {
    @Test fun aLinkOpensTheChooserAsPlainTextWithoutFilesOrGrants() {
        val chooser = ShareSheet.chooser("  https://app.example/s/token  ", "Shared by Asha")!!
        assertEquals(Intent.ACTION_CHOOSER, chooser.action)
        @Suppress("DEPRECATION") val send = chooser.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)!!
        assertEquals(Intent.ACTION_SEND, send.action)
        assertEquals("text/plain", send.type)
        assertEquals("https://app.example/s/token", send.getStringExtra(Intent.EXTRA_TEXT))
        assertEquals("Shared by Asha", send.getStringExtra(Intent.EXTRA_TITLE))
        assertFalse(send.hasExtra(Intent.EXTRA_STREAM))
        assertEquals(0, send.flags and (Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION))
    }

    @Test fun emptyOrOversizedTextIsRefusedAndBadTitlesAreDropped() {
        assertNull(ShareSheet.chooser(null, null))
        assertNull(ShareSheet.chooser("   ", "Title"))
        assertNull(ShareSheet.chooser("x".repeat(ShareSheet.MAX_TEXT + 1), null))
        @Suppress("DEPRECATION") val send = ShareSheet.chooser("https://app.example/s/token", "t".repeat(ShareSheet.MAX_TITLE + 1))!!
            .getParcelableExtra<Intent>(Intent.EXTRA_INTENT)!!
        assertFalse(send.hasExtra(Intent.EXTRA_TITLE))
    }

    private fun sendFromPluginThread(activity: Activity, text: String? = "https://app.example/s/token"): String? {
        var result: String? = "not answered"
        // Capacitor runs plugin methods on its own thread; the host check reads the WebView, so it must not run there.
        val worker = Thread { ShareSheet.send(activity, text, "Shared by Asha") { result = it } }
        worker.start(); worker.join()
        shadowOf(Looper.getMainLooper()).idle()
        return result
    }

    @Test fun aSendFromThePluginThreadChecksTheHostAndOpensTheChooserOnTheMainThread() {
        val activity = Robolectric.buildActivity(ShareSheetHostActivity::class.java).setup().get()
        assertNull(sendFromPluginThread(activity))
        assertEquals(listOf(true), activity.checkedOnMainThread)
        assertEquals(Intent.ACTION_CHOOSER, shadowOf(activity).nextStartedActivity.action)
    }

    @Test fun aLockedAppOrAFailedLaunchIsReportedInsteadOfClosingTheApp() {
        val activity = Robolectric.buildActivity(ShareSheetHostActivity::class.java).setup().get()
        activity.allowed = false
        assertEquals("Unlock openBacky to send this link.", sendFromPluginThread(activity))
        assertNull(shadowOf(activity).nextStartedActivity)
        activity.allowed = true
        assertEquals("There is no link to send.", sendFromPluginThread(activity, text = " "))
        activity.failure = SecurityException("blocked")
        assertEquals("The share sheet could not open. Copy the link instead.", sendFromPluginThread(activity))
        assertEquals(listOf(true, true, true), activity.checkedOnMainThread)
    }
}
