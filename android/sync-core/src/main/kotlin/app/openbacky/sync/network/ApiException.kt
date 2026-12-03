package app.openbacky.sync.network

import app.openbacky.sync.state.NativeErrorCode
import org.json.JSONObject

class ApiException(
    val status: Int,
    val code: NativeErrorCode?,
    val retryable: Boolean,
    message: String,
    val requestId: String? = null,
    /** Both runtimes reject duplicate names with 409 and this wording; hosted sends no code. */
    val nameInUse: Boolean = false,
) : Exception(message) {
    companion object {
        fun origin(code: NativeErrorCode): ApiException =
            ApiException(status = 0, code = code, retryable = false, message = code.name)

        fun network(cause: Throwable? = null): ApiException =
            ApiException(status = 0, code = NativeErrorCode.UPLOAD_INCOMPLETE, retryable = true, message = "NETWORK")
                .also { if (cause != null) it.initCause(cause) }

        fun cancelled(): ApiException =
            ApiException(status = 0, code = null, retryable = false, message = "CANCELLED")

        fun from(status: Int, body: String): ApiException {
            val parsed: JSONObject? = body.trim().takeIf { it.startsWith('{') }?.let { raw ->
                runCatching { JSONObject(raw) }.getOrNull()
            }
            val wire: String? = parsed?.optString("code")?.takeIf { it.isNotBlank() && it != "null" }
                ?: jsonStringField(body, "code").takeIf { it.isNotBlank() }
            val error: String = parsed?.optString("error")?.takeIf { it.isNotBlank() && it != "null" }
                ?: jsonStringField(body, "error")
            val requestId: String? = parsed?.optString("requestId")?.takeIf { it.isNotBlank() && it != "null" }
                ?: jsonStringField(body, "requestId").takeIf { it.isNotBlank() }
            if (!requestId.isNullOrBlank()) RequestCorrelation.remember(requestId)
            val code: NativeErrorCode? = mapCode(status, wire, error)
            return ApiException(
                status = status,
                code = code,
                retryable = isRetryable(status, code, error),
                message = code?.name ?: "HTTP_$status",
                requestId = requestId,
                nameInUse = status == 409 && error.lowercase().contains("name is already in use"),
            )
        }

        fun mapCode(status: Int, wire: String?, error: String): NativeErrorCode? {
            if (!wire.isNullOrBlank()) {
                return NativeErrorCode.entries.firstOrNull { it.name == wire }
            }
            val text: String = error.lowercase()
            return when {
                status == 404 && text.contains("expired") -> NativeErrorCode.UPLOAD_SESSION_EXPIRED
                status == 422 || text.contains("checksum") -> NativeErrorCode.UPLOAD_CHECKSUM_MISMATCH
                status == 413 && text.contains("quota") -> NativeErrorCode.UPLOAD_QUOTA_EXCEEDED
                status == 413 -> NativeErrorCode.UPLOAD_LIMIT_EXCEEDED
                status == 409 && text.contains("offset") -> NativeErrorCode.UPLOAD_OFFSET_CHANGED
                status == 409 && text.contains("incomplete") -> NativeErrorCode.UPLOAD_INCOMPLETE
                status == 409 && (text.contains("not confirmed") || text.contains("provider")) ->
                    NativeErrorCode.UPLOAD_PROVIDER_UNCONFIRMED
                status == 401 -> NativeErrorCode.DEVICE_AUTH_INVALID
                status == 403 && text.contains("https") -> NativeErrorCode.DEVICE_CLEARTEXT_DENIED
                status == 403 && text.contains("origin") -> NativeErrorCode.DEVICE_ORIGIN_DENIED
                status == 403 && text.contains("disabled") -> NativeErrorCode.DEVICE_ACCOUNT_DISABLED
                status == 403 && (text.contains("grant") || text.contains("access changed")) -> NativeErrorCode.GRANT_REVOKED
                status == 403 && (text.contains("destination") || text.contains("storage location")) ->
                    NativeErrorCode.DESTINATION_UNAVAILABLE
                status == 403 -> NativeErrorCode.DEVICE_SCOPE_DENIED
                else -> null
            }
        }

        fun isRetryable(status: Int, code: NativeErrorCode?, error: String): Boolean {
            if (status == 502 || status == 503 || status == 504 || status == 429) return true
            if (status == 409 && error.lowercase().contains("busy")) return true
            return when (code) {
                NativeErrorCode.UPLOAD_OFFSET_CHANGED,
                NativeErrorCode.UPLOAD_INCOMPLETE,
                NativeErrorCode.UPLOAD_PROVIDER_UNCONFIRMED,
                -> true
                null -> status == 0 || status >= 500
                else -> false
            }
        }
    }
}

internal fun jsonStringField(body: String, key: String): String {
    val match = Regex("\"${Regex.escape(key)}\"\\s*:\\s*\"((?:\\\\.|[^\"\\\\])*)\"").find(body)
        ?: return ""
    return match.groupValues[1]
        .replace("\\\"", "\"")
        .replace("\\\\", "\\")
}

fun NativeErrorCode.toJobState(): app.openbacky.sync.state.UploadJobState {
    return when (this) {
        NativeErrorCode.DEVICE_AUTH_REQUIRED,
        NativeErrorCode.DEVICE_AUTH_INVALID,
        NativeErrorCode.DEVICE_AUTH_REVOKED,
        NativeErrorCode.DEVICE_AUTH_EXPIRED,
        NativeErrorCode.DEVICE_SCOPE_DENIED,
        NativeErrorCode.DEVICE_ACCOUNT_DISABLED,
        NativeErrorCode.SYNC_BLOCKED_AUTH,
        -> app.openbacky.sync.state.UploadJobState.BLOCKED_AUTH
        NativeErrorCode.PERMISSION_REQUIRED,
        NativeErrorCode.SYNC_BLOCKED_PERMISSION,
        -> app.openbacky.sync.state.UploadJobState.BLOCKED_PERMISSION
        NativeErrorCode.DESTINATION_UNAVAILABLE,
        NativeErrorCode.GRANT_REVOKED,
        NativeErrorCode.SYNC_NEEDS_DESTINATION,
        -> app.openbacky.sync.state.UploadJobState.NEEDS_DESTINATION
        NativeErrorCode.SYNC_PAUSED -> app.openbacky.sync.state.UploadJobState.WAITING_CONSTRAINTS
        NativeErrorCode.UPLOAD_QUOTA_EXCEEDED,
        NativeErrorCode.UPLOAD_LIMIT_EXCEEDED,
        NativeErrorCode.UPLOAD_SOURCE_CHANGED,
        NativeErrorCode.UPLOAD_CHECKSUM_MISMATCH,
        NativeErrorCode.UPLOAD_SESSION_EXPIRED,
        NativeErrorCode.MEDIA_UNAVAILABLE,
        NativeErrorCode.DEVICE_ORIGIN_DENIED,
        NativeErrorCode.DEVICE_CLEARTEXT_DENIED,
        NativeErrorCode.DEVICE_ENROLLMENT_INVALID,
        NativeErrorCode.DEVICE_ENROLLMENT_USED,
        NativeErrorCode.DEVICE_ENROLLMENT_EXPIRED,
        NativeErrorCode.DEVICE_ENROLLMENT_MISMATCH,
        NativeErrorCode.DEVICE_SESSION_LIMIT,
        NativeErrorCode.SYNC_STOPPED,
        -> app.openbacky.sync.state.UploadJobState.FAILED_PERMANENT
        else -> app.openbacky.sync.state.UploadJobState.FAILED_RETRYABLE
    }
}
