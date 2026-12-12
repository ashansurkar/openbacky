package app.openbacky.sync.push

import android.Manifest
import android.content.Context
import android.os.Build
import androidx.core.app.NotificationManagerCompat
import app.openbacky.sync.state.NativeErrorCode

object NativePush {
    /** High-importance channel so sharing alerts show as a banner. Channel importance cannot be raised in place. */
    const val CHANNEL_ID: String = "openbacky.sharing"
    const val LEGACY_CHANNEL_ID: String = "openbacky.inbox"
    const val CHANNEL_NAME: String = "Sharing and albums"
    const val NOTIFICATION_TAG: String = "openbacky-inbox"
    const val NOTIFICATION_ID: Int = 8_100
    const val INBOX_URI: String = "openbacky://app/inbox"
    const val TITLE: String = "openBacky"
    const val BODY: String = "New sharing or album activity. Open Inbox for details."
    const val CATEGORY: String = "inbox_changed"
    const val ROUTE: String = "/inbox"
    const val PROVIDER: String = "fcm"
    /** A short headline per event type; like the body, it never carries names or titles. */
    fun title(data: Map<String, String>): String = when (data["kind"]) {
        "album-shared" -> "Album shared with you"
        "private-share" -> "Shared with you"
        "contribution" -> if (data["target"] == "album") "New in a shared album" else "New shared items"
        "album-access", "share-access" -> "Access updated"
        "access-removed" -> "Access removed"
        "reaction" -> "New reaction"
        "album-updated" -> "Album updated"
        "access-request" -> "Access request"
        else -> TITLE
    }
    fun body(data: Map<String, String>): String {
      val place = when (data["target"]) { "album" -> "a shared album"; "folder" -> "a shared folder"; else -> "shared content" }
      return when (data["kind"]) {
        "contribution" -> {
            val count: Int? = data["count"]?.toIntOrNull()?.takeIf { it in 1..10_000 }
            val media: String = data["media"]?.takeIf { it in listOf("photos", "videos", "items") } ?: "items"
            if (count == null) "New items were added to $place."
            else "$count new ${if (count == 1) media.dropLast(1) else media} in $place."
        }
        "album-access" -> "Your album permissions changed."
        "album-shared" -> "An album was shared with you."
        "share-access" -> "Your shared-folder permissions changed."
        "access-removed" -> "Your access to shared content was removed."
        "reaction" -> "Someone reacted to an album item."
        "album-updated" -> "A shared album was updated."
        "private-share" -> "New content was shared with you."
        "access-request" -> "Someone asked to see your album."
        else -> BODY
      }
    }
    const val PREFS: String = "openbacky.native.push"
    const val SELF_HOSTED_REASON: String =
        "Native collaboration push is hosted-only until an operator-owned credential or approved relay exists. Browser push and the Inbox still work."
}

enum class NativePushMode(val wire: String) {
    HOSTED_FCM("hosted-fcm"),
    SELF_HOSTED_DISABLED("self-hosted-disabled"),
    UNAVAILABLE("unavailable");

    companion object {
        fun fromWire(value: String?): NativePushMode =
            entries.firstOrNull { it.wire == value } ?: UNAVAILABLE
    }
}

data class NativePushCapability(
    val available: Boolean,
    val provider: String?,
    val mode: NativePushMode,
    val reason: String?,
) {
    companion object {
        val HOSTED_FCM: NativePushCapability = NativePushCapability(true, NativePush.PROVIDER, NativePushMode.HOSTED_FCM, null)
        val SELF_HOSTED: NativePushCapability = NativePushCapability(
            available = false,
            provider = null,
            mode = NativePushMode.SELF_HOSTED_DISABLED,
            reason = NativePush.SELF_HOSTED_REASON,
        )
        val UNAVAILABLE: NativePushCapability = NativePushCapability(
            available = false,
            provider = null,
            mode = NativePushMode.UNAVAILABLE,
            reason = "Native collaboration push is not configured.",
        )
    }

    val canRegister: Boolean get() = available && mode == NativePushMode.HOSTED_FCM && provider == NativePush.PROVIDER
}

data class NativePushRegistration(
    val ok: Boolean,
    val pushRegistered: Boolean,
    val code: NativeErrorCode? = null,
    val capability: NativePushCapability? = null,
)

interface PushTokenSource {
    suspend fun currentToken(): String?
    suspend fun deleteToken()
}

class FakePushTokenSource(var token: String? = null) : PushTokenSource {
    var currentCalls: Int = 0
    var deleteCalls: Int = 0

    override suspend fun currentToken(): String? {
        currentCalls += 1
        return token
    }

    override suspend fun deleteToken() {
        deleteCalls += 1
        token = null
    }
}

interface CollaborationNotificationPermission {
    fun granted(): Boolean

    /** Called only from enableCollaborationPush, never from init or FCM callbacks. */
    suspend fun request(): Boolean
}

class FakeCollaborationNotificationPermission(
    var granted: Boolean = true,
    var grantOnRequest: Boolean = false,
) : CollaborationNotificationPermission {
    var requestCalls: Int = 0

    override fun granted(): Boolean = granted

    override suspend fun request(): Boolean {
        requestCalls += 1
        if (grantOnRequest) granted = true
        return granted
    }
}

class AndroidCollaborationNotificationPermission(
    private val context: Context,
) : CollaborationNotificationPermission {
    override fun granted(): Boolean = NotificationManagerCompat.from(context).areNotificationsEnabled()

    override suspend fun request(): Boolean = granted()

    companion object {
        fun requiredPermission(): String? =
            if (Build.VERSION.SDK_INT >= 33) Manifest.permission.POST_NOTIFICATIONS else null
    }
}
