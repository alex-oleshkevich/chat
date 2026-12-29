package me.aresa.chat.ui

import android.net.Uri
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import me.aresa.chat.R
import me.aresa.chat.data.Api
import me.aresa.chat.data.FileCard
import me.aresa.chat.data.Level
import me.aresa.chat.data.Offer
import me.aresa.chat.data.Outline
import me.aresa.chat.data.ResearchSize
import me.aresa.chat.data.Wish
import me.aresa.chat.data.Words
import me.aresa.chat.data.Words.t
import me.aresa.chat.data.Words.tn
import me.aresa.chat.data.closestLevel
import me.aresa.chat.data.levelsOf
import me.aresa.chat.data.percentOf
import me.aresa.chat.data.ready
import me.aresa.chat.data.reason
import me.aresa.chat.data.tried

private const val ASK_WHILE_BUSY = 5_000L
private const val LONGEST_LINE = 200
private const val MOST_ASSUMPTIONS = 3

/** The question a research is about to begin with. */
data class Asked(
    val text: String,
    val files: List<FileCard>,
    /** The chat, unless the question begins one. */
    val chat: String?,
    val isTemporary: Boolean,
    /** The model that writes the report. */
    val writer: Long?,
)

private data class Choice(
    val size: ResearchSize? = null,
    val money: Level = Level.USUAL,
    val time: Level = Level.USUAL,
    val searcher: Long? = null,
    /** Nothing while the server is still making it. */
    val plan: Outline? = null,
)

/** A window closed by accident opens with the same choice, and its plan is not asked from the model again. */
private var left: Pair<Asked, Choice>? = null

private enum class Page { TERMS, OUTLINE, SEARCHER, COST, TIME }

/** What stands between a question and a research: how large it is, what it may take and its plan. */
@Composable
fun ResearchStart(asked: Asked, onClose: () -> Unit, onStart: (Wish) -> Unit) {
    var choice by remember { mutableStateOf(left?.takeIf { it.first == asked }?.second ?: Choice()) }
    var offer by remember { mutableStateOf<Offer?>(null) }
    var problem by remember { mutableStateOf<String?>(null) }
    var page by remember { mutableStateOf(Page.TERMS) }
    var asks by remember { mutableIntStateOf(0) }

    LaunchedEffect(choice.searcher, asks) {
        tried { Api.get<Offer>("/research/offer?${queryOf(asked, choice.searcher)}") }
            .onSuccess {
                offer = it
                problem = null
            }.onFailure { problem = reason(it) }
    }
    LaunchedEffect(offer?.busy != null) {
        // Nobody tells this window that the other research is over.
        while (offer?.busy != null) {
            delay(ASK_WHILE_BUSY)
            asks++
        }
    }
    LaunchedEffect(Unit) {
        if (choice.plan == null) {
            val question = asked.text.ifEmpty { t("Look into the attached files") }
            // Without a plan the model that searches splits the question itself.
            val made =
                tried {
                    Api.ask<Outline>("POST", "/research/plan", "chat" to asked.chat, "content" to question, "temporary" to asked.isTemporary)
                }
            choice = choice.copy(plan = made.getOrDefault(Outline()))
        }
    }

    val size = choice.size ?: offer?.size ?: ResearchSize.SHORT
    val terms = offer?.sizes?.find { it.size == size }
    val refusal = problem ?: offer?.busy ?: terms?.refusal
    val back = { page = Page.TERMS }

    Sheet(
        when (page) {
            Page.TERMS -> t("Deep research")
            Page.OUTLINE -> t("Outline")
            Page.SEARCHER -> t("Researcher")
            Page.COST -> t("Cost")
            Page.TIME -> t("Time")
        },
        {
            left = asked to choice.copy(plan = choice.plan.takeIf { it != Outline() })
            onClose()
        },
        end = { if (page != Page.TERMS) Button(t("Back"), kind = Kind.PLAIN, small = true, onClick = back) },
        footer = {
            if (page == Page.TERMS) {
                refusal?.let { Txt(it, color = colors.muted) }
                Button(t("Begin"), Modifier.fillMaxWidth(), enabled = terms != null && refusal == null) {
                    if (terms != null) {
                        left = null
                        onStart(
                            Wish(
                                size,
                                choice.money,
                                choice.time,
                                offer!!.modelId,
                                terms.shares[choice.money.ordinal],
                                choice.plan?.ready(terms.parts),
                            ),
                        )
                    }
                }
            }
        },
    ) {
        val searchers = offer?.models.orEmpty().map { it.id to it.name }
        val money = terms?.run { levelsOf(shares).map { it to costOf(shares[it.ordinal]) } }.orEmpty()
        val time = terms?.run { levelsOf(minutes).map { it to timeOf(minutes[it.ordinal]) } }.orEmpty()
        val moneyNow = closestLevel(money.map { it.first }, choice.money)
        val timeNow = closestLevel(time.map { it.first }, choice.time)
        when (page) {
            Page.TERMS -> {
                Segments(
                    listOf(
                        ResearchSize.SHORT to t("Short"),
                        ResearchSize.USUAL to t("Usual"),
                        ResearchSize.DETAILED to t("Detailed"),
                    ),
                    size,
                ) { choice = choice.copy(size = it) }
                Card {
                    ListRow(
                        t("Outline"),
                        enabled = choice.plan != null,
                        end = { if (choice.plan == null) Spinner(18.dp) else Onward() },
                    ) { page = Page.OUTLINE }
                    Rule()
                    Term(t("Researcher"), searchers, offer?.modelId) { page = Page.SEARCHER }
                    Rule()
                    Term(t("Cost"), money, moneyNow) { page = Page.COST }
                    Rule()
                    Term(t("Time"), time, timeNow) { page = Page.TIME }
                }
            }

            Page.OUTLINE ->
                PlanEditor(choice.plan ?: Outline(), terms?.parts ?: MOST_ASSUMPTIONS) { choice = choice.copy(plan = it) }

            Page.SEARCHER ->
                Options(searchers, offer?.modelId) {
                    choice = choice.copy(searcher = it)
                    back()
                }

            Page.COST ->
                Options(money, moneyNow) {
                    choice = choice.copy(money = it)
                    back()
                }

            Page.TIME ->
                Options(time, timeNow) {
                    choice = choice.copy(time = it)
                    back()
                }
        }
    }
}

