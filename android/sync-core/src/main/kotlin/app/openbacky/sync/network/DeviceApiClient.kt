package app.openbacky.sync.network

import app.openbacky.sync.state.NativeErrorCode
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.job
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.Response
import okio.BufferedSink
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.SocketTimeoutException
import java.net.URI
import java.net.URL
import java.net.UnknownHostException
import java.util.concurrent.TimeUnit

data class ApiResponse(
    val status: Int,
    val body: String,
) {
    val ok: Boolean get() = status in 200..299
}

/**
 * Device-authenticated control-plane client. Paths are origin-relative.
 * Signed storage URLs are used ephemerally and never stored.
 */
class DeviceApiClient(
    origin: String,
    private val secret: String,
    cleartextAllowed: Boolean,
    private val retry: RetryPolicy = RetryPolicy.DEFAULT,
    private val timeouts: HttpTimeouts = HttpTimeouts.DEFAULT,
    private val maxResponseBytes: Int = MAX_RESPONSE_BYTES,
    private val sleeper: suspend (Long) -> Unit = { kotlinx.coroutines.delay(it) },
    private val random: () -> Double = { kotlin.random.Random.nextDouble() },
    /** The user-chosen plain-HTTP server, if any; see [CleartextPolicy]. */
    cleartextOrigin: String? = null,
) {
    private val origin: URI = DeviceOrigin.parse(origin, CleartextPolicy(cleartextAllowed, cleartextOrigin))
    private val originHeader: String = DeviceOrigin.headerValue(this.origin)
    private val http: OkHttpClient = sharedTransport.newBuilder()
        .followRedirects(false)
        .followSslRedirects(false)
        .retryOnConnectionFailure(false)
        .connectTimeout(timeouts.connectMs.toLong(), TimeUnit.MILLISECONDS)
        .readTimeout(timeouts.readMs.toLong(), TimeUnit.MILLISECONDS)
        .writeTimeout(timeouts.transferReadMs.toLong(), TimeUnit.MILLISECONDS)
        .callTimeout(0, TimeUnit.MILLISECONDS)
        .build()

    suspend fun json(
        method: String,
        path: String,
        body: String? = null,
        extraHeaders: Map<String, String> = emptyMap(),
        retryAmbiguous: Boolean = true,
    ): ApiResponse {
        val encoded: ByteArray? = body?.toByteArray(Charsets.UTF_8)
        return executeAuthenticated(
            method = method,
            path = path,
            extraHeaders = extraHeaders + if (encoded != null) mapOf("Content-Type" to "application/json") else emptyMap(),
            write = { out -> if (encoded != null) out.write(encoded) },
            contentLength = encoded?.size?.toLong() ?: -1L,
            transfer = false,
            retryAmbiguous = retryAmbiguous,
        )
    }

    suspend fun sendPart(
        path: String,
        offset: Long,
        digest: String,
        length: Int,
        extraHeaders: Map<String, String> = emptyMap(),
        write: (OutputStream) -> Unit,
    ): ApiResponse = executeAuthenticated(
        method = "PATCH",
        path = path,
        extraHeaders = extraHeaders + mapOf(
            "Content-Type" to "application/octet-stream",
            "Upload-Offset" to offset.toString(),
            "Upload-Checksum" to digest,
        ),
        write = write,
        contentLength = length.toLong(),
        transfer = true,
        retryAmbiguous = false,
    )

    /** PUT bytes to a provider URL. Never attaches the device secret. */
    suspend fun putStorage(url: String, length: Int, write: (OutputStream) -> Unit): ApiResponse {
        val target: URL = try {
            URL(url)
        } catch (error: Exception) {
            throw ApiException.network(error)
        }
        if (target.protocol != "https" && target.protocol != "http") throw ApiException.network()
        return withRetries(transfer = true, retryAmbiguous = false) {
            exchange(target, "PUT", emptyMap(), length.toLong(), transfer = true, write)
        }
    }

    private suspend fun executeAuthenticated(
        method: String,
        path: String,
        extraHeaders: Map<String, String>,
        write: (OutputStream) -> Unit,
        contentLength: Long,
        transfer: Boolean,
        retryAmbiguous: Boolean,
    ): ApiResponse {
        val url: URL = DeviceOrigin.apiUrl(origin, path)
        val headers: Map<String, String> = deviceHeaders() + extraHeaders
        return withRetries(transfer, retryAmbiguous) {
            exchange(url, method, headers, contentLength, transfer, write)
        }
    }

    private fun deviceHeaders(): Map<String, String> = mapOf(
        "Authorization" to "Bearer $secret",
        "X-Openbacky" to "1",
        "Origin" to originHeader,
        "Accept" to "application/json",
        "X-Request-ID" to RequestCorrelation.next(),
    )

    private suspend fun withRetries(transfer: Boolean, retryAmbiguous: Boolean, send: suspend () -> ApiResponse): ApiResponse {
        var last: ApiException = ApiException.network()
        for (attempt in 1..retry.maxAttempts) {
            currentCoroutineContext().ensureActive()
            try {
                val response: ApiResponse = send()
                if (response.ok) return response
                val error: ApiException = ApiException.from(response.status, response.body)
                if (!error.retryable || attempt >= retry.maxAttempts) throw error
                last = error
            } catch (error: CancellationException) {
                throw error
            } catch (error: ApiException) {
                if (error.message == "CANCELLED") throw error
                if (!error.retryable || attempt >= retry.maxAttempts) throw error
                last = error
                if (!retryAmbiguous && error.status == 0 && transfer) throw error
            } catch (error: Exception) {
                if (!isRetryableNetwork(error) || attempt >= retry.maxAttempts) {
                    throw if (error is ApiException) error else ApiException.network(error)
                }
                last = ApiException.network(error)
                if (!retryAmbiguous && transfer) throw last
            }
            val delayMs: Long = retry.delayMs(attempt, random)
            if (delayMs > 0) sleeper(delayMs)
        }
        throw last
    }

    private suspend fun exchange(
        url: URL,
        method: String,
        headers: Map<String, String>,
        contentLength: Long,
        transfer: Boolean,
        write: (OutputStream) -> Unit,
    ): ApiResponse {
        currentCoroutineContext().ensureActive()
        val client: OkHttpClient = if (transfer) {
            http.newBuilder().readTimeout(timeouts.transferReadMs.toLong(), TimeUnit.MILLISECONDS).build()
        } else http
        val mediaType = headers["Content-Type"]?.toMediaTypeOrNull()
        val requestBody: RequestBody? = if (method == "GET" || method == "HEAD") null else object : RequestBody() {
            override fun contentType() = mediaType
            override fun contentLength(): Long = contentLength
            override fun writeTo(sink: BufferedSink) {
                write(sink.outputStream())
                sink.flush()
            }
        }
        val builder = Request.Builder().url(url).method(method, requestBody)
        for ((key, value) in headers) builder.header(key, value)
        val call = client.newCall(builder.build())
        val handle = currentCoroutineContext().job.invokeOnCompletion { call.cancel() }
        try {
            val response: Response = try {
                call.execute()
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                throw wrapNetwork(error)
            }
            response.use { current ->
                val status: Int = current.code
                current.header("X-Request-ID")?.let(RequestCorrelation::remember)
                val stream: InputStream? = current.body?.byteStream()
                val body: String = stream?.use { it.readAtMost(maxResponseBytes) }?.toString(Charsets.UTF_8) ?: ""
                return ApiResponse(status, body)
            }
        } finally {
            handle.dispose()
        }
    }
}

