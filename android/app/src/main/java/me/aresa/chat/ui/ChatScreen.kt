package me.aresa.chat.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.compose.LifecycleStartEffect
import androidx.lifecycle.viewmodel.compose.viewModel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import me.aresa.chat.ChatApp
import me.aresa.chat.R
import me.aresa.chat.data.ChatCard
import me.aresa.chat.data.ChatModel
import me.aresa.chat.data.Depth
import me.aresa.chat.data.FileCard
import me.aresa.chat.data.ForkKind
import me.aresa.chat.data.Line
import me.aresa.chat.data.Me
import me.aresa.chat.data.Message
import me.aresa.chat.data.Outgoing
import me.aresa.chat.data.Store
import me.aresa.chat.data.TEMPORARY
import me.aresa.chat.data.Wish
import me.aresa.chat.data.Words.t
import me.aresa.chat.data.reason
import me.aresa.chat.push.Push
import java.util.UUID

/** A research that waits for the choice of the person. */
private class Beginning(val asked: Asked, val onStart: (Wish) -> Unit)

/** How long the message somebody came to is lit. */
private const val LIT = 2_500L

@Composable
fun ChatScreen(me: Me, uid: String, beginsTalking: Boolean, at: Long?) {
    val nav = LocalNav.current
    val chat = viewModel(key = uid) { ChatModel(uid) }
    LaunchedEffect(uid) { chat.load() }
    LaunchedEffect(chat.isGone) {
        if (chat.isGone) {
            Toaster.show(t("This chat is not available any more."))
            Store.side.refresh()
            nav.home()
        }
    }

    val card = chat.card
    if (card == null) {
        Column(Modifier.fillMaxSize().background(colors.background)) {
            Header("")
            val problem = chat.problem
            if (problem == null) Waiting()
            else {
                Nothing(R.drawable.message_circle, reason(problem)) {
                    Button(t("Try again"), small = true) { chat.load() }
                    Button(t("Chats"), kind = Kind.PLAIN, small = true) { nav.home() }
                }
            }
        }
    } else {
        OpenChat(me, chat, card, beginsTalking, at)
    }
}

