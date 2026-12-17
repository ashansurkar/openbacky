package app.openbacky.plugin

import android.net.Uri
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import androidx.test.core.app.ApplicationProvider
import app.openbacky.sync.route.HomeRouteRules
import app.openbacky.sync.route.HomeRouteService
import app.openbacky.sync.route.HomeRouteStore
import app.openbacky.sync.route.MemorySecurePreferences
import app.openbacky.sync.route.RouteProof
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.net.URI

@RunWith(RobolectricTestRunner::class)
class HomeRouteReadsTest {
    private lateinit var public: MockWebServer
    private lateinit var home: MockWebServer
    private lateinit var origin: String
    private lateinit var routes: HomeRouteService
    private lateinit var reads: HomeRouteReads
    private var trusted = true
    private companion object { const val SUBJECT = "session:11111111-1111-4111-8111-111111111111.AbCdEfGhIjKlMnOpQrStUv" }

    private class Request(
        private val url: String,
        private val method: String = "GET",
        private val headers: Map<String, String> = emptyMap(),
        private val mainFrame: Boolean = false,
    ) : WebResourceRequest {
        override fun getUrl(): Uri = Uri.parse(url)
        override fun isForMainFrame() = mainFrame
        override fun isRedirect() = false
        override fun hasGesture() = false
        override fun getMethod() = method
        override fun getRequestHeaders() = headers
    }

    @Before
    fun setUp() {
        public = MockWebServer().apply { start() }
        home = MockWebServer().apply { start() }
        origin = public.url("/").toString().trimEnd('/')
        routes = HomeRouteService(
            HomeRouteStore(MemorySecurePreferences()),
            { _, nonce, _ -> RouteProof("instance-one", HomeRouteRules.proof("route-key", nonce)) },
            { "wifi" },
            usable = { runCatching { URI(it) }.getOrNull() },
            kind = HomeRouteStore.SESSION,
            requireHttps = false,
        )
        reads = HomeRouteReads(ApplicationProvider.getApplicationContext(), origin, { trusted }, routes)
        CookieManager.getInstance().setCookie(origin, "openbacky_session=member-session")
        CookieManager.getInstance().setCookie(origin, "CF_Authorization=proxy-sign-on")
    }

    @After
    fun tearDown() {
        public.shutdown()
        runCatching { home.shutdown() }
    }

    private fun learnRoute() {
        public.enqueue(MockResponse().setBody("""{"instanceId":"instance-one","subject":"$SUBJECT","routeKey":"route-key","routes":["${home.url("/").toString().trimEnd('/')}"]}"""))
        runBlocking { routes.prepare(origin) { java.net.URL("$origin/api/home-routes").readText() } }
        public.takeRequest()
        assertNotNull(routes.selector.current())
    }

    @Test
    fun servesReadsFromTheHomeRouteWithTheSessionAndRange() {
        learnRoute()
        home.enqueue(MockResponse().setResponseCode(206).setHeader("Content-Type", "video/mp4").setHeader("Content-Range", "bytes 0-3/10")
            .addHeader("Set-Cookie", "openbacky_session=renewed; Path=/; HttpOnly").setBody("abcd"))
        val response = reads.intercept(Request("$origin/api/entries/1/download?quality=preview", headers = mapOf("Range" to "bytes=0-3", "Accept-Encoding" to "gzip")))
        assertNotNull(response)
        assertEquals(206, response!!.statusCode)
        assertEquals("video/mp4", response.mimeType)
        assertEquals("bytes 0-3/10", response.responseHeaders["Content-Range"])
        assertEquals("abcd", response.data.readBytes().toString(Charsets.UTF_8))
        val recorded = home.takeRequest()
        assertEquals("/api/entries/1/download?quality=preview", recorded.path)
        assertEquals("bytes=0-3", recorded.getHeader("Range"))
        assertEquals("openbacky_session=member-session", recorded.getHeader("Cookie"))
        assertEquals(HomeRouteRules.ROUTED_READ, recorded.getHeader(HomeRouteRules.ROUTE_HEADER))
        assertNull(recorded.getHeader("Origin"))
        // The home network can't plant or replace cookies on the public origin.
        val jar = CookieManager.getInstance().getCookie(origin)
        assertTrue(jar.contains("openbacky_session=member-session"))
        assertFalse(jar.contains("renewed"))
    }

    @Test
    fun aShareLinkKeepsItsPathScopedUnlockCookie() {
        learnRoute()
        CookieManager.getInstance().setCookie("$origin/api/public/link-token", "openbacky_share_1=unlocked; Path=/api/public/link-token")
        home.enqueue(MockResponse().setBody("ok"))
        assertNotNull(reads.intercept(Request("$origin/api/public/link-token/files/1")))
        assertTrue(home.takeRequest().getHeader("Cookie")!!.contains("openbacky_share_1=unlocked"))
    }

