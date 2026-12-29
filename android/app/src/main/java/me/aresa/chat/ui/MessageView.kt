package me.aresa.chat.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import me.aresa.chat.ChatApp
import me.aresa.chat.R
import me.aresa.chat.cards.Sound
import me.aresa.chat.cards.StepCards
import me.aresa.chat.data.Depth
import me.aresa.chat.data.Differences
import me.aresa.chat.data.FileCard
import me.aresa.chat.data.Fork
import me.aresa.chat.data.ForkKind
import me.aresa.chat.data.Labelled
import me.aresa.chat.data.Message
import me.aresa.chat.data.Words.t
import me.aresa.chat.data.Words.tn
import me.aresa.chat.data.dayTime
import me.aresa.chat.data.problemWords
import me.aresa.chat.data.shortDate
import me.aresa.chat.sound.Speaker

/** What can be done from a message. One for the whole chat, so that words do not draw every message again. */
interface MessageActions {
    fun cite(message: Message, number: Int, sentence: String)

    fun show(picture: FileCard)

    fun openVersion(id: Long)

    fun edit(message: Message)

    fun retry(message: Message)

    fun retryWith(message: Message)

    fun goOn()

    /** Another research on the same question that begins with what this one has found. */
    fun researchOn(message: Message)

    /** Ends the search of a research and asks for its report. */
    suspend fun writeUp(message: Message): Boolean

    fun stop(message: Message)

    /** The chat goes on with this answer of a comparison. */
    fun pick(message: Message)

    /** Asks the same model again, and the new answer stands in the place of this one. */
    fun again(message: Message)

    suspend fun differences(comparison: Long): Differences?

    val mayFork: Boolean

    /** The answer a new chat is being made from. */
    val forking: Long?

    fun forksOf(message: Message): List<Fork>

    fun fork(message: Message, kind: ForkKind)
}

@Composable
fun MessageView(
    chat: String,
    message: Message,
    isThinking: Boolean,
    isBusy: Boolean,
    isReader: Boolean,
    isMine: Boolean,
    speaks: Boolean,
    /** The person has just come here from the contents or the search. */
    isFound: Boolean,
    /** No other model can answer. */
    isAlone: Boolean,
    isLast: Boolean,
    /** The task that made this chat. */
    task: String?,
    actions: MessageActions,
) {
    val lit = if (isFound) Modifier.background(colors.brandSoft, RoundedCornerShape(20.dp)).padding(10.dp) else Modifier
    Box(lit.fillMaxWidth()) {
        when {
            message.byTask -> TaskLine(message.createdAt, task)
            message.isQuestion -> Question(message, isMine, isBusy, actions)
            else -> Answer(chat, message, isThinking, isBusy, isReader, speaks, isAlone, isLast, actions)
        }
    }
}

/** Stands instead of the words of the task, which are the same in every run. */
@Composable
private fun TaskLine(at: Long, task: String?) {
    val nav = LocalNav.current
    val way = if (task == null) Modifier else Modifier.clickable(role = Role.Button) { nav.go("/loops/$task", t("Task")) }
    Row(way.heightIn(min = 44.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
        Sign(R.drawable.repeat, 16.dp, colors.muted)
        Txt(dayTime(at), size = Size.SMALL, color = colors.muted)
        if (task != null) Sign(R.drawable.chevron_right, 16.dp, colors.muted)
    }
}

@Composable
private fun Question(message: Message, isMine: Boolean, isBusy: Boolean, actions: MessageActions) {
    val side = if (isMine) Alignment.End else Alignment.Start
    Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(4.dp), side) {
        if (!isMine) {
            Txt("${message.author ?: "?"}, ${shortDate(message.createdAt)}", size = Size.TINY, color = colors.muted)
        }
        Asked(
            message.content,
            message.files,
            message.form?.answers.orEmpty(),
            message.skill,
            message.depth,
            message.pointed?.name.orEmpty(),
            actions::show,
        )
        Row(verticalAlignment = Alignment.CenterVertically) {
            Versions(message, isBusy, actions::openVersion)
            if (message.content.isNotEmpty()) CopyButton(message.content)
            if (isMine && message.form == null) {
                IconButton(R.drawable.pencil, t("Edit"), small = true, enabled = !isBusy) { actions.edit(message) }
            }
        }
    }
}

