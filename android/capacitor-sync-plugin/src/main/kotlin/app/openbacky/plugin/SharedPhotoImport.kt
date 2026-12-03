package app.openbacky.plugin

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.os.BundleCompat
import app.openbacky.sync.SyncRuntime
import app.openbacky.sync.state.SyncDestination
import app.openbacky.sync.upload.PickedUploads
import com.getcapacitor.JSObject
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.util.UUID

/** Own incoming URIs natively; the destination chooser receives counts and opaque identity only. */
class SharedPhotoImport(
    private val activity: AppCompatActivity,
    private val openChooser: (String) -> Unit = {},
    private val unlocked: () -> Boolean,
) {
    private var pending: List<Uri>? = null
    private var batchId: String? = null
    private var ownerSession: String? = null
    private var ownerOrigin: String? = null
    private var busy = false

    fun accept(intent: Intent?): Boolean {
        if (intent?.action !in listOf(Intent.ACTION_SEND, Intent.ACTION_SEND_MULTIPLE)) return false
        if (busy || pending != null) { toast("Finish the current import, then share again."); return true }
        val uris = runCatching { app.openbacky.sync.upload.SharedMediaIntents.uris(intent!!) }.getOrDefault(emptyList())
        if (uris.isEmpty() || uris.size > PickedUploads.MAX_PER_PICK) toast("Share 1–100 photos or videos at a time.")
        else { pending = uris; batchId = UUID.randomUUID().toString(); ownerSession = null; ownerOrigin = null }
        return true
    }

    fun saveState(state: Bundle) {
        state.putParcelableArrayList("openbacky.pending-share", ArrayList(pending.orEmpty()))
        state.putString("openbacky.share-batch", batchId)
        state.putString("openbacky.share-owner", ownerSession)
        state.putString("openbacky.share-origin", ownerOrigin)
    }

    fun restoreState(state: Bundle) {
        pending = BundleCompat.getParcelableArrayList(state, "openbacky.pending-share", Uri::class.java)
            ?.distinct()?.filter { it.scheme == "content" && !it.authority.isNullOrBlank() }
            ?.takeIf { it.size in 1..PickedUploads.MAX_PER_PICK }
        batchId = if (pending == null) null else state.getString("openbacky.share-batch") ?: UUID.randomUUID().toString()
        ownerSession = state.getString("openbacky.share-owner")
        ownerOrigin = state.getString("openbacky.share-origin")
    }

    fun resume() { if (pending != null && !busy && unlocked()) batchId?.let(openChooser) }
    fun pause() { }
    fun destroy() { }

    suspend fun getPending(): JSObject {
        val id = batchId ?: return NativeSyncJson.js { put("pending", org.json.JSONObject.NULL) }
        val count = pending?.size ?: return NativeSyncJson.js { put("pending", org.json.JSONObject.NULL) }
        val runtime = SyncRuntime.get(activity)
        val owner = withContext(Dispatchers.IO) {
            runtime.repository.loadCredential()?.takeIf { runtime.repository.getProfile()?.deviceSessionId == it.deviceSessionId }
        }
        check(batchId == id && !busy) { "The shared selection changed. Refresh this screen." }
        if (ownerSession == null && owner != null) { ownerSession = owner.deviceSessionId; ownerOrigin = owner.origin }
        return NativeSyncJson.js { put("pending", NativeSyncJson.js {
            put("batchId", id); put("count", count); put("deviceSessionId", ownerSession ?: org.json.JSONObject.NULL); put("origin", ownerOrigin ?: org.json.JSONObject.NULL)
        }) }
    }

    fun cancel(id: String): JSObject {
        check(!busy && id == batchId) { "The shared selection changed. Refresh this screen." }
        pending = null; batchId = null; ownerSession = null; ownerOrigin = null
        return NativeSyncJson.accepted(1)
    }

    suspend fun upload(id: String, session: String, destination: SyncDestination, alsoSaveToMyStorage: Boolean): JSObject {
        check(!busy && id == batchId && session == ownerSession) { "The shared selection changed. Refresh this screen." }
        val uris = checkNotNull(pending) { "Share the files again." }
        val origin = ownerOrigin
        // Claim and consume on the main thread before any suspension or saved-state callback.
        busy = true
        pending = null; batchId = null
        try {
            val runtime = SyncRuntime.get(activity)
            val current = withContext(Dispatchers.IO) { runtime.repository.loadCredential() }
            check(current?.deviceSessionId == session && current.origin == origin) { "The connected account changed. Share the files again." }
            return withContext(Dispatchers.IO) {
                val staged = uris.mapNotNull { runCatching { runtime.sharedSources.stage(it) }.getOrNull() }
                val owner = runtime.repository.loadCredential()
                if (owner?.deviceSessionId != session || owner.origin != origin) {
                    staged.forEach { runtime.sharedSources.release(it) }
                    return@withContext NativeSyncJson.picked(0, uris.size, app.openbacky.sync.state.NativeErrorCode.DEVICE_AUTH_REQUIRED)
                }
                val result = runtime.pickedUploads.enqueue(staged, destination, session, alsoSaveToMyStorage)
                val paused = runtime.repository.getSettings().paused
                NativeSyncJson.picked(result.accepted, uris.size - staged.size + result.skipped,
                    if (paused && result.accepted > 0) app.openbacky.sync.state.NativeErrorCode.SYNC_PAUSED else null)
            }
        } finally { busy = false; ownerSession = null; ownerOrigin = null }
    }

    private fun toast(message: String) { Toast.makeText(activity, message, Toast.LENGTH_LONG).show() }
}
