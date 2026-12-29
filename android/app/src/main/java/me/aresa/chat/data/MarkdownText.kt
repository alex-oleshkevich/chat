package me.aresa.chat.data

import org.commonmark.ext.autolink.AutolinkExtension
import org.commonmark.ext.gfm.strikethrough.StrikethroughExtension
import org.commonmark.ext.gfm.tables.TablesExtension
import org.commonmark.node.Code
import org.commonmark.node.HardLineBreak
import org.commonmark.node.HtmlBlock
import org.commonmark.node.HtmlInline
import org.commonmark.node.Node
import org.commonmark.node.Paragraph
import org.commonmark.node.SoftLineBreak
import org.commonmark.node.Text
import org.commonmark.parser.IncludeSourceSpans
import org.commonmark.parser.Parser

private val parser: Parser =
    Parser
        .builder()
        .extensions(listOf(TablesExtension.create(), StrikethroughExtension.create(), AutolinkExtension.create()))
        .includeSourceSpans(IncludeSourceSpans.BLOCKS)
        .build()

/** A paragraph, a list, a table. The same source gives the same block, so a growing answer draws only its last one again. */
class Block(val source: String, val node: Node) {
    override fun equals(other: Any?) = other is Block && other.source == source

    override fun hashCode() = source.hashCode()
}

fun blocksOf(text: String, isGrowing: Boolean = false): List<Block> {
    val source = if (isGrowing) finished(text) else text
    val lines = source.lines()
    val blocks =
        generateSequence(parser.parse(source).firstChild) { it.next }
            .map { node ->
                val spans = node.sourceSpans
                val part = if (spans.isEmpty()) "" else lines.subList(spans.first().lineIndex, spans.last().lineIndex + 1).joinToString("\n")
                Block(part, node)
            }.toList()
    val last = blocks.lastOrNull()

    // Half of a table header still looks like text with bars.
    return if (isGrowing && last?.node is Paragraph && last.source.startsWith("|")) blocks.dropLast(1) else blocks
}

private val LINK = Regex("""!?\[([^\[\]]*)(?:\]\([^()\s]*)?$""")
private val CITE = Regex("""^\d{0,3}$""")
private val PAIRS = listOf("**", "__", "~~", "*", "_")

/** Closes what the model has opened and not closed yet, so half-written words do not show their signs. */
fun finished(text: String): String {
    val start = text.lastIndexOf("\n\n").let { if (it < 0) 0 else it + 2 }
    val fences = Regex("(?m)^\\s*```").findAll(text).count()
    if (fences % 2 == 1) {
        return text
    }
    val before = text.substring(0, start)
    var tail = text.substring(start)
    if (tail.count { it == '`' } % 2 == 1) {
        return "$before$tail`"
    }
    tail = LINK.replace(tail) { found -> if (CITE.matches(found.groupValues[1]) && "](" !in found.value) "" else found.groupValues[1] }

    val plain = tail.replace(Regex("`[^`]*`"), "").replace(Regex("(?m)^\\s*[*+-]\\s"), "")
    var rest = plain
    val open = mutableListOf<Pair<Int, String>>()
    for (sign in PAIRS) {
        val places = Regex(Regex.escape(sign)).findAll(rest).map { it.range.first }.toList()
        val inWord = sign == "_" || sign == "__"
        if (places.size % 2 == 1 && !(inWord && rest.getOrNull(places.last() - 1)?.isLetterOrDigit() == true)) {
            open += places.last() to sign
        }
        rest = rest.replace(sign, " ".repeat(sign.length))
    }
    // What was opened last is closed first. A sign with nothing after it is dropped.
    for ((place, sign) in open.sortedByDescending { it.first }) {
        val end = tail.trimEnd()
        tail = if (end.endsWith(sign) && place + sign.length >= plain.trimEnd().length) end.removeSuffix(sign) else end + sign
    }

    return before + tail
}

fun Node.children() = generateSequence(firstChild) { it.next }

/** The words of a part of the text without its signs. */
fun wordsOf(node: Node): String =
    when (node) {
        is Text -> node.literal
        is Code -> node.literal
        is HtmlInline -> node.literal
        is HtmlBlock -> node.literal
        is SoftLineBreak, is HardLineBreak -> "\n"
        else -> node.children().joinToString("") { wordsOf(it) }
    }
