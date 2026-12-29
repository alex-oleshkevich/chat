package me.aresa.chat.ui

import android.Manifest
import android.content.pm.PackageManager
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts.OpenMultipleDocuments
import androidx.activity.result.contract.ActivityResultContracts.PickMultipleVisualMedia
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia
import androidx.activity.result.contract.ActivityResultContracts.RequestPermission
import androidx.activity.result.contract.ActivityResultContracts.TakePicture
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import me.aresa.chat.ChatApp
import me.aresa.chat.R
import me.aresa.chat.data.Api
import me.aresa.chat.data.Depth
import me.aresa.chat.data.Drafts
import me.aresa.chat.data.FileCard
import me.aresa.chat.data.Me
import me.aresa.chat.data.Message
import me.aresa.chat.data.Model
import me.aresa.chat.data.Outgoing
import me.aresa.chat.data.Picked
import me.aresa.chat.data.Wish
import me.aresa.chat.data.Words.t
import me.aresa.chat.data.reason
import me.aresa.chat.data.tried
import me.aresa.chat.sound.Dictation
import java.io.File

private const val MOST_FILES = 20

/** A file beside the question. It has no card until the server has it. */
@Stable
private class Attached(val name: String, card: FileCard? = null) {
    var card by mutableStateOf(card)
}

/** What is being written. The pages around the field may put words and files into it. */
@Stable
class Writing(private val scope: CoroutineScope, private var place: String, files: List<FileCard>, depth: Depth) {
    var field by mutableStateOf(Drafts.get(place).let { TextFieldValue(it, TextRange(it.length)) })
        private set
    private val attached = mutableStateListOf<Attached>().apply { addAll(files.map { Attached(it.name, it) }) }
    var depth by mutableStateOf(depth)
    var editing by mutableStateOf<Message?>(null)
        private set
    var isSending by mutableStateOf(false)
        private set
    val focus = FocusRequester()
    var pickFiles: () -> Unit = {}

    val text get() = field.text
    val files get() = attached.mapNotNull { it.card }
    val isEmpty get() = text.isBlank() && attached.isEmpty()
    val isReady get() = !isEmpty && attached.all { it.card != null } && !isSending

    private val shown: (String) -> Unit = ::write

    fun open(at: String) {
        if (at != place) {
            Drafts.move(place, at)
            place = at
        }
        Drafts.open(at, shown)
    }

    fun close() = Drafts.close(place, shown)

    fun change(next: TextFieldValue) {
        field = next
        if (editing == null) Drafts.set(place, next.text)
    }

    fun put(words: String) = change(TextFieldValue(words, TextRange(words.length)))

    fun begin(words: String) {
        put(words)
        focus.requestFocus()
    }

    /** Gives a question back to be changed. */
    fun give(question: Outgoing) {
        begin(listOf(question.text, text.trim()).filter { it.isNotEmpty() }.joinToString("\n\n"))
        attached += question.files.map { Attached(it.name, it) }
        depth = question.depth
    }

    fun edit(message: Message) {
        editing = message
        write(message.content)
        depth = message.depth
        focus.requestFocus()
    }

    fun endEditing() {
        editing = null
        write(Drafts.get(place))
    }

    fun attach(files: List<Picked>) {
        for ((file, name, mime) in files.take(MOST_FILES - attached.size)) {
            val one = Attached(name)
            attached += one
            scope.launch {
                tried { Api.upload(file, name, mime, withQuestion = true) }
                    .onSuccess { one.card = it }
                    .onFailure {
                        attached -= one
                        Toaster.show(reason(it))
                    }
                file.delete()
            }
        }
    }

    suspend fun send(asked: Depth, compare: List<Long>, research: Wish?, onAsk: suspend (Outgoing, Long?) -> Boolean) {
        val (before, wanted) = attached.toList() to depth
        val question = Outgoing(text.trim(), files, asked, compare = compare, research = research)
        val replaces = editing?.id
        isSending = true
        put("")
        attached.clear()
        // A research takes a lot, so each one is asked for anew.
        if (depth == Depth.RESEARCH) depth = Depth.USUAL
        val isAccepted = onAsk(question, replaces)
        isSending = false
        if (isAccepted) {
            if (replaces != null) endEditing()
        } else {
            put(listOf(question.text, text.trim()).filter { it.isNotEmpty() }.joinToString("\n\n"))
            attached.addAll(0, before)
            depth = wanted
        }
    }