@Composable
private fun OpenChat(me: Me, chat: ChatModel, card: ChatCard, beginsTalking: Boolean, at: Long?) {
    val nav = LocalNav.current
    val scope = rememberCoroutineScope()
    val wide = isWide
    val link = "/c/${chat.uid}"
    val state = chat.state
    val path = state.path
    val list = rememberLazyListState()
    val listed = Store.side.data?.chats?.find { it.uid == chat.uid }
    val title = listed?.title?.ifEmpty { null } ?: card.title.ifEmpty { t("New chat") }
    val model = me.models.find { it.id == chat.modelId } ?: me.models.firstOrNull()
    val free = chat.free
    val isReader = card.role == "reader"
    val lastDepth = path.lastOrNull { it.isQuestion }?.depth?.takeUnless { it == Depth.RESEARCH } ?: Depth.USUAL
    val writing = rememberWriting(if (card.temporary) "$TEMPORARY${chat.uid}" else chat.uid, depth = lastDepth)

    var cited by remember { mutableStateOf<Cited?>(null) }
    var shown by remember { mutableStateOf<FileCard?>(null) }
    var again by remember { mutableStateOf<Message?>(null) }
    var beginning by remember { mutableStateOf<Beginning?>(null) }
    var isMenu by remember { mutableStateOf(false) }
    var isContents by remember { mutableStateOf(false) }
    var isTalking by rememberSaveable { mutableStateOf(beginsTalking) }
    var hasCome by rememberSaveable { mutableStateOf(false) }
    var target by remember { mutableStateOf<Long?>(null) }

    LifecycleStartEffect(chat) {
        chat.watch()
        onStopOrDispose { chat.rest() }
    }
    LifecycleStartEffect(Store.news) {
        Store.seen(link)
        Push.seen(ChatApp.instance, link)
        onStopOrDispose {}
    }

    val goTo: suspend (Long) -> Unit = { id ->
        val seen = chat.loadUntil(id)
        if (seen != null) {
            target = id
            list.center(chat, seen)
            delay(LIT)
            target = null
        }
    }
    LaunchedEffect(at) {
        if (at != null && !hasCome) {
            hasCome = true
            goTo(at)
        }
    }
    LaunchedEffect(list) {
        snapshotFlow { list.layoutInfo.run { (visibleItemsInfo.lastOrNull()?.index ?: 0) >= totalItemsCount - 3 } }
            .filter { it }
            .collect { chat.loadOlder() }
    }

    /** With `goesOn` a research takes what it has found before. */
    fun askAgain(answer: Message, model: Long?, goesOn: Boolean = false) {
        val question = chat.state.known[answer.parentId]
        if (question?.depth != Depth.RESEARCH) {
            chat.retry(answer, model)
            return
        }
        val continues = answer.id.takeIf { goesOn && answer.research != null && answer.sources.isNotEmpty() }
        val clientId = UUID.randomUUID().toString()
        beginning =
            Beginning(Asked(question.content, question.files, chat.uid, false, model)) {
                chat.researchAgain(answer, model, it, clientId, continues)
            }
    }

    val actions =
        remember(chat) {
            object : MessageActions {
                override fun cite(message: Message, number: Int, sentence: String) {
                    cited = Cited(message, number, sentence)
                }

                override fun show(picture: FileCard) {
                    shown = picture
                }

                override fun openVersion(id: Long) = chat.openVersion(id)

                override fun edit(message: Message) = writing.edit(message)

                override fun retry(message: Message) = askAgain(message, chat.modelId, goesOn = true)

                override fun retryWith(message: Message) {
                    if (chat.free?.isReady == true) chat.retry(message, null) else again = message
                }

                override fun again(message: Message) = chat.retry(message, null)

                override fun researchOn(message: Message) = retry(message)

                override suspend fun writeUp(message: Message) = chat.writeUp(message)

                override fun stop(message: Message) = chat.stop(message)

                override fun pick(message: Message) = chat.pick(message)

                override suspend fun differences(comparison: Long) = chat.differences(comparison)

                override val mayFork get() = chat.card?.mayFork == true

                override val forking get() = chat.forking

                override fun forksOf(message: Message) = chat.card?.forks.orEmpty().filter { it.messageId == message.id }

                override fun fork(message: Message, kind: ForkKind) {
                    scope.launch { chat.fork(message, kind)?.let { nav.chat(it) } }
                }

                override fun goOn() {
                    scope.launch { chat.submit(Outgoing(t("Continue from where you stopped."))) }
                }
            }
        }
    val submit: suspend (Outgoing, Long?) -> Boolean = { question, replaces ->
        scope.launch { list.animateScrollToItem(0) }
        chat.submit(question, replaces)
    }

    Row(Modifier.fillMaxSize().background(colors.background)) {
        Column(Modifier.weight(1f).fillMaxHeight().imePadding()) {
            val answers = free?.takeIf { it.isReady }?.model?.name ?: model?.name?.takeIf { chat.compare.isEmpty() }
            Header(title, if (card.temporary) t("Temporary") else answers) {
                IconButton(R.drawable.ellipsis, t("More"), raised = !wide) { isMenu = true }
            }
            Box(Modifier.weight(1f)) {
                Messages(me, chat, card, list, target, actions)
                val isAway by remember { derivedStateOf { list.firstVisibleItemIndex > 0 || list.firstVisibleItemScrollOffset > 1000 } }
                if (isAway) {
                    IconButton(
                        R.drawable.arrow_down,
                        t("To the newest message"),
                        Modifier.align(Alignment.BottomCenter).padding(bottom = 6.dp),
                        raised = true,
                    ) { scope.launch { list.animateScrollToItem(0) } }
                }
            }
            Box(Modifier.fillMaxWidth().navigationBarsPadding(), Alignment.Center) {
                Column(Modifier.widthIn(max = 760.dp).padding(start = 12.dp, end = 12.dp, top = 6.dp, bottom = 10.dp)) {
                    SpeechBar()
                    if (!isReader) {
                        val line = chat.line
                        PlanOver(me, chat.over, free, chat::agreed)
                        Queue(
                            line,
                            line.reason.takeUnless { line.isUsedUp },
                            onResume = { chat.goOn() },
                            onRemove = { scope.launch { chat.takeOut(it.clientId) } },
                            onEdit = { waiting ->
                                scope.launch {
                                    if (chat.takeOut(waiting.clientId)) {
                                        writing.give(Outgoing(waiting.content, waiting.files, waiting.depth))
                                    }
                                }
                            },
                        )
                        Composer(
                            me,
                            writing,
                            model,
                            { chat.modelId = it },
                            chat.web,
                            { chat.web = it },
                            chat.compare,
                            chat::compareWith,
                            chat.uid,
                            card.temporary,
                            state.isAnswering,
                            { chat.stop() },
                            { isTalking = true },
                            free,
                            submit,
                        )
                    }
                }
            }
        }
        val source = cited
        if (wide && source != null) {
            Box(Modifier.width(0.7.dp).fillMaxHeight().background(colors.line))
            Box(Modifier.width(360.dp).safeDrawingPadding()) { SourceView(chat.uid, source, { cited = it }) { cited = null } }
        }
        if (!wide && source != null) {
            Dialog({ cited = null }, DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
                Box(Modifier.fillMaxSize().background(colors.background).safeDrawingPadding()) {
                    SourceView(chat.uid, source, { cited = it }) { cited = null }
                }
            }
        }
    }

    shown?.let { Viewer(it.uid, it.name) { shown = null } }
    again?.let { message ->
        val others = if (message.isBroken) me.models.filter { it.name != message.modelName } else me.models
        ModelList(t("Answer again with"), others, onClose = { again = null }) { askAgain(message, it) }
    }
    beginning?.let { waiting ->
        ResearchStart(waiting.asked, { beginning = null }) {
            beginning = null
            waiting.onStart(it)
        }
    }
    if (isMenu) {
        ChatMenu(
            MenuChat(
                chat.uid,
                title,
                if (listed == null) card.folderId else listed.folderId,
                listed?.pinned ?: false,
                card.role == "owner",
                card.temporary,
            ),
            onChanged = chat::reload,
            onAway = nav::home,
            onContents = { isContents = true },
        ) { isMenu = false }
    }
    if (isContents) {
        Contents(chat.uid, { scope.launch { goTo(it) } }) { isContents = false }
    }
    if (isTalking) {
        BackHandler { isTalking = false }
        Talk(
            chat.uid,
            { chat.state.path.lastOrNull()?.takeUnless { it.isQuestion } },
            { chat.state.isAnswering },
            beginsTalking,
            { chat.ask(it) },
            { chat.stop() },
        ) { isTalking = false }
    }
}

