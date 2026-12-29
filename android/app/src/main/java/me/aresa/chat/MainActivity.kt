package me.aresa.chat

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import com.clerk.api.Clerk
import me.aresa.chat.push.Push
import me.aresa.chat.push.Tap
import me.aresa.chat.ui.Root
import me.aresa.chat.ui.Theme

class MainActivity : ComponentActivity() {
    private var tap by mutableStateOf<Tap?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen().setKeepOnScreenCondition {
            !Clerk.isInitialized.value && Clerk.initializationError.value == null
        }
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        Clerk.attachActivity(this)
        // A screen that is drawn anew must not open the same notice again.
        if (savedInstanceState == null) {
            tap = Push.tapOf(intent)
        }
        setContent {
            Theme { Root(tap) { tap = null } }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        Push.tapOf(intent)?.let { tap = it }
    }
}
