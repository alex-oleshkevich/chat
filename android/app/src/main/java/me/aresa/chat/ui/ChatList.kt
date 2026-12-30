package me.aresa.chat.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import me.aresa.chat.R
import me.aresa.chat.data.Api
import me.aresa.chat.data.ChatItem
import me.aresa.chat.data.Folder
import me.aresa.chat.data.Group
import me.aresa.chat.data.Hit
import me.aresa.chat.data.Side
import me.aresa.chat.data.Store
import me.aresa.chat.data.Words.t
import me.aresa.chat.data.Words.tn
import me.aresa.chat.data.groupsOf
import me.aresa.chat.data.kept
import me.aresa.chat.data.reason
import me.aresa.chat.data.tried
import java.time.LocalDate
import java.time.ZoneId

/** How many chats of one list come at once. The server has the same number. */
private const val PORTION = 100
const val TYPING = 250L

private class Older(val chats: List<ChatItem>, val isOver: Boolean)

private sealed interface Entry {
    val key: String

    class Title(val text: String, val adds: Boolean = false) : Entry {
        override val key = text
    }

    class Shelf(val folder: Folder, val isOpen: Boolean, val isNew: Boolean) : Entry {
        override val key = "folder-${folder.id}"
    }

    /** With forks it opens and closes them. Closed, it shows what happens in them. */
    class Chat(
        val chat: ChatItem,
        val level: Int,
        val isFork: Boolean = false,
        val forks: List<ChatItem> = emptyList(),
        val isOpen: Boolean = true,
    ) : Entry {
        override val key = chat.uid

        fun holds(fits: (ChatItem) -> Boolean) = fits(chat) || (!isOpen && forks.any(fits))
    }

    class More(val last: ChatItem) : Entry {
        override val key = "older-${last.folderId}"
    }
}

private fun rowsOf(group: Group, level: Int, closed: Set<String>): List<Entry> {
    val isOpen = group.main.uid !in closed
    val main = Entry.Chat(group.main, level, forks = group.forks, isOpen = isOpen)

    return if (isOpen) listOf(main) + group.forks.map { Entry.Chat(it, level + 1, isFork = true) } else listOf(main)
}

/** Pinned chats first, then by the days a person remembers. */
private fun byAge(groups: List<Group>, closed: Set<String>): List<Entry> {
    fun before(days: Long) =
        LocalDate.now().minusDays(days).atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli()

    val (today, yesterday, week) = listOf(before(0), before(1), before(7))
    val ages =
        groups.groupBy {
            when {
                it.main.pinned -> 0
                it.updatedAt >= today -> 1
                it.updatedAt >= yesterday -> 2
                it.updatedAt >= week -> 3
                else -> 4
            }
        }
    val names = listOf(t("Pinned"), t("Today"), t("Yesterday"), t("Last 7 days"), t("Earlier"))

    return names.flatMapIndexed { age, name ->
        ages[age]?.let { some -> listOf(Entry.Title(name)) + some.flatMap { rowsOf(it, 0, closed) } }.orEmpty()
    }
}

@Composable
fun ChatList(modifier: Modifier = Modifier, current: String? = null, bottom: Dp = 24.dp) {
    var text by rememberSaveable { mutableStateOf("") }
    val query = text.trim()

    Column(modifier.fillMaxSize()) {
        SearchField(text, t("Search"), Modifier.padding(horizontal = 16.dp)) { text = it }
        if (query.isEmpty()) Shelves(current, bottom) else Found(query, bottom)
    }
}

