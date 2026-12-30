package me.aresa.chat.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.displayCutoutPadding
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.max
import androidx.lifecycle.compose.LifecycleStartEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.toRoute
import com.clerk.api.Clerk
import com.clerk.api.auth.types.Strategy
import com.clerk.api.network.serialization.ClerkResult
import com.clerk.ui.auth.AuthView
import com.clerk.ui.userprofile.UserProfileView
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import me.aresa.chat.ChatApp
import me.aresa.chat.R
import me.aresa.chat.data.Drafts
import me.aresa.chat.data.Me
import me.aresa.chat.data.Problem
import me.aresa.chat.data.Store
import me.aresa.chat.data.Words
import me.aresa.chat.data.Words.t
import me.aresa.chat.data.chatOf
import me.aresa.chat.data.reason
import me.aresa.chat.data.stepOf
import me.aresa.chat.data.tried
import me.aresa.chat.push.Push
import me.aresa.chat.push.Tap
import me.aresa.chat.sound.Speaker

private const val LEAVE_WITHIN = 8_000L
private val SIGN_IN_HEIGHT = 560.dp

/** False when the person is still signed in. */
suspend fun leave(): Boolean {
    Speaker.hush()
    // The way out must not wait for a network that is away: the address of the phone dies on the phone too.
    withTimeoutOrNull(LEAVE_WITHIN) {
        tried { Push.unregister() }
        tried { Drafts.save() }
    }

    return attempt {
        if (Clerk.auth.signOut() is ClerkResult.Failure) {
            throw Problem(t("No connection. Check the internet and try again."))
        }
    }
}

@Composable
fun Root(tap: Tap?, onTap: () -> Unit) {
    val isReady by Clerk.isInitialized.collectAsStateWithLifecycle()
    val problem by Clerk.initializationError.collectAsStateWithLifecycle()
    val person by Clerk.userFlow.collectAsStateWithLifecycle()
    val known = person?.id

    LaunchedEffect(isReady, known) {
        if (isReady && known == null) {
            ChatApp.instance.forgetPerson()
        }
    }

    Box(Modifier.fillMaxSize().background(colors.canvas)) {
        when {
            !isReady && problem != null ->
                Nothing(R.drawable.cloud_off, t("No connection. Check the internet and try again."), Modifier.align(Alignment.Center)) {
                    Button(t("Try again")) { Clerk.reinitialize() }
                }

            !isReady -> Unit
            known == null -> SignIn()
            else -> key(known) { SignedIn(tap, onTap) }
        }
        Toasts()
    }
}

/** The pages of Clerk do not scroll: a keyboard on a small phone would squeeze the field and push the button away. */
@Composable
private fun SignIn() {
    BoxWithConstraints(Modifier.fillMaxSize().background(colors.background).systemBarsPadding().displayCutoutPadding()) {
        val height = max(maxHeight, SIGN_IN_HEIGHT)
        Box(Modifier.fillMaxSize().imePadding().verticalScroll(rememberScrollState())) {
            AuthView(
                Modifier.fillMaxWidth().height(height),
                preferredEmailStrategy = Strategy.from("email_code"),
                isDismissible = false,
            )
        }
    }
}

@Composable
private fun SignedIn(tap: Tap?, onTap: () -> Unit) {
    LifecycleStartEffect(Unit) {
        Store.wake()
        onStopOrDispose { Store.sleep() }
    }
    val me = Store.me.data
    if (me == null) {
        NotYet()
    } else {
        // Everything is written anew in the language of the person.
        key(Words.language) { Screens(me, tap, onTap) }
    }
}

@Composable
private fun NotYet() {
    val scope = rememberCoroutineScope()
    var isLeaving by remember { mutableStateOf(false) }

    Box(Modifier.fillMaxSize(), Alignment.Center) {
        val problem = Store.me.problem
        if (problem == null) {
            Waiting()
        } else {
            Nothing(R.drawable.cloud_off, reason(problem)) {
                Button(t("Try again")) { Store.me.refresh() }
                Button(t("Sign out"), kind = Kind.PLAIN, busy = isLeaving) {
                    scope.launch {
                        isLeaving = true
                        leave()
                        isLeaving = false
                    }
                }
            }
        }
    }
}

@Composable
private fun Screens(me: Me, tap: Tap?, onTap: () -> Unit) {
    val controller = rememberNavController()
    val nav = remember(controller) { Nav(controller) }
    val wide = isWide

    LaunchedEffect(Unit) { tried { Push.register() } }
    LaunchedEffect(tap) {
        if (tap != null) {
            onTap()
            val (chat, step) = chatOf(tap.link) to stepOf(tap.reference)
            if (tap.answer != null && chat != null && step != null) {
                decide(chat.uid, step.message, step.call, tap.answer)
            }
            nav.go(tap.link)
        }
    }

    CompositionLocalProvider(LocalNav provides nav) {
        Row(Modifier.fillMaxSize()) {
            if (wide) {
                Sidebar(me)
            }
            NavHost(controller, HomePlace, Modifier.weight(1f).background(colors.canvas)) {
                composable<HomePlace> { Home(me) }
                composable<NewPlace> { entry ->
                    val place = entry.toRoute<NewPlace>()
                    key(nav.beginnings) { NewChat(me, place.folder, place.file, place.name) }
                }
                composable<ChatPlace> { entry ->
                    val place = entry.toRoute<ChatPlace>()
                    ChatScreen(me, place.uid, place.talk, place.at)
                }
                composable<WebPlace> { entry ->
                    val place = entry.toRoute<WebPlace>()
                    WebPage(place.path, place.title)
                }
                composable<AccountPlace> { Account(me) }
                composable<AccessPlace> { UserProfileView(onDismiss = nav::back) }
            }
        }
    }
}
