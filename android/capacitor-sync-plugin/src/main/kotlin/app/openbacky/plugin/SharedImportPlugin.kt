package app.openbacky.plugin

import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

interface SharedImportHost {
    val sharedImport: SharedPhotoImport
    fun sharedImportAllowed(): Boolean
}

@CapacitorPlugin(name = "SharedImport")
class SharedImportPlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    @PluginMethod fun getPending(call: PluginCall) = access(call) { host -> call.resolve(host.sharedImport.getPending()) }
    @PluginMethod fun cancel(call: PluginCall) = access(call) { host ->
        call.resolve(host.sharedImport.cancel(call.getString("batchId").orEmpty()))
    }
    @PluginMethod fun upload(call: PluginCall) = access(call) { host ->
        require(call.getObject("destination") != null) { "Choose a folder or album." }
        val destination = NativeSyncJson.pickedDestination(call)
        call.resolve(host.sharedImport.upload(call.getString("batchId").orEmpty(), call.getString("deviceSessionId").orEmpty(), destination, call.getBoolean("alsoSaveToMyStorage") == true))
    }

    private fun access(call: PluginCall, action: suspend (SharedImportHost) -> Unit) {
        scope.launch {
            val host = activity as? SharedImportHost
            if (host?.sharedImportAllowed() != true) { call.reject("Unlock openBacky and open the shared import screen."); return@launch }
            try { action(host) }
            catch (error: kotlinx.coroutines.CancellationException) { throw error }
            catch (error: Exception) { call.reject(error.message ?: "The import could not finish. Check Transfers before sharing again.") }
        }
    }

    override fun handleOnDestroy() { scope.cancel(); super.handleOnDestroy() }
}
