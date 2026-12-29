package me.aresa.chat.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import me.aresa.chat.R
import me.aresa.chat.data.Fork
import me.aresa.chat.data.Origin
import me.aresa.chat.data.Words.t

/** The chats started from an answer. */
@Composable
fun Forks(forks: List<Fork>) {
    if (forks.isEmpty()) {
        return
    }
    val nav = LocalNav.current
    val label = t("Chats started from here")
    FlowRow(
        Modifier.semantics { contentDescription = label },
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        for (fork in forks) {
            ChatLink(R.drawable.split, fork.title.ifEmpty { t("New chat") }) { nav.chat(fork.uid) }
        }
    }
}

/** The way back to the answer this chat began with. Nothing when the old chat is gone. */
@Composable
fun OriginLink(origin: Origin) {
    val nav = LocalNav.current
    val uid = origin.uid ?: return
    val title = origin.title.orEmpty().ifEmpty { t("New chat") }
    ChatLink(R.drawable.corner_up_left, title, t("Back to :chat", "chat" to title)) { nav.chat(uid, at = origin.messageId) }
}

/** What the model knows of the old chat instead of its messages. */
@Composable
fun Brief(text: String) =
    Column(
        Modifier.fillMaxWidth().background(colors.fill, RoundedCornerShape(20.dp)).padding(16.dp),
        Arrangement.spacedBy(10.dp),
    ) {
        Aside(R.drawable.scissors_line_dashed, t("Brief"))
        Markdown(text)
    }

@Composable
private fun ChatLink(icon: Int, title: String, label: String = title, onClick: () -> Unit) =
    Row(
        Modifier
            .clip(CircleShape)
            .background(colors.fill)
            .clickable(role = Role.Button, onClick = onClick)
            .semantics { contentDescription = label }
            .heightIn(min = 44.dp)
            .padding(horizontal = 16.dp),
        Arrangement.spacedBy(8.dp),
        Alignment.CenterVertically,
    ) {
        Sign(icon, 15.dp, colors.muted)
        Txt(title, size = Size.SMALL, color = colors.muted, lines = 1)
    }