    @Test
    fun leavesSignInChangesAndOtherAddressesOnThePublicOrigin() {
        learnRoute()
        assertNull(reads.intercept(Request("$origin/api/entries", method = "POST")))
        assertNull(reads.intercept(Request("$origin/api/auth/status")))
        assertNull(reads.intercept(Request("$origin/api/home-routes")))
        assertNull(reads.intercept(Request("$origin/", mainFrame = true)))
        assertNull(reads.intercept(Request("$origin/_app/immutable/start.js")))
        assertNull(reads.intercept(Request("https://elsewhere.example.test/api/entries")))
        assertNull(reads.intercept(Request("$origin/api/entries/1/thumbnail", headers = mapOf("Sec-Fetch-Site" to "cross-site"))))
        // A revalidation can only be answered with 304, which the WebView can't take from here.
        assertNull(reads.intercept(Request("$origin/api/entries/1/thumbnail", headers = mapOf("If-None-Match" to "\"v1\""))))
        assertNull(reads.intercept(Request("$origin/api/entries/1/thumbnail", headers = mapOf("If-Modified-Since" to "Mon, 14 Dec 2026 00:00:00 GMT"))))
        // Only the server's own top-level page may use the route.
        trusted = false
        assertNull(reads.intercept(Request("$origin/api/entries/1/thumbnail")))
        assertEquals(0, home.requestCount)
    }

    @Test
    fun aRefusalFromTheHomeListenerDropsTheRoute() {
        learnRoute()
        home.enqueue(MockResponse().setResponseCode(421).setHeader(HomeRouteRules.ROUTE_HEADER, HomeRouteRules.REFUSED).setBody("{}"))
        assertNull(reads.intercept(Request("$origin/api/entries/1/thumbnail")))
        assertNull(routes.selector.current())
    }

    @Test
    fun aDeadRouteOrARedirectFallsBackToThePublicOrigin() {
        learnRoute()
        home.enqueue(MockResponse().setResponseCode(302).setHeader("Location", "https://storage.example.test/object"))
        assertNull(reads.intercept(Request("$origin/api/entries/1/download")))
        assertNotNull(routes.selector.current())
        home.shutdown()
        assertNull(reads.intercept(Request("$origin/api/entries/1/thumbnail")))
        assertNull(routes.selector.current())
    }

    @Test
    fun withoutARouteReadsGoPublicWhileItIsLearnedWithTheSession() {
        public.enqueue(MockResponse().setBody("""{"instanceId":"instance-one","subject":"$SUBJECT","routeKey":"route-key","routes":["${home.url("/").toString().trimEnd('/')}"]}"""))
        assertNull(reads.intercept(Request("$origin/api/entries/1/thumbnail")))
        val learned = public.takeRequest(5, java.util.concurrent.TimeUnit.SECONDS)
        assertEquals("/api/home-routes", learned!!.path)
        assertEquals("openbacky_session=member-session", learned.getHeader("Cookie"))
        val deadline = System.currentTimeMillis() + 5_000
        while (routes.selector.current() == null && System.currentTimeMillis() < deadline) Thread.sleep(20)
        assertNotNull(routes.selector.current())
    }
    @Test
    fun aNewSessionRelearnsTheRoute() {
        val body = """{"instanceId":"instance-one","subject":"$SUBJECT","routeKey":"route-key","routes":["${home.url("/").toString().trimEnd('/')}"]}"""
        public.enqueue(MockResponse().setBody(body))
        reads.prepare(force = true)
        assertEquals("openbacky_session=member-session", public.takeRequest(5, java.util.concurrent.TimeUnit.SECONDS)!!.getHeader("Cookie"))
        awaitRoute()
        // A password change gives the page a new session, whose route key is a new one.
        CookieManager.getInstance().setCookie(origin, "openbacky_session=renewed-session")
        public.enqueue(MockResponse().setBody(body))
        reads.prepare(force = true)
        assertEquals("openbacky_session=renewed-session", public.takeRequest(5, java.util.concurrent.TimeUnit.SECONDS)!!.getHeader("Cookie"))
        awaitRoute()
        reads.prepare(force = true)
        Thread.sleep(300)
        assertEquals(2, public.requestCount)
    }

    private fun awaitRoute() {
        val deadline = System.currentTimeMillis() + 5_000
        while (routes.selector.current() == null && System.currentTimeMillis() < deadline) Thread.sleep(20)
        assertNotNull(routes.selector.current())
        Thread.sleep(100)
    }
}
