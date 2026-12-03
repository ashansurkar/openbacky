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
        call.resolve(JSObject().put("origin", ServerConfig.origin(context)).put("custom", ServerConfig.custom(context)).put("version", VERSION))
    }

    @PluginMethod fun open(call: PluginCall) {
        activity.runOnUiThread { ServerChoiceActivity.open(activity); call.resolve() }
    }

    companion object { const val VERSION = 1 }
}
