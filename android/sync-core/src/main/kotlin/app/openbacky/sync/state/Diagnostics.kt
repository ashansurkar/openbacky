package app.openbacky.sync.state

import app.openbacky.sync.network.RequestCorrelation

class SyncStoppedException(
    val code: NativeErrorCode = NativeErrorCode.SYNC_STOPPED,
) : IllegalStateException(code.name)

data class DiagnosticExport(
    val contractVersion: Int,
    val generatedAt: Long,
    val enrolled: Boolean,
    val enabled: Boolean,
    val paused: Boolean,
    val stopped: Boolean,
    val lastRunAt: Long?,
    val lastErrorCode: NativeErrorCode?,
    val counts: SyncCounts,
    val discovered: Int,
    val confirmedBytes: Long,
    val retriesByCategory: Map<String, Int>,
    val blockedByState: Map<String, Int>,
    val lastReconciliationAt: Long?,
    val pushMode: String?,
    val pushRegistered: Boolean?,
    val requestIds: List<String>,
) {
    fun asMap(): Map<String, Any?> = mapOf(
        "contractVersion" to contractVersion,
        "generatedAt" to generatedAt,
        "enrolled" to enrolled,
        "enabled" to enabled,
        "paused" to paused,
        "stopped" to stopped,
        "lastRunAt" to lastRunAt,
        "lastErrorCode" to lastErrorCode?.name,
        "counts" to mapOf(
            "queued" to counts.queued,
            "active" to counts.active,
            "complete" to counts.complete,
            "waiting" to counts.waiting,
            "blocked" to counts.blocked,
            "failed" to counts.failed,
        ),
        "discovered" to discovered,
        "confirmedBytes" to confirmedBytes,
        "retriesByCategory" to retriesByCategory,
        "blockedByState" to blockedByState,
        "lastReconciliationAt" to lastReconciliationAt,
        "pushMode" to pushMode,
        "pushRegistered" to pushRegistered,
        "requestIds" to requestIds,
    )

    companion object {
        fun empty(now: Long, code: NativeErrorCode? = NativeErrorCode.SYNC_STOPPED): DiagnosticExport = DiagnosticExport(
            contractVersion = 1,
            generatedAt = now,
            enrolled = false,
            enabled = false,
            paused = true,
            stopped = true,
            lastRunAt = null,
            lastErrorCode = code,
            counts = SyncCounts(0, 0, 0, 0, 0, 0),
            discovered = 0,
            confirmedBytes = 0,
            retriesByCategory = emptyMap(),
            blockedByState = emptyMap(),
            lastReconciliationAt = null,
            pushMode = null,
            pushRegistered = null,
            requestIds = RequestCorrelation.recent(),
        )
    }
}

object DiagnosticSanitizer {
    val ALLOWED_KEYS: Set<String> = setOf(
        "state", "errorCode", "attempts", "confirmedOffset", "androidStopReason",
        "queued", "active", "complete", "waiting", "blocked", "failed",
        "discovered", "confirmedBytes", "access", "reason",
    )
    val FORBIDDEN_KEYS: Set<String> = setOf(
        "secret", "token", "signedUrl", "objectKey", "filename", "contentUri",
    )

    private val SECRET_PATTERN: Regex = Regex(
        "(?i)(bearer\\s+\\S+|authorization:\\s*\\S+|https?://\\S+|content://\\S+|x-amz-signature=\\S+)",
    )

    fun sanitize(raw: Map<String, Any?>): Map<String, Any?> {
        val out: LinkedHashMap<String, Any?> = LinkedHashMap()
        for ((key, value) in raw) {
            if (key in FORBIDDEN_KEYS || key !in ALLOWED_KEYS) continue
            out[key] = redactValue(value)
        }
        return out
    }

    fun encode(raw: Map<String, Any?>): String {
        val clean: Map<String, Any?> = sanitize(raw)
        return clean.entries.joinToString(",", "{", "}") { (key, value) ->
            val rendered: String = when (value) {
                null -> "null"
                is Number, is Boolean -> value.toString()
                else -> "\"${escape(value.toString())}\""
            }
            "\"$key\":$rendered"
        }
    }

    fun redactText(text: String): String = SECRET_PATTERN.replace(text, "[redacted]")

    fun containsForbidden(text: String): Boolean {
        val lower: String = text.lowercase()
        return FORBIDDEN_KEYS.any { lower.contains(it.lowercase()) } || SECRET_PATTERN.containsMatchIn(text)
    }

    private fun redactValue(value: Any?): Any? {
        val text: String = value?.toString() ?: return value
        return if (SECRET_PATTERN.containsMatchIn(text)) "[redacted]" else value
    }

    private fun escape(value: String): String =
        value.replace("\\", "\\\\").replace("\"", "\\\"")
}
