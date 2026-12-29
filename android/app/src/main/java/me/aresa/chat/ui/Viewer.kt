package me.aresa.chat.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.rememberTransformableState
import androidx.compose.foundation.gestures.transformable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import coil3.compose.AsyncImage
import kotlinx.coroutines.launch
import me.aresa.chat.ChatApp
import me.aresa.chat.R
import me.aresa.chat.data.Api
import me.aresa.chat.data.Words.t

/** A picture of the person. It opens only with their token and then stays on the device. */
@Composable
fun Picture(
    uid: String,
    modifier: Modifier = Modifier,
    label: String? = null,
    isSmall: Boolean = false,
    scale: ContentScale = ContentScale.Crop,
) = AsyncImage(
    "${Api.ROOT}/files/$uid${if (isSmall) "?small=true" else ""}",
    label,
    modifier.background(colors.fill),
    contentScale = scale,
)

@Composable
fun Viewer(uid: String, name: String, onClose: () -> Unit) {
    val nav = LocalNav.current
    val scope = rememberCoroutineScope()
    var isSharing by remember { mutableStateOf(false) }

    Dialog(onClose, DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        Box(Modifier.fillMaxSize().background(colors.background).safeDrawingPadding()) {
            Column {
                Row(Modifier.padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    IconButton(R.drawable.x, t("Close"), onClick = onClose)
                    Txt(name, Modifier.weight(1f), Size.SMALL, Weight.MEDIUM, lines = 1, align = TextAlign.Center)
                    IconButton(R.drawable.share, t("Share"), busy = isSharing) {
                        scope.launch {
                            isSharing = true
                            attempt { ChatApp.copies.shareFile(uid, name) }
                            isSharing = false
                        }
                    }
                }
                Zoomed(uid, name, Modifier.weight(1f).fillMaxWidth())
                Row(Modifier.fillMaxWidth().padding(16.dp), Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally)) {
                    Button(t("Ask about it"), kind = Kind.PLAIN, icon = R.drawable.message_square_plus) {
                        onClose()
                        nav.begin(file = uid, name = name)
                    }
                    Button(t("Edit"), kind = Kind.PLAIN, icon = R.drawable.pencil) {
                        onClose()
                        nav.page("/photo/$uid", name)
                    }
                }
            }
            Toasts()
        }
    }
}

private const val NEAREST = 5f

@Composable
private fun Zoomed(uid: String, name: String, modifier: Modifier) {
    var zoom by remember { mutableFloatStateOf(1f) }
    var shift by remember { mutableStateOf(Offset.Zero) }
    val pinch =
        rememberTransformableState { by, move, _ ->
            zoom = (zoom * by).coerceIn(1f, NEAREST)
            shift = if (zoom == 1f) Offset.Zero else shift + move
        }
    AsyncImage(
        "${Api.ROOT}/files/$uid",
        name,
        modifier
            .clipToBounds()
            .pointerInput(uid) {
                detectTapGestures(onDoubleTap = {
                    zoom = if (zoom > 1f) 1f else 2.5f
                    shift = Offset.Zero
                })
            }.transformable(pinch)
            .graphicsLayer {
                scaleX = zoom
                scaleY = zoom
                translationX = shift.x
                translationY = shift.y
            },
        contentScale = ContentScale.Fit,
    )
}
