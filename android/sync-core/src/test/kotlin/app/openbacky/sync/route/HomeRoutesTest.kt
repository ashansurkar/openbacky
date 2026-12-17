package app.openbacky.sync.route

import app.openbacky.sync.auth.DeviceCredential
import app.openbacky.sync.network.DeviceApiClient
import app.openbacky.sync.network.RetryPolicy
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.net.URI

@RunWith(RobolectricTestRunner::class)
class HomeRoutesTest {
    private val home = "http://192.168.1.20:8090"
    private val origin = "https://photos.example.test"
    private val subject = "device:11111111-1111-4111-8111-111111111111"
    private val config = HomeRouteConfig(origin, "instance-one", subject, "member-route-key", listOf(home), 0)
    private val vectorNonce = "nonce-for-the-vector"
    // routeProof() in server/home-routes.ts gives this answer for the same route key and nonce.
    private val serverAnswer = "gEatMTapDRsNcIuqBmv_O0TMKf2cApgEwisubtw-8WA"

    @Test
    fun proofMatchesTheServer() {
        assertEquals(serverAnswer, HomeRouteRules.proof(config.routeKey, vectorNonce))
        assertTrue(HomeRouteRules.verifies(config, vectorNonce, RouteProof(config.instanceId, serverAnswer)))
        assertFalse(HomeRouteRules.verifies(config, vectorNonce, RouteProof("another-server-instance", serverAnswer)))
        assertFalse(HomeRouteRules.verifies(config, "different-nonce-000000", RouteProof(config.instanceId, serverAnswer)))
        assertFalse(HomeRouteRules.verifies(config, vectorNonce, null))
    }

    @Test
    fun onlyPrivateHomeAddressesMayUsePlainHttp() {
        for (raw in listOf(home, "http://10.0.0.5", "http://172.16.0.1:8090", "http://[fd12:3456::1]:8090", "http://nas.local:8090", "http://hp-prodesk:8090", "https://photos.example.com"))
            assertNotNull(raw, HomeRouteRules.parse(raw))
        for (raw in listOf("http://8.8.8.8:8090", "http://172.32.0.1", "http://100.107.49.39:8090", "http://photos.example.com", "http://127.0.0.1:8090",
                "https://localhost", "http://2130706433:8090", "http://0x7f000001", "https://0.0.0.0", "https://[::]", "http://0.0.0.0:8090", "http://192.168.1.20:8090/app", "http://192.168.1.20:8090?x=1", "http://user@192.168.1.20", "ftp://192.168.1.20", "nonsense"))
            assertNull(raw, HomeRouteRules.parse(raw))
        assertEquals(URI(home), HomeRouteRules.parse("$home/"))
    }

    @Test
    fun onlyDeviceAndSessionSubjectsAreUsed() {
        assertTrue(config.enabled)
        assertTrue(config.copy(subject = "session:11111111-1111-4111-8111-111111111111.AbCdEfGhIjKlMnOpQrStUv").enabled)
        for (old in listOf("user:11111111-1111-4111-8111-111111111111", "session:11111111-1111-4111-8111-111111111111", "device:x", ""))
            assertFalse(old, config.copy(subject = old).enabled)
    }

    @Test
    fun theRouteKeyEndpointNeverUsesTheHomeRoute() {
        assertTrue(HomeRouteRules.publicOnly("/api/home-routes"))
        assertTrue(HomeRouteRules.publicOnly("/api/home-routes?x=1"))
        assertFalse(HomeRouteRules.publicOnly("/api/uploads"))
        assertFalse(HomeRouteRules.publicOnly("/api/home-routesx"))
    }

    private class Network(var key: String?)

    private fun selector(network: Network, answers: MutableList<URI>, reply: (URI, String) -> RouteProof?, now: () -> Long = { 1_000 }, settings: HomeRouteConfig? = config) =
        HomeRouteSelector(
            config = { settings },
            probe = { route, nonce, sent -> assertEquals(subject, sent); answers += route; reply(route, nonce) },
            networkKey = { network.key },
            clock = now,
        )

