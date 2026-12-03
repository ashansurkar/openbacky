package app.openbacky.sync.push

import android.app.Application
import android.app.Notification
import android.app.NotificationManager
import android.content.Context
import android.net.Uri
import app.openbacky.sync.auth.DeviceCredential
import app.openbacky.sync.auth.InMemoryDeviceCredentialStore
import app.openbacky.sync.network.RetryPolicy
import app.openbacky.sync.network.DeviceApiClient
import app.openbacky.sync.scheduler.FakeSyncScheduler
import app.openbacky.sync.state.DiagnosticSanitizer
import app.openbacky.sync.state.FakeSyncClock
import app.openbacky.sync.state.NativeErrorCode
import app.openbacky.sync.state.fixture
import app.openbacky.sync.testContext
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.async
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows
import org.robolectric.shadows.ShadowLog
import java.util.concurrent.TimeUnit

@RunWith(RobolectricTestRunner::class)
class NativePushCoordinatorTest {
    private val fixtureJson: JSONObject = JSONObject(fixture("native-push.json"))
    private val sessionId: String = "11111111-1111-4111-8111-111111111111"
    private val secret: String = fixtureJson.getJSONObject("registerRequest").getJSONObject("headers").getString("Authorization").removePrefix("Bearer ")
    private val token: String = fixtureJson.getJSONObject("registerRequest").getJSONObject("body").getString("token")
    private val forbidden: List<String> = fixtureJson.getJSONArray("forbiddenPayloadKeys").toStringList()

    @Before
    fun setup() {
        NativePushCoordinator.resetForTests()
        testContext().getSharedPreferences(NativePush.PREFS, Context.MODE_PRIVATE).edit().clear().commit()
        ShadowLog.clear()
        Shadows.shadowOf(testContext() as Application).grantPermissions(android.Manifest.permission.POST_NOTIFICATIONS)
    }

    @After
    fun teardown() {
        NativePushCoordinator.resetForTests()
        testContext().getSharedPreferences(NativePush.PREFS, Context.MODE_PRIVATE).edit().clear().commit()
    }

    @Test
    fun foreignOriginRefreshIsDeniedAndLogoutClearsPushBeforeFreshRegistration() {
        MockWebServer().use { stagingServer ->
            stagingServer.start()
            val raw = InMemoryDeviceCredentialStore()
            val old = DeviceCredential(sessionId, "https://app.openbacky.com", secret, listOf("device.push"), 1, null)
            runBlocking { raw.save(old) }
            val bound = app.openbacky.sync.auth.OriginBoundCredentialStore(raw,
                app.openbacky.sync.auth.NativeOriginPolicy(origin(stagingServer), true))
            val store = NativePushStore(testContext())
            store.setEnabled(true); store.setRegistered(true); store.setTokenHash(sha256Hex(token))
            val tokens = FakePushTokenSource(token)
            val coordinator = NativePushCoordinator(testContext(), bound, tokens,
                FakeCollaborationNotificationPermission(granted = true), cleartextAllowed = true,
                capabilityOverride = NativePushCapability.HOSTED_FCM)
            runBlocking {
                val refresh = coordinator.registerRefreshedToken(token)
                assertFalse(refresh.ok)
                assertEquals(NativeErrorCode.DEVICE_AUTH_REQUIRED, refresh.code)
                assertEquals(0, stagingServer.requestCount)
                assertTrue(coordinator.clearOnLogout().ok)
                assertFalse(store.enabled()); assertFalse(store.registered()); assertNull(store.tokenHash())
                assertEquals(1, tokens.deleteCalls)
                bound.clear()
                bound.save(old.copy(origin = origin(stagingServer)))
                tokens.token = token
                stagingServer.enqueue(json(200, fixtureJson.getJSONObject("registerResponse").getJSONObject("body")))
                assertTrue(coordinator.enableCollaborationPush().ok)
                assertEquals("PUT", stagingServer.takeRequest().method)
                assertEquals(1, stagingServer.requestCount)
            }
        }
    }

