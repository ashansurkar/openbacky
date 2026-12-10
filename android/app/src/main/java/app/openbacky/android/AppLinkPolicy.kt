package app.openbacky.android

import java.net.URI
import java.net.URLDecoder
import java.nio.charset.StandardCharsets

internal object AppLinkPolicy {
    fun hostedUrl(value: String): String? = appUrl(value, "https://app.openbacky.com")

    /**
     * Maps an `openbacky://app/...` link to the current server. Hosted `https://app.openbacky.com` email links
     * are accepted only while the app is on hosted openBacky, never redirected to a self-hosted server.
     * Sign-in tokens come from hosted openBacky emails, so they are never forwarded to another server.
     */
    fun appUrl(value: String, origin: String): String? = try {
        val uri = URI(value)
        val hosted = origin.trimEnd('/') == "https://app.openbacky.com"
        if (uri.userInfo != null || uri.port != -1) null
        else if (uri.scheme == "https" && uri.host == "app.openbacky.com") value.takeIf { hosted }
        else if (uri.scheme == "openbacky" && uri.host == "app" && uri.rawPath == "/highlights" && uri.rawQuery == null && uri.rawFragment == null) origin.trimEnd('/') + "/highlights"
        else if (uri.scheme != "openbacky" || uri.host != "app") null
        else {
            val path = uri.path?.trimEnd('/') ?: ""
            val hostedPath = if (path.isEmpty() || path == "/login") "/login" else path
            if (hostedPath !in listOf("/login", "/inbox", "/device-backup", "/device-cleanup")) null
            else {
                // Chrome intent URLs carry the token in a query; the hosted UI reads fragments.
                val fragment = if (!hosted) null
                    else uri.rawFragment?.takeUnless { it.isBlank() } ?: if (hostedPath == "/login") loginFragment(uri.rawQuery) else null
                origin.trimEnd('/') + hostedPath + if (fragment == null) "" else "#$fragment"
            }
        }
    } catch (_: Exception) { null }

    private fun loginFragment(query: String?): String? {
        val params = query?.split('&')?.map {
            val pair = it.split('=', limit = 2)
            URLDecoder.decode(pair[0], StandardCharsets.UTF_8.name()) to URLDecoder.decode(pair.getOrElse(1) { "" }, StandardCharsets.UTF_8.name())
        } ?: return null
        val tokens = params.filter { it.first == "magic" }
        val token = tokens.singleOrNull()?.second?.takeIf { Regex("^[A-Za-z0-9_-]{43}$").matches(it) } ?: return null
        return "magic=$token" + if (params.any { it.first == "client" && it.second == "android" }) "&client=android" else ""
    }
}
