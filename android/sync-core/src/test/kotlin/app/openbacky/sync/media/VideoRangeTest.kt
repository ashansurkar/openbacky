package app.openbacky.sync.media

import app.openbacky.sync.upload.ContentPartReader
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.IOException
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
}
