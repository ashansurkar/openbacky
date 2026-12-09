package app.openbacky.sync.media

import app.openbacky.sync.upload.ContentPartReader
import java.io.FileInputStream
import java.io.IOException
import java.io.InputStream
import java.nio.ByteBuffer
import java.security.MessageDigest

/** The inclusive single byte range requested by the media element. */
data class VideoRange(val start: Long, val end: Long) {
    val length get() = end - start + 1

    companion object {
        private val bytes = Regex("bytes=([0-9]*)-([0-9]*)", RegexOption.IGNORE_CASE)
        fun parse(header: String?, size: Long): VideoRange? {
            if (size <= 0) return null
            if (header == null) return VideoRange(0, size - 1)
            val (_, left, right) = bytes.matchEntire(header.trim())?.groupValues ?: return null
            if (left.isEmpty()) {
                val suffix = right.toLongOrNull()?.takeIf { it > 0 } ?: return null
                return VideoRange(size - minOf(size, suffix), size - 1)
            }
            val start = left.toLongOrNull()?.takeIf { it < size } ?: return null
            val end = if (right.isEmpty()) size - 1 else right.toLongOrNull() ?: return null
            return if (start <= end) VideoRange(start, minOf(end, size - 1)) else null
        }
    }
}

/** Seek directly to the selected range. When playing a backup, return bytes from the same block we hashed. */
class VideoRangeStream(
    private val input: FileInputStream, private val range: VideoRange, private val size: Long,
    private val digests: List<String>?, private val onVideoChanged: () -> Unit = {}, private val active: () -> Boolean,
) : InputStream() {
    private val file = input.channel
    private var position = range.start
    private var blockIndex = -1
    private var block = ByteArray(0)
    private val single = ByteArray(1)
    // WebView applies a request's Range start itself by skipping that many bytes of an intercepted stream, whatever
    // status the response declares. This stream already starts there, so skips before the first read move nothing.
    private var rangeSkip = range.start

    init {
        if (file.size() != size) changed("Video size changed")
        if (digests != null) verifyBlock()
    }

    private fun changed(message: String): Nothing { onVideoChanged(); throw IOException(message) }
    private fun checkActive() { if (!active()) throw IOException("Video viewer closed") }

    private fun verifyBlock() {
        val index = (position / VIEWER_CHUNK_BYTES).toInt()
        if (index == blockIndex) return
        val start = index.toLong() * VIEWER_CHUNK_BYTES
        val length = minOf(size - start, VIEWER_CHUNK_BYTES.toLong()).toInt()
        if (block.size != length) block = ByteArray(length)
        val buffer = ByteBuffer.wrap(block)
        while (buffer.hasRemaining()) {
            if (file.read(buffer, start + buffer.position()) <= 0) changed("Video changed")
        }
        val digest = ContentPartReader.hex(MessageDigest.getInstance("SHA-256").digest(block))
        if (digests?.getOrNull(index) != digest) changed("This video differs from its backup")
        blockIndex = index
    }

    override fun read(): Int = if (read(single, 0, 1) < 0) -1 else single[0].toInt() and 255

    override fun skip(n: Long): Long {
        if (n <= 0) return 0
        checkActive()
        // WebView narrows each result to an int and asks again for the rest.
        val step = minOf(n, Int.MAX_VALUE.toLong())
        if (rangeSkip > 0) return minOf(step, rangeSkip).also { rangeSkip -= it }
        return minOf(step, maxOf(0L, range.end - position + 1)).also { position += it }
    }

    override fun read(bytes: ByteArray, offset: Int, length: Int): Int {
        rangeSkip = 0
        if (length == 0) return 0
        if (position > range.end) return -1
        checkActive()
        val requested = minOf(length.toLong(), range.end - position + 1).toInt()
        val count = if (digests == null) {
            file.read(ByteBuffer.wrap(bytes, offset, requested), position).also { if (it <= 0) changed("Video changed") }
        } else {
            verifyBlock()
            val inBlock = (position % VIEWER_CHUNK_BYTES).toInt()
            minOf(requested, block.size - inBlock).also { block.copyInto(bytes, offset, inBlock, inBlock + it) }
        }
        checkActive()
        position += count
        return count
    }

    override fun close() = input.close()
}
