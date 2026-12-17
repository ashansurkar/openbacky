package app.openbacky.plugin

import android.content.Context
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import app.openbacky.sync.SyncRuntime
import app.openbacky.sync.route.HomeRouteRules
import app.openbacky.sync.route.HomeRouteService
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.ByteArrayInputStream
import java.io.IOException
import java.net.URI
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Serves the WebView's own reads (`GET`/`HEAD` under `/api/`) from the server's verified home-network route
 * (docs/HOME_NETWORK.md). The page keeps its public origin, cookies, passkeys and secure context; only the
 * connection changes. Sign-in, the route key and anything with a body stay on the public origin, because
 * `shouldInterceptRequest` can't see request bodies. Any failure returns null so the WebView goes public.
 *
 * Only openBacky's own cookies travel over the route, and nothing the route sets is written back: a reverse
 * proxy's single-sign-on cookie never crosses plain HTTP, and the home network can't plant cookies on the
 * public origin. API responses are not cacheable, so there is no disk cache to leak between accounts.
 *
 * Only reads made by the server's own top-level page use the route ([trustedPage] fails closed), and
 * revalidations stay public, because a `WebResourceResponse` can't carry a 304.
 */
class HomeRouteReads(
    context: Context,
    origin: String,
    /** Whether the WebView's top-level page is currently the server's own page. */
    private val trustedPage: () -> Boolean,
    private val routes: HomeRouteService = SyncRuntime.get(context).webHomeRoutes,
) {
    private val serverOrigin: String = origin.trimEnd('/')
    private val server: URI? = runCatching { URI(serverOrigin) }.getOrNull()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val preparing = AtomicBoolean(false)
    @Volatile private var preparedAt = 0L
    private val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(3, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .followRedirects(false)
        .followSslRedirects(false)
        .retryOnConnectionFailure(false)
        .build()

    fun intercept(request: WebResourceRequest): WebResourceResponse? {
        val server = server ?: return null
        val url = request.url
        val method = request.method.uppercase()
        if (request.isForMainFrame || (method != "GET" && method != "HEAD")) return null
        if (!url.scheme.equals(server.scheme, true) || !url.host.equals(server.host, true) || port(url.scheme, url.port) != port(server.scheme, server.port)) return null
        val path = url.encodedPath ?: return null
        if (!path.startsWith("/api/") || path.startsWith("/api/auth/") || HomeRouteRules.publicOnly(path)) return null
        // Cookies come from CookieManager, which skips the WebView's SameSite rules, so only the page's own
        // requests may use the route; anything another site starts goes public, where those rules apply.
        if (!trustedPage() || request.requestHeaders.any { it.key.equals("Sec-Fetch-Site", true) && it.value != "same-origin" }) return null
        // A revalidation could only be answered with 304, which the WebView can't take from here.
        if (request.requestHeaders.keys.any { it.equals("If-None-Match", true) || it.equals("If-Modified-Since", true) }) return null
        val route = routes.selector.current() ?: return null.also { prepare() }
        return try {
            fetch(route, url.toString(), method, path, url.encodedQuery, request.requestHeaders)
        } catch (_: IOException) {
            routes.selector.failed(route)
            null
        } catch (_: IllegalArgumentException) {
            null
        }
    }

    /** Learns and verifies the route in the background with the page's own session; reads go public meanwhile. */
    fun prepare(force: Boolean = false) {
        val now = System.currentTimeMillis()
        if (!force && now - preparedAt < 30_000L) return
        // A new session (after a password change, say) has a new route key, so it learns the routes again.
        val identity = sessionIdentity() ?: return
        if (!preparing.compareAndSet(false, true)) return
        preparedAt = now
        scope.launch {
            try {
                routes.prepare(serverOrigin, identity) { fetchRoutes() }
            } catch (_: Exception) {
                // Try again on a later read.
            } finally {
                preparing.set(false)
            }
        }
    }

    private fun fetchRoutes(): String? {
        val cookie = ownCookies(CookieManager.getInstance().getCookie(serverOrigin)) ?: throw IOException("not signed in")
        val request = Request.Builder().url("$serverOrigin${HomeRouteRules.ROUTES_PATH}")
            .header("Cookie", cookie).header("Accept", "application/json").header("Cache-Control", "no-store").build()
        http.newCall(request).execute().use { response ->
            if (response.code == 404) return null
            if (response.code != 200) throw IOException("home routes answered ${response.code}")
            return response.body?.string()
        }
    }

    private fun fetch(route: URI, address: String, method: String, path: String, query: String?, headers: Map<String, String>): WebResourceResponse? {
        val builder = Request.Builder().url(route.resolve(if (query == null) path else "$path?$query").toURL()).method(method, null)
        for ((name, value) in headers) if (name.lowercase() !in SKIPPED_REQUEST_HEADERS) builder.header(name, value)
        // The full address, so path-scoped cookies such as a share link's unlock cookie come along.
        ownCookies(CookieManager.getInstance().getCookie(address))?.let { builder.header("Cookie", it) }
        // Tells the home listener this is the app's routed read, the only case where it reads the public session cookie.
        builder.header(HomeRouteRules.ROUTE_HEADER, HomeRouteRules.ROUTED_READ)
        val response = http.newCall(builder.build()).execute()
        // The home listener refused before running anything: this address no longer serves the route.
        if (response.header(HomeRouteRules.ROUTE_HEADER) == HomeRouteRules.REFUSED) { response.close(); routes.selector.failed(route); return null }
        // The WebView can't follow a redirect it didn't request; let it ask the public origin instead.
        if (response.code in 300..399) { response.close(); return null }
        val type = response.header("Content-Type") ?: "application/octet-stream"
        val mime = type.substringBefore(';').trim().ifEmpty { "application/octet-stream" }
        val charset = Regex("charset=\"?([^;\"]+)", RegexOption.IGNORE_CASE).find(type)?.groupValues?.get(1)
        val responseHeaders = HashMap<String, String>()
        for (name in response.headers.names()) {
            if (!name.equals("Set-Cookie", true)) responseHeaders[name] = response.headers(name).joinToString(", ")
        }
        val body = response.body?.byteStream() ?: ByteArrayInputStream(ByteArray(0))
        return WebResourceResponse(mime, charset, response.code, response.message.ifBlank { reason(response.code) }, responseHeaders, body)
    }

    /** A digest of the page's session cookie, or null when it isn't signed in. */
    private fun sessionIdentity(): String? {
        val token = CookieManager.getInstance().getCookie(serverOrigin)?.split(';')?.map { it.trim() }
            ?.firstOrNull { it.startsWith("openbacky_session=") }?.removePrefix("openbacky_session=")?.ifEmpty { null } ?: return null
        return java.security.MessageDigest.getInstance("SHA-256").digest(token.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
    }

    // The session and share-unlock cookies are all the API reads need.
    private fun ownCookies(header: String?): String? = header?.split(';')?.map { it.trim() }
        ?.filter { it.startsWith("openbacky_session=") || it.startsWith("openbacky_share_") }
        ?.joinToString("; ")?.ifEmpty { null }

    private fun port(scheme: String?, port: Int): Int = if (port >= 0) port else if (scheme.equals("https", true)) 443 else 80

    private fun reason(code: Int): String = when (code) {
        200 -> "OK"; 204 -> "No Content"; 206 -> "Partial Content"; 304 -> "Not Modified"; 400 -> "Bad Request"
        401 -> "Unauthorized"; 403 -> "Forbidden"; 404 -> "Not Found"; 416 -> "Range Not Satisfiable"; else -> "Status $code"
    }

    private companion object {
        // OkHttp sets these itself; compression is decoded by OkHttp, so the WebView must not ask for it.
        val SKIPPED_REQUEST_HEADERS = setOf("host", "cookie", "origin", "referer", "accept-encoding", "connection", "content-length", "x-openbacky-route")
    }
}