    private fun write(words: String) {
        field = TextFieldValue(words, TextRange(words.length))
    }

    @Composable
    fun Files() {
        if (attached.isEmpty()) {
            return
        }
        Row(Modifier.horizontalScroll(rememberScrollState()).padding(2.dp), Arrangement.spacedBy(8.dp)) {
            for (one in attached) {
                FileChip(one.name.ifEmpty { t("Picture") }) {
                    val card = one.card
                    if (card == null) {
                        Spinner(16.dp)
                    } else {
                        if (card.isPicture) Picture(card.uid, Modifier.size(26.dp).clip(RoundedCornerShape(7.dp)), isSmall = true)
                        IconButton(R.drawable.x, t("Remove"), small = true) { attached -= one }
                    }
                }
            }
        }
    }
}

@Composable
fun rememberWriting(place: String, files: List<FileCard> = emptyList(), depth: Depth = Depth.USUAL): Writing {
    val scope = rememberCoroutineScope()
    val writing = remember { Writing(scope, place, files, depth) }
    DisposableEffect(writing, place, writing.editing == null) {
        if (writing.editing == null) writing.open(place)
        onDispose { writing.close() }
    }

    return writing
}

@Composable
fun Composer(
    me: Me,
    writing: Writing,
    model: Model?,
    onModel: (Long) -> Unit,
    web: Boolean,
    onWeb: (Boolean) -> Unit,
    /** The models that answer together, none while one answers. */
    compare: List<Long>,
    onCompare: (List<Long>) -> Unit,
    /** The chat, unless the question begins one. */
    chat: String? = null,
    isTemporary: Boolean = false,
    isAnswering: Boolean = false,
    onStop: () -> Unit = {},
    onTalk: () -> Unit,
    /** A free model answers, so there is nothing to choose. */
    free: Me.Free? = null,
    onAsk: suspend (Outgoing, Long?) -> Boolean,
) {
    val scope = rememberCoroutineScope()
    val depths = depthsOf(me, model.takeIf { free == null })
    // Only one free model answers.
    val together = if (free == null) me.models.filter { it.id in compare } else emptyList()
    val isComparing = together.size > 1
    val depth = writing.depth.takeIf { it in depths && !isComparing } ?: Depth.USUAL
    var isAdding by remember { mutableStateOf(false) }
    var isChoosing by remember { mutableStateOf(false) }
    var isPairing by remember { mutableStateOf(false) }
    var isStarting by remember { mutableStateOf(false) }
    val send = { research: Wish? ->
        val models = if (isComparing) together.map { it.id } else emptyList()
        scope.launch { writing.send(depth, models, research, onAsk) }
        Unit
    }
    val dictating = rememberDictating(writing)
    val pickers = rememberPickers(writing)
    writing.pickFiles = pickers.files

    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (writing.editing != null) {
            Row(Modifier.padding(start = 14.dp), verticalAlignment = Alignment.CenterVertically) {
                Txt(t("Edit the question"), Modifier.weight(1f), Size.SMALL, color = colors.muted)
                IconButton(R.drawable.x, t("Cancel"), small = true) { writing.endEditing() }
            }
        }
        writing.Files()
        DepthChip(depth) { writing.depth = Depth.USUAL }
        if (isComparing) CompareChip(together.size, { isPairing = true }) { onCompare(emptyList()) }
        Row(
            Modifier
                .floating(RoundedCornerShape(27.dp))
                .background(colors.card, RoundedCornerShape(27.dp))
                .padding(5.dp),
            Arrangement.spacedBy(2.dp),
            Alignment.Bottom,
        ) {
            IconButton(R.drawable.plus, t("Add")) { isAdding = true }
            val label = t("Message")
            BasicTextField(
                writing.field,
                writing::change,
                Modifier.weight(1f).focusRequester(writing.focus).semantics { contentDescription = label },
                textStyle = styleOf(Size.BODY).copy(color = colors.text),
                maxLines = 8,
                cursorBrush = SolidColor(colors.brand),
                keyboardOptions = KeyboardOptions(KeyboardCapitalization.Sentences),
                decorationBox = { words ->
                    Box(Modifier.heightIn(min = 44.dp).padding(horizontal = 2.dp, vertical = 10.dp), Alignment.CenterStart) {
                        if (writing.text.isEmpty()) {
                            val hint =
                                when {
                                    dictating.isListening -> t("Listening")
                                    isWide -> t("Ask or set a task")
                                    else -> label
                                }
                            Txt(hint, color = colors.muted, lines = 1)
                        }
                        words()
                    }
                },
            )
            if (me.voice.hears) {
                IconButton(
                    if (dictating.isListening) R.drawable.check else R.drawable.mic,
                    if (dictating.isListening) t("Finish and write it down") else t("Say it by voice"),
                    color = if (dictating.isListening) colors.brand else colors.text,
                    busy = dictating.isBusy,
                    onClick = dictating.press,
                )
            }
            when {
                isAnswering && !writing.isReady && !writing.isSending ->
                    IconButton(R.drawable.square, t("Stop"), color = colors.onPrimary, back = colors.primary, onClick = onStop)

                writing.isEmpty && !writing.isSending && free == null && me.voice.hears && me.voice.speaks ->
                    IconButton(R.drawable.audio_lines, t("Conversation by voice"), color = colors.onBrand, back = colors.brand) {
                        dictating.talk(onTalk)
                    }

                else ->
                    IconButton(
                        R.drawable.arrow_up,
                        t("Send"),
                        color = colors.onBrand,
                        back = colors.brand,
                        busy = writing.isSending,
                        enabled = writing.isReady,
                    ) {
                        // The words stay in the field until the person agrees to the price.
                        if (depth == Depth.RESEARCH) isStarting = true else send(null)
                    }
            }
        }
    }

    if (isAdding) {
        val close = { isAdding = false }
        Sheet(t("Add"), close) {
            Card {
                ListRow(t("Camera"), icon = R.drawable.camera) {
                    close()
                    pickers.camera()
                }
                Rule(48.dp)
                ListRow(t("Pictures"), icon = R.drawable.image) {
                    close()
                    pickers.pictures()
                }
                Rule(48.dp)
                ListRow(t("Files"), icon = R.drawable.file_text) {
                    close()
                    pickers.files()
                }
            }
            if (free == null) {
                Card {
                    val isResearch = depth == Depth.RESEARCH
                    val label = t("Search the internet")
                    ListRow(
                        label,
                        icon = R.drawable.globe,
                        enabled = !isResearch,
                        end = { Toggle(web || isResearch, label, !isResearch, onWeb) },
                    ) { onWeb(!web) }
                    if (!isComparing) {
                        Rule(48.dp)
                        ListRow(t("Model"), icon = R.drawable.sparkles, detail = model?.name, end = { Onward() }) {
                            close()
                            isChoosing = true
                        }
                    }
                    if (me.models.size > 1) {
                        Rule(48.dp)
                        ListRow(
                            t("Compare models"),
                            icon = R.drawable.columns_2,
                            detail = together.takeIf { isComparing }?.joinToString { it.name },
                            end = { Onward() },
                        ) {
                            close()
                            isPairing = true
                        }
                    }
                }
            }
            if (!isComparing) {
                DepthRows(depths, depth) {
                    writing.depth = it
                    close()
                }
            }
        }
    }
    if (isChoosing) {
        ModelList(t("Model"), me.models, model?.id, withSettings = true, onClose = { isChoosing = false }, onChoose = onModel)
    }
    if (isPairing) {
        CompareSheet(me.models, together.map { it.id }.takeIf { isComparing }.orEmpty(), { isPairing = false }, onCompare)
    }
    if (isStarting) {
        ResearchStart(Asked(writing.text.trim(), writing.files, chat, isTemporary, model?.id), { isStarting = false }) {
            isStarting = false
            send(it)
        }
    }
}

