package app.openbacky.sync.push

import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

class InboxMessagingService : FirebaseMessagingService() {
    override fun onNewToken(token: String) {
        NativePushCoordinator.get(applicationContext).onNewToken(token)
    }

    override fun onMessageReceived(message: RemoteMessage) {
        NativePushCoordinator.get(applicationContext).onMessageReceived(message.data)
    }
}
