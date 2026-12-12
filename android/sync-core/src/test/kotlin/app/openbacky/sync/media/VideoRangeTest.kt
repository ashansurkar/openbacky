package app.openbacky.sync.media

import app.openbacky.sync.upload.ContentPartReader
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.IOException
import java.io.InputStream
import java.io.RandomAccessFile
import java.security.MessageDigest

class VideoRangeTest {
    @get:Rule val folder = TemporaryFolder()

    @Test fun singleByteRangesAndLargeOffsets() {
        assertEquals(VideoRange(0, 9), VideoRange.parse(null, 10))
        assertEquals(VideoRange(4, 9), VideoRange.parse("bytes=4-", 10))
        assertEquals(VideoRange(4, 4), VideoRange.parse("bytes=4-4", 10))
        assertEquals(VideoRange(4, 9), VideoRange.parse("bytes=4-300", 10))
        assertEquals(VideoRange(7, 9), VideoRange.parse("bytes=-3", 10))
        assertEquals(VideoRange(0, 9), VideoRange.parse("bytes=-20", 10))
        for (header in listOf("", "bytes=10-", "bytes=2-1", "bytes=-0", "bytes=-", "x=0-1", "bytes=1-2,7-9", "bytes=999999999999999999999-"))
            assertNull(header, VideoRange.parse(header, 10))
        val offset = 5_000_000_000L
        val file = folder.newFile()
        RandomAccessFile(file, "rw").use { it.seek(offset); it.write(73) }
        val range = requireNotNull(VideoRange.parse("bytes=$offset-", file.length()))
        VideoRangeStream(file.inputStream(), range, file.length(), null) { true }.use {
            assertEquals(73, it.read()); assertEquals(-1, it.read())
        }
    }

    @Test fun verifiesOnlyTouchedBlocksAndReturnsTheBytesThatPassed() {
        val head = ByteArray(VIEWER_CHUNK_BYTES) { 3 }
        val tail = byteArrayOf(7, 8, 9)
        val file = folder.newFile()
        file.outputStream().use { it.write(head); it.write(tail) }
        fun hash(bytes: ByteArray) = ContentPartReader.hex(MessageDigest.getInstance("SHA-256").digest(bytes))
        val proof = listOf(hash(head), hash(tail))
        val offset = head.size.toLong()
        fun open(start: Long, end: Long, hashes: List<String>, active: () -> Boolean = { true }) =
            file.inputStream().let { input ->
                try { VideoRangeStream(input, VideoRange(start, end), file.length(), hashes, active = active) }
                catch (failure: Throwable) { input.close(); throw failure }
            }
        open(offset - 1, offset + 1, proof).use { assertArrayEquals(byteArrayOf(3, 7, 8), it.readBytes()) }
        var active = true
        open(offset, offset + 2, listOf("unread", proof.last())) { active }.use { stream ->
            RandomAccessFile(file, "rw").use { it.seek(offset); it.write(55) }
            assertEquals(7, stream.read())
            active = false
            assertThrows(IOException::class.java) { stream.read() }
        }
        assertThrows(IOException::class.java) { open(offset + 1, offset + 2, proof) }
        var revoked = false
        open(0, 9, proof) { !revoked }.use { other ->
            file.inputStream().use { input ->
                VideoRangeStream(input, VideoRange(offset - 1, offset + 1), file.length(), proof, { revoked = true }) { !revoked }.use {
                    assertEquals(3, it.read()); assertThrows(IOException::class.java) { it.read() }
                }
            }
            assertTrue(revoked)
            assertThrows(IOException::class.java) { other.read() }
        }
    }

    /** WebView's intercepted-stream loader skips the request's Range start itself, whatever status the response
     *  declares, and narrows each skip result to an int (InputStreamReader::SkipToRequestedRange). */
    private fun webViewSeek(stream: InputStream, start: Long) {
        var left = start
        while (left > 0) {
            val skipped = stream.skip(left)
            assertTrue("skip returned $skipped", skipped in 1..Int.MAX_VALUE.toLong())
            left -= skipped
        }
    }

    @Test fun webViewRangeSkipLandsOnTheRequestedByte() {
        val bytes = ByteArray(VIEWER_CHUNK_BYTES + 10) { (it % 251).toByte() }
        val file = folder.newFile().apply { writeBytes(bytes) }
        fun hash(from: Int, to: Int) = ContentPartReader.hex(MessageDigest.getInstance("SHA-256").digest(bytes.copyOfRange(from, to)))
        val proof = listOf(hash(0, VIEWER_CHUNK_BYTES), hash(VIEWER_CHUNK_BYTES, bytes.size))
        fun byte(at: Long) = bytes[at.toInt()].toInt() and 255
        for (digests in listOf(null, proof)) for (start in listOf(0L, 1L, 4096L, VIEWER_CHUNK_BYTES - 1L, VIEWER_CHUNK_BYTES + 9L)) {
            VideoRangeStream(file.inputStream(), VideoRange(start, bytes.size - 1L), bytes.size.toLong(), digests) { true }.use {
                webViewSeek(it, start)
                assertEquals("start $start", byte(start), it.read())
                // Once bytes flow, a skip is real and stops at the range end.
                if (start + 3 < bytes.size) { assertEquals(2L, it.skip(2)); assertEquals(byte(start + 3), it.read()) }
                it.skip(Long.MAX_VALUE)
                assertEquals(0L, it.skip(1)); assertEquals(-1, it.read())
            }
        }
        val offset = 5_000_000_000L
        val sparse = folder.newFile()
        RandomAccessFile(sparse, "rw").use { it.seek(offset); it.write(73) }
        VideoRangeStream(sparse.inputStream(), VideoRange(offset, offset), sparse.length(), null) { true }.use {
            webViewSeek(it, offset)
            assertEquals(73, it.read()); assertEquals(-1, it.read())
        }
        var active = true
        VideoRangeStream(file.inputStream(), VideoRange(10, 20), bytes.size.toLong(), null) { active }.use {
            active = false
            assertThrows(IOException::class.java) { it.skip(10) }
        }
    }
}
