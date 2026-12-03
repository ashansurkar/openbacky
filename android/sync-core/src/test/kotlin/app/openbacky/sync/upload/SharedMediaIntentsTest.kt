package app.openbacky.sync.upload

import android.content.ClipData
import android.content.Intent
import android.net.Uri
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class SharedMediaIntentsTest {
    private val first = Uri.parse("content://gallery/photos/1")
    private val second = Uri.parse("content://gallery/photos/2")

    @Test fun singlePhotoAndMultiplePhotosAreReceived() {
        assertEquals(listOf(first), SharedMediaIntents.uris(Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM, first)))
        assertEquals(listOf(first, second), SharedMediaIntents.uris(Intent(Intent.ACTION_SEND_MULTIPLE)
            .putParcelableArrayListExtra(Intent.EXTRA_STREAM, arrayListOf(first, second))))
    }

    @Test fun clipDataIsAcceptedAndDuplicateStreamsAreNotImportedTwice() {
        val clips = ClipData.newRawUri("photos", first).apply { addItem(ClipData.Item(second)) }
        val intent = Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM, first).apply { clipData = clips }
        assertEquals(listOf(first, second), SharedMediaIntents.uris(intent))
    }

    @Test fun localPathsWebUrlsAndNonShareIntentsAreRejected() {
        val intent = Intent(Intent.ACTION_SEND_MULTIPLE).putParcelableArrayListExtra(Intent.EXTRA_STREAM,
            arrayListOf(Uri.parse("file:///data/private.jpg"), Uri.parse("https://evil.test/photo.jpg")))
        assertTrue(SharedMediaIntents.uris(intent).isEmpty())
        assertTrue(SharedMediaIntents.uris(Intent(Intent.ACTION_VIEW).putExtra(Intent.EXTRA_STREAM, first)).isEmpty())
    }
}
