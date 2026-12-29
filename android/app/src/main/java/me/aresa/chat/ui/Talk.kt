package me.aresa.chat.ui

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import me.aresa.chat.R
import me.aresa.chat.data.Message
import me.aresa.chat.data.Outgoing
import me.aresa.chat.data.Words.t
import me.aresa.chat.sound.Ear
import me.aresa.chat.sound.Speaker

private enum class Phase { LISTENING, WRITING, THINKING, SPEAKING }

/** A conversation by voice: it listens, answers aloud and listens again until the person ends it. */
@Composable
fun Talk(
    chat: String? = null,
    /** The newest answer of the chat. */
    answer: () -> Message? = { null },
    isAnswering: () -> Boolean = { false },
    /** The question was asked on another screen, so the talk begins with its answer. */
    goesOn: Boolean = false,
    onSay: suspend (Outgoing) -> Boolean,
    onStop: () -> Unit = {},
    onClose: () -> Unit,
) {
    val context = LocalContext.current
    val close by rememberUpdatedState(onClose)
    val ear = remember { Ear(context) }
    var phase by remember { mutableStateOf(if (goesOn) Phase.THINKING else Phase.LISTENING) }
    var heard by remember { mutableStateOf("") }
    var loud by remember { mutableFloatStateOf(0f) }

    suspend fun speak(message: Message) {
        // An answer without words, such as a picture alone, has nothing to be read.
        snapshotFlow { answer()?.content?.isNotEmpty() == true || !isAnswering() }.first { it }
        if (answer()?.content.isNullOrEmpty()) {
            return
        }
        Speaker.read("/chats/$chat/messages/${message.id}/voice") { phase = Phase.SPEAKING }
    }

    LaunchedEffect(Unit) {
        attempt {
            Speaker.hush()
            var next = if (goesOn) snapshotFlow(answer).first { it != null } else null
            while (true) {
                next?.let { speak(it) }
                snapshotFlow(isAnswering).first { !it }
                phase = Phase.LISTENING
                val words = ear.hear { phase = Phase.WRITING }
                if (words == null) {
                    Toaster.show(t("Nobody spoke, so the conversation has ended."))
                    break
                }
                heard = words
                phase = Phase.THINKING
                val before = answer()?.id
                if (!onSay(Outgoing(words, aloud = true)) || chat == null) {
                    break
                }
                next = snapshotFlow(answer).first { it != null && it.id != before }
            }
        }
        close()
    }
    LaunchedEffect(Unit) {
        snapshotFlow { answer()?.steps.orEmpty().any { it.isAsking } }.first { it }
        Toaster.show(t("It needs your yes in the chat."))
        close()
    }
    LaunchedEffect(phase) {
        loud = 0f
        while (phase == Phase.LISTENING) {
            loud = (ear.level * 4).coerceAtMost(1f)
            delay(90)
        }
    }
    DisposableEffect(Unit) { onDispose { Speaker.hush() } }

    Dialog(onClose, DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        val view = LocalView.current
        DisposableEffect(view) {
            view.keepScreenOn = true
            onDispose { view.keepScreenOn = false }
        }
        Column(
            Modifier.fillMaxSize().background(colors.background).safeDrawingPadding().padding(24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Column(
                Modifier.weight(1f).widthIn(max = 520.dp),
                Arrangement.spacedBy(44.dp, Alignment.CenterVertically),
                Alignment.CenterHorizontally,
            ) {
                val words =
                    when (phase) {
                        Phase.LISTENING -> t("Listening")
                        Phase.WRITING -> t("One moment")
                        Phase.THINKING -> t("Thinking")
                        Phase.SPEAKING -> t("Tap to interrupt")
                    }
                val size by animateFloatAsState(1 + loud * 0.35f, spring(), label = "loud")
                Box(
                    Modifier
                        .graphicsLayer {
                            scaleX = size
                            scaleY = size
                        }.size(176.dp)
                        .alpha(if (phase == Phase.WRITING || phase == Phase.THINKING) 0.55f else 1f)
                        .clip(CircleShape)
                        .background(if (phase == Phase.SPEAKING) colors.brand else colors.brandMid)
                        .clickable(phase == Phase.SPEAKING || phase == Phase.THINKING, role = Role.Button) {
                            Speaker.hush()
                            if (isAnswering()) onStop()
                        }.semantics { contentDescription = words },
                )
                Column(
                    Modifier.heightIn(min = 110.dp).semantics { liveRegion = LiveRegionMode.Polite },
                    Arrangement.spacedBy(10.dp),
                    Alignment.CenterHorizontally,
                ) {
                    Txt(words, size = Size.TITLE, weight = Weight.BOLD)
                    Txt(heard, color = colors.muted, lines = 3, align = TextAlign.Center)
                }
            }
            Button(t("End the conversation"), kind = Kind.PLAIN, icon = R.drawable.x, onClick = onClose)
        }
    }
}
