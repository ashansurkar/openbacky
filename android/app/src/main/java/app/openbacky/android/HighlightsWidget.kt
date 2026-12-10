package app.openbacky.android

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.RemoteViews

class HighlightsWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        val launch = Intent(Intent.ACTION_VIEW, Uri.parse("openbacky://app/highlights"), context, MainActivity::class.java)
        val play = PendingIntent.getActivity(context, 0, launch, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        ids.forEach { id ->
            val views = RemoteViews(context.packageName, R.layout.highlights_widget)
            views.setOnClickPendingIntent(R.id.highlights_play, play)
            manager.updateAppWidget(id, views)
        }
    }
}
