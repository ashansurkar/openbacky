package app.openbacky.sync.upload

import android.content.ContentResolver
import android.net.Uri
import android.provider.OpenableColumns
import app.openbacky.sync.network.ApiException
import app.openbacky.sync.state.NativeErrorCode
import java.io.InputStream
import java.io.OutputStream
import java.security.DigestInputStream
import java.security.MessageDigest
import kotlin.math.min

data class HashedPart(
    val offset: Long,
    val size: Int,
    val digest: String,
    val bytes: ByteArray? = null,
)

data class SourceSnapshot(
    val size: Long,
)

/** Streams bounded parts from a content:// URI. Never loads a whole large file into memory. */
object ContentPartReader {
    const val STREAM_BUFFER_BYTES: Int = 64 * 1024

    fun snapshot(resolver: ContentResolver, uri: Uri): SourceSnapshot {
        val queried: Long? = resolver.query(uri, arrayOf(OpenableColumns.SIZE), null, null, null)?.use { cursor ->
            if (!cursor.moveToFirst()) return@use null
            val index: Int = cursor.getColumnIndex(OpenableColumns.SIZE)
            if (index < 0 || cursor.isNull(index)) null else cursor.getLong(index)
        }
        val descriptorSize: Long? = resolver.openAssetFileDescriptor(uri, "r")?.use { fd ->
            fd.length.takeIf { it >= 0 }
        }
        val size: Long = descriptorSize ?: queried ?: throw ApiException(
            status = 0,
            code = NativeErrorCode.MEDIA_UNAVAILABLE,
            retryable = false,
            message = NativeErrorCode.MEDIA_UNAVAILABLE.name,
        )
        return SourceSnapshot(size = size)
    }

    fun hashPart(resolver: ContentResolver, uri: Uri, offset: Long, length: Int): HashedPart {
        require(offset >= 0 && length > 0) { "invalid part range" }
        val digest: MessageDigest = MessageDigest.getInstance("SHA-256")
        open(resolver, uri).use { input ->
            skipFully(input, offset)
            copyLimited(DigestInputStream(input, digest), length, NullOutputStream)
        }
        return HashedPart(offset = offset, size = length, digest = hex(digest.digest()))
    }

    /** Bound buffering across two upload lanes to at most 16 MiB. */
    fun preparePart(resolver: ContentResolver, uri: Uri, offset: Long, length: Int): HashedPart {
        if (length > 8 * 1024 * 1024) return hashPart(resolver, uri, offset, length)
        require(offset >= 0 && length > 0)
        val bytes = ByteArray(length)
        open(resolver, uri).use { input ->
            skipFully(input, offset)
            var read = 0
            while (read < length) {
                val n = input.read(bytes, read, length - read)
                if (n < 0) throw ApiException(0, NativeErrorCode.UPLOAD_SOURCE_CHANGED, false, NativeErrorCode.UPLOAD_SOURCE_CHANGED.name)
                read += n
            }
        }
        return HashedPart(offset, length, hex(MessageDigest.getInstance("SHA-256").digest(bytes)), bytes)
    }

    fun copyPart(resolver: ContentResolver, uri: Uri, offset: Long, length: Int, output: OutputStream) {
        require(offset >= 0 && length > 0) { "invalid part range" }
        open(resolver, uri).use { input ->
            skipFully(input, offset)
            copyLimited(input, length, output)
        }
    }

    fun hex(bytes: ByteArray): String = bytes.joinToString("") { b -> "%02x".format(b) }

    private fun open(resolver: ContentResolver, uri: Uri): InputStream =
        resolver.openInputStream(uri) ?: throw ApiException(
            status = 0,
            code = NativeErrorCode.MEDIA_UNAVAILABLE,
            retryable = false,
            message = NativeErrorCode.MEDIA_UNAVAILABLE.name,
        )

    private fun skipFully(input: InputStream, amount: Long) {
        var remaining: Long = amount
        while (remaining > 0) {
            val skipped: Long = input.skip(remaining)
            if (skipped > 0) {
                remaining -= skipped
                continue
            }
            if (input.read() < 0) {
                throw ApiException(
                    status = 0,
                    code = NativeErrorCode.UPLOAD_SOURCE_CHANGED,
                    retryable = false,
                    message = NativeErrorCode.UPLOAD_SOURCE_CHANGED.name,
                )
            }
            remaining -= 1
        }
    }

    private fun copyLimited(input: InputStream, length: Int, output: OutputStream) {
        val buf = ByteArray(STREAM_BUFFER_BYTES)
        var remaining: Int = length
        while (remaining > 0) {
            val n: Int = input.read(buf, 0, min(buf.size, remaining))
            if (n < 0) {
                throw ApiException(
                    status = 0,
                    code = NativeErrorCode.UPLOAD_SOURCE_CHANGED,
                    retryable = false,
                    message = NativeErrorCode.UPLOAD_SOURCE_CHANGED.name,
                )
            }
            output.write(buf, 0, n)
            remaining -= n
        }
    }
}

private object NullOutputStream : OutputStream() {
    override fun write(b: Int) {}
    override fun write(b: ByteArray, off: Int, len: Int) {}
}