@Composable
fun Asked(
    text: String,
    files: List<FileCard>,
    answers: List<Labelled> = emptyList(),
    skill: String? = null,
    depth: Depth = Depth.USUAL,
    /** The part of an artifact the question is about. */
    pointed: String = "",
    onPicture: (FileCard) -> Unit = {},
) {
    val (pictures, others) = files.partition { it.isPicture }
    Column(Modifier.fillMaxWidth(0.88f), Arrangement.spacedBy(6.dp), Alignment.End) {
        if (!skill.isNullOrEmpty()) Txt(skill, size = Size.SMALL, color = colors.muted)
        DepthNote(depth)
        if (pictures.isNotEmpty()) {
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.End),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                for (file in pictures) {
                    Picture(
                        file.uid,
                        Modifier.size(120.dp).clip(RoundedCornerShape(16.dp)).clickable(role = Role.Image) { onPicture(file) },
                        file.name,
                        isSmall = true,
                    )
                }
            }
        }
        for (file in others) FileChip(file.name)
        if (pointed.isNotEmpty()) Aside(R.drawable.mouse_pointer_click, pointed)
        val bubble =
            Modifier
                .background(colors.fill, RoundedCornerShape(20.dp, 20.dp, 6.dp, 20.dp))
                .padding(horizontal = 16.dp, vertical = 10.dp)
        if (answers.isNotEmpty()) {
            Column(bubble, Arrangement.spacedBy(6.dp)) {
                for ((label, value) in answers) {
                    Txt(label, size = Size.SMALL, color = colors.muted)
                    Txt(value)
                }
            }
        } else if (text.isNotEmpty()) {
            Box(bubble) { SelectionContainer { Txt(text) } }
        }
    }
}

@Composable
fun Answer(
    chat: String,
    message: Message,
    isThinking: Boolean,
    isBusy: Boolean,
    isReader: Boolean,
    speaks: Boolean,
    isAlone: Boolean,
    isLast: Boolean,
    actions: MessageActions,
    /** One of several answers: its model stands above it, and only what helps to compare stands below. */
    isBeside: Boolean = false,
    quote: Quote? = null,
) {
    val nav = LocalNav.current
    val isGrowing = message.isGrowing
    // One function for the whole life of the answer, or every block would be drawn again with every word.
    val latest by rememberUpdatedState(message)
    val cite: Cite = remember(actions) { { number, sentence -> actions.cite(latest, number, sentence) } }
    val links = message.links.let { remember(it) { it } }

    Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(10.dp)) {
        Steps(message.steps, isGrowing)
        if (isGrowing && message.research?.state == "searching") Searching(message, message.research, isReader, actions)
        if (message.content.isNotEmpty()) {
            Markdown(message.content, isGrowing, cite.takeIf { message.sources.isNotEmpty() }, links, quote)
        }
        for (file in message.files) MadeFile(file, actions::show)
        for (video in message.videos) {
            Made(R.drawable.video, if (video.failed) t("The video did not work out") else t("The video is being made"))
        }
        for (link in message.artifacts.associateBy { it.uid }.values) {
            val detail = if (link.number > 1) t("version :number", "number" to link.number) else null
            Made(R.drawable.layers, link.title, detail) { nav.page("/a/${link.uid}", link.title) }
        }
        StepCards(message.steps, message.id)
        if (!isGrowing && (message.screens.isNotEmpty() || message.steps.any { it.detail?.form != null })) {
            Button(t("Continue on the site"), kind = Kind.PLAIN, small = true) { nav.page("/c/$chat") }
        }
        if (isGrowing) {
            for (step in message.steps.filter { it.isAsking }) AskCard(chat, message.id, step)
            val isWorking = message.steps.any { it.isRunning || it.isAsking }
            if (!isWorking && (message.content.isEmpty() || isThinking)) Thinking(isThinking)
        } else {
            val problem = problemWords(message, isAlone) ?: t("The report is incomplete.").takeIf { message.goesOn }
            problem?.let { ProblemCard(it, message, isBusy, isAlone || isBeside, isLast, actions) }
            if (!isBeside || message.content.isNotEmpty() || message.sources.isNotEmpty()) {
                Foot(chat, message, isBusy, speaks, isBeside, actions)
            }
        }
        if (!isBeside) Forks(actions.forksOf(message))
        message.summary?.let { Summary(it) }
    }
}

