package app.openbacky.android

import android.content.pm.PackageInfo
import android.graphics.Color
import android.graphics.Insets
import android.graphics.drawable.ColorDrawable
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.WindowInsets
import android.widget.FrameLayout
import androidx.core.view.WindowCompat
import androidx.core.view.children
import androidx.core.view.insets.ProtectionLayout
import com.getcapacitor.BridgeActivity
import com.getcapacitor.CapConfig
import com.getcapacitor.JSObject
import com.getcapacitor.PluginCall
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowWebView

@RunWith(RobolectricTestRunner::class)
class NavigationBarTest {
    class TestActivity : BridgeActivity() {
        override fun onCreate(savedInstanceState: Bundle?) {
            setTheme(R.style.AppTheme_NoActionBar)
            // Robolectric has no system WebView service worker provider.
            ShadowWebView.setCurrentWebViewPackage(PackageInfo().apply {
                packageName = "com.google.android.webview"
                versionName = "140"
            })
            config = CapConfig.Builder(this).setResolveServiceWorkerRequests(false).create()
            registerPlugin(NavigationBarPlugin::class.java)
            super.onCreate(savedInstanceState)
        }
    }

    private fun setSurface(activity: TestActivity, dark: Boolean) {
        val plugin = activity.bridge.getPlugin("NavigationBar").instance as NavigationBarPlugin
        plugin.setSurface(object : PluginCall(null, "NavigationBar", "test", "setSurface", JSObject().put("dark", dark)) {
            override fun resolve() {}
        })
        val window = activity.window
        assertEquals(!dark, WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightNavigationBars)
    }

    @Test @Config(sdk = [34])
    @Suppress("DEPRECATION")
    fun olderAndroidPaintsTheWindowBar() {
        Robolectric.buildActivity(TestActivity::class.java).setup().use { controller ->
            val activity = controller.get()
            setSurface(activity, true)
            assertEquals(Color.rgb(14, 16, 22), activity.window.navigationBarColor)
            setSurface(activity, false)
            assertEquals(Color.rgb(246, 244, 241), activity.window.navigationBarColor)
        }
    }

    @Test @Config(sdk = [35])
    fun edgeToEdgeRecolorsTheSameProtectionAboveTheWebView() {
        Robolectric.buildActivity(TestActivity::class.java).setup().use { controller ->
            val activity = controller.get()
            val content = activity.findViewById<FrameLayout>(android.R.id.content)
            assertFalse(activity.window.isNavigationBarContrastEnforced)
            setSurface(activity, true)
            val protection = content.children.filterIsInstance<ProtectionLayout>().single()
            assertTrue(content.indexOfChild(protection) > content.indexOfChild(activity.bridge.webView.parent as View))
            fun setInsets(navigation: Insets, tappable: Insets) {
                val insets = WindowInsets.Builder()
                    .setInsets(WindowInsets.Type.navigationBars(), navigation)
                    .setInsetsIgnoringVisibility(WindowInsets.Type.navigationBars(), navigation)
                    .setInsets(WindowInsets.Type.tappableElement(), tappable)
                    .setInsetsIgnoringVisibility(WindowInsets.Type.tappableElement(), tappable)
                    .build()
                activity.window.decorView.dispatchApplyWindowInsets(insets)
            }
            val bottom = protection.children.single { (it.layoutParams as FrameLayout.LayoutParams).gravity and Gravity.VERTICAL_GRAVITY_MASK == Gravity.BOTTOM }
            val buttons = Insets.of(0, 0, 0, 96)
            setInsets(buttons, buttons)
            assertEquals(96, bottom.layoutParams.height)
            setInsets(Insets.of(0, 0, 0, 24), Insets.NONE)
            assertTrue(bottom.visibility != View.VISIBLE || bottom.layoutParams.height == 0)
            fun colors() = protection.children.map { (it.background as ColorDrawable).color }.toSet()
            assertEquals(setOf(Color.rgb(14, 16, 22)), colors())
            setSurface(activity, false)
            assertSame(protection, content.children.filterIsInstance<ProtectionLayout>().single())
            assertEquals(setOf(Color.rgb(246, 244, 241)), colors())
        }
    }
}
