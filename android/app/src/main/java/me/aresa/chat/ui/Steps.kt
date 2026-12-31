package me.aresa.chat.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import me.aresa.chat.R
import me.aresa.chat.data.Step
import me.aresa.chat.data.Words.t
import me.aresa.chat.data.Words.tn
import me.aresa.chat.data.stepWords

private val SIGNS =
    mapOf(
        "web_search" to R.drawable.globe,
        "search_folder" to R.drawable.folder_search,
        "search_past" to R.drawable.history,
        "read_page" to R.drawable.book_open,
        "read_file" to R.drawable.file_search,
        "read_earlier" to R.drawable.file_search,
        "look_at_picture" to R.drawable.image,
        "make_image" to R.drawable.image,
        "make_sound" to R.drawable.audio_lines,
        "make_music" to R.drawable.music,
        "make_video" to R.drawable.video,
        "make_pdf" to R.drawable.file_text,
        "create_artifact" to R.drawable.layers,
        "read_artifact" to R.drawable.file_search,
        "edit_artifact" to R.drawable.pencil,
        "remember" to R.drawable.brain,
        "forget" to R.drawable.brain,
        "plan_loop" to R.drawable.repeat,
        "keep_finding" to R.drawable.notebook_pen,
        "run_code" to R.drawable.terminal,
    )

/** What was done for an answer. One step stands by itself, several are folded. */
@Composable
fun Steps(all: List<Step>, isGrowing: Boolean) {
    // A card or a form speaks for itself.
    val steps = all.filter { !it.isAsking && it.tool != "show_form" && it.tool != "show_card" }
    val last = steps.lastOrNull() ?: return
    if (steps.size == 1) {
        StepRow(last)
        return
    }
    var isOpen by rememberSaveable { mutableStateOf(false) }

    Column {
        Row(
            Modifier.clickable(role = Role.Button) { isOpen = !isOpen }.heightIn(min = 40.dp),
            Arrangement.spacedBy(9.dp),
            Alignment.CenterVertically,
        ) {
            if (isGrowing && last.isRunning) Spinner(16.dp, colors.brand)
            Txt(
                if (isGrowing) "${stepWords(last)} ${last.title}" else tn(steps.size, "Done in :count step", "Done in :count steps"),
                Modifier.weight(1f, fill = false),
                Size.SMALL,
                color = colors.muted,
                lines = 1,
            )
            Sign(if (isOpen) R.drawable.chevron_up else R.drawable.chevron_down, 16.dp, colors.muted)
        }
        if (isOpen) {
            Row(Modifier.height(IntrinsicSize.Min).padding(start = 7.dp)) {
                Box(Modifier.width(1.dp).fillMaxHeight().background(colors.line))
                Column(Modifier.padding(start = 14.dp)) {
                    for (step in steps) StepRow(step)
                }
            }
        }
    }
}

/** Tools answer to the model, mostly in JSON. A person needs only the reason of a failure. */
private fun reasonOf(step: Step): String {
    val output = if (step.status == "failed") step.detail?.output?.trim().orEmpty() else ""

    return if (output.startsWith('[') || output.startsWith('{')) "" else output
}

@Composable
private fun StepRow(step: Step) {
    var isOpen by rememberSaveable(step.callId) { mutableStateOf(false) }
    val isFailed = step.status == "failed"
    val why = reasonOf(step)
    val code = step.detail?.code
    val (text, bad) = colors.text to colors.bad
    val words =
        buildAnnotatedString {
            append(stepWords(step))
            if (step.title.isNotEmpty()) withStyle(SpanStyle(text)) { append("  ${step.title}") }
            if (isFailed) withStyle(SpanStyle(bad)) { append("  ${t("did not work")}") }
            if (step.status == "refused") append("  ${t("you said no")}")
        }

    Column(
        Modifier
            .fillMaxWidth()
            .clickable(enabled = why.isNotEmpty() || code != null || step.title.isNotEmpty(), role = Role.Button) { isOpen = !isOpen }
            .padding(vertical = 8.dp),
        Arrangement.spacedBy(6.dp),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(9.dp)) {
            if (step.isRunning) {
                Spinner(16.dp, colors.brand)
            } else {
                val sign = if (isFailed) R.drawable.triangle_alert else SIGNS[step.tool] ?: R.drawable.plug
                Sign(sign, 16.dp, if (isFailed) colors.bad else colors.muted, Modifier.padding(top = 1.5.dp))
            }
            Txt(words, Modifier.weight(1f), Size.SMALL, color = colors.muted, lines = if (isOpen) Int.MAX_VALUE else 2)
        }
        if (isOpen && code != null) {
            Printed(t("Program"), code, colors.text)
            val output = step.detail.output.orEmpty()
            if (!isFailed && output.isNotEmpty()) Printed(t("What it printed"), output, colors.muted)
        }
        if (isOpen && why.isNotEmpty()) {
            Txt(why, Modifier.padding(start = 25.dp), Size.SMALL, color = colors.muted)
        }
    }
}

/** What the model counted with, so that the numbers can be checked. */
@Composable
private fun Printed(label: String, text: String, color: Color) {
    Box(
        Modifier
            .padding(start = 25.dp)
            .fillMaxWidth()
            .background(colors.fill, RoundedCornerShape(12.dp))
            .heightIn(max = 260.dp)
            .semantics { contentDescription = label }
            .verticalScroll(rememberScrollState())
            .padding(12.dp),
    ) { SelectionContainer { Txt(text, size = Size.SMALL, color = color, family = Mono) } }
}
