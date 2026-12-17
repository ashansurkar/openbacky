package app.openbacky.sync.route

import java.net.Inet4Address
import java.net.Inet6Address
import java.net.InetAddress
import java.net.URI
import java.security.MessageDigest
import java.util.Base64
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/**
 * Home-network routes for a self-hosted server (docs/HOME_NETWORK.md). [origin] stays the server's identity;
 * a route is only a faster way to reach the same server, used after it answers a proof only members can check.
 */
data class HomeRouteConfig(
    val origin: String,
    val instanceId: String,
    /**
     * Whose route key this is: `device:<id>` for a device login, or `session:<member id>.<tag>` for one browser
     * session. The server only proves routes for active subjects, so a key ends with its device or session.
     */
    val subject: String,
    val routeKey: String,
    val routes: List<String>,
    val fetchedAt: Long,
    /**
     * Which device login or browser session the routes were learned with. A password change replaces the
     * session, which ends its route key on the server, so a different identity means learning them again.
     */
    val identity: String = "",
) {
    val enabled: Boolean get() = routes.isNotEmpty() && instanceId.isNotEmpty() && routeKey.isNotEmpty() && SUBJECT.matches(subject)

    companion object {
        val SUBJECT: Regex = Regex("^(device:[0-9a-fA-F-]{36}|session:[0-9a-fA-F-]{36}\\.[A-Za-z0-9_-]{22})$")
        fun none(origin: String, now: Long) = HomeRouteConfig(origin, "", "", "", emptyList(), now)
    }
}

/** What a home listener answered to `/api/home-routes/proof`. */
data class RouteProof(val instanceId: String, val proof: String)

/** Lets the transport use the verified route and report a route that stopped answering. */
interface RouteProvider {
    fun current(): URI?
    fun failed(route: URI)

    companion object {
        val NONE: RouteProvider = object : RouteProvider {
            override fun current(): URI? = null
            override fun failed(route: URI) = Unit
        }
    }
}

object HomeRouteRules {
    const val ROUTES_PATH: String = "/api/home-routes"
    const val PROOF_PATH: String = "/api/home-routes/proof"
    /** The home listener marks its own refusals with this header: the request never ran, so it can go public. */
    const val ROUTE_HEADER: String = "X-Openbacky-Route"
    const val REFUSED: String = "refused"
    /** Sent on the WebView's routed reads; only then does the home listener accept the public session cookie. */
    const val ROUTED_READ: String = "read"
    private val PRIVATE_SUFFIXES = listOf(".local", ".lan", ".home.arpa", ".internal")
    // A bare name needs a letter and can't be hex: Android may resolve 2130706433 or 0x7f000001 to loopback.
    private val SINGLE_LABEL = Regex("^(?!0x[0-9a-f]+$)(?=[a-z0-9-]*[a-z])[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$")
    private val IPV4 = Regex("^\\d{1,3}(?:\\.\\d{1,3}){3}$")

    /** A route address the app may use: http only to private home-network hosts, never loopback, no path. */
    fun parse(raw: String): URI? {
        val uri = runCatching { URI(raw.trim().trimEnd('/')) }.getOrNull() ?: return null
        val scheme = uri.scheme?.lowercase() ?: return null
        val host = uri.host?.lowercase() ?: return null
        if (uri.userInfo != null || !uri.rawPath.isNullOrEmpty() || uri.rawQuery != null || uri.rawFragment != null) return null
        if (isLoopback(host)) return null
        return when (scheme) {
            "https" -> URI(scheme, null, host, uri.port, null, null, null)
            "http" -> if (isPrivateHost(host)) URI(scheme, null, host, uri.port, null, null, null) else null
            else -> null
        }
    }

    /** Mirrors server/home-routes.ts: RFC 1918, IPv6 unique-local, .local/.lan/.home.arpa/.internal, single-label names. */
    fun isPrivateHost(hostname: String): Boolean {
        val host = hostname.lowercase().removePrefix("[").removeSuffix("]")
        literal(host)?.let { address ->
            return when (address) {
                is Inet4Address -> address.isSiteLocalAddress
                is Inet6Address -> (address.address[0].toInt() and 0xfe) == 0xfc
                else -> false
            }
        }
        if (host == "localhost" || host.endsWith(".localhost")) return false
        return PRIVATE_SUFFIXES.any { host.endsWith(it) && host.length > it.length } || SINGLE_LABEL.matches(host)
    }

