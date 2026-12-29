package me.aresa.chat.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.launch
import me.aresa.chat.R
import me.aresa.chat.data.Api
import me.aresa.chat.data.ChatItem
import me.aresa.chat.data.Drafts
import me.aresa.chat.data.Folder
import me.aresa.chat.data.Store
import me.aresa.chat.data.TEMPORARY
import me.aresa.chat.data.Words.t

data class MenuChat(
    val uid: String,
    val title: String,
    val folderId: Long?,
    val isPinned: Boolean,
    val isMine: Boolean,
    val isTemporary: Boolean = false,
) {
    constructor(chat: ChatItem) : this(chat.uid, chat.title, chat.folderId, chat.pinned, chat.mine)
}

private enum class Part { MENU, RENAME, FOLDER, NEW }

/** The menu closes before the work is done, so the work may not end with it. */
private val scope = MainScope()

@Composable
fun ChatMenu(
    chat: MenuChat,
    /** The chat was changed while it is open. */
    onChanged: () -> Unit = {},
    /** The chat was put away while it is open. */
    onAway: () -> Unit = {},
    /** The way to the questions of the chat, when it is open. */
    onContents: (() -> Unit)? = null,
    onClose: () -> Unit,
) {
    val nav = LocalNav.current
    val base = "/chats/${chat.uid}"
    var part by remember { mutableStateOf(Part.MENU) }

    fun change(work: suspend () -> Unit, then: () -> Unit = {}) {
        onClose()
        scope.launch {
            if (attempt { work() }) {
                onChanged()
                then()
            }
            Store.side.refresh()
        }
    }

    fun patch(field: Pair<String, Any?>, then: () -> Unit = {}) = change({ Api.send("PATCH", base, field) }, then)

    fun putAway(words: String, work: suspend () -> Unit, back: suspend () -> Unit) =
        change(work) {
            onAway()
            Toaster.show(words, t("Undo")) { change(back) }
        }

    when {
        chat.isTemporary ->
            Sheet(t("Temporary chat"), onClose) {
                onContents?.let { ContentsRow(it, onClose) }
                Card {
                    ListRow(t("Keep the chat"), icon = R.drawable.bookmark) {
                        patch("temporary" to false) { Toaster.show(t("The chat is kept.")) }
                    }
                    Rule(48.dp)
                    ListRow(t("Delete now"), icon = R.drawable.trash_2, color = colors.bad) {
                        change({ Api.send("DELETE", base) }) {
                            Drafts.set("$TEMPORARY${chat.uid}", "")
                            onAway()
                            Toaster.show(t("The chat is deleted for good."))
                        }
                    }
                }
            }

        part == Part.RENAME -> {
            var title by remember { mutableStateOf(chat.title) }
            val field = remember { FocusRequester() }
            val save = { if (title.isNotBlank()) patch("title" to title.trim()) }
            LaunchedEffect(Unit) { field.requestFocus() }
            Sheet(t("Rename"), onClose, footer = { Button(t("Save"), enabled = title.isNotBlank(), onClick = save) }) {
                Field(title, t("Name"), Modifier.focusRequester(field), 120, onDone = save) { title = it }
            }
        }

        part == Part.FOLDER ->
            Sheet(t("Move to a folder"), onClose) {
                Card {
                    for (folder in listOf(Folder(0, t("No folder"))) + Store.side.data?.folders.orEmpty()) {
                        val isHere = folder.id == (chat.folderId ?: 0)
                        ListRow(folder.name, icon = R.drawable.folder, selected = isHere, end = { Tick(isHere) }) {
                            patch("folder_id" to folder.id)
                        }
                    }
                    ListRow(t("New folder"), icon = R.drawable.folder_plus) { part = Part.NEW }
                }
            }

        part == Part.NEW -> FolderSheet(null, chat.uid, onClose)

        else ->
            Sheet(chat.title.ifEmpty { t("New chat") }, onClose) {
                onContents?.let { ContentsRow(it, onClose) }
                Card {
                    ListRow(if (chat.isMine) t("Share") else t("People and leaving"), icon = R.drawable.users) {
                        onClose()
                        nav.page("/c/${chat.uid}?share=true", chat.title)
                    }
                    if (chat.isMine) {
                        Rule(48.dp)
                        ListRow(t("Rename"), icon = R.drawable.pencil) { part = Part.RENAME }
                        Rule(48.dp)
                        ListRow(
                            if (chat.isPinned) t("Unpin") else t("Pin"),
                            icon = if (chat.isPinned) R.drawable.pin_off else R.drawable.pin,
                        ) { patch("pinned" to !chat.isPinned) }
                        Rule(48.dp)
                        ListRow(t("Move to a folder"), icon = R.drawable.folder) { part = Part.FOLDER }
                        Rule(48.dp)
                        ListRow(t("Archive"), icon = R.drawable.archive) {
                            putAway(
                                t("Chat archived."),
                                { Api.send("PATCH", base, "archived" to true) },
                                { Api.send("PATCH", base, "archived" to false) },
                            )
                        }
                    }
                }
                if (chat.isMine) {
                    Card {
                        ListRow(t("Delete"), icon = R.drawable.trash_2, color = colors.bad) {
                            putAway(
                                t("Chat deleted."),
                                { Api.send("DELETE", base) },
                                { Api.send("POST", "$base/restore") },
                            )
                        }
                    }
                }
            }
    }
}

@Composable
private fun ContentsRow(onContents: () -> Unit, onClose: () -> Unit) =
    Card {
        ListRow(t("Contents and search in this chat"), icon = R.drawable.list) {
            onClose()
            onContents()
        }
    }