    private val honest: (URI, String) -> RouteProof? = { _, nonce -> RouteProof(config.instanceId, HomeRouteRules.proof(config.routeKey, nonce)) }

    @Test
    fun usesAVerifiedRouteAndRemembersItForTheNetwork() = runBlocking {
        val network = Network("wifi-1")
        val probes = mutableListOf<URI>()
        val selector = selector(network, probes, honest)
        assertEquals(URI(home), selector.resolve())
        assertEquals(URI(home), selector.resolve())
        assertEquals(URI(home), selector.current())
        assertEquals(1, probes.size)
        network.key = "wifi-2"
        assertNull(selector.current())
        assertEquals(URI(home), selector.resolve())
        assertEquals(2, probes.size)
    }

    @Test
    fun aRouteNeverCarriesOverToAnotherNetworkEvenAfterAGap() = runBlocking {
        val network = Network("home-wifi")
        val probes = mutableListOf<URI>()
        val selector = selector(network, probes, honest)
        assertEquals(URI(home), selector.resolve())
        network.key = null
        assertNull(selector.current())
        network.key = "home-wifi"
        assertNull(selector.current())
        assertEquals(URI(home), selector.resolve())
        assertEquals(2, probes.size)
    }

    @Test
    fun theNetworkKeyIgnoresVpnsAndCellular() {
        assertNull(homeNetworkKey(emptyList()))
        assertNull(homeNetworkKey(listOf(NetworkFacts("100", vpn = false, wifiOrEthernet = false))))
        // A VPN keeps its id from home to café; only the Wi-Fi network underneath identifies where the phone is.
        val atHome = homeNetworkKey(listOf(NetworkFacts("200", vpn = true, wifiOrEthernet = true), NetworkFacts("101", vpn = false, wifiOrEthernet = true)))
        val atCafe = homeNetworkKey(listOf(NetworkFacts("200", vpn = true, wifiOrEthernet = true), NetworkFacts("107", vpn = false, wifiOrEthernet = true)))
        assertEquals("101", atHome)
        assertEquals("107", atCafe)
        assertNull(homeNetworkKey(listOf(NetworkFacts("200", vpn = true, wifiOrEthernet = true))))
    }

    @Test
    fun aRouteWithoutASubjectIsNeverUsed() = runBlocking {
        val probes = mutableListOf<URI>()
        assertNull(selector(Network("wifi"), probes, honest, settings = config.copy(subject = "")).resolve())
        assertTrue(probes.isEmpty())
    }

    @Test
    fun neverProbesOffWifiAndRejectsAnImpostor() = runBlocking {
        val probes = mutableListOf<URI>()
        assertNull(selector(Network(null), probes, honest).resolve())
        assertTrue(probes.isEmpty())
        val impostor = selector(Network("cafe"), probes, reply = { _, _ -> RouteProof(config.instanceId, "made-up") })
        assertNull(impostor.resolve())
        assertNull(impostor.current())
        val otherServer = selector(Network("cafe"), probes, reply = { _, nonce -> RouteProof("other", HomeRouteRules.proof(config.routeKey, nonce)) })
        assertNull(otherServer.resolve())
        val unreachable = selector(Network("cafe"), probes, reply = { _, _ -> throw java.io.IOException("no route") })
        assertNull(unreachable.resolve())
        assertNull(selector(Network("wifi"), probes, honest, settings = config.copy(routes = emptyList())).resolve())
    }

    @Test
    fun triesRoutesInOrderAndSkipsUnsafeOnes() = runBlocking {
        val probes = mutableListOf<URI>()
        val second = "http://10.0.0.9:8090"
        val settings = config.copy(routes = listOf("http://8.8.8.8:8090", home, second))
        val selector = selector(Network("wifi"), probes, { route, nonce ->
            if (route == URI(second)) RouteProof(config.instanceId, HomeRouteRules.proof(config.routeKey, nonce)) else null
        }, settings = settings)
        assertEquals(URI(second), selector.resolve())
        assertEquals(listOf(URI(home), URI(second)), probes)
    }