private class Pickers(val camera: () -> Unit, val pictures: () -> Unit, val files: () -> Unit)

@Composable
private fun rememberPickers(writing: Writing): Pickers {
    val scope = rememberCoroutineScope()
    // The camera is another app, and this one may be closed while it is open.
    var shot by rememberSaveable { mutableStateOf<String?>(null) }
    val take = { picked: List<Uri> ->
        scope.launch { attempt { writing.attach(picked.take(MOST_FILES).map { ChatApp.copies.take(it) }) } }
        Unit
    }
    val camera =
        rememberLauncherForActivityResult(TakePicture()) { isTaken ->
            val file = shot?.let(::File)
            if (isTaken && file != null) writing.attach(listOf(Picked(file, file.name, "image/jpeg")))
            shot = null
        }
    val pictures = rememberLauncherForActivityResult(PickMultipleVisualMedia(MOST_FILES), take)
    val files = rememberLauncherForActivityResult(OpenMultipleDocuments(), take)

    return Pickers(
        camera = {
            val file = ChatApp.copies.fresh("${t("Picture")}.jpg")
            shot = file.path
            runCatching { camera.launch(ChatApp.copies.addressOf(file)) }.onFailure { Toaster.show(reason(it)) }
        },
        pictures = { pictures.launch(PickVisualMediaRequest(PickVisualMedia.ImageOnly)) },
        files = { files.launch(arrayOf("*/*")) },
    )
}

