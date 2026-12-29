package me.aresa.chat.ui

import android.content.ClipData
import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.toClipEntry
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import me.aresa.chat.R
import me.aresa.chat.data.Block
import me.aresa.chat.data.Words.t
import me.aresa.chat.data.blocksOf
import me.aresa.chat.data.children
import me.aresa.chat.data.placeOf
import me.aresa.chat.data.wordsOf
import org.commonmark.ext.gfm.strikethrough.Strikethrough
import org.commonmark.ext.gfm.tables.TableBlock
import org.commonmark.node.BlockQuote
import org.commonmark.node.BulletList
import org.commonmark.node.Code
import org.commonmark.node.Emphasis
import org.commonmark.node.FencedCodeBlock
import org.commonmark.node.HardLineBreak
import org.commonmark.node.HtmlInline
import org.commonmark.node.Image
import org.commonmark.node.IndentedCodeBlock
import org.commonmark.node.Link
import org.commonmark.node.Node
import org.commonmark.node.OrderedList
import org.commonmark.node.SoftLineBreak
import org.commonmark.node.StrongEmphasis
import org.commonmark.node.Text
import org.commonmark.node.ThematicBreak
import org.commonmark.node.Heading as Headline

/** Called with the number of a source and the words that rest on it. */
typealias Cite = (Int, String) -> Unit

/** The only addresses that may be opened, or null when any may. */
private val LocalLinks = compositionLocalOf<Set<String>?> { null }

/** Words of the text to light and to go to. Only the first place that says them counts. */
class Quote(val words: String) {
    private var isFound = false

    fun placeIn(text: String) = if (isFound) null else placeOf(text, words)?.also { isFound = true }
}

private val LocalQuote = compositionLocalOf<Quote?> { null }

@Composable
fun Markdown(
    text: String,
    isGrowing: Boolean = false,
    onCite: Cite? = null,
    links: Set<String>? = null,
    quote: Quote? = null,
) {
    val blocks = remember(text, isGrowing) { blocksOf(text, isGrowing) }
    CompositionLocalProvider(LocalLinks provides links, LocalQuote provides quote) {
        SelectionContainer {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                for (block in blocks) BlockView(block, onCite)
            }
        }
    }
}

/** Drawn again only when its own source changes. */
@Composable
private fun BlockView(block: Block, onCite: Cite?) = Part(block.node, onCite)

@Composable
private fun Part(node: Node, onCite: Cite?) {
    when (node) {
        is Headline ->
            Words(
                node,
                onCite,
                Modifier.padding(top = 6.dp).semantics { heading() },
                if (node.level <= 2) Size.TITLE else Size.BODY,
                Weight.BOLD,
            )

        is BulletList -> Points(node, onCite) { "•" }
        is OrderedList -> Points(node, onCite) { "${(node.markerStartNumber ?: 1) + it}." }
        is BlockQuote ->
            Row(Modifier.height(IntrinsicSize.Min)) {
                Box(Modifier.width(3.dp).fillMaxHeight().background(colors.brandMid))
                Column(Modifier.padding(start = 12.dp), Arrangement.spacedBy(8.dp)) {
                    for (child in node.children()) Part(child, onCite)
                }
            }

        is FencedCodeBlock -> CodeView(node.literal.trimEnd('\n'), node.info.orEmpty().trim().substringBefore(' '))
        is IndentedCodeBlock -> CodeView(node.literal.trimEnd('\n'), "")
        is TableBlock -> TableView(node, onCite)
        is ThematicBreak -> Rule(0.dp, Modifier.padding(vertical = 6.dp))
        else -> Words(node, onCite)
    }
}

@Composable
private fun Points(list: Node, onCite: Cite?, mark: (Int) -> String) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        list.children().forEachIndexed { index, item ->
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Txt(mark(index), Modifier.widthIn(min = 16.dp), color = colors.muted)
                Column(Modifier.weight(1f), Arrangement.spacedBy(6.dp)) {
                    for (child in item.children()) Part(child, onCite)
                }
            }
        }
    }
}

@Composable
private fun Words(
    node: Node,
    onCite: Cite?,
    modifier: Modifier = Modifier,
    size: Size = Size.BODY,
    weight: Weight = Weight.NORMAL,
    color: Color = colors.text,
) {
    val text = inline(node, onCite)
    val quote = LocalQuote.current
    val place = remember(text, quote) { quote?.placeIn(text.text) }
    if (place == null) {
        Txt(text, modifier, size, weight, color)
        return
    }
    val here = remember { BringIntoViewRequester() }
    val room = with(LocalDensity.current) { ROOM_AROUND.toPx() }
    LaunchedEffect(quote) { here.bringIntoView(Rect(0f, -room, 1f, room)) }
    val lit = SpanStyle(background = colors.mark)
    Txt(
        buildAnnotatedString {
            append(text)
            addStyle(lit, place.first, place.last + 1)
        },
        modifier.bringIntoViewRequester(here),
        size,
        weight,
        color,
    )
}

/** What stands over a quote must not cover it. */
private val ROOM_AROUND = 140.dp

private val CITED = Regex("""\[(\d{1,3})]""")