    @Test
    fun aFailedRouteFallsBackUntilItIsCheckedAgain() = runBlocking {
        var now = 1_000L
        val probes = mutableListOf<URI>()
        val selector = selector(Network("wifi"), probes, honest, now = { now })
        assertEquals(URI(home), selector.resolve())
        selector.failed(URI(home))
        assertNull(selector.current())
        assertNull(selector.resolve())
        assertEquals(1, probes.size)
        now += 2 * 60_000L + 1
        assertEquals(URI(home), selector.resolve())
        assertEquals(2, probes.size)
    }

    @Test
    fun deviceRequestsUseTheHomeRouteWithThePublicOriginAndFallBack() {
        MockWebServer().use { public ->
            MockWebServer().use { homeServer ->
                public.start()
                homeServer.start()
                val routeUri = URI(homeServer.url("/").toString().trimEnd('/'))
                var current: URI? = routeUri
                val failed = mutableListOf<URI>()
                val provider = object : RouteProvider {
                    override fun current(): URI? = current
                    override fun failed(route: URI) { failed += route; current = null }
                }
                val publicOrigin = public.url("/").toString().trimEnd('/')
                val client = DeviceApiClient(publicOrigin, "device-secret", cleartextAllowed = true,
                    retry = RetryPolicy(maxAttempts = 3, baseDelayMs = 1, jitter = 0.0), sleeper = {}, route = provider)

                homeServer.enqueue(MockResponse().setResponseCode(200).setBody("""{"ok":true}"""))
                assertTrue(runBlocking { client.json("GET", "/api/uploads") }.ok)
                val viaHome = homeServer.takeRequest()
                assertEquals("/api/uploads", viaHome.path)
                assertEquals(publicOrigin, viaHome.getHeader("Origin"))
                assertEquals("Bearer device-secret", viaHome.getHeader("Authorization"))

                public.enqueue(MockResponse().setResponseCode(200).setBody("""{"routes":[]}"""))
                assertTrue(runBlocking { client.json("GET", "/api/home-routes") }.ok)
                assertEquals("/api/home-routes", public.takeRequest().path)
                assertEquals(1, homeServer.requestCount)

                // A route that drops the connection mid-body is a failed route too.
                homeServer.enqueue(MockResponse().setResponseCode(200).setBody("x".repeat(64 * 1024)).setSocketPolicy(okhttp3.mockwebserver.SocketPolicy.DISCONNECT_DURING_RESPONSE_BODY))
                public.enqueue(MockResponse().setResponseCode(200).setBody("""{"ok":true}"""))
                assertTrue(runBlocking { client.json("GET", "/api/uploads") }.ok)
                assertEquals(listOf(routeUri), failed)
                assertEquals("/api/uploads", public.takeRequest().path)

                current = routeUri
                homeServer.shutdown()
                public.enqueue(MockResponse().setResponseCode(200).setBody("""{"ok":true}"""))
                assertTrue(runBlocking { client.json("GET", "/api/uploads") }.ok)
                assertEquals(listOf(routeUri, routeUri), failed)
                assertEquals("/api/uploads", public.takeRequest().path)
            }
        }
    }

