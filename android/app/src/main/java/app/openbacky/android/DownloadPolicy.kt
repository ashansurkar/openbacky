package app.openbacky.android

import java.net.URI
import java.net.URLDecoder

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

    /**
     * A safe name for shared storage: unsafe characters become `_`, and a long name is shortened to 180 UTF-8 bytes
     * (filesystems allow 255) while keeping its extension.
     */
    fun filename(value: String): String {
        val clean = value.replace(UNSAFE, "_")
        if (clean.isBlank() || clean == "." || clean == "..") return "download"
        if (clean.toByteArray(Charsets.UTF_8).size <= MAX_NAME_BYTES) return clean
        val dot = clean.lastIndexOf('.')
        val extension = if (dot > 0 && clean.length - dot <= 16) clean.substring(dot) else ""
        val budget = MAX_NAME_BYTES - extension.toByteArray(Charsets.UTF_8).size
        val base = StringBuilder()
        var used = 0
        var index = 0
        val stem = clean.substring(0, clean.length - extension.length)
        while (index < stem.length) {
            val next = stem.offsetByCodePoints(index, 1)
            val size = stem.substring(index, next).toByteArray(Charsets.UTF_8).size
            if (used + size > budget) break
            base.append(stem, index, next)
            used += size
            index = next
        }
        return base.toString() + extension
    }

    /**
     * The name the server sent: RFC 5987 `filename*` first, then `filename`. Parameters are read in order and a
     * quoted value is taken whole, so text inside a quoted name can never pose as another parameter. Android's own
     * parser on Android 14 and older reads only a header that ends with `filename="…"`.
     */
    fun dispositionName(disposition: String?): String? {
        val parameters = disposition?.substringAfter(';', "") ?: return null
        var plain: String? = null
        var extended: String? = null
        var index = 0
        while (index < parameters.length) {
            // matchAt anchors at index on both the JVM and Android's ICU engine; \G after find(index) does not.
            val match = PARAMETER.matchAt(parameters, index) ?: break
            index = match.range.last + 1
            val raw = match.groupValues[2].trim()
            val value = if (raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"')) raw.substring(1, raw.length - 1).replace(ESCAPED, "\$1") else raw
            when (match.groupValues[1].lowercase()) {
                "filename*" -> if (extended == null) extended = decodeExtended(value)
                "filename" -> if (plain == null) plain = value
            }
        }
        return extended?.takeIf { it.isNotBlank() } ?: plain?.takeIf { it.isNotBlank() }
    }

    /**
     * The server's type, unless it only said "binary": then Android's type for a photo, video, audio, PDF or plain
     * text extension, so the saved file opens. Anything active (web pages, SVG, apps) stays binary, as the server meant.
     */
    fun mimeType(filename: String, mime: String?, typeForExtension: (String) -> String?): String {
        val given = mime?.substringBefore(';')?.trim()?.lowercase().orEmpty()
        if (given.isNotEmpty() && given != "application/octet-stream" && given != "binary/octet-stream") return given
        val extension = filename.substringAfterLast('.', "").lowercase()
        return extension.takeIf { it.isNotEmpty() }?.let(typeForExtension)?.lowercase()?.takeIf(::passive) ?: "application/octet-stream"
    }

    private fun passive(type: String) = (type.startsWith("image/") && "svg" !in type) || type.startsWith("video/") ||
        type.startsWith("audio/") || type == "application/pdf" || type == "text/plain"

    private fun decodeExtended(value: String): String? {
        val parts = value.split('\'', limit = 3)
        if (parts.size != 3) return null
        return runCatching { URLDecoder.decode(parts[2].replace("+", "%2B"), parts[0].ifBlank { "UTF-8" }) }.getOrNull()
    }

    private const val MAX_NAME_BYTES = 180
    // Path separators, control and bidi-override characters (which can disguise an extension), and the characters
    // shared storage's FAT naming rejects.
    private val UNSAFE = Regex("[\\\\/:*?\"<>|\\p{Cntrl}\u200E\u200F\u202A-\u202E\u2066-\u2069]")
    // One `; name=value` parameter, matched exactly where the previous one ended; a quoted value is taken whole.
    private val PARAMETER = Regex("""\s*;?\s*([^\s=;"]+)\s*=\s*("(?:[^"\\]|\\.)*"|[^;]*)""")
    private val ESCAPED = Regex("""\\(.)""")
}
