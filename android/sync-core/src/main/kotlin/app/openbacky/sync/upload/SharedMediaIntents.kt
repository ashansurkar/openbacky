package app.openbacky.sync.upload

import android.content.Intent
import android.net.Uri
import androidx.core.content.IntentCompat

object SharedMediaIntents {
    fun uris(intent: Intent): List<Uri> {
        val streams = when (intent.action) {
            Intent.ACTION_SEND -> listOfNotNull(IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java))
            Intent.ACTION_SEND_MULTIPLE -> IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri::class.java).orEmpty()
            else -> return emptyList()
        }
        val clips = intent.clipData?.let { clip -> (0 until clip.itemCount).mapNotNull { clip.getItemAt(it).uri } }.orEmpty()
        return (streams + clips).distinct().filter { it.scheme == "content" && !it.authority.isNullOrBlank() }
    }
}
