package app.openbacky.android

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/** Lets the web app show which server it is on and open the native server picker. */
@CapacitorPlugin(name = "ServerChoice")
class ServerChoicePlugin : Plugin() {
    @PluginMethod fun current(call: PluginCall) {
        val custom = ServerConfig.custom(context)
        // Only an address that answered the home-route proof; null on hosted or away from home.
        val runtime = if (custom) app.openbacky.sync.SyncRuntime.get(context) else null
        val home = runtime?.let { it.webHomeRoutes.selector.current() ?: it.homeRoutes.selector.current() }?.toString()
        call.resolve(JSObject().put("origin", ServerConfig.origin(context)).put("custom", custom).put("version", VERSION)
            .put("homeRoute", home ?: org.json.JSONObject.NULL))
    }

    @PluginMethod fun open(call: PluginCall) {
        activity.runOnUiThread { ServerChoiceActivity.open(activity); call.resolve() }
    }

    companion object { const val VERSION = 1 }
}
