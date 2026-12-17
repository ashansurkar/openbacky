package app.openbacky.sync.route

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkRequest
import android.net.NetworkCapabilities
import app.openbacky.sync.auth.DeviceCredential
import app.openbacky.sync.network.ApiException
import app.openbacky.sync.network.DeviceApiClient
import app.openbacky.sync.network.readAtMost
import app.openbacky.sync.state.NativeErrorCode
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.net.URI
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong

/**
 * Keeps the server's home routes current and picks one for the current network. Routes are refreshed over
 * the public origin, at most every [refreshMs] and no sooner than [retryMs] after a failed refresh, and are
 * cleared on sign-out. One service serves device logins and another the WebView's session; each only uses
 * route keys of its own [kind].
 */
class HomeRouteService(
    private val store: HomeRouteStore,
    probe: suspend (URI, String, String) -> RouteProof?,
    networkKey: () -> String?,
    private val clock: () -> Long = System::currentTimeMillis,
    private val refreshMs: Long = 6 * 60 * 60_000L,
    usable: (String) -> URI? = HomeRouteRules::parse,
    /** `device` or `session`: which route subjects this service may use. */
    private val kind: String = HomeRouteStore.DEVICE,
    /** Route keys only ever travel over HTTPS. Tests on plain-HTTP mock servers turn this off. */
    private val requireHttps: Boolean = true,
    private val retryMs: Long = 5 * 60_000L,
) {
    @Volatile private var origin: String? = null
    @Volatile private var failedAt: Long? = null
    /** Bumped on sign-out, so a refresh or probe that was already running can't bring the old route back. */
    private val generation = AtomicLong()
    val selector = HomeRouteSelector(
        config = { store.load()?.takeIf { it.origin == origin && it.subject.startsWith("$kind:") } },
        probe = probe,
        networkKey = networkKey,
        clock = clock,
        usable = usable,
    )

    /** Called before a backup run: refreshes stale routes with the device login, then verifies one for this network. */
    suspend fun prepare(credential: DeviceCredential, client: () -> DeviceApiClient) = prepare(credential.origin, credential.deviceSessionId) {
        try {
            client().json("GET", HomeRouteRules.ROUTES_PATH, retryAmbiguous = false).body
        } catch (error: ApiException) {
            // A server without home routes answers 404 (hosted) or, up to release 0.3.0, refuses devices the path.
            if (error.status == 404 || (error.status == 403 && error.code == NativeErrorCode.DEVICE_SCOPE_DENIED)) null else throw error
        }
    }

    /**
     * Refreshes stale routes for [serverOrigin], then verifies one for this network. [fetch] returns the
     * `/api/home-routes` body, null when the server has none, and throws to try again later. Routes learned
     * with another [identity] (device login or session) are stale at once.
     */
    suspend fun prepare(serverOrigin: String, identity: String = "", fetch: suspend () -> String?) {
        val started = generation.get()
        if (requireHttps && !serverOrigin.startsWith("https://")) return
        if (origin != serverOrigin) { origin = serverOrigin; failedAt = null; selector.invalidate() }
        val stored = store.load()?.takeIf { it.origin == serverOrigin && it.identity == identity }
        val now = clock()
        val due = stored == null || now - stored.fetchedAt > refreshMs
        // After a failed refresh, keep using the stored routes (the proof still checks them) and wait a while.
        val waiting = failedAt?.let { now - it < retryMs } == true
        if (due && !waiting) {
            val refreshed = try {
                fetch()?.let { parseHomeRoutes(serverOrigin, it, clock(), identity) } ?: HomeRouteConfig.none(serverOrigin, clock()).copy(identity = identity)
            } catch (error: CancellationException) {
                throw error
            } catch (_: Exception) {
                failedAt = clock()
                null
            }
            if (refreshed != null) synchronized(this) {
                if (generation.get() != started) return
                failedAt = null
                if (refreshed.copy(fetchedAt = 0) != stored?.copy(fetchedAt = 0)) selector.invalidate()
                store.save(refreshed)
            }
        }
        if (generation.get() != started) return
        selector.resolve()
        // A sign-out that landed while the route was being checked wins.
        if (generation.get() != started) selector.invalidate()
    }

    fun clear() = synchronized(this) {
        generation.incrementAndGet()
        store.clear()
        selector.invalidate()
        origin = null
        failedAt = null
    }

    /** Forget the verified route whenever a Wi-Fi or Ethernet network comes or goes. */
    fun watchNetworks(context: Context) {
        val manager = context.getSystemService(ConnectivityManager::class.java) ?: return
        val request = NetworkRequest.Builder()
            .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
            .addTransportType(NetworkCapabilities.TRANSPORT_ETHERNET)
            .build()
        runCatching {
            manager.registerNetworkCallback(request, object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) = selector.invalidate()
                override fun onLost(network: Network) = selector.invalidate()
            })
        }
    }

    companion object {
        fun create(context: Context, kind: String = HomeRouteStore.DEVICE): HomeRouteService {
            val store = runCatching { HomeRouteStore.create(context, kind) }.getOrElse { HomeRouteStore(MemorySecurePreferences(), kind) }
            return HomeRouteService(store, ::probeRoute, androidNetworkKey(context), kind = kind).also { it.watchNetworks(context) }
        }

        /**
         * The connected Wi-Fi and Ethernet networks themselves, never a VPN: a VPN keeps one `Network` while the
         * phone moves from home to a café, so keying on it would carry a home route onto the wrong network.
         */
        fun androidNetworkKey(context: Context): () -> String? = {
            val manager = context.getSystemService(ConnectivityManager::class.java)
            homeNetworkKey(manager?.allNetworks.orEmpty().mapNotNull { network ->
                runCatching { manager?.getNetworkCapabilities(network) }.getOrNull()?.let { capabilities ->
                    NetworkFacts(network.toString(), capabilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN),
                        capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || capabilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET))
                }
            })
        }

        private val probeClient: OkHttpClient by lazy {
            OkHttpClient.Builder()
                .connectTimeout(1500, TimeUnit.MILLISECONDS)
                .readTimeout(1500, TimeUnit.MILLISECONDS)
                .callTimeout(3000, TimeUnit.MILLISECONDS)
                .followRedirects(false)
                .followSslRedirects(false)
                .retryOnConnectionFailure(false)
                .build()
        }

        /** Asks a route for its proof. Sends no credentials; anything unexpected counts as no answer. */
        suspend fun probeRoute(route: URI, nonce: String, subject: String): RouteProof? = withContext(Dispatchers.IO) {
            val url = route.resolve("${HomeRouteRules.PROOF_PATH}?nonce=$nonce&subject=${java.net.URLEncoder.encode(subject, "UTF-8")}").toURL()
            runCatching {
                probeClient.newCall(Request.Builder().url(url).header("Accept", "application/json").build()).execute().use { response ->
                    if (response.code != 200) return@use null
                    val json = JSONObject(response.body?.byteStream()?.use { it.readAtMost(4096) }?.toString(Charsets.UTF_8) ?: return@use null)
                    RouteProof(json.optString("instanceId"), json.optString("proof"))
                }
            }.getOrNull()
        }
    }
}

/** What route selection needs to know about one network. */
data class NetworkFacts(val id: String, val vpn: Boolean, val wifiOrEthernet: Boolean)

/** A key for the set of connected home-capable networks, or null when there is none (cellular only). */
fun homeNetworkKey(networks: List<NetworkFacts>): String? =
    networks.filter { it.wifiOrEthernet && !it.vpn }.map { it.id }.sorted().joinToString(",").ifEmpty { null }
