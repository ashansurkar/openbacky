package app.openbacky.android

import android.net.Uri
import android.webkit.WebView
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewFeature

internal object PasskeyWebView {
    fun configure(webView: WebView, origin: String?) {
        // Credential Manager verifies the app certificate against this site's
        // Digital Asset Links. Never enable credential delegation for local content.
        val uri = origin?.let(Uri::parse) ?: return
        if (uri.scheme != "https" || uri.host.isNullOrBlank() || uri.userInfo != null) return
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_AUTHENTICATION)) {
            WebSettingsCompat.setWebAuthenticationSupport(webView.settings, WebSettingsCompat.WEB_AUTHENTICATION_SUPPORT_FOR_APP)
        }
    }
}
