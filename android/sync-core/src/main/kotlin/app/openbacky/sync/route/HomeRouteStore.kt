package app.openbacky.sync.route

import android.content.Context
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKeys
import app.openbacky.sync.auth.SecurePreferences
import app.openbacky.sync.auth.SharedPreferencesBackend
import org.json.JSONArray
import org.json.JSONObject

/**
 * The route key is a member secret, so the routes live in Keystore-backed storage next to the device login.
 * The device login's routes and the WebView session's routes use separate slots, so neither replaces the other.
 */
class HomeRouteStore(private val prefs: SecurePreferences, slot: String = DEVICE) {
    private val key = "config.$slot"

    @Synchronized fun load(): HomeRouteConfig? {
        val raw = prefs.read(key) ?: return null
        return runCatching {
            val json = JSONObject(raw)
            val routes = json.getJSONArray("routes").let { list -> List(list.length()) { list.getString(it) } }
            HomeRouteConfig(json.getString("origin"), json.getString("instanceId"), json.optString("subject"), json.getString("routeKey"), routes, json.getLong("fetchedAt"), json.optString("identity"))
        }.getOrNull()
    }

    @Synchronized fun save(config: HomeRouteConfig) {
        prefs.write(mapOf(key to JSONObject()
            .put("origin", config.origin)
            .put("instanceId", config.instanceId)
            .put("subject", config.subject)
            .put("routeKey", config.routeKey)
            .put("routes", JSONArray(config.routes))
            .put("fetchedAt", config.fetchedAt)
            .put("identity", config.identity)
            .toString()))
    }

    // Also drops the single entry that test builds before the slots kept.
    @Synchronized fun clear() = prefs.write(mapOf(key to null, "config" to null))

    companion object {
        const val PREFS_FILE: String = "openbacky.home.routes"
        /** Routes learned with the device login; native uploads only use `device:` keys. */
        const val DEVICE: String = "device"
        /** Routes learned with the WebView's session; its reads only use `session:` keys. */
        const val SESSION: String = "session"

        fun create(context: Context, slot: String = DEVICE): HomeRouteStore = HomeRouteStore(SharedPreferencesBackend(EncryptedSharedPreferences.create(
            PREFS_FILE,
            MasterKeys.getOrCreate(MasterKeys.AES256_GCM_SPEC),
            context,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )), slot)
    }
}

/** In-process store for tests and for devices where the Keystore is unavailable. */
class MemorySecurePreferences : SecurePreferences {
    private val values = mutableMapOf<String, String>()
    @Synchronized override fun read(key: String): String? = values[key]
    @Synchronized override fun write(values: Map<String, String?>) {
        values.forEach { (key, value) -> if (value == null) this.values.remove(key) else this.values[key] = value }
    }
    @Synchronized override fun clear() = values.clear()
}

/** Parses `GET /api/home-routes`. An empty or malformed answer means the server offers no home routes. */
fun parseHomeRoutes(origin: String, body: String, now: Long, identity: String = ""): HomeRouteConfig = runCatching {
    val json = JSONObject(body)
    val list = json.optJSONArray("routes") ?: JSONArray()
    val routes = List(list.length()) { list.optString(it) }.filter { it.isNotBlank() }.take(4)
    HomeRouteConfig(origin, json.optString("instanceId"), json.optString("subject"), json.optString("routeKey"), routes, now, identity)
}.getOrElse { HomeRouteConfig.none(origin, now).copy(identity = identity) }
