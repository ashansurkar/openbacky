package app.openbacky.android

import android.content.Intent
import android.app.DownloadManager
import android.net.Uri
import android.os.Bundle
import android.os.Build
import android.os.Environment
import android.webkit.CookieManager
import android.webkit.MimeTypeMap
import android.webkit.URLUtil
import android.widget.Toast
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.WebChromeClient.CustomViewCallback
import android.widget.FrameLayout
import androidx.activity.OnBackPressedCallback
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.Lifecycle
import com.getcapacitor.BridgeWebChromeClient
import com.getcapacitor.BridgeWebViewClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import app.openbacky.plugin.NativeSyncPlugin
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity(), app.openbacky.plugin.GoogleSignInHost, app.openbacky.plugin.SharedImportHost, app.openbacky.plugin.ShareSheetHost, app.openbacky.plugin.PhonePhotoHost, app.openbacky.plugin.PhoneVideoHost {
    override var phoneVideos: app.openbacky.plugin.PhoneVideoDisplay? = null
        private set
    private var homeReads: app.openbacky.plugin.HomeRouteReads? = null
    /** The top-level page, kept as navigation happens so background threads can read it without the main thread. */
    @Volatile private var pageUrl: String? = null
    private var phonePhotos: app.openbacky.plugin.PhonePhotoDisplay? = null
    override fun prepareDevicePhoto(selection: app.openbacky.sync.media.DeviceMediaSelection) = phonePhotos?.prepare(selection)
    // Native Google sign-in returns a hosted openBacky ID token, so only hosted openBacky's pages may request it.
    override fun googleSignInAllowed() = appLock?.isLocked() == false && !ServerConfig.custom(this)
    internal var appLock: BiometricAppLock? = null
        private set
    private var visibleImportBatch: String? = null
    override val sharedImport by lazy { app.openbacky.plugin.SharedPhotoImport(this, openChooser = { batch ->
        val origin = bridge.serverUrl
        if (origin != null && (visibleImportBatch != batch || Uri.parse(bridge.webView.url.orEmpty()).path != "/share-import")) {
            visibleImportBatch = batch
            bridge.webView.loadUrl(Uri.parse(origin).buildUpon().path("/share-import").clearQuery().fragment(null).build().toString())
        }
    }) { appLock?.isLocked() == false } }

    // Sending a link opens Android's share sheet with plain text; only the unlocked app's own pages may ask.
    override fun shareSheetAllowed() = appLock?.isLocked() == false && AppLockOrigin.matches(bridge.webView.url, bridge.serverUrl)
    override fun sharedImportAllowed() = appLock?.isLocked() == false &&
        AppLockOrigin.matches(bridge.webView.url, bridge.serverUrl) && Uri.parse(bridge.webView.url.orEmpty()).path == "/share-import"
    private val appLockNavigation = AppLockNavigation()

    private var fullscreenView: View? = null
    private var fullscreenCallback: CustomViewCallback? = null
    private var visibleBars = 0
    private val fullscreenBack = object : OnBackPressedCallback(false) {
        override fun handleOnBackPressed() = closeFullscreen()
    }

    private fun closeFullscreen() {
        val view = fullscreenView ?: return
        fullscreenView = null
        fullscreenBack.isEnabled = false
        (view.parent as? ViewGroup)?.removeView(view)
        if (visibleBars != 0) WindowCompat.getInsetsController(window, window.decorView).show(visibleBars)
        val callback = fullscreenCallback
        fullscreenCallback = null
        callback?.onCustomViewHidden()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        // The chosen server (or the bundled hosted server) drives the WebView, app lock, passkeys and links.
        config = ServerConfig.capConfig(this)
        val origin = ServerConfig.origin(this)
        val sharing = intent?.action in listOf(Intent.ACTION_SEND, Intent.ACTION_SEND_MULTIPLE)
        if (savedInstanceState != null) sharedImport.restoreState(savedInstanceState)
        else if (sharing) sharedImport.accept(intent)
        // Capacitor snapshots intent.data for App.getLaunchUrl during super.onCreate.
        // Keep links native until unlock, then deliver exactly once via loadUrl.
        if (!sharing) appLockNavigation.accept(intent?.data?.toString(), origin)
        intent?.let { setIntent(Intent(it).setData(null)) }
        val key = AppLockOrigin.canonical(origin) ?: "invalid-origin"
        if (getSharedPreferences("openbacky_app_lock", MODE_PRIVATE).getBoolean(key, false)) window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        registerPlugin(NativeSyncPlugin::class.java)
        registerPlugin(app.openbacky.plugin.GoogleSignInPlugin::class.java)
        registerPlugin(AppLockPlugin::class.java)
        registerPlugin(app.openbacky.plugin.SharedImportPlugin::class.java)
        registerPlugin(app.openbacky.plugin.ShareSheetPlugin::class.java)
        registerPlugin(ServerChoicePlugin::class.java)
        registerPlugin(NavigationBarPlugin::class.java)
        super.onCreate(savedInstanceState)
        // App-mode WebAuthn uses the app's own credential access; a self-hosted page must never reach passkeys for
        // app.openbacky.com, so only hosted openBacky gets it. Self-hosted passkeys still work in a browser.
        if (!ServerConfig.custom(this)) PasskeyWebView.configure(bridge.webView, origin)
        val customServer = ServerConfig.custom(this)
        val trustedMediaPage = {
            lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED) &&
                appLock?.isLocked() == false && AppLockOrigin.matches(bridge.webView.url, origin)
        }
        val localPhotos = app.openbacky.plugin.LocalPhotoViewer(applicationContext, origin, trustedMediaPage)
        phonePhotos = app.openbacky.plugin.PhonePhotoDisplay(applicationContext, origin, trustedMediaPage)
        phoneVideos = app.openbacky.plugin.PhoneVideoDisplay(applicationContext, origin, trustedMediaPage)
        // Self-hosted reads go over the home network when the server's home route is verified (docs/HOME_NETWORK.md).
        homeReads = if (customServer) app.openbacky.plugin.HomeRouteReads(applicationContext, origin, trustedPage = { AppLockOrigin.matches(pageUrl, origin) }) else null
        bridge.setWebViewClient(object : BridgeWebViewClient(bridge) {
            private var reported = false
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest) =
                phoneVideos?.intercept(request) ?: phonePhotos?.intercept(request) ?: localPhotos.intercept(request) ?:
                    homeReads?.intercept(request) ?: super.shouldInterceptRequest(view, request)
            override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                pageUrl = url
                super.onPageStarted(view, url, favicon)
            }
            override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
                pageUrl = url
                super.doUpdateVisitedHistory(view, url, isReload)
            }
            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                super.onReceivedError(view, request, error)
                // A self-hosted server that can't be reached must never trap the user in a blank app.
                if (customServer && request.isForMainFrame && !reported) { reported = true; ServerChoiceActivity.open(this@MainActivity, origin) }
            }
        })
        appLock = BiometricAppLock(this, origin)
        onBackPressedDispatcher.addCallback(this, fullscreenBack)
        bridge.webView.webChromeClient = object : BridgeWebChromeClient(bridge) {
            override fun onShowCustomView(view: View, callback: CustomViewCallback) {
                if (fullscreenView != null || appLock?.isLocked() != false || !lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) {
                    callback.onCustomViewHidden()
                    return
                }
                val content = findViewById<FrameLayout>(android.R.id.content)
                val insets = ViewCompat.getRootWindowInsets(content)
                visibleBars = listOf(WindowInsetsCompat.Type.statusBars(), WindowInsetsCompat.Type.navigationBars())
                    .filter { insets?.isVisible(it) != false }.fold(0) { mask, bar -> mask or bar }
                content.addView(view, FrameLayout.LayoutParams(-1, -1))
                fullscreenView = view
                fullscreenCallback = callback
                fullscreenBack.isEnabled = true
                WindowCompat.getInsetsController(window, window.decorView).hide(WindowInsetsCompat.Type.systemBars())
            }
            override fun onHideCustomView() = closeFullscreen()
        }
        bridge.webView.setDownloadListener { url, userAgent, disposition, mime, _ ->
            try {
                val uri = Uri.parse(url)
                val origin = bridge.serverUrl ?: bridge.webView.url ?: ""
                require(DownloadPolicy.allowed(url, origin))
                val filename = DownloadPolicy.filename(DownloadPolicy.dispositionName(disposition) ?: URLUtil.guessFileName(url, disposition, mime))
                val type = DownloadPolicy.mimeType(filename, mime) { MimeTypeMap.getSingleton().getMimeTypeFromExtension(it) }
                val request = DownloadManager.Request(uri)
                    .setTitle(filename)
                    .setMimeType(type)
                    .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, filename)
                else request.setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, filename)
                CookieManager.getInstance().getCookie(url)?.let { request.addRequestHeader("Cookie", it) }
                request.addRequestHeader("User-Agent", userAgent ?: "openBacky")
                NativeSyncPlugin.enqueueTrackedDownload(applicationContext, request, filename) { success ->
                    Toast.makeText(this, if (success) "Download started" else "Download could not start. Please try again.", Toast.LENGTH_SHORT).show()
                }
            } catch (_: Exception) {
                Toast.makeText(this, "Download could not start. Please try again.", Toast.LENGTH_LONG).show()
            }
        }
        if (appLock?.isLocked() == false) flushAuthUrl()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        sharedImport.saveState(outState)
        super.onSaveInstanceState(outState)
    }

    override fun onStart() { super.onStart(); appLock?.start() }
    override fun onResume() {
        super.onResume()
        // Returning to the app may mean a new network; check the home route again in the background.
        homeReads?.prepare(force = true)
        appLock?.resume()
        if (appLock?.isLocked() == false) flushAuthUrl()
    }
    override fun onPause() { phoneVideos?.clear(); phonePhotos?.clear(); closeFullscreen(); sharedImport.pause(); appLock?.pause(); super.onPause() }
    override fun onStop() { appLock?.stop(); super.onStop() }
    override fun onDestroy() { sharedImport.destroy(); appLock?.destroy(); super.onDestroy() }

    internal fun flushAuthUrl() {
        sharedImport.resume()
        bridge.webView.post {
            val url = appLockNavigation.take(appLock?.isLocked() != false) ?: return@post
            bridge.webView.loadUrl(url)
        }
    }

    override fun onNewIntent(intent: Intent) {
        if (sharedImport.accept(intent)) {
            if (appLock?.isLocked() == false) sharedImport.resume()
            return
        }
        if (intent.data != null) {
            appLockNavigation.accept(intent.data.toString(), ServerConfig.origin(this))
            setIntent(Intent(intent).setData(null))
            if (appLock?.isLocked() == false) flushAuthUrl()
            return // Do not also emit appUrlOpen and redeem the same link twice.
        }
        super.onNewIntent(intent)
        setIntent(intent)
    }

    companion object {
        internal fun hostedAuthUrl(uri: Uri): String? {
            return AppLinkPolicy.hostedUrl(uri.toString())
        }
    }
}