    @Test
    fun prepareRefreshesRoutesOverThePublicOriginAndForgetsThemOnSignOut() {
        MockWebServer().use { public ->
            public.start()
            val publicOrigin = public.url("/").toString().trimEnd('/')
            var now = 10_000L
            val store = HomeRouteStore(MemorySecurePreferences())
            val service = HomeRouteService(store, { _, nonce, _ -> RouteProof("instance-one-identity", HomeRouteRules.proof("member-route-key", nonce)) }, { "wifi" }, { now }, requireHttps = false)
            val credential = DeviceCredential("session", publicOrigin, "device-secret", emptyList(), 0, null)
            val client = { DeviceApiClient(publicOrigin, "device-secret", cleartextAllowed = true, retry = RetryPolicy(1, 1, 0.0), sleeper = {}) }

            public.enqueue(MockResponse().setResponseCode(200).setBody("""{"instanceId":"instance-one-identity","subject":"$subject","routeKey":"member-route-key","routes":["$home","http://8.8.8.8"]}"""))
            runBlocking { service.prepare(credential, client) }
            assertEquals("/api/home-routes", public.takeRequest().path)
            assertEquals(listOf(home, "http://8.8.8.8"), store.load()!!.routes)
            assertEquals(URI(home), service.selector.current())

            runBlocking { service.prepare(credential, client) }
            assertEquals(1, public.requestCount)

            // A failed refresh keeps the stored routes and isn't retried for a while.
            now += 6 * 60 * 60_000L + 1
            public.enqueue(MockResponse().setResponseCode(500).setBody("""{"error":"Something went wrong."}"""))
            runBlocking { service.prepare(credential, client) }
            assertEquals(2, public.requestCount)
            assertEquals(URI(home), service.selector.current())
            runBlocking { service.prepare(credential, client) }
            assertEquals(2, public.requestCount)

            // A 0.3.0 server refuses devices the path: that means no home routes, remembered like a 404.
            now += 5 * 60_000L + 1
            public.enqueue(MockResponse().setResponseCode(403).setBody("""{"error":"Not allowed.","code":"DEVICE_SCOPE_DENIED"}"""))
            runBlocking { service.prepare(credential, client) }
            assertEquals(3, public.requestCount)
            assertFalse(store.load()!!.enabled)
            assertNull(service.selector.current())
            runBlocking { service.prepare(credential, client) }
            assertEquals(3, public.requestCount)

            now += 6 * 60 * 60_000L + 1
            public.enqueue(MockResponse().setResponseCode(404).setBody("""{"error":"Not found."}"""))
            runBlocking { service.prepare(credential, client) }
            assertFalse(store.load()!!.enabled)

            service.clear()
            assertNull(store.load())

            // Route keys never travel over plain HTTP.
            val strict = HomeRouteService(store, { _, _, _ -> null }, { "wifi" }, { now })
            runBlocking { strict.prepare(credential, client) }
            assertEquals(4, public.requestCount)
        }
    }
    @Test
    fun aRefusalFromTheHomeListenerGoesPublicAtOnceButOtherErrorsDoNot() {
        MockWebServer().use { public ->
            MockWebServer().use { homeServer ->
                public.start()
                homeServer.start()
                val routeUri = URI(homeServer.url("/").toString().trimEnd('/'))
                var current: URI? = routeUri
                val failed = mutableListOf<URI>()
                val provider = object : RouteProvider {
                    override fun current(): URI? = current
                    override fun failed(route: URI) { failed += route; current = null }
                }
                val client = DeviceApiClient(public.url("/").toString().trimEnd('/'), "device-secret", cleartextAllowed = true,
                    retry = RetryPolicy(maxAttempts = 1, baseDelayMs = 0, jitter = 0.0), sleeper = {}, route = provider)

                // The home listener's own refusal: the request never ran, so even a part upload is resent publicly.
                homeServer.enqueue(MockResponse().setResponseCode(421).setHeader(HomeRouteRules.ROUTE_HEADER, HomeRouteRules.REFUSED).setBody("""{"error":"Use an address listed in LOCAL_ORIGINS."}"""))
                public.enqueue(MockResponse().setResponseCode(204))
                val sent = runBlocking { client.sendPart("/api/uploads/1", 0, "sha-256=:x:", 4) { it.write("abcd".toByteArray()) } }
                assertEquals(204, sent.status)
                assertEquals(listOf(routeUri), failed)
                assertEquals("/api/uploads/1", homeServer.takeRequest().path)
                assertEquals("abcd", public.takeRequest().body.readUtf8())

                // An ordinary error is the server's answer and stays on the route.
                current = routeUri
                homeServer.enqueue(MockResponse().setResponseCode(403).setBody("""{"error":"No access.","code":"DEVICE_SCOPE_DENIED"}"""))
                val denied = runCatching { runBlocking { client.json("GET", "/api/uploads") } }.exceptionOrNull()
                assertTrue(denied is app.openbacky.sync.network.ApiException)
                assertEquals(listOf(routeUri), failed)
                assertEquals(1, public.requestCount)
            }
        }
    }

