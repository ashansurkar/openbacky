package app.openbacky.plugin

import android.content.Context
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import app.openbacky.sync.SyncRuntime
import app.openbacky.sync.media.DeviceMediaSelection
import app.openbacky.sync.media.VideoRange
import app.openbacky.sync.media.VideoRangeStream
import app.openbacky.sync.media.ViewerOriginalProof
import app.openbacky.sync.media.ViewerOriginalRequest
import app.openbacky.sync.media.browserOwnsDeviceSession
import app.openbacky.sync.media.signature
import app.openbacky.sync.state.MediaKind
import app.openbacky.sync.state.SyncRepository
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import java.net.URI
import java.util.UUID

interface PhoneVideoHost {
    val phoneVideos: PhoneVideoDisplay?
}

/** One display-only video URL for the foreground viewer. The media element may reopen it to seek. */
class PhoneVideoDisplay(private val context: Context, server: String, private val trustedPage: () -> Boolean) {
    private val origin = URI(server.trimEnd('/'))
    private class Grant(val ticket: String, val selection: DeviceMediaSelection, val cookie: String,
        val session: SyncRepository.MatchingSession, val deviceId: String, val backup: ViewerOriginalRequest?, val proof: ViewerOriginalProof?) {
        @Volatile var revoked = false
            private set
        fun revoke() { revoked = true }
    }
    @Volatile private var current: Grant? = null
    private var generation = 0L // Mutated only on the main thread.

    private fun cookie() = if (trustedPage() && !HOST.equals(origin.host, true))
        CookieManager.getInstance().getCookie("$origin/api/")?.takeIf { it.isNotBlank() } else null

    fun clear() { generation++; current = null }
    fun release(ticket: String) { if (current?.ticket == ticket) clear() }

    suspend fun prepare(selection: DeviceMediaSelection?, path: String?): String? {
        if ((selection == null) == (path == null)) return null
        val backup = if (path == null) null else ViewerOriginalRequest.parse(origin.resolve(path), origin)?.takeIf { it.localOnly } ?: return null
        val (epoch, browser) = withContext(Dispatchers.Main.immediate) {
            clear()
            generation to cookie()
        }
        if (browser == null) return null
        val grant = withContext(Dispatchers.IO) {
            val runtime = SyncRuntime.get(context)
            val credential = runtime.repository.loadCredential()?.takeIf { it.origin == origin.toString() } ?: return@withContext null
            val session = runtime.repository.matchingSession(credential.deviceSessionId, credential.origin)
            // Check the browser's access before consulting the device about this selection.
            val deviceId = credential.deviceSessionId
            val proof = if (backup != null) {
                backup.proof(browser, deviceId) ?: return@withContext null
            } else {
                if (!browserOwnsDeviceSession(origin, browser, deviceId)) return@withContext null
                null
            }
            val media = if (backup == null) runtime.deviceLibrary.resolve(listOf(requireNotNull(selection))).single()
                else runtime.deviceLibrary.originalMedia(backup.entryId, MediaKind.VIDEO) ?: return@withContext null
            if (media.kind != MediaKind.VIDEO || media.size <= 0 || !videoMime.matches(media.mime.orEmpty().lowercase())) return@withContext null
            if (proof != null && proof.size != media.size) return@withContext null
            Grant(UUID.randomUUID().toString(), DeviceMediaSelection(media.mediaKey(), media.signature().encode()),
                browser, session, deviceId, backup, proof)
        } ?: return null
        return withContext(Dispatchers.Main.immediate) {
            if (epoch != generation || browser != cookie() || !grant.session.isCurrent()) null else { current = grant; grant.ticket }
        }
    }

    fun intercept(request: WebResourceRequest): WebResourceResponse? {
        val uri = request.url
        if (!HOST.equals(uri.host, true)) return null
        fun header(name: String) = request.requestHeaders.entries.firstOrNull { it.key.equals(name, true) }?.value
        val destination = header("Sec-Fetch-Dest")
        if (uri.scheme != "https" || uri.encodedAuthority != HOST || uri.encodedQuery != null || uri.fragment != null ||
            request.isForMainFrame || request.method !in setOf("GET", "HEAD") || destination != null && destination != "video") return denied()
        return runBlocking {
            val grant = current?.takeIf { uri.encodedPath == "/${it.ticket}" && !it.revoked } ?: return@runBlocking denied()
            try { serve(grant, request.method, header("Range")) } catch (_: Exception) { denied(grant) }
        }
    }

    private fun active(grant: Grant) = current === grant && !grant.revoked && grant.session.isCurrent()
    private suspend fun authorizedPage(grant: Grant) = withContext(Dispatchers.Main) { active(grant) && cookie() == grant.cookie }

    private suspend fun serve(grant: Grant, method: String, rangeHeader: String?): WebResourceResponse {
        if (!authorizedPage(grant)) return denied(grant)
        grant.session.verify()
        if (grant.backup != null) {
            if (grant.backup.proof(grant.cookie, grant.deviceId) != grant.proof) return denied(grant)
        } else if (!browserOwnsDeviceSession(origin, grant.cookie, grant.deviceId)) return denied(grant)
        val media = SyncRuntime.get(context).deviceLibrary.resolve(listOf(grant.selection)).single()
        val mime = media.mime.orEmpty().lowercase()
        if (media.kind != MediaKind.VIDEO || !videoMime.matches(mime)) return denied(grant)
        grant.session.verify()
        if (!authorizedPage(grant)) return denied(grant)
        val size = media.size
        val requested = rangeHeader.takeIf { method == "GET" }
        val range = VideoRange.parse(requested, size) ?: return WebResourceResponse(mime, null, 416,
            "Range Not Satisfiable", HEADERS + ("Content-Range" to "bytes */$size"), null)
        val partial = requested != null
        val headers = HEADERS + ("Content-Length" to range.length.toString()) +
            (if (partial) mapOf("Content-Range" to "bytes ${range.start}-${range.end}/$size") else emptyMap())
        val stream = if (method == "HEAD") null else {
            val descriptor = context.contentResolver.openFileDescriptor(Uri.parse(media.uri), "r") ?: return denied(grant)
            val input = ParcelFileDescriptor.AutoCloseInputStream(descriptor)
            try { VideoRangeStream(input, range, size, grant.proof?.digests, grant::revoke) { active(grant) } }
            catch (failure: Throwable) { input.close(); throw failure }
        }
        if (!active(grant)) { stream?.close(); return denied(grant) }
        return WebResourceResponse(mime, null, if (partial) 206 else 200, if (partial) "Partial Content" else "OK", headers, stream)
    }

    private fun denied(grant: Grant? = null): WebResourceResponse {
        grant?.revoke()
        return WebResourceResponse("text/plain", null, 404, "Not Found", HEADERS, null)
    }

    companion object {
        private const val HOST = "device-videos.openbacky.invalid"
        private val videoMime = Regex("video/[a-z0-9][a-z0-9.+-]*")
        private val HEADERS = mapOf("Cache-Control" to "no-store", "Accept-Ranges" to "bytes",
            "X-Content-Type-Options" to "nosniff", "Content-Security-Policy" to "default-src 'none'")
    }
}
