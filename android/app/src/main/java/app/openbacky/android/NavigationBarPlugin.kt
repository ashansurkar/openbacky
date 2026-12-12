package app.openbacky.android

import android.content.res.Configuration
import android.os.Build
import android.view.View
import android.widget.FrameLayout
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat.Side
import androidx.core.view.insets.ColorProtection
import androidx.core.view.insets.ProtectionLayout
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/** Pairs Android's navigation buttons with the surface selected by the web app. */
@CapacitorPlugin(name = "NavigationBar")
class NavigationBarPlugin : Plugin() {
    private var darkSurface: Boolean? = null
    private var protections = emptyList<ColorProtection>()

    override fun load() {
        // The web theme takes over after startup. Initially match the day/night launch background.
        bridge.executeOnMainThread {
            if (darkSurface == null) applyIcons(!context.resources.getBoolean(R.bool.splash_light_bars))
        }
    }

    @Suppress("DEPRECATION")
    @PluginMethod fun setSurface(call: PluginCall) {
        val dark = call.getBoolean("dark") ?: return call.reject("A navigation surface is required")
        activity.runOnUiThread {
            darkSurface = dark
            val color = context.getColor(if (dark) R.color.page_dark else R.color.page_light)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) {
                // Edge-to-edge: protect only tappable system insets, including side navigation in landscape.
                // The gesture handle stays over the WebView and Capacitor still supplies its safe areas.
                if (protections.isEmpty()) {
                    protections = listOf(Side.BOTTOM, Side.LEFT, Side.RIGHT).map { ColorProtection(it, color) }
                    val content = activity.findViewById<FrameLayout>(android.R.id.content)
                    val aboveWebView = content.indexOfChild(bridge.webView.parent as View) + 1
                    content.addView(ProtectionLayout(activity, protections), aboveWebView)
                } else protections.forEach { it.color = color }
            } else {
                activity.window.navigationBarColor = color
            }
            applyIcons(dark)
            call.resolve()
        }
    }

    override fun handleOnConfigurationChanged(newConfig: Configuration) {
        // Capacitor resets icon styles to the OS mode on rotation and system appearance changes.
        activity.window.decorView.post { darkSurface?.let(::applyIcons) }
    }

    private fun applyIcons(dark: Boolean) {
        val window = activity.window
        WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightNavigationBars = !dark
    }
}
