package app.openbacky.sync.media

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.ContextCompat

fun interface MediaPermissionReader {
    fun current(): MediaAccess
}

class FakeMediaPermissionReader(var access: MediaAccess = MediaAccess.NONE) : MediaPermissionReader {
    override fun current(): MediaAccess = access
}

class AndroidMediaPermissionReader(private val context: Context) : MediaPermissionReader {
    override fun current(): MediaAccess {
        if (Build.VERSION.SDK_INT >= 33) {
            val images: Boolean = granted(Manifest.permission.READ_MEDIA_IMAGES)
            val videos: Boolean = granted(Manifest.permission.READ_MEDIA_VIDEO)
            val selected: Boolean = Build.VERSION.SDK_INT >= 34 &&
                granted(Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED)
            return when {
                images && videos -> MediaAccess.FULL
                images -> MediaAccess.IMAGES_ONLY
                videos -> MediaAccess.VIDEOS_ONLY
                selected -> MediaAccess.SELECTED
                else -> MediaAccess.NONE
            }
        }
        return if (granted(Manifest.permission.READ_EXTERNAL_STORAGE)) MediaAccess.FULL else MediaAccess.NONE
    }

    private fun granted(permission: String): Boolean =
        ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED
}