    @Test
    fun registerSendsFixtureShapedPut() {
        MockWebServer().use { server ->
            server.enqueue(json(200, fixtureJson.getJSONObject("registerResponse").getJSONObject("body")))
            server.start()
            val tokens = FakePushTokenSource(token)
            val permission = FakeCollaborationNotificationPermission(granted = true)
            val result = runBlocking { coordinator(server, tokens, permission).enableCollaborationPush() }
            assertTrue(result.ok)
            assertTrue(result.pushRegistered)
            assertNull(result.code)
            val recorded: RecordedRequest = server.takeRequest()
            assertEquals("PUT", recorded.method)
            assertEquals("/api/device-sessions/$sessionId/push", recorded.path)
            assertEquals("Bearer $secret", recorded.getHeader("Authorization"))
            assertEquals("1", recorded.getHeader("X-Openbacky"))
            assertEquals(origin(server), recorded.getHeader("Origin"))
            val body = JSONObject(recorded.body.readUtf8())
            assertEquals("fcm", body.getString("provider"))
            assertEquals(token, body.getString("token"))
            assertEquals(fixtureJson.getJSONObject("registerRequest").getJSONObject("body").getString("provider"), body.getString("provider"))
            assertEquals(1, server.requestCount)
            assertEquals(1, permission.requestCalls)
            assertFalse(prefsContain(token))
            assertFalse(prefsContain(secret))
        }
    }

    @Test
    fun enrollmentAfterResumeRegistersWithoutAnotherResume() {
        MockWebServer().use { server ->
            server.start()
            val credentials = InMemoryDeviceCredentialStore()
            val tokens = FakePushTokenSource(token)
            val permission = FakeCollaborationNotificationPermission(granted = true)
            val coordinator = NativePushCoordinator(testContext(), credentials, tokens, permission,
                cleartextAllowed = true, capabilityOverride = NativePushCapability.HOSTED_FCM)
            runBlocking {
                // Resume precedes signed-in enrollment. Permission alone is not registration.
                assertFalse(coordinator.registerCollaborationIfAllowed())
                assertFalse(coordinator.isCollaborationPushRegistered())
                assertEquals(0, tokens.currentCalls)
                credentials.save(DeviceCredential(sessionId, origin(server), secret, listOf("device.push"), 1, null))
                server.enqueue(json(200, JSONObject().put("ok", true).put("pushRegistered", true)))
                assertTrue(coordinator.registerCollaborationIfAllowed())
                assertTrue(coordinator.isCollaborationPushRegistered())
                assertTrue(coordinator.registerCollaborationIfAllowed())
                assertEquals(1, server.requestCount)
                assertEquals("/api/device-sessions/$sessionId/push", server.takeRequest().path)
                credentials.clear()
                assertFalse(coordinator.isCollaborationPushRegistered())
                assertFalse(coordinator.registerCollaborationIfAllowed())
            }
        }
    }

    @Test
    fun automaticRegistrationRetriesMissingTokenAndFailedPut() {
        MockWebServer().use { server ->
            server.start()
            val tokens = FakePushTokenSource(null)
            val coordinator = coordinator(server, tokens)
            runBlocking {
                assertFalse(coordinator.registerCollaborationIfAllowed())
                assertFalse(coordinator.isCollaborationPushRegistered())
                tokens.token = token
                server.enqueue(json(503, JSONObject().put("error", "Temporarily unavailable")))
                assertFalse(coordinator.registerCollaborationIfAllowed())
                assertFalse(coordinator.isCollaborationPushRegistered())
                server.enqueue(json(200, JSONObject().put("ok", true).put("pushRegistered", true)))
                assertTrue(coordinator.registerCollaborationIfAllowed())
                assertTrue(coordinator.isCollaborationPushRegistered())
                assertEquals(2, server.requestCount)
            }
        }
    }

    @Test
    fun automaticRegistrationHonorsDeniedPermissionAndExplicitOptOut() {
        MockWebServer().use { server ->
            server.start()
            val tokens = FakePushTokenSource(token)
            val permission = FakeCollaborationNotificationPermission(granted = false, grantOnRequest = true)
            val coordinator = coordinator(server, tokens, permission)
            runBlocking {
                assertFalse(coordinator.registerCollaborationIfAllowed())
                permission.granted = true
                coordinator.markCollaborationDeclined()
                assertFalse(coordinator.registerCollaborationIfAllowed())
                assertEquals(0, server.requestCount)
                assertEquals(0, permission.requestCalls)
                assertEquals(0, tokens.currentCalls)
                server.enqueue(json(200, JSONObject().put("ok", true).put("pushRegistered", true)))
                assertTrue(coordinator.enableCollaborationPush().pushRegistered)
                permission.granted = false
                assertFalse(coordinator.isCollaborationPushRegistered())
            }
        }
    }

