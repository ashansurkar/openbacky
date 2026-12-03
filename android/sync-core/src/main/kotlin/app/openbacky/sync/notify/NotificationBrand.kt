package app.openbacky.sync.notify

import android.content.Context
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat

/** Teal header in the shade; the app icon already shows the whale, so no large icon repeats it. */
object NotificationBrand {
    fun apply(context: Context, builder: NotificationCompat.Builder): NotificationCompat.Builder {
        val color = context.resources.getIdentifier("colorPrimary", "color", context.packageName)
        if (color != 0) builder.setColor(ContextCompat.getColor(context, color))
        return builder
    }
}
