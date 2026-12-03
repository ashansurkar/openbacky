package app.openbacky.plugin

import android.net.Uri
import androidx.credentials.CredentialManager
import androidx.credentials.GetCredentialRequest
import androidx.credentials.CustomCredential
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.*

interface GoogleSignInHost { fun googleSignInAllowed(): Boolean }

@CapacitorPlugin(name = "GoogleSignIn")
class GoogleSignInPlugin : Plugin() {
 private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
 private var pending = false
 private fun trustedOrigin(): Boolean {
  val configured = Uri.parse(bridge.serverUrl ?: return false)
  val page = Uri.parse(bridge.webView.url ?: return false)
  return configured.scheme == "https" && page.scheme == configured.scheme && page.host == configured.host && page.port == configured.port
 }
 private fun trusted() = trustedOrigin() && (activity as? GoogleSignInHost)?.googleSignInAllowed() == true
 @PluginMethod fun signOut(call: PluginCall) {
  activity.runOnUiThread {
   if (!trusted()) { call.reject("Google sign-out is unavailable."); return@runOnUiThread }
   scope.launch { try { CredentialManager.create(context).clearCredentialState(ClearCredentialStateRequest()); call.resolve() } catch (_: Exception) { call.reject("Google account selection could not reset.") } }
  }
 }
 @PluginMethod fun signIn(call: PluginCall) {
  activity.runOnUiThread {
   val clientId = call.getString("clientId").orEmpty()
   val nonce = call.getString("nonce").orEmpty()
   if (!trusted() || pending || !clientId.matches(Regex("[0-9]+-[a-z0-9]+\\.apps\\.googleusercontent\\.com")) || !nonce.matches(Regex("[A-Za-z0-9_-]{43}"))) {
    call.reject("Google sign-in is unavailable."); return@runOnUiThread
   }
   pending = true
   scope.launch {
    try {
     val option = GetSignInWithGoogleOption.Builder(clientId).setNonce(nonce).build()
     val result = CredentialManager.create(context).getCredential(activity, GetCredentialRequest.Builder().addCredentialOption(option).build())
     // Credential Manager may pause the activity and engage its biometric lock.
     // Keep the credential native until unlock completes; never deliver behind the lock.
     withTimeout(120_000) {
      while (!trusted()) {
       if (!trustedOrigin()) throw IllegalStateException("Origin changed")
       delay(100)
      }
     }
     val credential = result.credential
     if (!trusted() || credential !is CustomCredential || credential.type != GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
      call.reject("Google sign-in could not be verified.")
     } else call.resolve(JSObject().put("credential", GoogleIdTokenCredential.createFrom(credential.data).idToken))
    } catch (_: GetCredentialCancellationException) { call.reject("Google sign-in was cancelled.", "CANCELLED") }
    catch (_: Exception) { call.reject("Google sign-in is unavailable. Try an email code.") }
    finally { pending = false }
   }
  }
 }
 override fun handleOnDestroy() { scope.cancel(); super.handleOnDestroy() }
}