    @Test
    fun oldRegistrationCannotSuppressNewSessionRegistration() {
        MockWebServer().use { server ->
            server.start()
            val store = NativePushStore(testContext())
            store.setEnabled(true); store.setRegistered(true); store.setTokenHash(sha256Hex(token))
            store.setSessionId("22222222-2222-4222-8222-222222222222")
            val coordinator = coordinator(server)
            runBlocking {
                assertFalse(coordinator.isCollaborationPushRegistered())
                server.enqueue(json(200, JSONObject().put("ok", true).put("pushRegistered", true)))
                assertTrue(coordinator.registerCollaborationIfAllowed())
                assertTrue(coordinator.isCollaborationPushRegistered())
                assertEquals("/api/device-sessions/$sessionId/push", server.takeRequest().path)
            }
        }
    }

    @Test
    fun legacyRegistrationIsReconfirmedAndParallelResumeOnlyRegistersOnce() {
        MockWebServer().use { server ->
            server.start()
            val store = NativePushStore(testContext())
            store.setEnabled(true); store.setRegistered(true)
            val coordinator = coordinator(server)
            server.enqueue(json(200, JSONObject().put("ok", true).put("pushRegistered", true)))
            runBlocking {
                val attempts = List(3) { async(kotlinx.coroutines.Dispatchers.IO) {
                    coordinator.registerCollaborationIfAllowed()
                } }
                attempts.forEach { assertTrue(it.await()) }
            }
            assertEquals(1, server.requestCount)
        }
    }

    @Test
    fun automaticRegistrationLeavesSelfHostedUnavailable() {
        MockWebServer().use { server ->
            server.start()
            val tokens = FakePushTokenSource(token)
            val coordinator = coordinator(server, tokens, capability = NativePushCapability.SELF_HOSTED)
            runBlocking {
                assertFalse(coordinator.registerCollaborationIfAllowed())
                assertFalse(coordinator.isCollaborationPushRegistered())
            }
            assertEquals(0, tokens.currentCalls)
            assertEquals(0, server.requestCount)
        }
    }

    @Test
    fun unregisterSendsDelete() {
        MockWebServer().use { server ->
            server.enqueue(json(200, fixtureJson.getJSONObject("registerResponse").getJSONObject("body")))
            server.enqueue(json(200, fixtureJson.getJSONObject("unregisterResponse").getJSONObject("body")))
            server.start()
            val coordinator = coordinator(server)
            runBlocking {
                assertTrue(coordinator.enableCollaborationPush().ok)
                val result = coordinator.disableCollaborationPush()
                assertTrue(result.ok)
                assertFalse(result.pushRegistered)
            }
            server.takeRequest()
            val recorded: RecordedRequest = server.takeRequest()
            assertEquals("DELETE", recorded.method)
            assertEquals("/api/device-sessions/$sessionId/push", recorded.path)
            assertEquals("Bearer $secret", recorded.getHeader("Authorization"))
            assertEquals("1", recorded.getHeader("X-Openbacky"))
            assertFalse(coordinator.isCollaborationPushEnabled())
        }
    }

    @Test
    fun deniedNotificationPermissionDoesNotRegister() {
        MockWebServer().use { server ->
            server.start()
            val tokens = FakePushTokenSource(token)
            val permission = FakeCollaborationNotificationPermission(granted = false)
            val result = runBlocking { coordinator(server, tokens, permission).enableCollaborationPush() }
            assertEquals(NativeErrorCode.PUSH_PERMISSION_DENIED, result.code)
            assertFalse(result.ok)
            assertEquals(0, server.requestCount)
            assertEquals(0, tokens.currentCalls)
            assertEquals(1, permission.requestCalls)
        }
    }

