package app.openbacky.sync.server

import android.content.Context
import org.json.JSONObject
import java.net.URI

/**
 * The server the installed app talks to. No saved choice means the build's bundled server (hosted
 * openBacky), so existing installs are unchanged. Background workers read the same value.
 */
object ServerChoice {
    private const val PREFS = "openbacky_server"
    private const val ORIGIN = "origin"

    fun saved(context: Context): String? = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(ORIGIN, null)

    /** Writes synchronously so a restarted activity and headless workers see the new server. */
    fun save(context: Context, origin: String): Boolean =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(ORIGIN, normalize(origin)).commit()

    fun clear(context: Context): Boolean = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(ORIGIN).commit()

    /** The chosen plain-HTTP origin, the only one native sync may reach without TLS. */
    fun cleartextOrigin(context: Context): String? = saved(context)?.takeIf { it.startsWith("http://") }

    /**
     * Turns what a person typed into an origin. A missing scheme means HTTPS (`files.example.com` becomes
     * `https://files.example.com`); plain HTTP must be typed explicitly (`http://192.168.1.20:8080`).
     * Default ports are dropped. Paths, queries, fragments and credentials are rejected because openBacky
     * runs at the root of its address.
     */
    fun normalize(input: String): String {
        val trimmed = input.trim()
        require(trimmed.trimEnd('/').isNotEmpty()) { "Enter your server's address." }
        val withScheme = if (Regex("^[a-zA-Z][a-zA-Z0-9+.-]*://").containsMatchIn(trimmed)) trimmed else "https://$trimmed"
        val uri = runCatching { URI(withScheme) }.getOrNull() ?: throw IllegalArgumentException("That address is not valid.")
        val scheme = uri.scheme?.lowercase()
        require(scheme == "https" || scheme == "http") { "Use an address that starts with https:// or http://." }
        require(!uri.host.isNullOrBlank()) { "That address is not valid." }
        require(uri.rawUserInfo == null) { "Remove the user name and password from the address." }
        require(uri.rawQuery == null && uri.rawFragment == null && (uri.rawPath.isNullOrEmpty() || uri.rawPath == "/")) {
            "Use only the server's address, without a path."
        }
        require(uri.port == -1 || uri.port in 1..65535) { "That port is not valid." }
        val port = if (uri.port == -1 || (scheme == "https" && uri.port == 443) || (scheme == "http" && uri.port == 80)) "" else ":${uri.port}"
        return "$scheme://${uri.host.lowercase()}$port"
    }

    /**
     * True when the server reports a loopback address (the `PUBLIC_ORIGIN` default, `http://localhost:8080`)
     * but was reached at another address. Connecting would point the app at the phone itself.
     */
    fun reportsLoopback(typed: String, reported: String?): Boolean {
        val reportedHost = reported?.let { runCatching { URI(it).host }.getOrNull() } ?: return false
        val typedHost = runCatching { URI(typed).host }.getOrNull() ?: return false
        return loopback(reportedHost) && !loopback(typedHost)
    }

    /** True when a server reached over HTTPS reports a plain-HTTP address; connecting would drop encryption. */
    fun downgrades(typed: String, reported: String?): Boolean =
        reported != null && typed.startsWith("https://") && reported.startsWith("http://")

    private fun loopback(host: String): Boolean {
        val bare = host.lowercase().removePrefix("[").removeSuffix("]")
        return bare == "localhost" || bare.endsWith(".localhost") || bare == "::1" || bare == "0.0.0.0" ||
            Regex("^127(\\.\\d{1,3}){3}$").matches(bare)
    }

    /**
     * The bundled Capacitor config with only `server.url` (and whether it is plain HTTP) replaced, so every
     * other setting from the installed build still applies.
     */
    fun capacitorConfig(bundledJson: String, origin: String): String {
        val json = JSONObject(bundledJson)
        val server = json.optJSONObject("server") ?: JSONObject().also { json.put("server", it) }
        server.put("url", origin)
        server.put("cleartext", origin.startsWith("http://"))
        return json.toString()
    }
}
