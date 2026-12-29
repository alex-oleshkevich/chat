package me.aresa.chat.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import me.aresa.chat.R
import me.aresa.chat.data.Api
import me.aresa.chat.data.FileCard
import me.aresa.chat.data.Folder
import me.aresa.chat.data.Me
import me.aresa.chat.data.Outgoing
import me.aresa.chat.data.OverProblem
import me.aresa.chat.data.QuestionId
import me.aresa.chat.data.Store
import me.aresa.chat.data.TEMPORARY
import me.aresa.chat.data.Words.t
import me.aresa.chat.data.kept
import me.aresa.chat.data.reason
import me.aresa.chat.data.tried

private const val NEWCOMER_CHATS = 3
private val GREETING_HEIGHT = 96.dp

@Serializable
private data class Begun(val uid: String)

private class Starter(val icon: Int, val title: String, val onClick: () -> Unit)

@Composable
fun NewChat(
    me: Me,
    folderId: Long? = null,
    /** A picture the person wants to ask about. */
    file: String? = null,
    fileName: String = "",
) {
    val nav = LocalNav.current
    val wide = isWide
    val side = Store.side.data
    val (lastModel, setLastModel) = kept("model", 0L)
    val (web, setWeb) = kept("web", true)
    var folder by rememberSaveable { mutableStateOf(folderId) }
    var isTemporary by rememberSaveable { mutableStateOf(false) }
    var isTalking by remember { mutableStateOf(false) }
    var over by remember { mutableStateOf<String?>(null) }
    var picked by rememberSaveable { mutableStateOf<Long?>(null) }
    var compare by rememberSaveable { mutableStateOf(emptyList<Long>()) }
    val model =
        me.models.run { find { it.id == picked } ?: find { it.main } ?: find { it.id == lastModel } ?: firstOrNull() }
    val free = me.free(isRefused = over != null)
    val writing =
        rememberWriting(
            if (isTemporary) "${TEMPORARY}new" else "new:${folderId ?: 0}",
            listOfNotNull(file?.let { FileCard(it, fileName, "image") }),
        )

    suspend fun begin(question: Outgoing): Boolean =
        tried {
            Api.ask<Begun>(
                "POST",
                "/chats",
                "client_id" to QuestionId.of(question),
                "content" to question.text,
                "files" to question.files.map { it.uid },
                "model_id" to model?.id,
                "folder_id" to folder,
                "web" to web,
                "aloud" to question.aloud,
                "depth" to question.depth,
                "research" to question.research,
                "compare" to question.compare,
                "temporary" to isTemporary,
                "free" to (free?.isReady == true),
            )
        }.onSuccess {
            QuestionId.arrived()
            Store.side.refresh()
            nav.chat(it.uid, talk = question.aloud)
        }.onFailure {
            if (it is OverProblem) {
                over = it.message
                Store.me.refresh()
            } else {
                Toaster.show(reason(it))
            }
        }
            .isSuccess

    Column(Modifier.fillMaxSize().imePadding()) {
        Header(
            if (wide) "" else t("New chat"),
            (free?.takeIf { it.isReady }?.model?.name ?: model?.name?.takeIf { compare.isEmpty() }).takeUnless { wide },
            // A folder keeps its chats, so a chat inside it cannot be temporary.
            end =
                if (me.models.isEmpty() || folder != null) null
                else {
                    {
                        IconButton(
                            R.drawable.message_circle_dashed,
                            t("Temporary chat"),
                            color = if (isTemporary) colors.brand else colors.text,
                            raised = !wide,
                            selected = isTemporary,
                        ) { isTemporary = !isTemporary }
                    }
                },
        )
        BoxWithConstraints(Modifier.weight(1f).fillMaxWidth()) {
            // A keyboard on a small phone leaves room only for the field.
            if (maxHeight >= GREETING_HEIGHT) {
                Column(
                    Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
                    Arrangement.spacedBy(14.dp, Alignment.CenterVertically),
                    Alignment.CenterHorizontally,
                ) {
                    // Without a real name the sign-in leaves us the beginning of the address, and nobody is called that.
                    val name = me.user.name.substringBefore(' ').takeUnless { me.user.email.startsWith("${me.user.name}@") }
                    Heading(
                        when {
                            me.models.isEmpty() -> t("The models are on their way")
                            isTemporary -> t("Temporary chat")
                            name.isNullOrEmpty() -> t("What shall we do?")
                            else -> t("What shall we do, :name?", "name" to name)
                        },
                        size = Size.DISPLAY,
                        lines = 4,
                        align = TextAlign.Center,
                    )
                    if (isTemporary) {
                        Txt(t("It is deleted a day after the last message."), color = colors.muted, align = TextAlign.Center)
                    } else if (!side?.folders.isNullOrEmpty()) {
                        FolderChoice(side.folders, folder) { folder = it }
                    }
                }
            }
        }
        if (me.models.isNotEmpty()) {
            Box(Modifier.fillMaxWidth().navigationBarsPadding(), Alignment.Center) {
                Column(Modifier.widthIn(max = 760.dp).padding(start = 12.dp, end = 12.dp, top = 8.dp, bottom = 10.dp)) {
                    if (!isTemporary && side != null && side.chats.size < NEWCOMER_CHATS) {
                        Starters(writing, isFree = free != null)
                    }
                    PlanOver(me, over, free)
                    Composer(
                        me,
                        writing,
                        model,
                        {
                            picked = it
                            setLastModel(it)
                        },
                        web,
                        setWeb,
                        compare,
                        { compare = it },
                        isTemporary = isTemporary,
                        onTalk = { isTalking = true },
                        free = free,
                        onAsk = { question, _ -> begin(question) },
                    )
                }
            }
        }
    }
    if (isTalking) {
        Talk(onSay = ::begin) { isTalking = false }
    }
}

