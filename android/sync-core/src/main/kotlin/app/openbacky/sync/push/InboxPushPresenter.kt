package app.openbacky.sync.push

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

/** Lock-screen-safe inbox notification. Only allowlisted event types and bounded counts reach displayed text. */
object InboxPushPresenter {
    fun show(context: Context, data: Map<String, String>) {
        if (data["category"] != NativePush.CATEGORY) return
        val body: String = NativePush.body(data)
        ensureChannel(context)
        val notification = app.openbacky.sync.notify.NotificationBrand.apply(context, NotificationCompat.Builder(context, NativePush.CHANNEL_ID))
            .setSmallIcon(smallIcon(context))
            .setContentTitle(NativePush.title(data))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setContentIntent(inboxIntent(context))
            .setAutoCancel(true)
            .setOnlyAlertOnce(false)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setCategory(NotificationCompat.CATEGORY_SOCIAL)
            .build()
        NotificationManagerCompat.from(context)
            .notify(NativePush.NOTIFICATION_TAG, NativePush.NOTIFICATION_ID, notification)
    }

    fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT < 26) return
        val manager: NotificationManager =
            context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (manager.getNotificationChannel(NativePush.LEGACY_CHANNEL_ID) != null) manager.deleteNotificationChannel(NativePush.LEGACY_CHANNEL_ID)
        val existing: NotificationChannel? = manager.getNotificationChannel(NativePush.CHANNEL_ID)
        if (existing != null) return
        manager.createNotificationChannel(
            NotificationChannel(NativePush.CHANNEL_ID, NativePush.CHANNEL_NAME, NotificationManager.IMPORTANCE_HIGH).apply {
                description = "Sharing and access updates"
                setShowBadge(true)
            },
        )
    }

    internal fun smallIcon(context: Context): Int {
        val id: Int = context.resources.getIdentifier("ic_notification", "drawable", context.packageName)
        return if (id != 0) id else android.R.drawable.stat_notify_chat
    }

    private fun inboxIntent(context: Context): PendingIntent {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(NativePush.INBOX_URI)).apply {
            setPackage(context.packageName)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        }
        return PendingIntent.getActivity(
            context,
            NativePush.NOTIFICATION_ID,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }
}
