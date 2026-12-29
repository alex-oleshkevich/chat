package me.aresa.chat.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import kotlinx.coroutines.launch
import me.aresa.chat.R
import me.aresa.chat.data.Differences
import me.aresa.chat.data.Message
import me.aresa.chat.data.Words.t
import me.aresa.chat.data.Words.tn

/** Narrower answers cannot be read side by side. */
private val COLUMN = 260.dp
private val BETWEEN = 32.dp

/** The key of a comparison in the list, which stays when another answer is chosen. */
fun comparisonKey(message: Message) = "c${message.comparison?.id}"

/** Several answers to one question: side by side, or one at a time where there is little room. */
@Composable
fun Comparison(
    chat: String,
    /** In the order the models were chosen. */
    answers: List<Message>,
    /** The answer the chat goes on with. */
    picked: Message,
    thinking: Set<Long>,
    isBusy: Boolean,
    isReader: Boolean,
    speaks: Boolean,
    isAlone: Boolean,
    /** Nothing was said after these answers yet. */
    isLast: Boolean,
    /** The message the person has just come to. */
    wanted: Long?,
    list: LazyListState,
    actions: MessageActions,
) {
    val isSettled = !isLast || picked.comparison?.decided == true
    var opened by rememberSaveable { mutableStateOf<Boolean?>(null) }
    // The place of the open answer, because one that is asked for again has another id.
    var current by rememberSaveable { mutableIntStateOf(placeOf(picked)) }
    var isDiffering by rememberSaveable { mutableStateOf(false) }
    var quote by remember { mutableStateOf<Quote?>(null) }
    var isTurning by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val again = remember(actions) { object : MessageActions by actions { override fun retry(message: Message) = actions.again(message) } }
    LaunchedEffect(wanted) {
        val found = answers.find { it.id == wanted && it.id != picked.id }
        if (found != null) {
            opened = true
            current = placeOf(found)
        }
    }

    if (!(opened ?: !isSettled)) {
        Column(Modifier.widthIn(max = 760.dp), Arrangement.spacedBy(6.dp)) {
            Answer(chat, picked, picked.id in thinking, isBusy, isReader, speaks, isAlone, isLast, again)
            val others = answers.size - 1
            Button(tn(others, ":count more answer", ":count more answers"), kind = Kind.PLAIN, icon = R.drawable.columns_2, small = true) {
                opened = true
            }
        }
        return
    }

    val key = comparisonKey(picked)
    val open = answers.find { placeOf(it) == current } ?: picked
    val whole = answers.filter { it.isWhole }
    // The last one that is written is stopped by the button of the composer.
    val mayStop = !isReader && answers.count { it.isGrowing } > 1
    val mayChoose = { answer: Message -> !isReader && !isBusy && answer.content.isNotEmpty() && !answer.isChosen(isSettled) }
    val choose = { answer: Message ->
        opened = null
        current = placeOf(answer)
        quote = null
        actions.pick(answer)
    }
    // Another answer begins where this one does, and not somewhere in its middle.
    val turnTo = { place: Int ->
        scope.launch {
            val top = list.topOf(key)
            isTurning = true
            quote = null
            current = place
            withFrameNanos {}
            withFrameNanos {}
            list.scrollBy((top.coerceAtLeast(0) - list.topOf(key)).toFloat())
            isTurning = false
        }
        Unit
    }

    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val isWide = maxWidth >= COLUMN * answers.size + BETWEEN * (answers.size - 1)
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            val onTop =
                Modifier.zIndex(1f).graphicsLayer {
                    translationY = list.hiddenOf(key).toFloat().coerceAtMost((list.heightOf(key) - size.height).coerceAtLeast(0f))
                }.background(colors.background)
            if (isWide) {
                Row(onTop, Arrangement.spacedBy(BETWEEN)) {
                    for (answer in answers) {
                        Row(
                            Modifier.weight(1f).heightIn(min = 48.dp),
                            Arrangement.spacedBy(8.dp),
                            Alignment.CenterVertically,
                        ) {
                            Heading(answer.modelName.orEmpty(), Modifier.weight(1f), Size.BODY, lines = 1)
                            when {
                                answer.isGrowing && mayStop -> IconButton(R.drawable.square, t("Stop"), small = true) { actions.stop(answer) }
                                answer.isGrowing -> Spinner(16.dp)
                                answer.isChosen(isSettled) -> Chosen()
                                mayChoose(answer) -> Button(t("Choose"), kind = Kind.PLAIN, small = true) { choose(answer) }
                            }
                        }
                    }
                }
                Row(Modifier.between(answers.size, colors.line), Arrangement.spacedBy(BETWEEN)) {
                    for (answer in answers) {
                        Column(Modifier.weight(1f)) {
                            Answer(
                                chat, answer, answer.id in thinking, isBusy, isReader, speaks, isAlone, isLast, again,
                                isBeside = true,
                                quote = quote.takeIf { answer.id == open.id },
                            )
                        }
                    }
                }
            } else {
                Segments(
                    answers.map { placeOf(it) to it.modelName.orEmpty() },
                    placeOf(open),
                    onTop,
                    mark = { place ->
                        val answer = answers.first { placeOf(it) == place }
                        if (answer.isGrowing) Spinner(13.dp) else if (answer.isChosen(isSettled)) Chosen()
                    },
                    onChange = turnTo,
                )
                Column(Modifier.graphicsLayer { alpha = if (isTurning) 0f else 1f }) {
                    Answer(
                        chat, open, open.id in thinking, isBusy, isReader, speaks, isAlone, isLast, again,
                        isBeside = true,
                        quote = quote,
                    )
                }
            }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (!isWide && open.isGrowing && mayStop) {
                    Button(t("Stop"), kind = Kind.PLAIN, icon = R.drawable.square, small = true) { actions.stop(open) }
                }
                if (!isWide && mayChoose(open)) Button(t("Choose"), small = true) { choose(open) }
                if (!isReader && !isBusy && whole.size > 1) {
                    Button(t("Differences"), kind = Kind.PLAIN, small = true) { isDiffering = true }
                }
                if (isSettled) Button(t("Show one answer"), kind = Kind.PLAIN, small = true) { opened = false }
            }
        }
    }
    if (isDiffering) {
        DifferencesSheet(whole, { isDiffering = false }, { actions.differences(it) }) { answer, words ->
            isDiffering = false
            current = placeOf(answer)
            quote = Quote(words)
        }
    }
}

