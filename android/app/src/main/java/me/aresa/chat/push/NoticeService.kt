package me.aresa.chat.push

import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import me.aresa.chat.data.Kept
import me.aresa.chat.data.Store
import me.aresa.chat.data.tried

class NoticeService : FirebaseMessagingService() {
    override fun onMessageReceived(message: RemoteMessage) {
        Push.show(this, message.data)
        CoroutineScope(Dispatchers.Main).launch {
            if (Store.me.data != null) Store.refreshNews()
        }
    }

    /** The phone has got another address, and the server knows only the one before. */
    override fun onNewToken(token: String) {
        if (Kept.get("phone", "").isNotEmpty()) {
            CoroutineScope(Dispatchers.Main).launch { tried { Push.register() } }
        }
    }
}
