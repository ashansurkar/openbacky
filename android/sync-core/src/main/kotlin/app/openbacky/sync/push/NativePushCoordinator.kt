package app.openbacky.sync.push

import android.content.Context
import android.content.SharedPreferences
import app.openbacky.sync.SyncRuntime
import app.openbacky.sync.auth.DeviceCredential
import app.openbacky.sync.auth.DeviceCredentialStore
import app.openbacky.sync.network.ApiException
import app.openbacky.sync.network.DeviceApiClient
import app.openbacky.sync.network.RetryPolicy
import app.openbacky.sync.scheduler.SyncScheduler
import app.openbacky.sync.state.NativeErrorCode
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONObject
import java.security.MessageDigest

/**
 * Hosted FCM collaboration push. Slice 7 should:
 * 1. Request [requiredPermission] (`POST_NOTIFICATIONS` on API 33+) when the user opts in.
 * 2. Call [enableCollaborationPush].
 * 3. Call [disableCollaborationPush] when the user turns notifications off.
 * 4. Call [clearOnLogout] from native sign-out.
 *
 * The plugin registers automatically once notification permission is granted and the
 * device is enrolled. [markCollaborationDeclined] stops that until the user enables it again.
 */
class NativePushCoordinator(
    context: Context,
    private val credentials: DeviceCredentialStore,
    private val tokenSource: PushTokenSource,
    private val permission: CollaborationNotificationPermission,
    private var scheduler: SyncScheduler? = null,
    private val cleartextAllowed: Boolean,
    private val capabilityOverride: NativePushCapability? = null,
    private val cleartextOrigin: String? = null,
    private val clientFactory: (DeviceCredential) -> DeviceApiClient = { credential ->
        DeviceApiClient(
            origin = credential.origin,
            secret = credential.secret,
            cleartextAllowed = cleartextAllowed,
            retry = RetryPolicy.NONE,
            cleartextOrigin = cleartextOrigin,
        )
    },
) {
    private val appContext: Context = context.applicationContext
    private val store: NativePushStore = NativePushStore(appContext)
    private val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val registrationLock: Mutex = Mutex()

    fun requiredPermission(): String? = AndroidCollaborationNotificationPermission.requiredPermission()

    fun notificationPermissionGranted(): Boolean = permission.granted()

    fun isCollaborationPushEnabled(): Boolean = store.enabled()

    fun collaborationDeclined(): Boolean = store.declined()

    fun markCollaborationDeclined() { store.setDeclined(true) }

    fun capability(): NativePushCapability = store.capability() ?: capabilityOverride ?: NativePushCapability.UNAVAILABLE

    fun attachScheduler(scheduler: SyncScheduler) {
        this.scheduler = scheduler
    }

    suspend fun isCollaborationPushRegistered(): Boolean =
        permission.granted() && pushCredential()?.let(::registeredFor) == true

    /** Best-effort registration after enrollment or resume; never prompts or overrides opt-out. */
    suspend fun registerCollaborationIfAllowed(): Boolean = registrationLock.withLock {
        if (!permission.granted() || store.declined()) return@withLock false
        val credential = pushCredential() ?: return@withLock false
        if (registeredFor(credential)) return@withLock true
        enablePush().pushRegistered
    }

    private fun registeredFor(credential: DeviceCredential): Boolean =
        store.enabled() && store.registered() && store.sessionId() == credential.deviceSessionId

    suspend fun enableCollaborationPush(): NativePushRegistration = registrationLock.withLock { enablePush() }

    private suspend fun enablePush(): NativePushRegistration {
        store.setDeclined(false)
        store.setEnabled(false)
        store.setRegistered(false)
        val credential: DeviceCredential = pushCredential() ?: return denied(NativeErrorCode.DEVICE_AUTH_REQUIRED)
        val capability: NativePushCapability = resolveCapability(credential)
        store.setCapability(capability)
        if (!capability.canRegister) return denied(NativeErrorCode.PUSH_UNAVAILABLE, capability)
        permission.request()
        if (!permission.granted()) return denied(NativeErrorCode.PUSH_PERMISSION_DENIED, capability)
        val token: String = tokenSource.currentToken()?.trim().orEmpty()
        if (token.isEmpty()) return denied(NativeErrorCode.PUSH_UNAVAILABLE, capability)
        if (!isValidFcmToken(token)) return denied(NativeErrorCode.PUSH_TOKEN_INVALID, capability)
        store.setEnabled(true)
        return putToken(credential, token, capability)
    }

    suspend fun disableCollaborationPush(): NativePushRegistration = registrationLock.withLock {
        try {
            val credential: DeviceCredential? = pushCredential()
            val capability: NativePushCapability = store.capability() ?: capabilityOverride ?: NativePushCapability.UNAVAILABLE
            if (credential != null) deleteRegistration(credential, capability) else
                NativePushRegistration(ok = true, pushRegistered = false, capability = capability)
        } finally {
            dropLocalTokenState()
        }
    }

    suspend fun clearOnLogout(): NativePushRegistration = disableCollaborationPush()

    suspend fun registerRefreshedToken(token: String): NativePushRegistration = registrationLock.withLock {
        refreshToken(token)
    }

    private suspend fun refreshToken(token: String): NativePushRegistration {
        if (!store.enabled()) return NativePushRegistration(ok = true, pushRegistered = false, capability = capability())
        if (!permission.granted()) return denied(NativeErrorCode.PUSH_PERMISSION_DENIED, capability())
        val credential: DeviceCredential = pushCredential() ?: return denied(NativeErrorCode.DEVICE_AUTH_REQUIRED)
        val capability: NativePushCapability = resolveCapability(credential)
        store.setCapability(capability)
        if (!capability.canRegister) return denied(NativeErrorCode.PUSH_UNAVAILABLE, capability)
        if (!isValidFcmToken(token)) return denied(NativeErrorCode.PUSH_TOKEN_INVALID, capability)
        if (store.tokenHash() == sha256Hex(token) && registeredFor(credential)) {
            return NativePushRegistration(ok = true, pushRegistered = true, capability = capability)
        }
        return putToken(credential, token, capability)
    }

    fun onNewToken(token: String) {
        scope.launch { registerRefreshedToken(token) }
    }

    fun onMessageReceived(data: Map<String, String>) {
        InboxPushPresenter.show(appContext, data)
        if (data["category"] == NativePush.CATEGORY) scheduler?.scheduleScan()
    }

    private suspend fun putToken(
        credential: DeviceCredential,
        token: String,
        capability: NativePushCapability,
    ): NativePushRegistration {
        val path: String = try {
            pushPath(credential.deviceSessionId)
        } catch (_: IllegalArgumentException) {
            store.setEnabled(false)
            store.setRegistered(false)
            return denied(NativeErrorCode.DEVICE_AUTH_INVALID, capability)
        }
        return try {
            val response = clientFactory(credential).json(
                method = "PUT",
                path = path,
                body = JSONObject().put("provider", NativePush.PROVIDER).put("token", token).toString(),
            )
            val registered: Boolean = parseRegistered(response.body, default = response.ok)
            store.setTokenHash(sha256Hex(token))
            store.setRegistered(registered)
            store.setSessionId(credential.deviceSessionId)
            store.setEnabled(registered)
            NativePushRegistration(ok = registered, pushRegistered = registered, capability = capability)
        } catch (error: ApiException) {
            store.setEnabled(false)
            store.setRegistered(false)
            NativePushRegistration(
                ok = false,
                pushRegistered = false,
                code = error.code ?: NativeErrorCode.PUSH_UNAVAILABLE,
                capability = capability,
            )
        }
    }

    private suspend fun deleteRegistration(
        credential: DeviceCredential,
        capability: NativePushCapability,
    ): NativePushRegistration {
        val path: String = try {
            pushPath(credential.deviceSessionId)
        } catch (_: IllegalArgumentException) {
            return denied(NativeErrorCode.DEVICE_AUTH_INVALID, capability)
        }
        return try {
            val response = clientFactory(credential).json("DELETE", path)
            NativePushRegistration(
                ok = response.ok,
                pushRegistered = false,
                capability = capability,
            )
        } catch (error: ApiException) {
            NativePushRegistration(
                ok = false,
                pushRegistered = false,
                code = error.code ?: NativeErrorCode.PUSH_UNAVAILABLE,
                capability = capability,
            )
        }
    }

    private suspend fun dropLocalTokenState() {
        store.clear()
        runCatching { tokenSource.deleteToken() }
    }

    private suspend fun pushCredential(): DeviceCredential? = try {
        credentials.load()
    } catch (error: ApiException) {
        if (error.code != NativeErrorCode.DEVICE_ORIGIN_DENIED && error.code != NativeErrorCode.DEVICE_CLEARTEXT_DENIED) throw error
        null
    }

    private suspend fun resolveCapability(credential: DeviceCredential): NativePushCapability {
        capabilityOverride?.let { return it }
        return try {
            val response = clientFactory(credential).json("GET", "/api/device-sessions")
            parseCapability(JSONObject(response.body.ifBlank { "{}" }).optJSONObject("nativePush"))
        } catch (_: Exception) {
            store.capability() ?: NativePushCapability.UNAVAILABLE
        }
    }

    private fun denied(code: NativeErrorCode, capability: NativePushCapability? = store.capability() ?: capabilityOverride): NativePushRegistration =
        NativePushRegistration(ok = false, pushRegistered = false, code = code, capability = capability)

    companion object {
        @Volatile private var instance: NativePushCoordinator? = null

        fun get(context: Context): NativePushCoordinator {
            instance?.let { return it }
            return synchronized(this) {
                instance ?: create(context.applicationContext).also { instance = it }
            }
        }

        fun resetForTests() {
            instance = null
        }

        private fun create(context: Context): NativePushCoordinator {
            val runtime: SyncRuntime = SyncRuntime.get(context)
            val tokenSource: PushTokenSource = runCatching { FirebasePushTokenSource() as PushTokenSource }
                .getOrElse { FakePushTokenSource() }
            return NativePushCoordinator(
                context = context,
                credentials = runtime.credentials,
                tokenSource = tokenSource,
                permission = AndroidCollaborationNotificationPermission(context),
                scheduler = runtime.scheduler,
                cleartextAllowed = runtime.cleartextAllowed,
                cleartextOrigin = runtime.cleartextOrigin,
            )
        }
    }
}