private fun placeOf(answer: Message) = answer.comparison?.place ?: 0

/** Until the person decides, the chat goes on with the first answer, but nobody has chosen it. */
private fun Message.isChosen(isSettled: Boolean) = isSettled && id == comparison?.pickedId && !isGrowing && content.isNotEmpty()

@Composable
private fun Chosen() {
    val label = t("Chosen")
    Sign(R.drawable.check, 16.dp, colors.brand, Modifier.semantics { contentDescription = label })
}

/** Hairlines in the middle between columns of one width. */
private fun Modifier.between(columns: Int, color: Color) =
    drawBehind {
        val gap = BETWEEN.toPx()
        val width = (size.width - gap * (columns - 1)) / columns
        for (column in 1 until columns) {
            val x = column * (width + gap) - gap / 2
            drawLine(color, Offset(x, 0f), Offset(x, size.height), 0.7.dp.toPx())
        }
    }

private fun LazyListState.rowOf(key: Any) = layoutInfo.visibleItemsInfo.find { it.key == key }

private fun LazyListState.heightOf(key: Any) = rowOf(key)?.size ?: 0

/** How far the beginning of an item is below the top of the list. The list is counted from its end. */
private fun LazyListState.topOf(key: Any): Int {
    val item = rowOf(key) ?: return 0

    return layoutInfo.viewportSize.height - layoutInfo.beforeContentPadding - item.offset - item.size
}

private fun LazyListState.hiddenOf(key: Any) = (-topOf(key)).coerceAtLeast(0)

@Composable
private fun DifferencesSheet(
    answers: List<Message>,
    onClose: () -> Unit,
    onLook: suspend (Long) -> Differences?,
    onOpen: (Message, String) -> Unit,
) {
    // An answer asked for again makes the old findings wrong.
    val ids = answers.map { it.id }
    var found by remember(ids) { mutableStateOf<Differences?>(null) }
    LaunchedEffect(ids) {
        found = answers.firstOrNull()?.comparison?.let { onLook(it.id) }
        if (found == null) onClose()
    }

    Sheet(t("Differences"), onClose) {
        val looking = t("Looking for the differences")
        val rows = found?.rows
        when {
            rows == null -> Waiting(Modifier.semantics { contentDescription = looking })
            rows.isEmpty() -> Txt(t("The answers agree."), Modifier.padding(bottom = 12.dp), color = colors.muted)
            else -> for (row in rows) Difference(row, answers, onOpen)
        }
    }
}

@Composable
private fun Difference(row: Differences.Row, answers: List<Message>, onOpen: (Message, String) -> Unit) =
    Card {
        Heading(row.about, Modifier.padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 6.dp), Size.BODY)
        for ((index, said) in row.said.withIndex()) {
            val answer = answers.getOrNull(index) ?: continue
            Row(
                Modifier
                    .fillMaxWidth()
                    .background(if (index + 1 == row.odd) colors.mark else Color.Transparent)
                    .clickable(enabled = said.quote.isNotEmpty(), role = Role.Button) { onOpen(answer, said.quote) }
                    .heightIn(min = 52.dp)
                    .padding(horizontal = 16.dp, vertical = 8.dp),
                Arrangement.spacedBy(12.dp),
                Alignment.CenterVertically,
            ) {
                Column(Modifier.weight(1f)) {
                    Txt(answer.modelName.orEmpty(), size = Size.SMALL, color = colors.muted, lines = 1)
                    Txt(said.words.ifEmpty { "—" })
                }
                if (said.quote.isNotEmpty()) Onward()
            }
        }
    }
