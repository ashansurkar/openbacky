package app.openbacky.sync.upload

/**
 * Backup and picked uploads keep the source display name, sanitized to the server's
 * 1–240 byte rule. Missing names fall back to the persisted job UUID and a safe extension.
 */
object UploadNames {
    const val MAX_NAME_ATTEMPTS: Int = 20
    private const val MAX_SOURCE_NAME_BYTES: Int = 200
    private val UNSAFE: Regex = Regex("[\\x00-\\x1f\\x7f/\\\\]")

    fun backupName(jobId: String, mime: String?): String {
        val ext: String = when {
            mime?.startsWith("image/jpeg") == true || mime == "image/jpg" -> ".jpg"
            mime?.startsWith("image/png") == true -> ".png"
            mime?.startsWith("image/webp") == true -> ".webp"
            mime?.startsWith("image/heic") == true || mime?.startsWith("image/heif") == true -> ".heic"
            mime?.startsWith("image/") == true -> ".img"
            mime?.startsWith("video/") == true -> ".mp4"
            else -> ".bin"
        }
        return jobId + ext
    }

    fun acceptableMime(mime: String?): Boolean {
        if (!wellFormedMime(mime)) return false
        val lower: String = mime!!.lowercase()
        return lower.startsWith("image/") || lower.startsWith("video/")
    }

    fun acceptablePickedMime(mime: String?): Boolean = mime == null || wellFormedMime(mime)

    fun sourceName(displayName: String?, jobId: String, mime: String?): String {
        val cleaned: String = displayName.orEmpty().replace(UNSAFE, "_").trim()
        if (cleaned.isEmpty() || cleaned == "." || cleaned == "..") return backupName(jobId, mime)
        return truncateUtf8(cleaned, MAX_SOURCE_NAME_BYTES)
    }

    /** attempt 1 is the name itself; later attempts become "stem (n).ext". */
    fun numbered(name: String, attempt: Int): String {
        if (attempt <= 1) return name
        val dot: Int = name.lastIndexOf('.')
        return if (dot > 0) "${name.substring(0, dot)} ($attempt)${name.substring(dot)}" else "$name ($attempt)"
    }

    /** Source names are at most 200 bytes, leaving room for the 39-byte UUID suffix. */
    fun uniqueBackupName(name: String, jobId: String): String {
        val dot: Int = name.lastIndexOf('.')
        return if (dot > 0) "${name.substring(0, dot)} ($jobId)${name.substring(dot)}" else "$name ($jobId)"
    }

    private fun wellFormedMime(mime: String?): Boolean {
        if (mime.isNullOrBlank() || mime.length > 80) return false
        if (mime.any { it.code < 32 || it == '\\' || it == ';' || it == '"' }) return false
        return mime.indexOf('/') > 0 && mime.indexOf('/') == mime.lastIndexOf('/')
    }

    private fun truncateUtf8(value: String, maxBytes: Int): String {
        if (value.toByteArray(Charsets.UTF_8).size <= maxBytes) return value
        val dot: Int = value.lastIndexOf('.')
        val ext: String = if (dot > 0 && value.length - dot <= 16) value.substring(dot) else ""
        val budget: Int = maxBytes - ext.toByteArray(Charsets.UTF_8).size
        val stem = StringBuilder()
        var used = 0
        var index = 0
        val base: String = value.substring(0, value.length - ext.length)
        while (index < base.length) {
            val codePoint: Int = base.codePointAt(index)
            val chars = String(Character.toChars(codePoint))
            val bytes: Int = chars.toByteArray(Charsets.UTF_8).size
            if (used + bytes > budget) break
            stem.append(chars)
            used += bytes
            index += Character.charCount(codePoint)
        }
        return stem.toString().trimEnd() + ext
    }
}
