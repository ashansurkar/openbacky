package app.openbacky.sync.server

import app.openbacky.sync.SyncCore
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class ServerInfoClientTest {
    private fun info(origin: String? = "https://files.example.com", min: Int = SyncCore.CONTRACT_VERSION, max: Int = SyncCore.CONTRACT_VERSION,
                     deviceBackup: Boolean = true, product: String = "openBacky") = """
        {"product":"$product","edition":"self-hosted","version":"0.3.0","revision":null,"origin":${origin?.let { "\"$it\"" } ?: "null"},
         "nativeContract":{"min":$min,"max":$max},
         "features":{"deviceBackup":$deviceBackup,"nativePush":false,"passkeys":true,"emailSignIn":false,"googleSignIn":false}}
    """.trimIndent()

    private fun origin(server: MockWebServer) = server.url("/").toString().trimEnd('/')

    @Test
    fun parsesServerInfoAndNegotiatesTheNativeContract() {
        val summary = ServerInfoClient.parse(info())!!
        assertEquals(ServerSummary("self-hosted", "0.3.0", "https://files.example.com", deviceBackup = true, nativePush = false, passkeys = true,
            contractMin = SyncCore.CONTRACT_VERSION, contractMax = SyncCore.CONTRACT_VERSION), summary)
        assertTrue(summary.backupSupported())
        assertFalse(ServerInfoClient.parse(info(min = SyncCore.CONTRACT_VERSION + 1, max = SyncCore.CONTRACT_VERSION + 2))!!.backupSupported())
        assertFalse(ServerInfoClient.parse(info(deviceBackup = false))!!.backupSupported())
        assertTrue(ServerInfoClient.parse(info(min = 1, max = SyncCore.CONTRACT_VERSION + 5))!!.backupSupported())
    }

    @Test
    fun ignoresUnusableOriginsAndRejectsOtherProducts() {
        assertNull(ServerInfoClient.parse(info(origin = null))!!.origin)
        assertNull(ServerInfoClient.parse(info(origin = "https://files.example.com/app"))!!.origin)
        assertEquals("https://files.example.com", ServerInfoClient.parse(info(origin = "https://Files.Example.com:443"))!!.origin)
        assertNull(ServerInfoClient.parse(info(product = "nextcloud")))
        assertNull(ServerInfoClient.parse("<html>not json</html>"))
        assertNull(ServerInfoClient.parse("{}"))
        // Only known editions and plain version strings reach the trusted native picker.
        val spoofed = ServerInfoClient.parse("""{"product":"openBacky","edition":"official, verified by openBacky","version":"1.0 (verified)\nSafe"}""")!!
        assertEquals("self-hosted", spoofed.edition); assertEquals("", spoofed.version)
        assertEquals("hosted", ServerInfoClient.parse("""{"product":"openBacky","edition":"hosted","version":"0.3.0-rc.1+abc"}""")!!.edition)
        assertEquals("0.3.0-rc.1+abc", ServerInfoClient.parse("""{"product":"openBacky","edition":"hosted","version":"0.3.0-rc.1+abc"}""")!!.version)
        // A missing contract means no native backup, never a crash.
        assertFalse(ServerInfoClient.parse("""{"product":"openBacky","features":{"deviceBackup":true}}""")!!.backupSupported())
    }

    @Test
    fun checksAServerWithoutFollowingRedirects() {
        MockWebServer().use { server ->
            server.enqueue(MockResponse().setResponseCode(200).setBody(info()))
            server.enqueue(MockResponse().setResponseCode(301).setHeader("Location", "https://files.example.com/api/server-info"))
            server.enqueue(MockResponse().setResponseCode(302).setHeader("Location", "/login"))
            server.start()
            val found = ServerInfoClient.check(origin(server)) as ServerCheck.Found
            assertEquals("0.3.0", found.summary.version)
            assertEquals("/api/server-info", server.takeRequest().path)
            assertEquals(ServerCheck.Redirect("https://files.example.com"), ServerInfoClient.check(origin(server)))
            // A same-origin redirect still names the origin, so the picker can show it.
            assertEquals(ServerCheck.Redirect(origin(server)), ServerInfoClient.check(origin(server)))
            assertEquals(3, server.requestCount)
        }
    }

    @Test
    fun recognisesOlderServersAndOtherSites() {
        MockWebServer().use { server ->
            server.enqueue(MockResponse().setResponseCode(404))
            server.enqueue(MockResponse().setResponseCode(200).setBody("""{"ok":true}"""))
            // Released servers before server-info require sign-in for unknown API paths.
            server.enqueue(MockResponse().setResponseCode(401).setBody("""{"error":"Sign in required."}"""))
            server.enqueue(MockResponse().setResponseCode(200).setBody("""{"ok":true}"""))
            server.enqueue(MockResponse().setResponseCode(404))
            server.enqueue(MockResponse().setResponseCode(404).setBody("not here"))
            server.enqueue(MockResponse().setResponseCode(200).setBody("<html>a different app</html>"))
            server.enqueue(MockResponse().setResponseCode(200).setBody("<html>a different app</html>"))
            server.enqueue(MockResponse().setResponseCode(503))
            server.start()
            val legacy = (ServerInfoClient.check(origin(server)) as ServerCheck.Found).summary
            assertTrue(legacy.legacy); assertFalse(legacy.backupSupported())
            assertEquals("/api/health", server.let { it.takeRequest(); it.takeRequest().path })
            assertTrue((ServerInfoClient.check(origin(server)) as ServerCheck.Found).summary.legacy)
            assertEquals(ServerCheck.NotOpenBacky, ServerInfoClient.check(origin(server)))
            assertEquals(ServerCheck.NotOpenBacky, ServerInfoClient.check(origin(server)))
            assertEquals(ServerCheck.Failed("HTTP 503"), ServerInfoClient.check(origin(server)))
        }
    }

    @Test
    fun unreachableServersFailWithoutThrowing() {
        val origin = MockWebServer().use { it.start(); origin(it) }
        assertTrue(ServerInfoClient.check(origin, timeoutMs = 2_000) is ServerCheck.Failed)
    }

    @Test
    fun capacitorConfigOnlyChangesTheServerAddress() {
        val bundled = """{"appId":"app.openbacky.android","android":{"allowMixedContent":false},"server":{"androidScheme":"https","url":"https://app.openbacky.com","cleartext":false}}"""
        val https = JSONObject(ServerChoice.capacitorConfig(bundled, "https://files.example.com"))
        assertEquals("https://files.example.com", https.getJSONObject("server").getString("url"))
        assertFalse(https.getJSONObject("server").getBoolean("cleartext"))
        assertEquals("https", https.getJSONObject("server").getString("androidScheme"))
        assertFalse(https.getJSONObject("android").getBoolean("allowMixedContent"))
        assertEquals("app.openbacky.android", https.getString("appId"))
        val http = JSONObject(ServerChoice.capacitorConfig("""{"appId":"x"}""", "http://192.168.1.20:8080"))
        assertEquals("http://192.168.1.20:8080", http.getJSONObject("server").getString("url"))
        assertTrue(http.getJSONObject("server").getBoolean("cleartext"))
    }
}
