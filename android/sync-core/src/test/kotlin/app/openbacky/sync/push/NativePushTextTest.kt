package app.openbacky.sync.push

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class NativePushTextTest {
    @Test
    fun summariesDescribeEventsWithoutPrivatePayloadText() {
        assertEquals("20 new photos in shared content.", NativePush.body(mapOf("kind" to "contribution", "count" to "20", "media" to "photos", "name" to "secret-name", "title" to "secret-album")))
        assertEquals("1 new video in shared content.", NativePush.body(mapOf("kind" to "contribution", "count" to "1", "media" to "videos")))
        assertEquals("Your access to shared content was removed.", NativePush.body(mapOf("kind" to "access-removed")))
        assertEquals(NativePush.BODY, NativePush.body(emptyMap()))
        assertEquals(NativePush.BODY, NativePush.body(mapOf("kind" to "secret-event", "body" to "secret-content")))
    }

    @Test
    fun malformedOrUnboundedSummariesNeverBecomeDisplayedText() {
        for (count in listOf("-1", "0", "10001", "9999999999999999999999999", "secret-count")) {
            assertEquals("New items were added to shared content.", NativePush.body(mapOf("kind" to "contribution", "count" to count)))
        }
        val body = NativePush.body(mapOf("kind" to "contribution", "count" to "20", "media" to "secret-title"))
        assertEquals("20 new items in shared content.", body)
        assertFalse(body.contains("secret"))
    }
    @Test
    fun destinationAndAccessCopyNeverDisplaysUntrustedText() {
        assertEquals("1 new item in a shared folder.", NativePush.body(mapOf("kind" to "contribution", "target" to "folder", "count" to "1")))
        assertEquals("2 new photos in a shared album.", NativePush.body(mapOf("kind" to "contribution", "target" to "album", "count" to "2", "media" to "photos")))
        assertEquals("An album was shared with you.", NativePush.body(mapOf("kind" to "album-shared")))
        assertEquals("Someone asked to see your album.", NativePush.body(mapOf("kind" to "access-request", "title" to "secret-album")))
        assertEquals("Access request", NativePush.title(mapOf("kind" to "access-request", "title" to "secret-album")))
        assertEquals("Your shared-folder permissions changed.", NativePush.body(mapOf("kind" to "share-access")))
        assertEquals("New items were added to shared content.", NativePush.body(mapOf("kind" to "contribution", "target" to "private-folder")))
        assertEquals("openBacky", NativePush.TITLE)
    }

    @Test
    fun titlesNameTheEventWithoutPayloadText() {
        assertEquals("Album shared with you", NativePush.title(mapOf("kind" to "album-shared", "title" to "secret-album")))
        assertEquals("New in a shared album", NativePush.title(mapOf("kind" to "contribution", "target" to "album")))
        assertEquals("New shared items", NativePush.title(mapOf("kind" to "contribution")))
        assertEquals(NativePush.TITLE, NativePush.title(mapOf("kind" to "secret-event")))
        assertEquals(NativePush.TITLE, NativePush.title(emptyMap()))
    }

}
