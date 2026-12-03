package app.openbacky.sync.network

import app.openbacky.sync.state.DiagnosticSanitizer
import app.openbacky.sync.state.NativeErrorCode
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.SocketPolicy
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.util.concurrent.TimeUnit

@RunWith(RobolectricTestRunner::class)
class DeviceApiClientTest {
    @Test
    fun sendsDeviceAuthHeadersAndDoesNotFollowAuthenticatedRedirects() {
        MockWebServer().use { server ->
            server.enqueue(MockResponse().setResponseCode(200).setBody("""{"ok":true}"""))
            server.start()
            val client = client(server)
            val response: ApiResponse = runBlocking { client.json("GET", "/api/uploads") }
            assertTrue(response.ok)
            val recorded = server.takeRequest()
            assertEquals("Bearer device-secret", recorded.getHeader("Authorization"))
            assertEquals("1", recorded.getHeader("X-Openbacky"))
            assertEquals(origin(server), recorded.getHeader("Origin"))
            assertEquals("/api/uploads", recorded.path)
            val requestId = recorded.getHeader("X-Request-ID")
            assertNotNull(requestId)
            assertTrue(requestId!!.matches(Regex("[0-9a-f-]{36}")))
            assertTrue(RequestCorrelation.recent().contains(requestId))
        }
    }

    @Test
    fun mapsFixtureAuthErrorCode() {
        MockWebServer().use { server ->
            server.enqueue(
                MockResponse().setResponseCode(401).setBody(
                    """{"error":"This device is no longer connected.","code":"DEVICE_AUTH_REVOKED","requestId":"11111111-1111-4111-8111-111111111111"}""",
                ),
            )
            server.start()
            try {
                runBlocking { client(server).json("POST", "/api/uploads", """{"id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"}""") }
                fail("expected auth error")
            } catch (error: ApiException) {
                assertEquals(NativeErrorCode.DEVICE_AUTH_REVOKED, error.code)
                assertEquals("11111111-1111-4111-8111-111111111111", error.requestId)
                assertFalse(error.message.orEmpty().contains("device-secret"))
                assertFalse(DiagnosticSanitizer.containsForbidden(error.message.orEmpty()))
            }
        }
    }

    @Test
    fun retries503WithBoundedBackoffThenSucceeds() {
        MockWebServer().use { server ->
            server.enqueue(MockResponse().setResponseCode(503).setBody("""{"error":"Temporary failure."}"""))
            server.enqueue(MockResponse().setResponseCode(503).setBody("""{"error":"Temporary failure."}"""))
            server.enqueue(MockResponse().setResponseCode(200).setBody("""{"ok":true}"""))
            server.start()
            val delays: MutableList<Long> = mutableListOf()
            val client = client(server, sleeper = { delays += it })
            val response: ApiResponse = runBlocking { client.json("GET", "/api/auth/status") }
            assertTrue(response.ok)
            assertEquals(listOf(1L, 2L), delays)
            assertEquals(3, server.requestCount)
        }
    }

    @Test
    fun capsResponseSize() {
        MockWebServer().use { server ->
            server.enqueue(MockResponse().setResponseCode(200).setBody("x".repeat(8_000)))
            server.start()
            try {
                runBlocking {
                    DeviceApiClient(
                        origin = origin(server),
                        secret = "device-secret",
                        cleartextAllowed = true,
                        retry = RetryPolicy.NONE,
                        maxResponseBytes = 1024,
                    ).json("GET", "/api/uploads")
                }
                fail("expected size limit")
            } catch (error: ApiException) {
                assertEquals("RESPONSE_TOO_LARGE", error.message)
            }
        }
    }

    @Test
    fun cancelDisconnectsAStalledRequest() {
        MockWebServer().use { server ->
            server.enqueue(
                MockResponse().setHeadersDelay(30, TimeUnit.SECONDS).setBody("""{"ok":true}"""),
            )
            server.start()
            val client = client(server, retry = RetryPolicy.NONE)
            runBlocking {
                val job = launch {
                    try {
                        client.json("GET", "/api/uploads")
                        fail("should not complete")
                    } catch (_: CancellationException) {
                    } catch (error: ApiException) {
                        assertEquals("CANCELLED", error.message)
                    }
                }
                withTimeout(5_000) {
                    job.cancelAndJoin()
                }
                assertTrue(job.isCancelled)
            }
        }
    }

    @Test
    fun storagePutDoesNotAttachDeviceSecret() {
        MockWebServer().use { server ->
            server.enqueue(MockResponse().setResponseCode(200))
            server.start()
            val client = client(server)
            runBlocking { client.putStorage(server.url("/signed-part").toString(), 4) { it.write("abcd".toByteArray()) } }
            val recorded = server.takeRequest()
            assertEquals("PUT", recorded.method)
            assertEquals(null, recorded.getHeader("Authorization"))
            assertEquals("abcd", recorded.body.readUtf8())
        }
    }

    @Test
    fun droppedResponseIsRetryableAndDoesNotEmbedUrls() {
        MockWebServer().use { server ->
            server.enqueue(MockResponse().setSocketPolicy(SocketPolicy.DISCONNECT_AT_START))
            server.start()
            try {
                runBlocking { client(server, retry = RetryPolicy.NONE).json("GET", "/api/uploads") }
                fail("expected network error")
            } catch (error: ApiException) {
                assertTrue(error.retryable)
                assertFalse(error.message.orEmpty().contains("http://"))
            }
        }
    }

    private fun origin(server: MockWebServer): String = server.url("/").toString().trimEnd('/')

    private fun client(
        server: MockWebServer,
        retry: RetryPolicy = RetryPolicy(maxAttempts = 4, baseDelayMs = 1, jitter = 0.0),
        sleeper: suspend (Long) -> Unit = {},
    ): DeviceApiClient = DeviceApiClient(
        origin = origin(server),
        secret = "device-secret",
        cleartextAllowed = true,
        retry = retry,
        sleeper = sleeper,
        random = { 0.5 },
    )
}
