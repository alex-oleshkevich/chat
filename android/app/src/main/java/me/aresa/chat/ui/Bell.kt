package me.aresa.chat.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import me.aresa.chat.R
import me.aresa.chat.data.Api
import me.aresa.chat.data.MessagePage
import me.aresa.chat.data.Notice
import me.aresa.chat.data.Step
import me.aresa.chat.data.Store
import me.aresa.chat.data.Words.t
import me.aresa.chat.data.chatOf
import me.aresa.chat.data.reason
import me.aresa.chat.data.shortDate
import me.aresa.chat.data.stepOf
import me.aresa.chat.data.tried

private const val MOST_SEEN = 8

private fun signOf(notice: Notice) =
    when (notice.kind) {
        "answer" -> R.drawable.check_check
        "ask" -> R.drawable.circle_question_mark
        "loop" -> R.drawable.repeat
        "money" -> R.drawable.wallet
        "team" -> R.drawable.users
        else -> R.drawable.bell
    }

/** Stands in the head only while something is new or waits for the person. */
@Composable
fun Bell() {
    val count = Store.news.size
    var isOpen by remember { mutableStateOf(false) }
    if (count > 0) {
        Box {
            IconButton(R.drawable.bell, t(":count new", "count" to count)) { isOpen = true }
            Txt(
                if (count > 99) "99+" else "$count",
                Modifier
                    .align(Alignment.TopEnd)
                    .clearAndSetSemantics {}
                    .border(2.dp, colors.canvas, CircleShape)
                    .padding(2.dp)
                    .background(colors.brand, CircleShape)
                    .padding(horizontal = 5.dp),
                Size.TINY,
                Weight.BOLD,
                colors.onBrand,
            )
        }
    }
    if (isOpen) News { isOpen = false }
}

@Composable
private fun News(onClose: () -> Unit) {
    val nav = LocalNav.current
    val scope = rememberCoroutineScope()
    LaunchedEffect(Unit) { Store.inbox.refresh() }
    val items = Store.inbox.data
    val problem = Store.inbox.problem
    val (waiting, rest) = items.orEmpty().partition { it.needs }
    val fresh = rest.count { it.isNew }
    val visit = { item: Notice ->
        onClose()
        nav.go(item.link, item.title)
    }

    Sheet(
        t("What is new"),
        onClose,
        end = {
            if (fresh > 0) {
                Button(t("Mark all as read"), kind = Kind.PLAIN, small = true) {
                    scope.launch {
                        attempt { Api.send("PUT", "/inbox") }
                        Store.refreshNews()
                    }
                }
            }
        },
    ) {
        if (items == null) {
            if (problem == null) Waiting() else Nothing(R.drawable.bell, reason(problem))
        }
        for (item in waiting) {
            Decision(item) { visit(item) }
        }
        val shown = rest.take(maxOf(fresh, MOST_SEEN))
        if (shown.isNotEmpty()) {
            Card {
                shown.forEachIndexed { index, item ->
                    if (index > 0) Rule(44.dp)
                    Box(Modifier.fillMaxWidth().clickable(role = Role.Button) { visit(item) }.padding(14.dp)) { NoticeWords(item) }
                }
            }
        }
    }
}

@Composable
private fun NoticeWords(item: Notice) {
    val color =
        when {
            item.needs -> colors.attn
            item.isNew -> colors.brand
            else -> colors.muted
        }
    Row(horizontalArrangement = Arrangement.spacedBy(11.dp)) {
        Sign(signOf(item), 18.dp, color, Modifier.padding(top = 2.dp))
        Column(Modifier.weight(1f)) {
            Txt(item.title, weight = if (item.needs || item.isNew) Weight.MEDIUM else Weight.NORMAL)
            if (item.body.isNotEmpty()) {
                Txt(
                    item.body,
                    size = Size.SMALL,
                    color = if (item.needs) colors.text else colors.muted,
                    lines = if (item.needs) 6 else 2,
                )
            }
        }
        Txt(shortDate(item.createdAt), Modifier.padding(top = 3.dp), Size.TINY, color = colors.muted)
    }
}

/** A question of an assistant is answered right here, everything else is opened. */
@Composable
private fun Decision(item: Notice, onVisit: () -> Unit) {
    val scope = rememberCoroutineScope()
    val chat = chatOf(item.link)
    val waits = stepOf(item.reference)
    var step by remember(item.reference) { mutableStateOf<Step?>(null) }
    var isLoading by remember(item.reference) { mutableStateOf(chat != null && waits != null) }
    // The notice holds only the beginning of the words, and a yes is given to all of them.
    LaunchedEffect(item.reference) {
        if (chat != null && waits != null) {
            step =
                tried { Api.get<MessagePage>("/chats/${chat.uid}/messages") }
                    .getOrNull()
                    ?.messages
                    ?.find { it.id == waits.message }
                    ?.steps
                    ?.find { it.callId == waits.call && it.isAsking }
            isLoading = false
        }
    }

    val asking = step
    when {
        isLoading -> Waiting()
        chat != null && waits != null && asking != null ->
            AskCard(chat.uid, waits.message, asking) { scope.launch { Store.refreshNews() } }

        else ->
            Card(back = colors.attnSoft) {
                Column(Modifier.padding(14.dp), Arrangement.spacedBy(12.dp)) {
                    NoticeWords(item)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(t("Open"), small = true, onClick = onVisit)
                        Button(t("Not needed"), kind = Kind.PLAIN, small = true) {
                            scope.launch {
                                attempt { Api.send("PUT", "/inbox/${item.id}") }
                                Store.refreshNews()
                            }
                        }
                    }
                }
            }
    }
}