/** Puts a message in the middle, and a long one with its beginning on top. The rows on the way have no height yet, so it comes near first and then goes on. */
private suspend fun LazyListState.center(chat: ChatModel, id: Long) {
    val index = chat.state.path.asReversed().indexOfFirst { it.id == id }
    if (index < 0) {
        return
    }
    // The older messages are loaded, but the list learns of them only when it is drawn again.
    withFrameNanos {}
    snapshotFlow { layoutInfo.totalItemsCount }.first { it > index + 1 }
    scrollToItem(index + 1)
    val row = layoutInfo.visibleItemsInfo.find { it.index == index + 1 } ?: return
    val room = layoutInfo.viewportEndOffset - layoutInfo.afterContentPadding
    val wanted = if (row.size < room) (room - row.size) / 2f else (room - row.size).toFloat()
    // The first message has nothing above it, so it stands higher than the others from the start.
    scrollBy(row.offset - wanted)
}

@Composable
private fun Messages(
    me: Me,
    chat: ChatModel,
    card: ChatCard,
    list: LazyListState,
    target: Long?,
    actions: MessageActions,
) {
    val state = chat.state
    val rows = remember(state.path) { state.path.asReversed() }
    val held = rememberHeld(list)
    LazyColumn(
        Modifier.fillMaxSize().then(held.place),
        list,
        PaddingValues(horizontal = 18.dp, vertical = 14.dp),
        reverseLayout = true,
        // A short chat begins at the top.
        verticalArrangement = Arrangement.spacedBy(22.dp, Alignment.Top),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        item(key = "asking") {
            state.asking?.let { asking ->
                Column(Modifier.widthIn(max = 760.dp).fillMaxWidth(), Arrangement.spacedBy(18.dp)) {
                    Box(Modifier.align(Alignment.End)) { Asked(asking.content, asking.files, depth = asking.depth) }
                    Thinking()
                }
            }
        }
        val isReader = card.role == "reader"
        val isBusy = state.isAnswering || isReader
        // The link back stands under the last message that came from the old chat.
        val origin = card.origin
        val copied = origin?.copiedUntil?.takeIf { id -> rows.any { it.id == id } }
        val isCompared = { message: Message -> state.together[message.id].orEmpty().size > 1 }
        items(
            rows,
            { if (isCompared(it)) comparisonKey(it) else it.id },
            { if (isCompared(it)) "comparison" else it.role },
        ) { message ->
            if (isCompared(message)) {
                Box(Modifier.heldBy(held, comparisonKey(message)).widthIn(max = 1120.dp)) {
                    Comparison(
                        chat.uid,
                        state.together.getValue(message.id),
                        picked = message,
                        state.thinking,
                        isBusy,
                        isReader,
                        speaks = me.voice.speaks,
                        isAlone = chat.free?.isReady == true,
                        isLast = message.id == rows.first().id,
                        wanted = target,
                        list,
                        actions,
                    )
                }
                return@items
            }
            Column(Modifier.heldBy(held, message.id).widthIn(max = 760.dp), Arrangement.spacedBy(22.dp)) {
                MessageView(
                    chat.uid,
                    message,
                    isThinking = message.id in state.thinking,
                    isBusy,
                    isReader,
                    isMine = message.userId == null || message.userId == card.me,
                    speaks = me.voice.speaks,
                    isFound = target == message.id,
                    isAlone = chat.free?.isReady == true,
                    isLast = message.id == rows.first().id,
                    card.task,
                    actions,
                )
                if (origin != null && message.id == copied) OriginLink(origin)
            }
        }
        if (origin != null && (copied == null || origin.brief != null) && rows.lastOrNull()?.parentId == null) {
            item(key = "origin") {
                Column(Modifier.widthIn(max = 760.dp).fillMaxWidth(), Arrangement.spacedBy(12.dp)) {
                    if (copied == null) OriginLink(origin)
                    origin.brief?.let { Brief(it) }
                }
            }
        }
    }
}