/** How far a research is, and a way to have its report now. */
@Composable
private fun Searching(message: Message, research: Message.Research, isReader: Boolean, actions: MessageActions) {
    val scope = rememberCoroutineScope()
    var isAsked by remember(message.id) { mutableStateOf(false) }
    val parts = research.parts ?: 0
    FlowRow(
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
        itemVerticalAlignment = Alignment.CenterVertically,
    ) {
        if (parts > 0) {
            val part = ((research.part ?: 0) + 1).coerceAtMost(parts)
            Txt(t("Part :part of :parts", "part" to part, "parts" to parts), size = Size.SMALL, color = colors.muted)
        }
        if (!isReader) {
            Button(t("Enough, write the report"), kind = Kind.PLAIN, small = true, busy = isAsked) {
                isAsked = true
                scope.launch { isAsked = actions.writeUp(message) }
            }
        }
    }
}

@Composable
private fun MadeFile(file: FileCard, onPicture: (FileCard) -> Unit) {
    val nav = LocalNav.current
    val scope = rememberCoroutineScope()
    when (file.kind) {
        "image" ->
            Picture(
                file.uid,
                Modifier
                    .widthIn(max = 420.dp)
                    .fillMaxWidth()
                    .aspectRatio((file.width ?: 1).coerceAtLeast(1).toFloat() / (file.height ?: 1).coerceAtLeast(1))
                    .clip(RoundedCornerShape(18.dp))
                    .clickable(role = Role.Image) { onPicture(file) },
                file.name,
            )

        "audio" -> Sound(file.uid, file.name)
        "video" -> Made(R.drawable.video, file.name) { nav.page("/video/${file.uid}", file.name) }
        else ->
            Made(R.drawable.file_text, file.name) {
                scope.launch { attempt { ChatApp.copies.shareFile(file.uid, file.name) } }
            }
    }
}

@Composable
private fun ProblemCard(
    words: String,
    message: Message,
    isBusy: Boolean,
    isAlone: Boolean,
    isLast: Boolean,
    actions: MessageActions,
) {
    Column(
        // A plain button would be lost on a gray card, so only a failure has one.
        if (message.isFailed) Modifier.background(colors.badSoft, RoundedCornerShape(16.dp)).padding(14.dp) else Modifier,
        Arrangement.spacedBy(10.dp),
    ) {
        Txt(words, size = Size.SMALL, color = if (message.isFailed) colors.bad else colors.muted)
        if (message.goesOn) {
            Button(t("Continue"), kind = Kind.PLAIN, icon = R.drawable.telescope, small = true, enabled = !isBusy) {
                actions.researchOn(message)
            }
        } else if (message.isCut && isLast) {
            Button(t("Continue"), kind = Kind.PLAIN, small = true, enabled = !isBusy, onClick = actions::goOn)
        }
        if (message.isBroken) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(t("Try again"), kind = Kind.PLAIN, small = true, enabled = !isBusy) { actions.retry(message) }
                if (!isAlone) {
                    Button(t("Ask another model"), kind = Kind.PLAIN, small = true, enabled = !isBusy) { actions.retryWith(message) }
                }
            }
        }
    }
}

