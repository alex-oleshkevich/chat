package me.aresa.chat.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import me.aresa.chat.R
import me.aresa.chat.data.Words.t
import me.aresa.chat.data.clockText
import me.aresa.chat.data.num
import me.aresa.chat.sound.Speaker

/** Stays over the field for a question while an answer is read aloud. */
@Composable
fun SpeechBar() {
    DisposableEffect(Unit) { onDispose { Speaker.hush() } }
    val speech = Speaker.speech ?: return
    var held by remember { mutableStateOf<Float?>(null) }
    val whole = speech.whole.toFloat()
    val place = held ?: speech.now.toFloat().coerceAtMost(whole)

    Row(
        Modifier
            .padding(bottom = 8.dp)
            .floating(RoundedCornerShape(27.dp))
            .background(colors.card, RoundedCornerShape(27.dp))
            .padding(5.dp),
        Arrangement.spacedBy(2.dp),
        Alignment.CenterVertically,
    ) {
        IconButton(R.drawable.rotate_ccw, t("Back :count seconds", "count" to Speaker.STEP), color = colors.muted) {
            Speaker.skip(-Speaker.STEP)
        }
        IconButton(
            if (speech.isPlaying) R.drawable.pause else R.drawable.play,
            if (speech.isPlaying) t("Pause") else t("Play"),
            color = colors.onPrimary,
            back = colors.primary,
            busy = speech.isPlaying && speech.isLoading,
            onClick = Speaker::toggle,
        )
        IconButton(R.drawable.rotate_cw, t("Forward :count seconds", "count" to Speaker.STEP), color = colors.muted) {
            Speaker.skip(Speaker.STEP)
        }
        Txt(
            clockText(place.toDouble()),
            Modifier.widthIn(min = 38.dp).padding(end = 6.dp),
            Size.TINY,
            color = colors.muted,
            align = TextAlign.End,
        )
        Slider(
            place,
            0f..whole,
            t("Place in the recording"),
            clockText(place.toDouble()),
            Modifier.weight(1f),
            onEnd = {
                held?.let { Speaker.seek(it.toDouble()) }
                held = null
            },
        ) { held = it }
        val speed = num(Speaker.speed.toDouble(), 2)
        val label = t("Speed :speed", "speed" to speed)
        Box(
            Modifier
                .clip(CircleShape)
                .clickable(role = Role.Button) { Speaker.faster() }
                .semantics { contentDescription = label }
                .widthIn(min = 48.dp)
                .heightIn(min = 44.dp),
            Alignment.Center,
        ) { Txt("$speed×", size = Size.SMALL, weight = Weight.MEDIUM, color = colors.muted) }
        IconButton(R.drawable.x, t("Close"), color = colors.muted) { Speaker.hush() }
    }
}