private fun wrapNetwork(error: Exception): ApiException {
    if (error is ApiException) return error
    if (error is IOException && error.message?.contains("Canceled", ignoreCase = true) == true) {
        return ApiException.cancelled().also { it.initCause(error) }
    }
    return ApiException.network(error)
}

private fun isRetryableNetwork(error: Throwable): Boolean = when (error) {
    is SocketTimeoutException, is UnknownHostException, is java.net.ConnectException, is java.net.NoRouteToHostException -> true
    is java.io.IOException -> true
    else -> error.cause?.let(::isRetryableNetwork) == true
}

internal fun InputStream.readAtMost(maxBytes: Int): ByteArray {
    val out = java.io.ByteArrayOutputStream()
    val buf = ByteArray(8 * 1024)
    var total = 0
    while (true) {
        val n: Int = read(buf)
        if (n < 0) break
        total += n
        if (total > maxBytes) {
            throw ApiException(
                status = 0,
                code = NativeErrorCode.UPLOAD_INCOMPLETE,
                retryable = true,
                message = "RESPONSE_TOO_LARGE",
            )
        }
        out.write(buf, 0, n)
    }
    return out.toByteArray()
}

const val MAX_RESPONSE_BYTES: Int = 512 * 1024

// Share sockets and dispatcher only. Credentials remain on each request-scoped client.
private val sharedTransport = OkHttpClient.Builder().build()