@Composable
private fun inline(node: Node, onCite: Cite?): AnnotatedString {
    val context = LocalContext.current
    val colors = colors
    val links = LocalLinks.current

    return remember(node, onCite, colors, links) { Inline(context, colors, onCite, links, wordsOf(node)).of(node) }
}

private class Inline(
    val context: Context,
    val colors: Colors,
    val onCite: Cite?,
    val links: Set<String>?,
    val sentence: String,
) {
    private val linked = TextLinkStyles(SpanStyle(color = colors.brand))
    private val cited =
        TextLinkStyles(
            SpanStyle(colors.brand, 12.5.sp, FontWeight.Medium, background = colors.brandSoft),
        )

    fun of(node: Node) = buildAnnotatedString { all(node) }

    private fun AnnotatedString.Builder.all(node: Node) = node.children().forEach { one(it) }

    private fun AnnotatedString.Builder.one(node: Node) {
        when (node) {
            is Text -> words(node.literal)
            is SoftLineBreak, is HardLineBreak -> append('\n')
            is StrongEmphasis -> withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { all(node) }
            is Emphasis -> withStyle(SpanStyle(fontStyle = FontStyle.Italic)) { all(node) }
            is Strikethrough -> withStyle(SpanStyle(textDecoration = TextDecoration.LineThrough)) { all(node) }
            is Code -> withStyle(SpanStyle(fontFamily = Mono, background = colors.fill)) { append(node.literal) }
            is HtmlInline -> append(node.literal)
            is Link -> link(node.destination) { all(node) }
            // A remote picture would tell its server that this answer was opened, so it stays a link.
            is Image -> link(node.destination) { append(wordsOf(node).ifEmpty { node.destination }) }
            else -> all(node)
        }
    }

    /** A page may talk the model into a link that carries away what it knows, so a report links only to its sources. */
    private fun AnnotatedString.Builder.link(address: String, content: AnnotatedString.Builder.() -> Unit) {
        if (links != null && address !in links) return content()
        withLink(LinkAnnotation.Clickable("link", linked) { context.follow(address) }) { content() }
    }

    /** Sources are marked only in answers that have them. */
    private fun AnnotatedString.Builder.words(text: String) {
        if (onCite == null) {
            append(text)
            return
        }
        var from = 0
        for (found in CITED.findAll(text)) {
            append(text.substring(from, found.range.first))
            val number = found.groupValues[1]
            withLink(LinkAnnotation.Clickable("cite", cited) { onCite(number.toInt(), sentence) }) { append("\u2009$number\u2009") }
            from = found.range.last + 1
        }
        append(text.substring(from))
    }
}

@Composable
private fun CodeView(text: String, language: String) {
    Column(Modifier.fillMaxWidth().background(colors.fill, RoundedCornerShape(14.dp))) {
        Row(Modifier.padding(start = 14.dp), verticalAlignment = Alignment.CenterVertically) {
            Txt(language, Modifier.weight(1f), Size.TINY, color = colors.muted)
            CopyButton(text)
        }
        Box(Modifier.horizontalScroll(rememberScrollState()).padding(start = 14.dp, end = 14.dp, bottom = 14.dp)) {
            androidx.compose.material3.Text(
                text,
                color = colors.text,
                style = styleOf(Size.BODY, family = Mono).copy(fontSize = 13.sp, lineHeight = 19.sp),
                softWrap = false,
            )
        }
    }
}

@Composable
fun CopyButton(text: String) {
    val clipboard = LocalClipboard.current
    val scope = rememberCoroutineScope()
    var isCopied by remember { mutableStateOf(false) }
    IconButton(
        if (isCopied) R.drawable.check else R.drawable.copy,
        if (isCopied) t("Copied") else t("Copy"),
        small = true,
    ) {
        scope.launch {
            clipboard.setClipEntry(ClipData.newPlainText("", text).toClipEntry())
            isCopied = true
            delay(1_500)
            isCopied = false
        }
    }
}

private const val LETTER = 8.4f

@Composable
private fun TableView(table: Node, onCite: Cite?) {
    val rows = remember(table) { table.children().flatMap { it.children() }.map { it.children().toList() }.toList() }
    val widths =
        remember(rows) {
            rows.firstOrNull().orEmpty().indices.map { column ->
                val longest = rows.maxOf { row -> row.getOrNull(column)?.let { wordsOf(it).length } ?: 0 }
                (longest * LETTER + 24).coerceIn(56f, 240f)
            }
        }
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val spare = ((maxWidth.value - widths.sum()) / widths.size.coerceAtLeast(1)).coerceAtLeast(0f)
        Column(Modifier.horizontalScroll(rememberScrollState())) {
            rows.forEachIndexed { index, row ->
                Row(verticalAlignment = Alignment.Top) {
                    widths.forEachIndexed { column, width ->
                        Box(Modifier.width((width + spare).dp).padding(end = 8.dp, top = 8.dp, bottom = 8.dp)) {
                            row.getOrNull(column)?.let {
                                Words(
                                    it,
                                    onCite,
                                    size = Size.SMALL,
                                    weight = if (column == 0 && index > 0) Weight.MEDIUM else Weight.NORMAL,
                                    color = if (index == 0) colors.muted else colors.text,
                                )
                            }
                        }
                    }
                }
                Box(Modifier.width((widths.sum() + spare * widths.size).dp).height(0.7.dp).background(colors.line))
            }
        }
    }
}