private fun queryOf(asked: Asked, searcher: Long?) =
    listOfNotNull(
        "letters" to asked.text.length,
        "files" to asked.files.joinToString(",") { it.uid },
        asked.chat?.let { "chat" to it },
        asked.writer?.let { "model_id" to it },
        searcher?.let { "researcher_id" to it },
    ).joinToString("&") { (name, value) -> "$name=${Uri.encode("$value")}" }

private fun costOf(share: Long) = t("up to :percent% of the plan", "percent" to percentOf(share, Words.locale))

private fun timeOf(minutes: Long) = tn(minutes.toInt(), "up to :count minute", "up to :count minutes")

/** One of the terms with its value. A press opens its list. */
@Composable
private fun <T> Term(name: String, options: List<Pair<T, String>>, value: T?, onOpen: () -> Unit) =
    ListRow(
        name,
        // An empty line keeps the height until the server answers.
        detail = options.find { it.first == value }?.second ?: " ",
        enabled = options.size > 1,
        end = { if (options.size > 1) Onward() },
        onClick = onOpen,
    )

@Composable
private fun <T> Options(options: List<Pair<T, String>>, value: T?, onChoose: (T) -> Unit) =
    Card {
        options.forEachIndexed { index, (key, name) ->
            if (index > 0) Rule()
            ListRow(name, selected = key == value, end = { Tick(key == value) }) { onChoose(key) }
        }
    }

@Composable
private fun PlanEditor(plan: Outline, most: Int, onChange: (Outline) -> Unit) {
    // What a smaller size does not take stays for the case of a larger one.
    val rest = plan.parts.drop(most)
    Lines(t("Part"), t("Add a part"), plan.parts.take(most), most, isSorted = true) { onChange(plan.copy(parts = it + rest)) }
    Heading(t("Assumptions"), Modifier.padding(start = 4.dp, top = 8.dp), Size.SMALL, Weight.MEDIUM, colors.muted)
    Lines(t("Assumptions"), t("Add"), plan.assumptions, MOST_ASSUMPTIONS) { onChange(plan.copy(assumptions = it)) }
}

@Composable
private fun Lines(
    label: String,
    add: String,
    lines: List<String>,
    most: Int,
    isSorted: Boolean = false,
    onChange: (List<String>) -> Unit,
) {
    var isAdded by remember { mutableStateOf(false) }
    val focus = remember { FocusRequester() }
    LaunchedEffect(lines.size) {
        if (isAdded) focus.requestFocus()
        isAdded = false
    }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        lines.forEachIndexed { index, line ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Field(
                    line,
                    if (isSorted) "$label ${index + 1}" else label,
                    Modifier.weight(1f).then(if (index == lines.lastIndex) Modifier.focusRequester(focus) else Modifier),
                    LONGEST_LINE,
                    singleLine = false,
                ) { typed -> onChange(lines.toMutableList().also { it[index] = typed.replace('\n', ' ') }) }
                if (isSorted) {
                    IconButton(R.drawable.chevron_up, t("Move up"), small = true, enabled = index > 0) {
                        onChange(lines.toMutableList().also { it.add(index - 1, it.removeAt(index)) })
                    }
                }
                IconButton(R.drawable.x, t("Remove"), small = true) { onChange(lines.filterIndexed { at, _ -> at != index }) }
            }
        }
        if (lines.size < most) {
            Button(add, kind = Kind.PLAIN, icon = R.drawable.plus, small = true) {
                isAdded = true
                onChange(lines + "")
            }
        }
    }
}