@Composable
private fun Found(query: String, bottom: Dp) {
    val nav = LocalNav.current
    var found by remember { mutableStateOf<Result<List<Hit>>?>(null) }
    LaunchedEffect(query) {
        delay(TYPING)
        found = tried { Api.get<List<Hit>>("/search?q=${android.net.Uri.encode(query)}") }
    }

    val hits = found?.getOrNull().orEmpty()
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = bottom)) {
        if (hits.isEmpty()) {
            item {
                val problem = found?.exceptionOrNull()
                if (found == null) Waiting()
                else Nothing(R.drawable.search, problem?.let(::reason) ?: t("Nothing found"))
            }
        }
        items(hits, { it.uid }) { hit ->
            val snippet = hit.snippet?.takeIf { hit.messageId != null }
            val detail =
                snippet?.let {
                    val words = marked(it)
                    buildAnnotatedString {
                        append(words)
                        if (hit.more > 0) {
                            append("\n" + tn(hit.more, "and in :count more message", "and in :count more messages"))
                        }
                    }
                }
            ListRow(
                marked(hit.title),
                Modifier.padding(horizontal = 4.dp),
                R.drawable.message_square,
                detail,
                iconColor = colors.muted,
            ) {
                nav.chat(hit.uid, at = hit.messageId)
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Shelves(current: String?, bottom: Dp) {
    val nav = LocalNav.current
    val scope = rememberCoroutineScope()
    val (opened, setOpened) = kept("folders", emptyList<Long>())
    val (closed, setClosed) = kept("forks", emptySet<String>())
    val older = remember { mutableStateMapOf<Long?, Older>() }
    var isPulled by remember { mutableStateOf(false) }
    var chosen by remember { mutableStateOf<ChatItem?>(null) }
    var editing by remember { mutableStateOf<Folder?>(null) }
    var isAdding by remember { mutableStateOf(false) }
    val side = Store.side.data

    PullToRefreshBox(
        isPulled,
        {
            scope.launch {
                isPulled = true
                Store.refreshNews()
                isPulled = false
            }
        },
        Modifier.fillMaxSize(),
    ) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(start = 8.dp, end = 8.dp, bottom = bottom)) {
            if (side == null) {
                item {
                    val problem = Store.side.problem
                    if (problem == null) Waiting()
                    else {
                        Nothing(R.drawable.message_square, reason(problem)) {
                            Button(t("Try again"), kind = Kind.PLAIN, small = true) { Store.side.refresh() }
                        }
                    }
                }
            } else {
                items(entriesOf(side, older, opened, closed, current), { it.key }, { it::class }) { entry ->
                    when (entry) {
                        is Entry.Title -> AgeRow(entry) { isAdding = true }
                        is Entry.Shelf ->
                            FolderRow(
                                entry,
                                onToggle = { setOpened(if (entry.isOpen) opened - entry.folder.id else opened + entry.folder.id) },
                                onEdit = { editing = entry.folder },
                                onNew = { nav.begin(folder = entry.folder.id) },
                            )

                        is Entry.Chat ->
                            ChatRow(
                                entry,
                                isSelected = entry.holds { it.uid == current },
                                onToggle = { setClosed(if (entry.isOpen) closed + entry.chat.uid else closed - entry.chat.uid) },
                                onMenu = { chosen = entry.chat },
                            ) { nav.chat(entry.chat.uid) }

                        is Entry.More ->
                            Row(
                                Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(12.dp))
                                    .clickable(role = Role.Button) {
                                        scope.launch { attempt { readOlder(entry.last, older) } }
                                    }.heightIn(min = 46.dp)
                                    .padding(start = if (entry.last.folderId == null) 12.dp else 42.dp, end = 12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) { Txt(t("Show older chats"), color = colors.muted) }
                    }
                }
            }
        }
    }
    chosen?.let { ChatMenu(MenuChat(it)) { chosen = null } }
    editing?.let { FolderSheet(it) { editing = null } }
    if (isAdding) FolderSheet(null) { isAdding = false }
}

private suspend fun readOlder(last: ChatItem, older: MutableMap<Long?, Older>) {
    val folder = last.folderId?.let { "&folder=$it" }.orEmpty()
    val next = Api.get<List<ChatItem>>("/chats/older?before=${last.updatedAt}$folder")
    // A chat that has moved since then stands in one list only.
    val moved = next.map { it.uid }.toSet()
    for ((place, list) in older.toMap()) older[place] = Older(list.chats.filter { it.uid !in moved }, list.isOver)
    older[last.folderId] = Older(older[last.folderId]?.chats.orEmpty() + next, next.size < PORTION)
}

private fun entriesOf(
    side: Side,
    older: Map<Long?, Older>,
    opened: List<Long>,
    closed: Set<String>,
    current: String?,
): List<Entry> {
    val shelves = side.chats.groupBy { it.folderId }

    val fresh = side.chats.map { it.uid }.toSet()

    fun chatsOf(folder: Long?) = shelves[folder].orEmpty() + older[folder]?.chats.orEmpty().filter { it.uid !in fresh }

    fun moreOf(folder: Long?): List<Entry> {
        val known = shelves[folder].orEmpty()
        val last = older[folder]?.chats?.lastOrNull() ?: known.lastOrNull()

        return if (last != null && known.size >= PORTION && older[folder]?.isOver != true) listOf(Entry.More(last)) else emptyList()
    }

    return buildList {
        add(Entry.Title(t("Folders"), adds = true))
        for (folder in side.folders) {
            val chats = chatsOf(folder.id)
            val isOpen = folder.id in opened || chats.any { it.uid == current }
            add(Entry.Shelf(folder, isOpen, !isOpen && chats.any { Store.isNews("/c/${it.uid}") }))
            if (isOpen) {
                addAll(groupsOf(chats).flatMap { rowsOf(it, 1, closed) })
                addAll(moreOf(folder.id))
            }
        }
        addAll(byAge(groupsOf(chatsOf(null)), closed))
        addAll(moreOf(null))
    }
}

@Composable
private fun AgeRow(entry: Entry.Title, onAdd: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().padding(top = 6.dp).heightIn(min = 40.dp).padding(start = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Heading(entry.text, Modifier.weight(1f), Size.SMALL, Weight.NORMAL, colors.muted)
        if (entry.adds) {
            IconButton(R.drawable.plus, t("New folder"), small = true, onClick = onAdd)
        }
    }
}

@Composable
private fun FolderRow(entry: Entry.Shelf, onToggle: () -> Unit, onEdit: () -> Unit, onNew: () -> Unit) {
    Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
        Row(
            Modifier
                .weight(1f)
                .clip(RoundedCornerShape(12.dp))
                .clickable(role = Role.Button, onClick = onToggle)
                .heightIn(min = 46.dp)
                .padding(horizontal = 12.dp),
            Arrangement.spacedBy(12.dp),
            Alignment.CenterVertically,
        ) {
            Sign(if (entry.isOpen) R.drawable.folder_open else R.drawable.folder, 18.dp, colors.muted)
            Txt(entry.folder.name, Modifier.weight(1f, fill = false), lines = 1)
            if (entry.isNew) NewsDot()
        }
        IconButton(R.drawable.ellipsis, t("Folder settings"), small = true, onClick = onEdit)
        IconButton(R.drawable.plus, t("New chat in :folder", "folder" to entry.folder.name), small = true, onClick = onNew)
    }
}

