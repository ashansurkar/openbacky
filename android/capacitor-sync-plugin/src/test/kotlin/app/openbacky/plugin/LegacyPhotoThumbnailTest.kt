package app.openbacky.plugin

import android.content.Context
import android.graphics.Color
import android.net.Uri
import androidx.exifinterface.media.ExifInterface
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [26, 28])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class LegacyPhotoThumbnailTest {
    @Test fun sampledJpegMatchesExifDisplayDimensionsAndCorners() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val file = File.createTempFile("viewer-rotation-", ".jpg", context.cacheDir)
        val colors = listOf(Color.RED, Color.GREEN, Color.BLUE, Color.YELLOW)
        try {
            requireNotNull(javaClass.getResourceAsStream("/four-corners.jpg")).use { input ->
                file.outputStream().use { input.copyTo(it) }
            }
            // Rows list the source corners visible at top-left, top-right, bottom-left and bottom-right.
            val corners = listOf("0123", "0123", "1032", "3210", "2301", "0213", "2031", "3120", "1302")
            for ((orientation, expected) in corners.withIndex()) {
                if (orientation > 0) ExifInterface(file).apply {
                    setAttribute(ExifInterface.TAG_ORIENTATION, orientation.toString())
                    saveAttributes()
                }
                val image = requireNotNull(legacyPhotoThumbnail(context.contentResolver, Uri.fromFile(file), 80))
                try {
                    val rotated = orientation >= 5
                    assertEquals("width for EXIF $orientation", if (rotated) 40 else 80, image.width)
                    assertEquals("height for EXIF $orientation", if (rotated) 80 else 40, image.height)
                    val actual = listOf(1 to 1, 3 to 1, 1 to 3, 3 to 3).joinToString("") { (x, y) ->
                        val pixel = image.getPixel(image.width * x / 4, image.height * y / 4)
                        colors.indices.minBy { index ->
                            val color = colors[index]
                            kotlin.math.abs(Color.red(color) - Color.red(pixel)) + kotlin.math.abs(Color.green(color) - Color.green(pixel)) +
                                kotlin.math.abs(Color.blue(color) - Color.blue(pixel))
                        }.toString()
                    }
                    assertEquals("corners for EXIF $orientation", expected, actual)
                } finally { image.recycle() }
            }
        } finally { file.delete() }
    }
}