    private fun isLoopback(host: String): Boolean {
        val bare = host.removePrefix("[").removeSuffix("]")
        val address = literal(bare)
        return bare == "localhost" || bare.endsWith(".localhost") || address?.isLoopbackAddress == true || address?.isAnyLocalAddress == true
    }

    // Only parse literals; never resolve a name here.
    private fun literal(host: String): InetAddress? =
        if (IPV4.matches(host) || host.contains(':')) runCatching { InetAddress.getByName(host) }.getOrNull() else null

    fun proof(routeKey: String, nonce: String): String {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(routeKey.toByteArray(Charsets.UTF_8), "HmacSHA256"))
        return Base64.getUrlEncoder().withoutPadding().encodeToString(mac.doFinal("proof:$nonce".toByteArray(Charsets.UTF_8)))
    }

    fun verifies(config: HomeRouteConfig, nonce: String, reply: RouteProof?): Boolean =
        reply != null && reply.instanceId == config.instanceId &&
            MessageDigest.isEqual(reply.proof.toByteArray(Charsets.UTF_8), proof(config.routeKey, nonce).toByteArray(Charsets.UTF_8))

    /** The home-routes endpoint carries the route key, so it only ever travels over the public origin. */
    fun publicOnly(path: String): Boolean = path == ROUTES_PATH || path.startsWith("$ROUTES_PATH?") || path.startsWith("$ROUTES_PATH/")
}

/**
 * Chooses the verified home route for the current network, or none. Probing happens only on networks that
 * can be a home network (Wi-Fi or Ethernet, reported by [networkKey]); results are kept per network until it
 * changes, a request on the route fails, or they expire.
 */
class HomeRouteSelector(
    private val config: suspend () -> HomeRouteConfig?,
    private val probe: suspend (route: URI, nonce: String, subject: String) -> RouteProof?,
    private val networkKey: () -> String?,
    private val clock: () -> Long = System::currentTimeMillis,
    private val nonce: () -> String = ::randomNonce,
    private val verifiedTtlMs: Long = 10 * 60_000L,
    private val missTtlMs: Long = 2 * 60_000L,
    /** Which listed routes may be used at all; tests on loopback servers widen it. */
    private val usable: (String) -> URI? = HomeRouteRules::parse,
) : RouteProvider {
    private data class Choice(val network: String, val route: URI?, val until: Long)

    @Volatile private var choice: Choice? = null
    /** Bumped by [invalidate], so a probe that was running when the network or the routes changed can't install its result. */
    private val epoch = java.util.concurrent.atomic.AtomicLong()

    /** The verified route for this network, probing when nothing fresh is known. */
    suspend fun resolve(): URI? {
        val started = epoch.get()
        val network = current(networkKey()) ?: return null
        val now = clock()
        choice?.takeIf { it.until > now }?.let { return it.route }
        val settings = config()?.takeIf { it.enabled } ?: return null.also { remember(started, Choice(network, null, now + missTtlMs)) }
        for (raw in settings.routes) {
            val route = usable(raw) ?: continue
            val challenge = nonce()
            val reply = runCatching { probe(route, challenge, settings.subject) }.getOrNull()
            if (HomeRouteRules.verifies(settings, challenge, reply)) {
                return if (remember(started, Choice(network, route, clock() + verifiedTtlMs))) route else null
            }
        }
        remember(started, Choice(network, null, clock() + missTtlMs))
        return null
    }

    private fun remember(started: Long, next: Choice): Boolean = synchronized(this) {
        if (epoch.get() != started) return false
        choice = next
        true
    }

    override fun current(): URI? {
        current(networkKey()) ?: return null
        return choice?.takeIf { it.until > clock() }?.route
    }

    // A route verified on one network never carries over to another, even after a gap with no network.
    private fun current(network: String?): String? {
        if (choice?.network != network) choice = null
        return network
    }

    override fun failed(route: URI) {
        val current = choice ?: return
        if (current.route == route) choice = Choice(current.network, null, clock() + missTtlMs)
    }

    /** The network changed, the routes did, or the member signed out. */
    fun invalidate() = synchronized(this) { epoch.incrementAndGet(); choice = null }
}

fun randomNonce(): String {
    val bytes = ByteArray(24).also { java.security.SecureRandom().nextBytes(it) }
    return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)
}