internal class NativePushStore(context: Context) {
    private val prefs: SharedPreferences =
        context.applicationContext.getSharedPreferences(NativePush.PREFS, Context.MODE_PRIVATE)

    fun declined(): Boolean = prefs.getBoolean(KEY_DECLINED, false)
    fun setDeclined(value: Boolean) { prefs.edit().putBoolean(KEY_DECLINED, value).commit() }
    fun enabled(): Boolean = prefs.getBoolean(KEY_ENABLED, false)
    fun setEnabled(value: Boolean) { prefs.edit().putBoolean(KEY_ENABLED, value).commit() }
    fun registered(): Boolean = prefs.getBoolean(KEY_REGISTERED, false)
    fun setRegistered(value: Boolean) { prefs.edit().putBoolean(KEY_REGISTERED, value).commit() }
    fun sessionId(): String? = prefs.getString(KEY_SESSION, null)
    fun setSessionId(value: String) { prefs.edit().putString(KEY_SESSION, value).commit() }
    fun tokenHash(): String? = prefs.getString(KEY_HASH, null)
    fun setTokenHash(value: String) { prefs.edit().putString(KEY_HASH, value).commit() }
    fun capability(): NativePushCapability? = prefs.getString(KEY_CAPABILITY, null)?.let(::decodeCapability)
    fun setCapability(value: NativePushCapability) {
        prefs.edit().putString(KEY_CAPABILITY, encodeCapability(value)).commit()
    }
    fun allValues(): Map<String, *> = prefs.all
    fun clear() { prefs.edit().clear().commit() }

