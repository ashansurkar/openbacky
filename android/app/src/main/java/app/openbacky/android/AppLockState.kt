package app.openbacky.android

import java.net.URI

/** Local interface protection only; never changes server or backup credentials. */
internal class AppLockState(enabled: Boolean) {
    var enabled = enabled
        private set
    var locked = enabled
        private set
    var started = false
        private set
    var promptOnResume = true
        private set

    fun start() { started = true }
    fun pause(authenticating: Boolean = false) { locked = enabled; if (!authenticating) promptOnResume = true }
    fun stop(authenticating: Boolean = false) { started = false; locked = enabled; if (!authenticating) promptOnResume = true }
    fun beginAuthentication() { promptOnResume = false }
    fun cancelAuthentication() { promptOnResume = false }
    fun authenticate(): Boolean {
        if (!started) return false
        locked = false
        return true
    }
    fun configure(value: Boolean) { enabled = value; locked = false }
}

/** Single native delivery path: a locked app must neither navigate nor redeem a link. */
internal class AppLockNavigation {
    private var pending: String? = null
    fun accept(url: String?, origin: String = ServerConfig.HOSTED_ORIGIN) { if (url != null) AppLinkPolicy.appUrl(url, origin)?.let { pending = it } }
    fun take(locked: Boolean): String? {
        if (locked) return null
        val url = pending
        pending = null
        return url
    }
}

internal object AppLockOrigin {
    fun canonical(value: String?): String? = try {
        val uri = URI(value ?: "")
        if (uri.scheme !in listOf("https", "http") || uri.host == null || uri.userInfo != null) null
        else "${uri.scheme}://${uri.host.lowercase()}:${if (uri.port == -1) if (uri.scheme == "https") 443 else 80 else uri.port}"
    } catch (_: Exception) { null }

    fun matches(url: String?, origin: String?) = canonical(origin)?.let { it == canonical(url) } ?: false
}
