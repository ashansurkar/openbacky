package app.openbacky.sync.network

import java.net.URI

/**
 * Plain HTTP is allowed only to the exact server the user explicitly chose (any host, with the app
 * showing a "not encrypted" warning), or to loopback and private addresses in debug builds.
 */
data class CleartextPolicy(
    val debugPrivateNetworks: Boolean = false,
    val chosenOrigin: String? = null,
) {
    fun allows(uri: URI): Boolean =
        sameHttpOrigin(uri, chosenOrigin) || (debugPrivateNetworks && DeviceOrigin.isLoopbackOrPrivate(uri.host))

    companion object {
        fun sameHttpOrigin(uri: URI, raw: String?): Boolean {
            val chosen = raw?.let { runCatching { URI(it.trim().trimEnd('/')) }.getOrNull() } ?: return false
            return chosen.scheme.equals("http", ignoreCase = true) && uri.scheme.equals("http", ignoreCase = true) &&
                chosen.host != null && uri.host.equals(chosen.host, ignoreCase = true) && port(uri) == port(chosen)
        }

        private fun port(uri: URI): Int = if (uri.port >= 0) uri.port else 80
    }
}
