package app.openbacky.sync.server

import app.openbacky.sync.SyncCore
import org.json.JSONObject
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL

/** What `/api/server-info` says about a server, reduced to what the app needs to decide. */
data class ServerSummary(
    val edition: String,
    val version: String,
    val origin: String?,
    val deviceBackup: Boolean,
    val nativePush: Boolean,
    val passkeys: Boolean,
    val contractMin: Int = 0,
    val contractMax: Int = -1,
    /** Older openBacky servers have no server-info endpoint; they still work in the app's web view. */
    val legacy: Boolean = false,
) {
    /** Phone backup needs the server to offer it and to speak this app's native contract. */
    fun backupSupported(appContract: Int = SyncCore.CONTRACT_VERSION) = deviceBackup && !legacy && appContract in contractMin..contractMax
}

sealed interface ServerCheck {
    data class Found(val summary: ServerSummary) : ServerCheck
    data class Redirect(val origin: String) : ServerCheck
    data object NotOpenBacky : ServerCheck
    data class Failed(val reason: String) : ServerCheck
}

object ServerInfoClient {
    private const val MAX_BODY = 64 * 1024

    fun parse(json: String): ServerSummary? = runCatching {
        val body = JSONObject(json)
        if (body.optString("product") != "openBacky") return null
        val features = body.optJSONObject("features") ?: JSONObject()
        val contract = body.optJSONObject("nativeContract") ?: JSONObject()
        ServerSummary(
            edition = body.optString("edition").takeIf { it == "hosted" } ?: "self-hosted",
            version = body.optString("version", "").takeIf { Regex("[0-9A-Za-z.+-]{1,64}").matches(it) } ?: "",
            origin = body.optString("origin").takeIf { it.isNotBlank() && it != "null" }?.let { runCatching { ServerChoice.normalize(it) }.getOrNull() },
            deviceBackup = features.optBoolean("deviceBackup", false),
            nativePush = features.optBoolean("nativePush", false),
            passkeys = features.optBoolean("passkeys", false),
            contractMin = contract.optInt("min", 0),
            contractMax = contract.optInt("max", -1),
        )
    }.getOrNull()

    /** Blocking; call off the main thread. Never follows redirects silently. */
    fun check(origin: String, timeoutMs: Int = 10_000): ServerCheck = try {
        val info = get("$origin/api/server-info", timeoutMs)
        when {
            info.status in 300..399 -> info.location?.let { location ->
                runCatching { URI(origin).resolve(location).let { ServerChoice.normalize("${it.scheme}://${it.rawAuthority}") } }.getOrNull()
            }?.let { ServerCheck.Redirect(it) } ?: ServerCheck.Failed("redirect without a usable address")
            info.status == 200 -> parse(info.body)?.let { ServerCheck.Found(it) } ?: legacy(origin, timeoutMs)
            // Servers from before server-info answer unknown API paths with 401 (sign-in required) or 404.
            info.status in 400..499 -> legacy(origin, timeoutMs)
            else -> ServerCheck.Failed("HTTP ${info.status}")
        }
    } catch (error: Exception) {
        ServerCheck.Failed(error.message ?: error.javaClass.simpleName)
    }

    private fun legacy(origin: String, timeoutMs: Int): ServerCheck {
        val health = get("$origin/api/health", timeoutMs)
        val ok = health.status == 200 && runCatching { JSONObject(health.body).optBoolean("ok") }.getOrDefault(false)
        return if (ok) ServerCheck.Found(ServerSummary("self-hosted", "", null, deviceBackup = false, nativePush = false, passkeys = false, legacy = true))
        else ServerCheck.NotOpenBacky
    }

    private data class Reply(val status: Int, val body: String, val location: String?)

    private fun get(url: String, timeoutMs: Int): Reply {
        val connection = URL(url).openConnection() as HttpURLConnection
        try {
            connection.instanceFollowRedirects = false
            connection.useCaches = false
            connection.connectTimeout = timeoutMs
            connection.readTimeout = timeoutMs
            connection.setRequestProperty("Accept", "application/json")
            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            return Reply(status, stream?.use { readBounded(it) } ?: "", connection.getHeaderField("Location"))
        } finally {
            connection.disconnect()
        }
    }

    /** Reads at most [MAX_BODY] bytes so a hostile or misconfigured address cannot exhaust memory. */
    private fun readBounded(stream: InputStream): String {
        val buffer = ByteArray(MAX_BODY)
        var total = 0
        while (total < MAX_BODY) {
            val read = stream.read(buffer, total, MAX_BODY - total)
            if (read < 0) break
            total += read
        }
        return String(buffer, 0, total, Charsets.UTF_8)
    }
}
