package app.openbacky.sync.auth

import app.openbacky.sync.SyncRuntime
import app.openbacky.sync.network.ApiException
import app.openbacky.sync.state.NativeErrorCode
import app.openbacky.sync.state.SyncEnvironment
import app.openbacky.sync.state.SyncProfile
import app.openbacky.sync.testContext
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class NativeOriginPolicyTest {
    private val staging = "https://staging.openbacky.com"
    private val production = "https://app.openbacky.com"
    private fun credential(origin: String) = DeviceCredential("fixture-session", origin, "fixture-secret", listOf("device:upload"), 1, null)
    private fun denied(action: () -> Unit) {
        try { action(); fail("Foreign or invalid origin must be denied") }
        catch (error: ApiException) { assertEquals(NativeErrorCode.DEVICE_ORIGIN_DENIED, error.code) }
    }

    @Test
    fun comparesSchemeHostAndEffectivePortWithoutPrefixMatching() {
        val policy = NativeOriginPolicy(staging, false)
        policy.requireMatches("https://STAGING.openbacky.com:443/")
        for (origin in listOf(production, "$staging.evil.test", "$staging:444", "$staging/path", "$staging?query=1", "$staging#fragment", "https://user@staging.openbacky.com")) {
            denied { policy.requireMatches(origin) }
        }
        denied { NativeOriginPolicy(staging, true).requireMatches("http://localhost") }
        NativeOriginPolicy("http://127.0.0.1:8102", true).requireMatches("http://127.0.0.1:8102/")
        denied { NativeOriginPolicy("http://127.0.0.1:8102", true).requireMatches("http://127.0.0.1:8103") }
    }

    @Test
    fun missingOrInvalidBundledOriginFailsClosed() {
        for (origin in listOf(null, "", "invalid", "$staging/path", "$staging?query=1")) {
            denied { NativeOriginPolicy(origin, false).requireMatches(staging) }
        }
    }

    @Test
    fun retainedCredentialCannotBeLoadedOrReplacedUntilExplicitlyCleared() = runBlocking {
        val raw = InMemoryDeviceCredentialStore()
        raw.save(credential(production))
        val bound = OriginBoundCredentialStore(raw, NativeOriginPolicy(staging, false))
        denied { runBlocking { bound.load() } }
        denied { runBlocking { bound.save(credential(staging)) } }
        assertEquals(production, raw.load()?.origin)
        bound.clear()
        bound.save(credential(staging))
        assertEquals(staging, bound.load()?.origin)
        denied { runBlocking { bound.save(credential(production)) } }
        assertEquals(staging, raw.load()?.origin)
    }

    @Test
    fun profileMismatchStopsWorkEvenWhenCredentialMatchesAndResetLeavesBackupOff() {
        SyncEnvironment.inMemory(testContext()).use { env -> runBlocking {
            env.credentials.save(credential(staging))
            env.repository.upsertProfile(SyncProfile("fixture-session", production, "fixture-session", true, 1, 1))
            val runtime = SyncRuntime(testContext(), env.clock, env.credentials, env.scheduler, env.database)
            assertTrue(runtime.repository.snapshot().stopped)
            assertEquals(NativeErrorCode.DEVICE_ORIGIN_DENIED, runtime.repository.snapshot().lastErrorCode)
            assertTrue(env.scheduler.cancelAllCount > 0)
            runtime.repository.clearControlledState()
            runtime.repository.saveCredential(credential(staging))
            runtime.repository.upsertProfile(SyncProfile("fixture-session", staging, "fixture-session", true, 1, 1))
            val status = runtime.repository.snapshot()
            assertTrue(status.enrolled)
            assertFalse(status.stopped)
            assertEquals(staging, status.origin)
            assertFalse(status.settings.enabled)
            assertNull(status.settings.destination)
        } }
    }
}