@Composable
private fun Foot(chat: String, message: Message, isBusy: Boolean, speaks: Boolean, isBeside: Boolean, actions: MessageActions) {
    val other = message.standsInFor?.takeUnless { message.isFailed }
    val model = message.modelName.orEmpty()
    val hasWords = message.content.isNotEmpty()
    // The first icon stands under the first letter of the answer, without the room around it.
    val inset = if (isBeside && message.sources.isEmpty()) (-9).dp else 0.dp
    Row(
        Modifier.fillMaxWidth().heightIn(min = 36.dp).offset(x = inset),
        Arrangement.spacedBy(4.dp),
        Alignment.CenterVertically,
    ) {
        if (!isBeside) {
            Txt(
                if (other == null) model else t(":model answered, :other was silent", "model" to model, "other" to other),
                Modifier.weight(1f, fill = false),
                Size.TINY,
                color = colors.muted,
                lines = 1,
            )
        }
        if (message.sources.isNotEmpty()) {
            Row(
                Modifier
                    .clickable(role = Role.Button) { actions.cite(message, message.sources.first().number, "") }
                    .heightIn(min = 36.dp)
                    .padding(horizontal = 4.dp),
                Arrangement.spacedBy(4.dp),
                Alignment.CenterVertically,
            ) {
                Sign(R.drawable.globe, 13.dp, colors.muted)
                Txt(tn(message.sources.size, ":count source", ":count sources"), size = Size.TINY, color = colors.muted, lines = 1)
            }
        }
        if (!isBeside) Spacer(Modifier.weight(0.01f))
        if (!isBeside) Versions(message, isBusy, actions::openVersion)
        if (hasWords) CopyButton(message.content)
        if (hasWords && !isBeside && speaks) Aloud("/chats/$chat/messages/${message.id}/voice")
        if (!message.isBroken && !isBeside) {
            IconButton(R.drawable.refresh_cw, t("Another answer"), small = true, enabled = !isBusy) { actions.retryWith(message) }
        }
        if (!isBeside) Takeaway(chat, message, actions)
    }
}

@Composable
private fun Aloud(path: String) {
    val isSounding = Speaker.speech?.path == path
    IconButton(
        R.drawable.volume_2,
        t("Read aloud"),
        color = if (isSounding) colors.brand else colors.muted,
        small = true,
        selected = isSounding,
    ) { if (isSounding) Speaker.hush() else Speaker.open(path) }
}

private val FORMATS = listOf("pdf" to "PDF", "docx" to "Word", "md" to "Markdown")

private enum class Leaving { ALL, FORMAT }

/** What leaves the chat: a new one that begins here, or a file. */
@Composable
private fun Takeaway(chat: String, message: Message, actions: MessageActions) {
    val scope = rememberCoroutineScope()
    var choice by remember { mutableStateOf<Leaving?>(null) }
    var isSaving by remember { mutableStateOf(false) }
    val hasWords = message.content.isNotEmpty()
    val mayFork = actions.mayFork && (hasWords || !message.isBroken)
    val isForking = actions.forking == message.id
    if (mayFork) {
        IconButton(
            R.drawable.ellipsis,
            if (isForking) t("Preparing the new chat") else t("More"),
            small = true,
            busy = isForking || isSaving,
        ) { choice = Leaving.ALL }
    } else if (hasWords) {
        IconButton(R.drawable.file_down, t("Save as a file"), small = true, busy = isSaving) { choice = Leaving.FORMAT }
    }

    when (choice) {
        null -> {}
        Leaving.ALL ->
            Sheet(t("More"), { choice = null }) {
                val fork = { kind: ForkKind ->
                    choice = null
                    actions.fork(message, kind)
                }
                Card {
                    val isFree = actions.forking == null
                    val color = if (isFree) colors.text else colors.muted
                    ListRow(t("Continue in a new chat"), icon = R.drawable.messages_square, color = color, enabled = isFree) {
                        fork(ForkKind.MESSAGES)
                    }
                    Rule(48.dp)
                    ListRow(t("New chat with a brief"), icon = R.drawable.scissors_line_dashed, color = color, enabled = isFree) {
                        fork(ForkKind.BRIEF)
                    }
                    if (hasWords) {
                        Rule(48.dp)
                        ListRow(t("Save as a file"), icon = R.drawable.file_down, end = { Onward() }) { choice = Leaving.FORMAT }
                    }
                }
            }

        Leaving.FORMAT ->
            Sheet(t("Save as a file"), { choice = null }) {
                Card {
                    for ((format, name) in FORMATS) {
                        if (format != FORMATS.first().first) Rule(48.dp)
                        ListRow(name, icon = R.drawable.file_text) {
                            choice = null
                            scope.launch {
                                isSaving = true
                                attempt { ChatApp.copies.shareAnswer(chat, message.id, format) }
                                isSaving = false
                            }
                        }
                    }
                }
            }
    }
}

