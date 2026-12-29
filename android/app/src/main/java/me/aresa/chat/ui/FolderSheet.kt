package me.aresa.chat.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts.OpenMultipleDocuments
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import me.aresa.chat.ChatApp
import me.aresa.chat.R
import me.aresa.chat.data.Api
import me.aresa.chat.data.FileCard
import me.aresa.chat.data.Folder
import me.aresa.chat.data.FolderMemory
import me.aresa.chat.data.Store
import me.aresa.chat.data.Words.t
import me.aresa.chat.data.reason
import me.aresa.chat.data.tried

private const val LONGEST = 20_000

@Serializable
private data class Made(val id: Long)

private enum class FolderPart { RULES, MEMORY, FILES }

/** Makes a folder when there is none yet. A chat, when given, goes into the new one. */
@Composable
fun FolderSheet(folder: Folder?, chat: String? = null, onClose: () -> Unit) {
    val nav = LocalNav.current
    val scope = rememberCoroutineScope()
    var name by remember { mutableStateOf(folder?.name.orEmpty()) }
    var rules by remember { mutableStateOf(folder?.instructions.orEmpty()) }
    var part by remember { mutableStateOf(FolderPart.RULES) }
    var memory by remember { mutableStateOf<FolderMemory?>(null) }
    var problem by remember { mutableStateOf<Throwable?>(null) }
    var isRemoving by remember { mutableStateOf(false) }
    var isBusy by remember { mutableStateOf(false) }
    val field = remember { FocusRequester() }

    LaunchedEffect(folder) {
        if (folder == null) {
            field.requestFocus()
        } else {
            tried { Api.get<FolderMemory>("/folders/${folder.id}/memory") }.onSuccess { memory = it }.onFailure { problem = it }
        }
    }

    fun change(work: suspend () -> Unit) {
        scope.launch {
            isBusy = true
            val isDone = attempt(work)
            isBusy = false
            if (isDone) {
                Store.side.refresh()
                onClose()
            }
        }
    }

    fun save() {
        val body = arrayOf("name" to name.trim(), "instructions" to rules, "chat" to chat)
        if (folder == null) {
            change {
                val made = Api.ask<Made>("POST", "/folders", *body)
                if (chat == null) nav.begin(folder = made.id)
            }
        } else {
            // A memory that has not come yet is not sent, so it stays as it is.
            val about =
                memory?.let { arrayOf("memory" to it.text, "sees_common" to it.seesCommon, "memory_at" to it.updatedAt) }
                    ?: emptyArray()
            change { Api.send("PUT", "/folders/${folder.id}", *body, *about) }
        }
    }

    if (isRemoving && folder != null) {
        Sheet(t("Delete the folder?"), { isRemoving = false }) {
            Txt(t("The rules and the memory go away. The chats, files and tasks stay."))
            Button(t("Delete"), kind = Kind.DANGER, busy = isBusy) {
                change { Api.send("DELETE", "/folders/${folder.id}") }
            }
        }
        return
    }

    Sheet(
        if (folder == null) t("New folder") else t("Folder"),
        onClose,
        footer = {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (folder != null) {
                    Button(t("Delete"), kind = Kind.DANGER) { isRemoving = true }
                }
                Button(
                    if (folder == null) t("Create") else t("Save"),
                    Modifier.weight(1f),
                    busy = isBusy,
                    enabled = name.isNotBlank(),
                    onClick = ::save,
                )
            }
        },
    ) {
        Field(name, t("Name"), Modifier.focusRequester(field), 80) { name = it }
        if (folder != null) {
            val parts =
                listOf(FolderPart.RULES to t("Rules"), FolderPart.MEMORY to t("Memory"), FolderPart.FILES to t("Files"))
            Segments(parts, part) { part = it }
            // One height for all three, so the sheet does not jump.
            Column(Modifier.height(260.dp), Arrangement.spacedBy(10.dp)) {
                when (part) {
                    FolderPart.RULES ->
                        Field(rules, t("Rules for answers"), Modifier.fillMaxHeight(), LONGEST, singleLine = false) { rules = it }

                    FolderPart.MEMORY -> {
                        val known = memory
                        val failed = problem
                        when {
                            known != null -> {
                                Field(known.text, t("Memory of the folder"), Modifier.weight(1f), LONGEST, singleLine = false) {
                                    memory = known.copy(text = it)
                                }
                                val label = t("Use the memory for all chats too")
                                val turn = { memory = known.copy(seesCommon = !known.seesCommon) }
                                Card { ListRow(label, end = { Toggle(known.seesCommon, label) { turn() } }, onClick = turn) }
                            }

                            failed != null -> Txt(reason(failed), color = colors.muted)
                            else -> Waiting()
                        }
                    }

                    FolderPart.FILES -> Knowledge(folder.id)
                }
            }
        }
    }
}

/** The files that answers in this folder rest on. */
@Composable
private fun Knowledge(folder: Long) {
    val scope = rememberCoroutineScope()
    val url = "/folders/$folder/files"
    var files by remember { mutableStateOf(emptyList<FileCard>()) }
    var isBusy by remember { mutableStateOf(false) }
    val read: suspend () -> Unit = { attempt { files = Api.get(url) } }
    val pick =
        rememberLauncherForActivityResult(OpenMultipleDocuments()) { picked ->
            scope.launch {
                isBusy = true
                for (address in picked) {
                    attempt {
                        val (file, name, mime) = ChatApp.copies.take(address)
                        val card = Api.upload(file, name, mime)
                        Api.send("PUT", "$url/${card.uid}")
                    }
                }
                read()
                isBusy = false
            }
        }
    LaunchedEffect(folder) { read() }

    Column(Modifier.verticalScroll(rememberScrollState()), Arrangement.spacedBy(8.dp)) {
        if (files.isNotEmpty()) {
            Card {
                for (file in files) {
                    Row(
                        Modifier.heightIn(min = 44.dp).padding(start = 14.dp, end = 4.dp),
                        Arrangement.spacedBy(10.dp),
                        Alignment.CenterVertically,
                    ) {
                        Sign(R.drawable.file_text, 16.dp, colors.muted)
                        Txt(file.name, Modifier.weight(1f), Size.SMALL, lines = 1)
                        IconButton(R.drawable.x, t("Remove :name", "name" to file.name), small = true) {
                            scope.launch {
                                attempt { Api.send("DELETE", "$url/${file.uid}") }
                                read()
                            }
                        }
                    }
                }
            }
        }
        Button(t("Add files"), kind = Kind.PLAIN, icon = R.drawable.plus, small = true, busy = isBusy) {
            pick.launch(arrayOf("*/*"))
        }
    }
}
