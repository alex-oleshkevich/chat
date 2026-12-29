package me.aresa.chat.ui

import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import kotlinx.coroutines.delay
import me.aresa.chat.R
import me.aresa.chat.data.Api
import me.aresa.chat.data.Mark
import me.aresa.chat.data.Message
import me.aresa.chat.data.SourceText
import me.aresa.chat.data.Words.t
import me.aresa.chat.data.closest
import me.aresa.chat.data.reason
import me.aresa.chat.data.shortDate
import me.aresa.chat.data.tried

data class Cited(
    val message: Message,
    val number: Int,
    /** The words of the answer that rest on this source. */
    val sentence: String,
)

@Composable
fun SourceView(chat: String, cited: Cited, onChange: (Cited) -> Unit, onClose: () -> Unit) {
    val context = LocalContext.current
    val (message, number, sentence) = cited
    val position = message.sources.indexOfFirst { it.number == number }
    var found by remember(message.id, number) { mutableStateOf<Result<SourceText>?>(null) }
    LaunchedEffect(message.id, number) {
        found = tried { Api.get("/chats/$chat/messages/${message.id}/sources/$number") }
    }
    val source = found?.getOrNull()
    val problem = found?.exceptionOrNull()
    val step = { by: Int -> onChange(cited.copy(number = message.sources[position + by].number, sentence = "")) }

    Column(Modifier.fillMaxSize().background(colors.background)) {
        Row(Modifier.padding(start = 20.dp, end = 8.dp, top = 6.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Txt(
                t("Source :number of :total", "number" to position + 1, "total" to message.sources.size),
                Modifier.weight(1f),
                Size.SMALL,
                color = colors.muted,
            )
            IconButton(R.drawable.chevron_left, t("Previous source"), enabled = position > 0) { step(-1) }
            IconButton(R.drawable.chevron_right, t("Next source"), enabled = position in 0 until message.sources.lastIndex) { step(1) }
            IconButton(R.drawable.x, t("Close"), onClick = onClose)
        }
        when {
            problem != null -> Txt(reason(problem), Modifier.padding(20.dp), color = colors.bad)
            source == null -> Waiting()
            else -> {
                val paragraphs = remember(source) { source.text.split('\n').filter { it.isNotBlank() } }
                val best = remember(source, sentence) { closest(paragraphs, sentence) }
                val list = rememberLazyListState()
                LaunchedEffect(source, best) { if (best >= 0) list.scrollToItem(best + 1, -90) else list.scrollToItem(0) }
                SelectionContainer(Modifier.weight(1f)) {
                    LazyColumn(
                        Modifier.fillMaxSize(),
                        list,
                        PaddingValues(start = 20.dp, end = 20.dp, bottom = 24.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        item {
                            Heading(source.title, lines = 6)
                            Txt(
                                "${source.url.toUri().host ?: source.url}, ${shortDate(source.readAt)}",
                                size = Size.SMALL,
                                color = colors.muted,
                            )
                        }
                        itemsIndexed(paragraphs) { index, paragraph ->
                            val isBest = index == best
                            val style = SpanStyle(background = if (isBest) colors.mark else Color.Unspecified)
                            Txt(AnnotatedString(paragraph, style), color = if (isBest) colors.text else colors.muted)
                        }
                    }
                }
                Button(
                    t("Open the site"),
                    Modifier.padding(16.dp).fillMaxWidth(),
                    Kind.PLAIN,
                    R.drawable.globe,
                ) { context.follow(source.url) }
            }
        }
    }
}

/** The questions of the whole chat and the search in it, the part that is not loaded included. */
@Composable
fun Contents(chat: String, onFind: (Long) -> Unit, onClose: () -> Unit) {
    var text by remember { mutableStateOf("") }
    val query = text.trim()
    var found by remember { mutableStateOf<Result<List<Mark>>?>(null) }
    LaunchedEffect(query) {
        if (query.isNotEmpty()) delay(TYPING)
        found = tried { Api.get("/chats/$chat/search?q=${Uri.encode(query)}") }
    }
    val marks = found?.getOrNull()
    val height = LocalWindowInfo.current.containerDpSize.height

    Sheet(
        t("Contents and search in this chat"),
        onClose,
        head = { SearchField(text, t("Find in this chat")) { text = it } },
    ) {
        // The sheet keeps its height while the words are typed.
        Box(Modifier.heightIn(min = height * 0.6f)) {
            val problem = found?.exceptionOrNull()
            when {
                problem != null -> Txt(reason(problem), color = colors.muted)
                marks == null -> Waiting()
                marks.isEmpty() -> Txt(t("Nothing found"), color = colors.muted)
                else ->
                    Card {
                        marks.forEachIndexed { index, mark ->
                            if (index > 0) Rule()
                            ListRow(
                                marked(mark.text),
                                end = { Txt(shortDate(mark.createdAt), size = Size.TINY, color = colors.muted) },
                            ) {
                                onClose()
                                onFind(mark.id)
                            }
                        }
                    }
            }
        }
    }
}
