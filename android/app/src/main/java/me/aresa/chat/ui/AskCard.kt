package me.aresa.chat.ui

import android.net.Uri
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import me.aresa.chat.data.Api
import me.aresa.chat.data.Labelled
import me.aresa.chat.data.Step
import me.aresa.chat.data.Words.t
import me.aresa.chat.data.capital

suspend fun decide(chat: String, message: Long, call: String, isAllowed: Boolean) =
    attempt { Api.send("PUT", "/chats/$chat/messages/$message/steps/${Uri.encode(call)}", "allowed" to isAllowed) }

/** Shows everything that is going to be sent before the person says yes. */
@Composable
fun AskCard(chat: String, message: Long, step: Step, onDecided: () -> Unit = {}) {
    val ask = step.detail?.ask ?: return
    val scope = rememberCoroutineScope()
    var decided by remember(step.callId) { mutableStateOf<Boolean?>(null) }
    val choose = { isAllowed: Boolean ->
        decided = isAllowed
        scope.launch { if (decide(chat, message, step.callId, isAllowed)) onDecided() else decided = null }
        Unit
    }
    val why =
        listOfNotNull(
            t("This may change or delete something for good.").takeIf { ask.destroys },
            t("Everyone in this chat will see what comes back.").takeIf { ask.seenByAll },
        )

    Card(Modifier.border(0.7.dp, colors.line, RoundedCornerShape(20.dp))) {
        Column(Modifier.padding(16.dp), Arrangement.spacedBy(12.dp)) {
            Heading(ask.title.capital(), lines = 4)
            for (row in ask.rows + Labelled(t("Where it goes"), ask.to)) {
                Rule(0.dp)
                Column {
                    Txt(row.label, size = Size.SMALL, color = colors.muted)
                    SelectionContainer { Txt(row.value) }
                }
            }
            if (why.isNotEmpty()) {
                Txt(why.joinToString(" "), size = Size.SMALL, color = colors.muted)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                val isOpen = decided == null
                Button(t("No"), Modifier.weight(1f), Kind.PLAIN, busy = decided == false, enabled = isOpen) { choose(false) }
                Button(t("Yes, do it"), Modifier.weight(1.4f), busy = decided == true, enabled = isOpen) { choose(true) }
            }
        }
    }
}
