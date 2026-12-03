package app.openbacky.sync.media

import app.openbacky.sync.state.SyncRepository
import app.openbacky.sync.state.MediaKind
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONException
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.IOException
import java.io.InputStream
import java.net.URI
import java.util.concurrent.TimeUnit

const val VIEWER_CHUNK_BYTES = 8 * 1024 * 1024

private val viewerHttp = OkHttpClient.Builder().followRedirects(false).followSslRedirects(false)
    .callTimeout(8, TimeUnit.SECONDS).build()

private fun viewerRequest(origin: URI, path: String, cookie: String) = Request.Builder().url(origin.resolve(path).toURL())
    .header("Cookie", cookie).header("X-Openbacky", "1").header("Cache-Control", "no-store")

private fun viewerJson(request: Request.Builder): JSONObject? = viewerHttp.newCall(request.build()).execute().use { response ->
    if (response.code != 200) return null
    val body = response.peekBody(512 * 1024L + 1)
    if (body.contentLength() > 512 * 1024) return null
    JSONObject(body.string())
}

/** Both servers list only the signed-in account's non-revoked devices. Check anew for each original. */
fun browserOwnsDeviceSession(origin: URI, cookie: String, deviceSessionId: String): Boolean {
    if (cookie.isBlank() || deviceSessionId.isBlank()) return false
    val sessions = try {
        viewerJson(viewerRequest(origin, "/api/device-sessions", cookie))?.optJSONArray("deviceSessions")
    } catch (_: IOException) { null } catch (_: JSONException) { null } ?: return false
    return (0 until sessions.length()).any { sessions.optJSONObject(it)?.opt("id") == deviceSessionId }
}

data class ViewerOriginalProof(val size: Long, val digests: List<String>)

/** The local probe checks a known backup and cannot fall through to a full original download. */
class ViewerOriginalRequest private constructor(val origin: URI, val entryId: String, private val downloadPath: String, val localOnly: Boolean) {
    companion object {
        private const val UUID = "[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}"
        private val path = Regex("(/api/(?:entries|albums/$UUID/items)/($UUID))/(download|viewer-local-original)")
        private val space = Regex("space=$UUID")
        private val sha256 = Regex("[a-f0-9]{64}")
        fun parse(url: URI, origin: URI): ViewerOriginalRequest? {
            if (url.scheme != origin.scheme || url.rawAuthority != origin.rawAuthority || url.userInfo != null || url.rawFragment != null) return null
            val route = path.matchEntire(url.rawPath.orEmpty())?.groupValues ?: return null
            val query = url.rawQuery
            if (query != null && !space.matches(query)) return null
            return ViewerOriginalRequest(origin, route[2], route[1] + "/download" + (query?.let { "?$it" } ?: ""), route[3] == "viewer-local-original")
        }
    }

    /** Use the browser's current account, with its download grant, independently of native backup credentials. */
    fun proof(cookie: String, deviceSessionId: String): ViewerOriginalProof? {
        fun request(path: String) = viewerRequest(origin, path, cookie)
            .apply { if (localOnly) header("X-Openbacky-Viewer", if (path.endsWith("/fingerprint")) "local" else "photo") }
        if (!browserOwnsDeviceSession(origin, cookie, deviceSessionId)) return null
        // The owner fingerprint route checks personal download access. An album or scoped route has an additional grant.
        if (downloadPath != "/api/entries/$entryId/download" &&
            !viewerHttp.newCall(request(downloadPath).head().build()).execute().use { it.code == 200 }) return null
        val proof = viewerJson(request("/api/entries/$entryId/fingerprint")) ?: return null
        val chunkSize = VIEWER_CHUNK_BYTES.toLong()
        if (proof.getString("algorithm") != "sha256-8m-v1" || proof.getLong("chunkSize") != chunkSize) return null
        val size = proof.getLong("size")
        val digests = proof.getJSONArray("digests")
        if (size <= 0 || digests.length() !in 1..4096 || digests.length().toLong() != (size - 1) / chunkSize + 1) return null
        val parts = (0 until digests.length()).map { digests.getString(it) }
        return if (parts.all(sha256::matches)) ViewerOriginalProof(size, parts) else null
    }

    fun digests(cookie: String, deviceSessionId: String, size: Long) =
        proof(cookie, deviceSessionId)?.takeIf { it.size == size }?.digests
}

data class ViewerOriginal(val bytes: InputStream, val size: Long)

/** Deliver exactly the bytes that were hashed. The temporary snapshot has no filesystem name while it holds photo data. */
suspend fun DeviceLibrary.openViewerOriginal(
    repository: SyncRepository, request: ViewerOriginalRequest, cookie: String, cacheDir: File,
    open: (String) -> InputStream, active: suspend () -> Boolean,
): ViewerOriginal? {
    val source = originalMedia(request.entryId, MediaKind.IMAGE) ?: return null
    val credential = repository.loadCredential()?.takeIf { it.origin == request.origin.toString() } ?: return null
    val session = repository.matchingSession(credential.deviceSessionId, credential.origin)
    val expected = request.digests(cookie, credential.deviceSessionId, source.size)?.let { fingerprintKey(source.size, it) } ?: return null
    if (!active()) return null
    val file = File.createTempFile("viewer-original-", ".tmp", cacheDir)
    try {
        file.outputStream().use { output ->
            val input = FileInputStream(file)
            try {
                check(file.delete())
                val selection = DeviceMediaSelection(source.mediaKey(), source.signature().encode())
                val actual = fingerprint(selection, open, output)
                if (actual.key == expected) {
                    session.verify()
                    if (active()) return ViewerOriginal(input, source.size)
                }
            } catch (error: Throwable) {
                input.close()
                throw error
            }
            input.close()
        }
    } finally {
        if (file.exists()) file.delete()
    }
    return null
}
