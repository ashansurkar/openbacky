package app.openbacky.plugin

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import androidx.annotation.MainThread
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

interface ShareSheetHost {
    /** True only while the app is unlocked and showing the configured openBacky origin. */
    fun shareSheetAllowed(): Boolean
}

/** Android's share sheet for a link, so people can send it to WhatsApp or any other app. Plain text only. */
object ShareSheet {
    const val MAX_TEXT = 2000
    const val MAX_TITLE = 200

    /** The chooser for [text], or null when there is nothing sendable. Never attaches files or URI grants. */
    fun chooser(text: String?, title: String?): Intent? {
        val body = text?.trim().orEmpty()
        if (body.isEmpty() || body.length > MAX_TEXT) return null
        val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, body)
        title?.trim()?.takeIf { it.isNotEmpty() && it.length <= MAX_TITLE }?.let { send.putExtra(Intent.EXTRA_TITLE, it) }
        return Intent.createChooser(send, null)
    }

    /**
     * Opens the chooser from any thread and reports null when it opened, or why it did not. The host check reads
     * the WebView, which only the main thread may touch, so everything runs there. An exception on Capacitor's
     * plugin thread would close the app.
     */
    fun send(activity: Activity, text: String?, title: String?, done: (String?) -> Unit) =
        activity.runOnUiThread { done(open(activity, text, title)) }

    @MainThread
    internal fun open(activity: Activity, text: String?, title: String?): String? {
        if ((activity as? ShareSheetHost)?.shareSheetAllowed() != true) return "Unlock openBacky to send this link."
        val chooser = chooser(text, title) ?: return "There is no link to send."
        return try { activity.startActivity(chooser); null }
        catch (_: ActivityNotFoundException) { "No app on this phone can send links." }
        catch (_: RuntimeException) { "The share sheet could not open. Copy the link instead." }
    }
}

@CapacitorPlugin(name = "ShareSheet")
class ShareSheetPlugin : Plugin() {
    @PluginMethod fun sendText(call: PluginCall) {
        ShareSheet.send(activity, call.getString("text"), call.getString("title")) { error ->
            if (error == null) call.resolve(JSObject()) else call.reject(error)
        }
    }
}