    @Test
    fun selfHostedDoesNotRegister() {
        MockWebServer().use { server ->
            server.start()
            val tokens = FakePushTokenSource(token)
            val permission = FakeCollaborationNotificationPermission()
            val result = runBlocking {
                coordinator(server, tokens, permission, capability = NativePushCapability.SELF_HOSTED).enableCollaborationPush()
            }
            assertEquals(NativeErrorCode.PUSH_UNAVAILABLE, result.code)
            assertEquals(NativePushMode.SELF_HOSTED_DISABLED, result.capability?.mode)
            assertEquals(0, server.requestCount)
            assertEquals(0, tokens.currentCalls)
            assertEquals(0, permission.requestCalls)
        }
    }

    @Test
    fun invalidTokenAndUnauthorizedDoNotThrowSecrets() {
        MockWebServer().use { server ->
            server.enqueue(
                json(400, JSONObject().put("error", "That notification token is not valid.").put("code", "PUSH_TOKEN_INVALID").put("token", token)),
            )
            server.enqueue(
                json(401, JSONObject().put("error", "Sign in from this device again.").put("code", "DEVICE_AUTH_INVALID").put("secret", secret)),
            )
            server.start()
            val coordinator = coordinator(server)
            runBlocking {
                val invalid = coordinator.enableCollaborationPush()
                assertEquals(NativeErrorCode.PUSH_TOKEN_INVALID, invalid.code)
                assertFalse(invalid.toString().contains(token))
                assertFalse(invalid.toString().contains(secret))
                val unauthorized = coordinator.enableCollaborationPush()
                assertEquals(NativeErrorCode.DEVICE_AUTH_INVALID, unauthorized.code)
                assertFalse(unauthorized.toString().contains(token))
                assertFalse(unauthorized.toString().contains(secret))
            }
            ShadowLog.getLogs().forEach { item ->
                assertFalse(item.msg.orEmpty().contains(token))
                assertFalse(item.msg.orEmpty().contains(secret))
                assertFalse(DiagnosticSanitizer.containsForbidden(item.msg.orEmpty()))
            }
        }
    }

    @Test
    fun displayedNotificationOmitsForbiddenPayloadKeys() {
        val scheduler = FakeSyncScheduler(FakeSyncClock(1_789_718_000_000L))
        MockWebServer().use { server ->
            server.start()
            val coordinator = coordinator(server, scheduler = scheduler)
            val dirty = mutableMapOf("category" to "inbox_changed", "route" to "/inbox")
            dirty["title"] = "Family Reunion"
            dirty["body"] = "Ada shared Summer Album"
            dirty["name"] = "Ada Lovelace"
            dirty["email"] = "ada@example.test"
            dirty["albumId"] = "alb-secret"
            dirty["entryId"] = "ent-secret"
            dirty["shareId"] = "shr-secret"
            dirty["filename"] = "IMG_0001.jpg"
            dirty["objectKey"] = "tenants/1/orig.bin"
            dirty["reaction"] = "heart"
            coordinator.onMessageReceived(dirty)
            val posted: Notification = postedNotification()
            assertEquals(NativePush.TITLE, posted.extras.getString(Notification.EXTRA_TITLE))
            assertEquals(NativePush.BODY, posted.extras.getString(Notification.EXTRA_TEXT))
            assertEquals(NativePush.CHANNEL_ID, posted.channelId)
            val rendered: String = listOf(
                posted.extras.getString(Notification.EXTRA_TITLE),
                posted.extras.getString(Notification.EXTRA_TEXT),
                posted.extras.getString(Notification.EXTRA_BIG_TEXT),
                posted.tickerText?.toString(),
            ).joinToString(" ")
            for (key in forbidden) {
                assertNull(posted.extras.getString(key))
                val leaked: String? = dirty[key]
                if (!leaked.isNullOrBlank()) assertFalse(rendered.contains(leaked))
            }
            assertNotEquals("openbacky.backup", posted.channelId)
            val intent = Shadows.shadowOf(posted.contentIntent).savedIntent
            assertEquals(Uri.parse(NativePush.INBOX_URI), intent.data)
            assertEquals(1, scheduler.scheduled.size)
            coordinator.onMessageReceived(dirty)
            assertEquals(1, notificationManager().activeNotifications.size)
            ShadowLog.getLogs().forEach { item ->
                for (key in forbidden) {
                    val leaked: String? = dirty[key]
                    if (!leaked.isNullOrBlank()) assertFalse(item.msg.orEmpty().contains(leaked))
                }
            }
        }
    }

