package app.openbacky.sync.network

import app.openbacky.sync.state.NativeErrorCode
import java.net.InetAddress
import java.net.URI
import java.net.URL

/** Strict origin parsing. HTTPS everywhere; plain HTTP only where [CleartextPolicy] allows it. */
object DeviceOrigin {
    private val UPLOAD_ID: Regex = Regex("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")

    fun parse(raw: String, cleartextAllowed: Boolean): URI = parse(raw, CleartextPolicy(debugPrivateNetworks = cleartextAllowed))

    fun parse(raw: String, cleartext: CleartextPolicy): URI {
        val trimmed: String = raw.trim().trimEnd('/')
        if (trimmed.isEmpty()) throw ApiException.origin(NativeErrorCode.DEVICE_ORIGIN_DENIED)
        val uri: URI = try {
            URI(trimmed)
        } catch (_: Exception) {
            throw ApiException.origin(NativeErrorCode.DEVICE_ORIGIN_DENIED)
        }
        if (uri.scheme.isNullOrBlank() || uri.host.isNullOrBlank() || uri.userInfo != null) {
            throw ApiException.origin(NativeErrorCode.DEVICE_ORIGIN_DENIED)
        }
        val scheme: String = uri.scheme.lowercase()
        when (scheme) {
            "https" -> Unit
            "http" -> {
                if (!cleartext.allows(uri)) throw ApiException.origin(NativeErrorCode.DEVICE_CLEARTEXT_DENIED)
            }
            else -> throw ApiException.origin(NativeErrorCode.DEVICE_ORIGIN_DENIED)
        }
        return URI(scheme, null, uri.host, uri.port, null, null, null)
    }

    fun headerValue(origin: URI): String = origin.toString().trimEnd('/')

    fun apiUrl(origin: URI, path: String): URL {
        require(path.startsWith('/')) { "API path must be absolute" }
        require(!path.contains("://") && !path.contains("..") && !path.contains('\\')) { "invalid API path" }
        val relative = runCatching { URI(path) }.getOrElse { throw IllegalArgumentException("invalid API path") }
        require(!relative.isAbsolute && relative.rawAuthority == null && relative.rawFragment == null &&
            relative.path.startsWith('/') && !relative.path.contains("..")) { "invalid API path" }
        // Preserve an already encoded query separately from the route (pagination uses ?cursor=…).
        return origin.resolve(relative).toURL()
    }

    fun uploadPath(id: String, suffix: String = ""): String {
        require(UPLOAD_ID.matches(id)) { "invalid upload id" }
        require(suffix.isEmpty() || suffix.startsWith('/')) { "invalid upload suffix" }
        require(!suffix.contains("..") && !suffix.contains("://")) { "invalid upload suffix" }
        return "/api/uploads/$id$suffix"
    }

    fun isLoopbackOrPrivate(host: String): Boolean {
        val lower: String = host.lowercase()
        if (lower == "localhost" || lower == "127.0.0.1" || lower == "[::1]" || lower == "::1") return true
        return try {
            val address: InetAddress = InetAddress.getByName(host)
            address.isLoopbackAddress || address.isSiteLocalAddress || address.isLinkLocalAddress || address.isAnyLocalAddress
        } catch (_: Exception) {
            false
        }
    }
}