@Stable
private class Dictating {
    var dictation by mutableStateOf<Dictation?>(null)
    var isBusy by mutableStateOf(false)
    var beginning: Job? = null
    val isListening get() = dictation != null
    var press: () -> Unit = {}
    var talk: (() -> Unit) -> Unit = {}
}

@Composable
private fun rememberDictating(writing: Writing): Dictating {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val state = remember { Dictating() }
    var then by remember { mutableStateOf<() -> Unit>({}) }
    val allow =
        rememberLauncherForActivityResult(RequestPermission()) { isAllowed ->
            if (isAllowed) then() else Toaster.show(t("Allow the microphone for this app in the settings of the phone."))
        }
    val withMicrophone = { work: () -> Unit ->
        val isAllowed =
            ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        if (isAllowed) {
            work()
        } else {
            then = work
            allow.launch(Manifest.permission.RECORD_AUDIO)
        }
    }
    state.talk = { open ->
        state.beginning?.cancel()
        state.dictation?.drop()
        state.dictation = null
        withMicrophone(open)
    }
    state.press = {
        val going = state.dictation
        if (going == null) {
            withMicrophone {
                state.isBusy = true
                state.beginning =
                    scope.launch {
                        try {
                            attempt {
                                state.dictation =
                                    Dictation.begin(context, scope) { Toaster.show(t("The recording is long enough. Finish it.")) }
                            }
                        } finally {
                            state.isBusy = false
                        }
                    }
            }
        } else {
            state.dictation = null
            state.isBusy = true
            scope.launch {
                attempt {
                    val words = going.finish()
                    if (words.isEmpty()) {
                        Toaster.show(t("Nothing was heard."))
                    } else {
                        writing.put(listOf(writing.text.trim(), words).filter { it.isNotEmpty() }.joinToString(" "))
                    }
                }
                state.isBusy = false
            }
        }
    }
    DisposableEffect(state) { onDispose { state.dictation?.drop() } }

    return state
}

@Composable
fun FileChip(name: String, modifier: Modifier = Modifier, end: @Composable () -> Unit = {}) {
    val shape = RoundedCornerShape(14.dp)
    Row(
        modifier
            .background(colors.card, shape)
            .border(0.7.dp, colors.line, shape)
            .heightIn(min = 38.dp)
            .widthIn(max = 280.dp)
            .padding(start = 12.dp, end = 6.dp),
        Arrangement.spacedBy(8.dp),
        Alignment.CenterVertically,
    ) {
        Sign(R.drawable.file_text, 16.dp, colors.brand)
        Txt(name, Modifier.weight(1f, fill = false), Size.SMALL, Weight.MEDIUM, lines = 1)
        end()
    }
}
