package app.openbacky.plugin

import android.content.Context
import android.os.SystemClock
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import app.openbacky.sync.SyncRuntime
import app.openbacky.sync.media.DeviceMediaSelection
import app.openbacky.sync.media.browserOwnsDeviceSession
import app.openbacky.sync.state.MediaKind
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import java.net.URI
import java.util.UUID

interface PhonePhotoHost {
    fun prepareDevicePhoto(selection: DeviceMediaSelection): String?
}

/** A one-use image on a separate, app-intercepted origin. The page can display it but cannot read its bytes. */
class PhonePhotoDisplay(private val context: Context, server: String, private val trustedPage: () -> Boolean) {
    private val origin = URI(server.trimEnd('/'))
    private data class Grant(val ticket: String, val selection: DeviceMediaSelection, val cookie: String, val expires: Long, val generation: Long)
    private var generation = 0L
    private var pending: Grant? = null // Accessed on the main thread only.

    private fun cookie() = if (trustedPage() && !HOST.equals(origin.host, ignoreCase = true))
        CookieManager.getInstance().getCookie("$origin/api/")?.takeIf { it.isNotBlank() } else null

    fun prepare(selection: DeviceMediaSelection): String? {
        val current = cookie() ?: return null
        val ticket = UUID.randomUUID().toString()
        pending = Grant(ticket, selection, current, SystemClock.elapsedRealtime() + 30_000, ++generation)
        return ticket
    }

    fun clear() { generation++; pending = null }

    private fun current(grant: Grant) = grant.generation == generation && grant.expires > SystemClock.elapsedRealtime() && cookie() == grant.cookie

    fun intercept(request: WebResourceRequest): WebResourceResponse? {
        val uri = request.url
        if (!HOST.equals(uri.host, ignoreCase = true)) return null
        val denied = { WebResourceResponse("text/plain", null, 404, "Not Found", HEADERS, null) }
        val destination = request.requestHeaders.entries.firstOrNull { it.key.equals("Sec-Fetch-Dest", true) }?.value
        if (uri.scheme != "https" || uri.encodedAuthority != HOST || uri.encodedQuery != null || uri.fragment != null ||
            request.isForMainFrame || request.method != "GET" || destination != null && destination != "image") return denied()
        return try {
            runBlocking {
                val grant = withContext(Dispatchers.Main) {
                    val candidate = pending ?: return@withContext null
                    if (uri.encodedPath != "/${candidate.ticket}") return@withContext null
                    pending = null
                    candidate.takeIf(::current)
                } ?: return@runBlocking denied()
                val runtime = SyncRuntime.get(context)
                val credential = runtime.repository.loadCredential()?.takeIf { it.origin == origin.toString() } ?: return@runBlocking denied()
                val session = runtime.repository.matchingSession(credential.deviceSessionId, credential.origin)
                if (!browserOwnsDeviceSession(origin, grant.cookie, credential.deviceSessionId)) return@runBlocking denied()
                val media = runtime.deviceLibrary.resolve(listOf(grant.selection)).single()
                val mime = media.mime?.lowercase()
                if (media.kind != MediaKind.IMAGE || mime == null || mime !in RASTER) return@runBlocking denied()
                session.verify()
                if (!withContext(Dispatchers.Main) { current(grant) }) return@runBlocking denied()
                val stream = context.contentResolver.openInputStream(android.net.Uri.parse(media.uri)) ?: return@runBlocking denied()
                WebResourceResponse(mime, null, 200, "OK", HEADERS, stream)
            }
        } catch (_: Exception) { denied() }
    }

    companion object {
        private const val HOST = "device-photos.openbacky.invalid"
        private val HEADERS = mapOf("Cache-Control" to "no-store", "X-Content-Type-Options" to "nosniff", "Content-Security-Policy" to "default-src 'none'")
        private val RASTER = setOf("image/jpeg", "image/jpg", "image/png", "image/webp", "image/avif", "image/gif", "image/heif", "image/heic", "image/bmp")
    }
}
