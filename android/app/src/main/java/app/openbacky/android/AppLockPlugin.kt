package app.openbacky.android

import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "AppLock")
class AppLockPlugin : Plugin() {
    @PluginMethod fun getStatus(call: PluginCall) = access(call) { host ->
        call.resolve(host.appLock!!.status())
    }

    @PluginMethod fun setEnabled(call: PluginCall) = access(call) { host ->
        val enabled = call.getBoolean("enabled")
        if (enabled == null) { call.reject("Choose whether to enable app lock."); return@access }
        host.appLock!!.configure(enabled) { success, error ->
            if (success) call.resolve(host.appLock!!.status())
            else call.reject(error ?: "App lock could not be changed.")
        }
    }

    private fun access(call: PluginCall, action: (MainActivity) -> Unit) {
        activity.runOnUiThread {
            val host = activity as? MainActivity
            if (host?.appLock == null || !AppLockOrigin.matches(bridge.webView.url, bridge.serverUrl)) call.reject("App lock is unavailable for this page.")
            else action(host)
        }
    }
}