/** The questions that wait for their turn. */
@Composable
private fun Queue(
    line: Line,
    reason: String?,
    onResume: () -> Unit,
    onRemove: (Line.Waiting) -> Unit,
    onEdit: (Line.Waiting) -> Unit,
) {
    if (line.questions.isEmpty()) {
        return
    }
    Column(
        Modifier
            .padding(bottom = 8.dp)
            .background(colors.fill, RoundedCornerShape(18.dp))
            .padding(horizontal = 14.dp, vertical = 4.dp),
    ) {
        Row(Modifier.heightIn(min = 44.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
            Heading(t("Next in line"), Modifier.weight(1f), Size.SMALL, Weight.MEDIUM)
            if (line.paused) {
                Button(t("Continue"), small = true, onClick = onResume)
            }
        }
        if (line.paused && reason != null) {
            Txt(reason, size = Size.SMALL, color = colors.muted)
        }
        Column(Modifier.heightIn(max = 132.dp).verticalScroll(rememberScrollState())) {
            for (waiting in line.questions) {
                Row(Modifier.heightIn(min = 44.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
                    Box(
                        Modifier
                            .weight(1f)
                            .clickable(onClickLabel = t("Edit"), role = Role.Button) { onEdit(waiting) }
                            .heightIn(min = 44.dp),
                        Alignment.CenterStart,
                    ) {
                        Txt(waiting.content.ifEmpty { waiting.files.joinToString { it.name } }, size = Size.SMALL, lines = 1)
                    }
                    IconButton(R.drawable.x, t("Remove from the line"), small = true) { onRemove(waiting) }
                }
            }
        }
    }
}