/** What the model knows of a chat that it no longer reads whole. */
@Composable
private fun Summary(text: String) {
    var isOpen by rememberSaveable { mutableStateOf(false) }
    Column {
        Rule(0.dp)
        Row(
            Modifier.fillMaxWidth().clickable(role = Role.Button) { isOpen = !isOpen }.heightIn(min = 48.dp),
            Arrangement.spacedBy(7.dp),
            Alignment.CenterVertically,
        ) {
            Sign(R.drawable.chevron_right, 15.dp, colors.muted, Modifier.rotate(if (isOpen) 90f else 0f))
            Txt(
                t("This chat is long, so the model goes on with a summary of what is above"),
                Modifier.weight(1f),
                Size.SMALL,
                color = colors.muted,
            )
        }
        if (isOpen) Markdown(text)
    }
}

/** Something an answer has made: a file, a page, a video. */
@Composable
fun Made(icon: Int, title: String, detail: String? = null, onClick: (() -> Unit)? = null) {
    val shape = RoundedCornerShape(18.dp)
    Row(
        Modifier
            .widthIn(max = 440.dp)
            .fillMaxWidth()
            .clip(shape)
            .background(colors.card)
            .border(0.7.dp, colors.line, shape)
            .then(if (onClick == null) Modifier else Modifier.clickable(role = Role.Button, onClick = onClick))
            .padding(12.dp),
        Arrangement.spacedBy(12.dp),
        Alignment.CenterVertically,
    ) {
        Box(Modifier.size(40.dp).background(colors.brandSoft, RoundedCornerShape(13.dp)), Alignment.Center) {
            Sign(icon, 20.dp, colors.brand)
        }
        Column(Modifier.weight(1f)) {
            Txt(title, weight = Weight.MEDIUM, lines = 1)
            detail?.let { Txt(it, size = Size.SMALL, color = colors.muted, lines = 1) }
        }
    }
}

@Composable
fun Thinking(isDeep: Boolean = false) {
    val label = t("The answer is coming")
    Row(
        Modifier.heightIn(min = 32.dp).semantics { contentDescription = label },
        Arrangement.spacedBy(10.dp),
        Alignment.CenterVertically,
    ) {
        Spinner(18.dp)
        if (isDeep) Txt(t("Thinking it over"), color = colors.muted)
    }
}

@Composable
private fun Versions(message: Message, isBusy: Boolean, onOpen: (Long) -> Unit) {
    val versions = message.versions
    if (versions.size < 2) {
        return
    }
    val index = versions.indexOf(message.id)
    Row(verticalAlignment = Alignment.CenterVertically) {
        IconButton(R.drawable.chevron_left, t("Previous version"), small = true, enabled = !isBusy && index > 0) {
            onOpen(versions[index - 1])
        }
        Txt(t(":number of :total", "number" to index + 1, "total" to versions.size), size = Size.TINY, color = colors.muted)
        IconButton(R.drawable.chevron_right, t("Next version"), small = true, enabled = !isBusy && index < versions.lastIndex) {
            onOpen(versions[index + 1])
        }
    }
}