@Composable
private fun ChatRow(entry: Entry.Chat, isSelected: Boolean, onToggle: () -> Unit, onMenu: () -> Unit, onClick: () -> Unit) {
    val chat = entry.chat
    val isNew = entry.holds { Store.isNews("/c/${it.uid}") }
    val hasForks = entry.forks.isNotEmpty()
    val indent = (12 + 30 * entry.level).dp
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(if (isSelected) colors.fill else Color.Transparent)
            .height(IntrinsicSize.Min),
    ) {
        if (hasForks) {
            val label = t("Chats started from here")
            Box(
                Modifier
                    .padding(start = indent - 12.dp)
                    .width(42.dp)
                    .fillMaxHeight()
                    .clip(RoundedCornerShape(12.dp))
                    .toggleable(entry.isOpen, role = Role.Button) { onToggle() }
                    .semantics { contentDescription = label },
                Alignment.Center,
            ) { Sign(if (entry.isOpen) R.drawable.chevron_down else R.drawable.chevron_right, 18.dp, colors.muted) }
        }
        Row(
            Modifier
                .weight(1f)
                .clip(RoundedCornerShape(12.dp))
                .pressed(onMenu, t("More"), onClick)
                .semantics { selected = isSelected }
                .heightIn(min = 46.dp)
                .padding(start = if (hasForks) 0.dp else indent, end = 12.dp),
            Arrangement.spacedBy(12.dp),
            Alignment.CenterVertically,
        ) {
            if (!hasForks && (entry.level == 0 || entry.isFork)) {
                val icon =
                    when {
                        entry.isFork -> R.drawable.split
                        chat.pinned -> R.drawable.pin
                        chat.byTask -> R.drawable.repeat
                        chat.forked -> R.drawable.split
                        else -> R.drawable.message_square
                    }
                Sign(icon, 18.dp, colors.muted)
            }
            Txt(
                chat.title.ifEmpty { t("New chat") },
                Modifier.weight(1f),
                weight = if (isSelected || isNew) Weight.MEDIUM else Weight.NORMAL,
                lines = 1,
            )
            if (chat.guests > 0 || !chat.mine) {
                val label = t("Shared chat")
                Row(
                    Modifier.semantics { contentDescription = label },
                    Arrangement.spacedBy(4.dp),
                    Alignment.CenterVertically,
                ) {
                    Sign(R.drawable.users, 14.dp, colors.muted)
                    Txt("${chat.guests + 1}", size = Size.TINY, color = colors.muted)
                }
            }
            if (entry.holds { it.answering }) {
                val label = t("The answer is coming")
                Spinner(16.dp, colors.brand, Modifier.semantics { contentDescription = label })
            } else if (isNew) {
                NewsDot()
            }
        }
    }
}