    private companion object {
        const val KEY_DECLINED: String = "declined"
        const val KEY_ENABLED: String = "enabled"
        const val KEY_REGISTERED: String = "pushRegistered"
        const val KEY_SESSION: String = "device_session_id"
        const val KEY_HASH: String = "token_sha256"
        const val KEY_CAPABILITY: String = "capability"
    }
}

internal val SESSION_ID: Regex = Regex("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")

internal fun pushPath(deviceSessionId: String): String {
    require(SESSION_ID.matches(deviceSessionId)) { "invalid device session id" }
    return "/api/device-sessions/$deviceSessionId/push"
}

internal fun isValidFcmToken(token: String): Boolean =
    token.isNotEmpty() && token.length <= 4096 && token.none { it.code < 32 || it.code == 127 }

internal fun sha256Hex(value: String): String =
    MessageDigest.getInstance("SHA-256").digest(value.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }

internal fun parseRegistered(body: String, default: Boolean): Boolean {
    val json: JSONObject? = body.trim().takeIf { it.startsWith('{') }?.let { runCatching { JSONObject(it) }.getOrNull() }
    if (json == null || !json.has("pushRegistered")) return default
    return json.optBoolean("pushRegistered", default)
}

internal fun parseCapability(raw: JSONObject?): NativePushCapability {
    if (raw == null) return NativePushCapability.UNAVAILABLE
    val mode: NativePushMode = NativePushMode.fromWire(optionalString(raw, "mode"))
    val provider: String? = optionalString(raw, "provider")
    val reason: String? = optionalString(raw, "reason")
    val available: Boolean = raw.optBoolean("available", false)
    return NativePushCapability(available, provider, mode, reason)
}

internal fun encodeCapability(value: NativePushCapability): String = JSONObject()
    .put("available", value.available)
    .put("provider", value.provider ?: JSONObject.NULL)
    .put("mode", value.mode.wire)
    .put("reason", value.reason ?: JSONObject.NULL)
    .toString()

internal fun decodeCapability(raw: String): NativePushCapability =
    parseCapability(runCatching { JSONObject(raw) }.getOrNull())

private fun optionalString(json: JSONObject, key: String): String? {
    if (!json.has(key) || json.isNull(key)) return null
    return json.optString(key).takeIf { it.isNotBlank() && it != "null" }
}
