package app.openbacky.plugin

import android.content.ContentResolver
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.net.Uri
import androidx.exifinterface.media.ExifInterface
import java.io.IOException

internal fun legacyPhotoThumbnail(resolver: ContentResolver, uri: Uri, edge: Int): Bitmap? {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
    val options = BitmapFactory.Options().apply { inSampleSize = (maxOf(bounds.outWidth, bounds.outHeight) / edge).coerceAtLeast(1) }
    val matrix = Matrix()
    if (bounds.outMimeType == "image/jpeg") {
        try {
            resolver.openInputStream(uri)?.use {
                val exif = ExifInterface(it)
                if (exif.isFlipped) matrix.setScale(-1f, 1f)
                matrix.postRotate(exif.rotationDegrees.toFloat())
            }
        } catch (_: IOException) { /* A JPEG with unreadable metadata can still display. */ }
    }
    val source = resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, options) } ?: return null
    val scale = (edge.toFloat() / maxOf(source.width, source.height)).coerceAtMost(1f)
    matrix.postScale(scale, scale)
    if (matrix.isIdentity) return source
    val thumbnail = Bitmap.createBitmap(source, 0, 0, source.width, source.height, matrix, true)
    if (thumbnail !== source) source.recycle()
    return thumbnail
}