@Composable
private fun Starters(writing: Writing, isFree: Boolean) {
    val nav = LocalNav.current
    val starters =
        listOfNotNull(
            // A free model only writes.
            Starter(R.drawable.image, t("Draw a picture")) { writing.begin("${t("Draw a picture:")} ") }.takeUnless { isFree },
            Starter(R.drawable.app_window, t("Make a web page")) { writing.begin("${t("Make a web page:")} ") },
            Starter(R.drawable.paperclip, t("Ask about a file")) { writing.pickFiles() },
            Starter(R.drawable.repeat, t("Hand over what repeats")) { nav.page("/loops/new", t("New task")) }.takeUnless { isFree },
        )
    FlowRow(
        Modifier.fillMaxWidth().padding(bottom = 14.dp),
        Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
        Arrangement.spacedBy(8.dp),
    ) {
        for (starter in starters) {
            Button(starter.title, kind = Kind.PLAIN, icon = starter.icon, small = true, onClick = starter.onClick)
        }
    }
}

@Composable
private fun FolderChoice(folders: List<Folder>, value: Long?, onChange: (Long?) -> Unit) {
    var isOpen by remember { mutableStateOf(false) }
    Row(
        Modifier
            .clip(CircleShape)
            .background(colors.fill)
            .clickable(role = Role.Button) { isOpen = true }
            .heightIn(min = 38.dp)
            .widthIn(max = 280.dp)
            .padding(horizontal = 14.dp),
        Arrangement.spacedBy(7.dp),
        Alignment.CenterVertically,
    ) {
        Sign(R.drawable.folder, 16.dp, colors.muted)
        Txt(
            folders.find { it.id == value }?.name ?: t("No folder"),
            Modifier.weight(1f, fill = false),
            Size.SMALL,
            Weight.MEDIUM,
            lines = 1,
        )
        Sign(R.drawable.chevron_down, 16.dp, colors.muted)
    }
    if (isOpen) {
        Sheet(t("Folder"), { isOpen = false }) {
            Card {
                for ((id, name) in listOf(null to t("No folder")) + folders.map { it.id to it.name }) {
                    ListRow(name, icon = R.drawable.folder, selected = id == value, end = { Tick(id == value) }) {
                        onChange(id)
                        isOpen = false
                    }
                }
            }
        }
    }
}

/** A plan that is used up is shown as a card with a way out: a free model or another plan. */
@Composable
fun PlanOver(me: Me, words: String?, free: Me.Free?, onAgree: () -> Unit = {}) {
    val nav = LocalNav.current
    val choose = { nav.page("/plans", t("Choose a plan")) }
    when {
        free == null ->
            words?.let {
                WayOut(it) {
                    Button(t("Choose a plan"), small = true, onClick = choose)
                    if (me.ownKeysOpen) {
                        Button(t("Use my own key"), kind = Kind.PLAIN, small = true) { nav.page("/settings/keys", t("My own keys")) }
                    }
                }
            }

        free.isReady ->
            WayOut(
                t(":model will answer for free", "model" to free.model.name),
                me.plan.name?.let { t("Your :plan plan is used up", "plan" to it) } ?: t("Your trial is used up"),
            ) { Button(t("Choose a plan"), kind = Kind.PLAIN, small = true, onClick = choose) }

        free.left > 0 -> {
            val scope = rememberCoroutineScope()
            var isAgreeing by remember { mutableStateOf(false) }
            WayOut(
                t("Go on for free with :model?", "model" to free.model.name),
                t("It may keep this chat, its files and what the memory holds about you, and learn from them."),
            ) {
                Button(t("Agree and go on"), small = true, busy = isAgreeing) {
                    scope.launch {
                        isAgreeing = true
                        attempt {
                            Api.send("PUT", "/consent", "free" to true)
                            onAgree()
                            Store.me.refresh().join()
                        }
                        isAgreeing = false
                    }
                }
                Button(t("Choose a plan"), kind = Kind.PLAIN, small = true, onClick = choose)
            }
        }

        else -> WayOut(t("The free answers of today are over")) { Button(t("Choose a plan"), small = true, onClick = choose) }
    }
}

@Composable
private fun WayOut(title: String, detail: String? = null, actions: @Composable () -> Unit) =
    Card(Modifier.padding(bottom = 8.dp)) {
        Column(Modifier.padding(16.dp), Arrangement.spacedBy(12.dp)) {
            Column {
                Txt(title, weight = Weight.BOLD)
                detail?.let { Txt(it, size = Size.SMALL, color = colors.muted) }
            }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { actions() }
        }
    }