    @Test
    fun aProbeThatOutlivesAnInvalidationInstallsNothing() = runBlocking {
        val network = Network("wifi")
        lateinit var under: HomeRouteSelector
        under = HomeRouteSelector(
            config = { config },
            probe = { _, nonce, _ -> under.invalidate(); RouteProof(config.instanceId, HomeRouteRules.proof(config.routeKey, nonce)) },
            networkKey = { network.key },
            clock = { 1_000 },
        )
        assertNull(under.resolve())
        assertNull(under.current())
    }

    @Test
    fun signingOutWhileARefreshOrProbeRunsLeavesNothingBehind() = runBlocking {
        val store = HomeRouteStore(MemorySecurePreferences())
        lateinit var service: HomeRouteService
        val body = """{"instanceId":"instance-one","subject":"$subject","routeKey":"member-route-key","routes":["$home"]}"""
        service = HomeRouteService(store, { _, nonce, _ -> RouteProof("instance-one", HomeRouteRules.proof("member-route-key", nonce)) }, { "wifi" }, { 10_000 })
        // Sign-out lands while the refresh is in flight.
        service.prepare(origin) { service.clear(); body }
        assertNull(store.load())
        assertNull(service.selector.current())
        // Sign-out lands while the route is being proved.
        service = HomeRouteService(store, { _, nonce, _ -> service.clear(); RouteProof("instance-one", HomeRouteRules.proof("member-route-key", nonce)) }, { "wifi" }, { 10_000 })
        service.prepare(origin) { body }
        assertNull(store.load())
        assertNull(service.selector.current())
    }

    @Test
    fun deviceAndSessionRoutesKeepSeparateSlotsAndKinds() = runBlocking {
        val prefs = MemorySecurePreferences()
        val devices = HomeRouteStore(prefs, HomeRouteStore.DEVICE)
        val sessions = HomeRouteStore(prefs, HomeRouteStore.SESSION)
        val proof: suspend (URI, String, String) -> RouteProof? = { _, nonce, _ -> RouteProof("instance-one", HomeRouteRules.proof("member-route-key", nonce)) }
        val sessionSubject = "session:11111111-1111-4111-8111-111111111111.AbCdEfGhIjKlMnOpQrStUv"
        val web = HomeRouteService(sessions, proof, { "wifi" }, { 10_000 }, kind = HomeRouteStore.SESSION)
        web.prepare(origin) { """{"instanceId":"instance-one","subject":"$sessionSubject","routeKey":"member-route-key","routes":["$home"]}""" }
        assertEquals(URI(home), web.selector.current())
        assertNull(devices.load())
        // A device service never uses a session's key, even from its own slot.
        devices.save(sessions.load()!!)
        val native = HomeRouteService(devices, proof, { "wifi" }, { 10_000 })
        native.prepare(origin) { null }
        assertNull(native.selector.current())
        web.clear()
        assertNull(sessions.load())
        assertNotNull(devices.load())
    }
    @Test
    fun aNewSessionOrDeviceLoginRelearnsItsRoutes() = runBlocking {
        val store = HomeRouteStore(MemorySecurePreferences())
        var fetches = 0
        val service = HomeRouteService(store, { _, nonce, _ -> RouteProof("instance-one", HomeRouteRules.proof("member-route-key", nonce)) }, { "wifi" }, { 10_000 })
        val body = """{"instanceId":"instance-one","subject":"$subject","routeKey":"member-route-key","routes":["$home"]}"""
        service.prepare(origin, "first") { fetches++; body }
        service.prepare(origin, "first") { fetches++; body }
        assertEquals(1, fetches)
        service.prepare(origin, "second") { fetches++; body }
        assertEquals(2, fetches)
        assertEquals("second", store.load()!!.identity)
    }

    @Test
    fun signingOutAlsoDropsTheEntryEarlierBuildsKept() {
        val prefs = MemorySecurePreferences()
        prefs.write(mapOf("config" to "{}"))
        HomeRouteStore(prefs).clear()
        assertNull(prefs.read("config"))
    }
}
