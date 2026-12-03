package app.openbacky.android

import java.net.URI

internal object DownloadPolicy {
    fun allowed(url: String, origin: String): Boolean = try {
        val target = URI(url)
        val trusted = URI(origin)
        target.scheme in listOf("https", "http") && target.scheme == trusted.scheme &&
            target.host != null && target.host.equals(trusted.host, ignoreCase = true) &&
            target.port == trusted.port && target.userInfo == null &&
            target.normalize().path == target.path && target.path.split('/').none { it == "." || it == ".." } &&
            target.path.startsWith("/api/") && target.path.endsWith("/download")
    } catch (_: Exception) { false }

    fun filename(value: String): String = value.replace(Regex("[\\\\/\\p{Cntrl}]"), "_")
        .take(180).takeUnless { it.isBlank() || it == "." || it == ".." } ?: "download"
}