    @Test
    fun logoutPreventsRegisterUntilEnable() {
        MockWebServer().use { server ->
            server.enqueue(json(200, JSONObject().put("ok", true).put("pushRegistered", true)))
            server.enqueue(json(200, JSONObject().put("ok", true).put("pushRegistered", false)))
            server.start()
            val tokens = FakePushTokenSource(token)
            val coordinator = coordinator(server, tokens)
            runBlocking {
                assertTrue(coordinator.enableCollaborationPush().ok)
                coordinator.clearOnLogout()
                assertFalse(coordinator.isCollaborationPushEnabled())
                val ignored = coordinator.registerRefreshedToken("$token-rotated")
                assertTrue(ignored.ok)
                assertFalse(ignored.pushRegistered)
            }
            assertEquals(2, server.requestCount)
            assertEquals("PUT", server.takeRequest().method)
            assertEquals("DELETE", server.takeRequest().method)
            assertEquals(1, tokens.deleteCalls)
            server.enqueue(json(200, JSONObject().put("ok", true).put("pushRegistered", true)))
            tokens.token = "$token-rotated"
            val again = runBlocking { coordinator.enableCollaborationPush() }
            assertTrue(again.ok)
            assertEquals(3, server.requestCount)
            assertEquals("PUT", server.takeRequest(1, TimeUnit.SECONDS)?.method)
        }
    }

    @Test
    fun constructorDoesNotRequestPermissionOrToken() {
        MockWebServer().use { server ->
            server.start()
            val tokens = FakePushTokenSource(token)
            val permission = FakeCollaborationNotificationPermission()
            coordinator(server, tokens, permission)
            assertEquals(0, tokens.currentCalls)
            assertEquals(0, permission.requestCalls)
            assertEquals(0, server.requestCount)
        }
    }

    private fun coordinator(
        server: MockWebServer,
        tokens: FakePushTokenSource = FakePushTokenSource(token),
        permission: FakeCollaborationNotificationPermission = FakeCollaborationNotificationPermission(),
        capability: NativePushCapability = NativePushCapability.HOSTED_FCM,
        scheduler: FakeSyncScheduler? = null,
    ): NativePushCoordinator {
        val credentials = InMemoryDeviceCredentialStore()
        runBlocking {
            credentials.save(
                DeviceCredential(
                    deviceSessionId = sessionId,
                    origin = origin(server),
                    secret = secret,
                    scopes = listOf("device.push"),
                    createdAt = 1_789_718_000_000L,
                    label = "Pixel",
                ),
            )
        }
        return NativePushCoordinator(
            context = testContext(),
            credentials = credentials,
            tokenSource = tokens,
            permission = permission,
            scheduler = scheduler,
            cleartextAllowed = true,
            capabilityOverride = capability,
            clientFactory = { credential ->
                DeviceApiClient(
                    origin = credential.origin,
                    secret = credential.secret,
                    cleartextAllowed = true,
                    retry = RetryPolicy.NONE,
                )
            },
        )
    }

    private fun origin(server: MockWebServer): String = server.url("/").toString().trimEnd('/')

    private fun json(status: Int, body: JSONObject): MockResponse =
        MockResponse().setResponseCode(status).setHeader("Content-Type", "application/json").setBody(body.toString())

    private fun prefsContain(value: String): Boolean =
        testContext().getSharedPreferences(NativePush.PREFS, Context.MODE_PRIVATE).all.values.any { it.toString().contains(value) }

    private fun notificationManager(): NotificationManager =
        testContext().getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

    private fun postedNotification(): Notification {
        val notifications = notificationManager().activeNotifications
        assertEquals(1, notifications.size)
        assertEquals(NativePush.NOTIFICATION_TAG, notifications[0].tag)
        return notifications[0].notification
    }
}

private fun JSONArray.toStringList(): List<String> = (0 until length()).map { getString(it) }
