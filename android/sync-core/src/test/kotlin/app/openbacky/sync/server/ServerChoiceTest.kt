package app.openbacky.sync.server

import app.openbacky.sync.auth.NativeOriginPolicy
import app.openbacky.sync.network.ApiException
import app.openbacky.sync.network.CleartextPolicy
import app.openbacky.sync.network.DeviceOrigin
import app.openbacky.sync.state.NativeErrorCode
import app.openbacky.sync.testContext
import org.junit.After
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.net.URI

@RunWith(RobolectricTestRunner::class)
class ServerChoiceTest {
    @After fun reset() { ServerChoice.clear(testContext()) }

    @Test
    fun normalizesTypedAddressesToAnOrigin() {
        assertEquals("https://files.example.com", ServerChoice.normalize(" Files.Example.com/ "))
        assertEquals("https://files.example.com", ServerChoice.normalize("https://files.example.com:443"))
        assertEquals("http://192.168.1.20:8080", ServerChoice.normalize("http://192.168.1.20:8080/"))
        assertEquals("http://nas.local", ServerChoice.normalize("HTTP://nas.local:80"))
        assertEquals("https://backy.example.dev:8443", ServerChoice.normalize("backy.example.dev:8443"))
        for (bad in listOf("", "   ", "ftp://files.example.com", "https://user:pass@files.example.com", "https://files.example.com/app",
                "https://files.example.com/?x=1", "https://files.example.com/#top", "https://files.example.com:70000", "https://"))
            assertThrows(bad, IllegalArgumentException::class.java) { ServerChoice.normalize(bad) }
    }

    @Test
    fun plainHttpIsAllowedOnlyForTheChosenServerOrPrivateNetworksInDebug() {
        val chosen = CleartextPolicy(debugPrivateNetworks = false, chosenOrigin = "http://files.example.com:8080")
        assertTrue(chosen.allows(URI("http://FILES.example.com:8080")))
        assertFalse(chosen.allows(URI("http://files.example.com")))
        assertFalse(chosen.allows(URI("http://other.example.com:8080")))
        assertFalse(chosen.allows(URI("http://192.168.1.20")))
        assertTrue(CleartextPolicy(debugPrivateNetworks = true).allows(URI("http://192.168.1.20")))
        assertFalse(CleartextPolicy(debugPrivateNetworks = true).allows(URI("http://files.example.com")))
        assertEquals("http://files.example.com:8080", DeviceOrigin.parse("http://files.example.com:8080/", chosen).toString())
        try { DeviceOrigin.parse("http://elsewhere.example.com", chosen); fail("Unchosen plain HTTP must be denied") }
        catch (error: ApiException) { assertEquals(NativeErrorCode.DEVICE_CLEARTEXT_DENIED, error.code) }
    }

    @Test
    fun theSavedServerBecomesTheNativeAuthorityAndClearingRestoresTheBundledServer() {
        val context = testContext()
        assertNull(ServerChoice.saved(context))
        assertTrue(ServerChoice.save(context, "http://nas.example.com:8080/"))
        assertEquals("http://nas.example.com:8080", ServerChoice.saved(context))
        assertEquals("http://nas.example.com:8080", ServerChoice.cleartextOrigin(context))
        NativeOriginPolicy.current(context, cleartextAllowed = false).requireMatches("http://nas.example.com:8080")
        try { NativeOriginPolicy.current(context, cleartextAllowed = false).requireMatches("https://app.openbacky.com"); fail("Bundled server must not match a chosen server") }
        catch (error: ApiException) { assertEquals(NativeErrorCode.DEVICE_ORIGIN_DENIED, error.code) }
        assertTrue(ServerChoice.save(context, "https://files.example.com"))
        assertNull(ServerChoice.cleartextOrigin(context))
        ServerChoice.clear(context)
        assertNull(ServerChoice.saved(context))
    }

    @Test
    fun refusesALoopbackPublicOriginReachedFromAnotherAddress() {
        assertTrue(ServerChoice.reportsLoopback("http://192.168.1.20:8080", "http://localhost:8080"))
        assertTrue(ServerChoice.reportsLoopback("https://files.example.com", "http://127.0.0.1:8080"))
        assertTrue(ServerChoice.reportsLoopback("http://nas.local:8080", "http://[::1]:8080"))
        assertFalse(ServerChoice.reportsLoopback("http://localhost:8080", "http://localhost:8080"))
        assertFalse(ServerChoice.reportsLoopback("http://192.168.1.20:8080", "https://files.example.com"))
        assertFalse(ServerChoice.reportsLoopback("http://192.168.1.20:8080", null))
        assertFalse(ServerChoice.reportsLoopback("http://192.168.1.20:8080", "http://127.example.com"))
    }

    @Test
    fun refusesAReportedAddressThatDropsEncryption() {
        assertTrue(ServerChoice.downgrades("https://files.example.com", "http://files.example.com"))
        assertTrue(ServerChoice.downgrades("https://files.example.com", "http://openbacky:8080"))
        assertFalse(ServerChoice.downgrades("https://files.example.com", "https://photos.example.com"))
        assertFalse(ServerChoice.downgrades("http://192.168.1.20:8080", "http://192.168.1.20:8080"))
        assertFalse(ServerChoice.downgrades("http://192.168.1.20:8080", "https://files.example.com"))
        assertFalse(ServerChoice.downgrades("https://files.example.com", null))
    }
}
