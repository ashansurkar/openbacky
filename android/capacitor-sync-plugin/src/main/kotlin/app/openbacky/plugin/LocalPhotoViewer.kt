package app.openbacky.plugin

import android.content.Context
import android.net.Uri
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import app.openbacky.sync.SyncRuntime
import app.openbacky.sync.media.ViewerOriginalRequest
import app.openbacky.sync.media.openViewerOriginal
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import java.net.URI

/** WebView calls intercept on a worker thread. A miss goes through its usual authenticated download path. */
class LocalPhotoViewer(private val context: Context, serverOrigin: String, private val trustedPage: () -> Boolean) {
    private val origin = URI(serverOrigin.trimEnd('/'))

    fun intercept(request: WebResourceRequest): WebResourceResponse? {
        if (request.isForMainFrame || request.method != "GET") return null
        val headers = request.requestHeaders
        val marker = headers.entries.firstOrNull { it.key.equals("X-Openbacky-Viewer", true) }?.value
        if (marker != "local" && marker != "original") return null
        if (headers.keys.any { it.equals("Range", true) } ||
            headers.any { it.key.equals("Sec-Fetch-Site", true) && it.value != "same-origin" }) return null
        val route = runCatching { ViewerOriginalRequest.parse(URI(request.url.toString()), origin) }.getOrNull() ?: return null
        if (route.localOnly != (marker == "local")) return null
        val response = try {
            runBlocking {
                suspend fun cookie() = withContext(Dispatchers.Main) {
                    if (trustedPage()) CookieManager.getInstance().getCookie("$origin/api/") else null
                }
                val current = cookie()?.takeIf { it.isNotBlank() } ?: return@runBlocking null
                val runtime = SyncRuntime.get(context)
                val photo = runtime.deviceLibrary.openViewerOriginal(runtime.repository, route, current, context.cacheDir,
                    open = { uri -> requireNotNull(context.contentResolver.openInputStream(Uri.parse(uri))) },
                    active = { cookie() == current }) ?: return@runBlocking null
                WebResourceResponse("application/octet-stream", null, 200, "OK", mapOf(
                    "Content-Length" to photo.size.toString(), "Cache-Control" to "private, no-store",
                    "X-Openbacky-Local" to "verified",
                    "X-Content-Type-Options" to "nosniff",
                ), photo.bytes)
            }
        } catch (_: Exception) {
            null
        }
        return response ?: if (route.localOnly) WebResourceResponse("application/octet-stream", null, 204, "No Content",
            mapOf("Cache-Control" to "no-store"), null) else null
    }
}
