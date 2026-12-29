package me.aresa.chat.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import kotlinx.coroutines.delay
import me.aresa.chat.data.reason
import me.aresa.chat.data.tried

/** Short words over the page: what has happened, and a way to undo it. */
object Toaster {
    class Note(val text: String, val action: String?, val onAction: () -> Unit)

    var note by mutableStateOf<Note?>(null)
        private set

    /** A window over the page covers the words of the page, so the newest place shows them. */
    val places = mutableStateListOf<Any>()

    fun show(text: String, action: String? = null, onAction: () -> Unit = {}) {
        note = Note(text, action, onAction)
    }

    fun hide() {
        note = null
    }
}

/** Does the work and tells the person when it did not go through. */
suspend fun attempt(work: suspend () -> Unit): Boolean =
    tried { work() }.onFailure { Toaster.show(reason(it)) }.isSuccess

@Composable
fun Toasts(modifier: Modifier = Modifier) {
    val place = remember { Any() }
    DisposableEffect(place) {
        Toaster.places += place
        onDispose { Toaster.places -= place }
    }
    val note = Toaster.note?.takeIf { Toaster.places.lastOrNull() === place } ?: return
    LaunchedEffect(note) {
        delay(if (note.action == null) 4_000 else 6_000)
        Toaster.hide()
    }

    Box(modifier.fillMaxWidth().zIndex(1f).statusBarsPadding().padding(top = 8.dp), Alignment.TopCenter) {
        Row(
            Modifier
                .padding(horizontal = 16.dp)
                .widthIn(max = 480.dp)
                .floating(RoundedCornerShape(22.dp))
                .background(colors.primary, RoundedCornerShape(22.dp))
                .padding(horizontal = 18.dp, vertical = 12.dp)
                .semantics { liveRegion = LiveRegionMode.Polite },
            Arrangement.spacedBy(10.dp),
            Alignment.CenterVertically,
        ) {
            Txt(note.text, Modifier.weight(1f, fill = false), Size.SMALL, color = colors.onPrimary)
            note.action?.let {
                Txt(
                    it,
                    Modifier
                        .clickable(role = Role.Button) {
                            Toaster.hide()
                            note.onAction()
                        }.padding(6.dp),
                    Size.SMALL,
                    Weight.BOLD,
                    colors.onPrimary,
                )
            }
        }
    }
}
