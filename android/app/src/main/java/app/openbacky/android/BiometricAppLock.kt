package app.openbacky.android

import android.content.Context
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.Button
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK
import androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import com.getcapacitor.JSObject

internal class BiometricAppLock(private val activity: MainActivity, origin: String?) {
    private val preferences = activity.getSharedPreferences("openbacky_app_lock", Context.MODE_PRIVATE)
    private val preferenceKey = AppLockOrigin.canonical(origin) ?: "invalid-origin"
    private val state = AppLockState(preferences.getBoolean(preferenceKey, false))
    private val cover = activity.layoutInflater.inflate(R.layout.app_lock, null)
    private val message = cover.findViewById<TextView>(R.id.app_lock_message)
    private val unlock = cover.findViewById<Button>(R.id.app_lock_unlock)
    private var pending: ((Boolean, String?) -> Unit)? = null
    private var prompting = false
    private var destroyed = false
    private val back = object : OnBackPressedCallback(false) {
        override fun handleOnBackPressed() { activity.moveTaskToBack(true) }
    }
    private val prompt = BiometricPrompt(activity, ContextCompat.getMainExecutor(activity), object : BiometricPrompt.AuthenticationCallback() {
        override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
            if (destroyed) return
            prompting = false
            if (!state.authenticate()) { complete(false, "Authentication was interrupted. Try again."); return }
            complete(true, null)
            render(false)
            activity.flushAuthUrl()
        }
        override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
            if (destroyed) return
            prompting = false
            state.cancelAuthentication()
            complete(false, "Unlock was not completed. Try again, or use your device screen lock.")
            message.setText(R.string.app_lock_retry)
            unlock.isEnabled = true
        }
    })

    init {
        activity.addContentView(cover, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        activity.onBackPressedDispatcher.addCallback(activity, back)
        unlock.setOnClickListener { authenticate() }
        render(state.locked)
    }

    fun status() = JSObject().put("enabled", state.enabled).put("available", biometricAvailable())
    fun isLocked() = state.locked
    fun start() { state.start(); render(state.locked) }
    fun resume() { render(state.locked); if (state.locked && state.promptOnResume) authenticate() }
    // Hide before the task snapshot or any background frame can contain private media.
    fun pause() { state.pause(prompting); render(state.locked) }
    fun stop() { state.stop(prompting); render(state.locked) }
    fun destroy() {
        destroyed = true
        prompt.cancelAuthentication()
        complete(false, "Authentication was interrupted. Try again.")
    }

    fun configure(enabled: Boolean, done: (Boolean, String?) -> Unit) {
        if (destroyed || !state.started || state.locked || prompting) { done(false, "Unlock openBacky before changing app lock."); return }
        if (enabled && !biometricAvailable()) { done(false, "Set up fingerprint or face unlock in Android settings first."); return }
        if (enabled == state.enabled) { done(true, null); return }
        pending = { success, error ->
            if (!success) done(false, error)
            else if (!preferences.edit().putBoolean(preferenceKey, enabled).commit()) done(false, "App lock could not be saved. Try again.")
            else { state.configure(enabled); done(true, null) }
        }
        authenticate()
    }

    private fun biometricAvailable() = BiometricManager.from(activity).canAuthenticate(BIOMETRIC_WEAK) == BiometricManager.BIOMETRIC_SUCCESS
    private fun complete(success: Boolean, error: String?) { val callback = pending; pending = null; callback?.invoke(success, error) }
    private fun authenticate() {
        if (destroyed || prompting || !state.started) return
        state.beginAuthentication()
        prompting = true
        unlock.isEnabled = false
        try {
            prompt.authenticate(BiometricPrompt.PromptInfo.Builder()
                .setTitle(activity.getString(R.string.app_lock_title))
                .setSubtitle(activity.getString(R.string.app_lock_prompt))
                .setAllowedAuthenticators(BIOMETRIC_WEAK or DEVICE_CREDENTIAL)
                .build())
        } catch (_: Exception) {
            prompting = false
            complete(false, "Authentication is unavailable. Try again.")
            message.setText(R.string.app_lock_retry)
            unlock.isEnabled = true
        }
    }

    private fun render(hidden: Boolean) {
        if (hidden) activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        else activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        activity.bridge.webView.visibility = if (hidden) View.INVISIBLE else View.VISIBLE
        activity.bridge.webView.importantForAccessibility = if (hidden) View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS else View.IMPORTANT_FOR_ACCESSIBILITY_AUTO
        cover.visibility = if (hidden) View.VISIBLE else View.GONE
        if (hidden) { cover.bringToFront(); unlock.isEnabled = !prompting }
        back.isEnabled = hidden
    }
}
