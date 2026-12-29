package me.aresa.chat.ui

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts.OpenMultipleDocuments
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.launch
import me.aresa.chat.ChatApp
import me.aresa.chat.R
import me.aresa.chat.data.Api
import me.aresa.chat.data.Items
import me.aresa.chat.data.ShelfItem
import me.aresa.chat.data.Words.t
import me.aresa.chat.data.reason
import me.aresa.chat.data.shortDate
import me.aresa.chat.data.tried

private val TAGS = Regex("<[^>]*>")

/** Everything made and uploaded, page by page. */
private class Shelf {
    val items = mutableStateListOf<ShelfItem>()
    var isRead by mutableStateOf(false)
    var problem by mutableStateOf<Throwable?>(null)
    private var page = 0
    private var hasMore = true
    private var isReading = false

    suspend fun more(query: String, kind: String, isStarred: Boolean) {
        if (isReading || !hasMore) {
            return
        }
        isReading = true
        try {
            tried {
                Api.get<Items<ShelfItem>>("/library?q=${Uri.encode(query)}&kind=$kind&starred=$isStarred&page=$page")
            }.onSuccess { found ->
                val known = items.map { it.uid }.toSet()
                items += found.items.filter { it.uid !in known }
                hasMore = found.hasMore
                page += 1
                problem = null
            }.onFailure { problem = it }
            isRead = true
        } finally {
            isReading = false
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Library() {
    val nav = LocalNav.current
    val scope = rememberCoroutineScope()
    val isStarred = nav.isStarred
    var text by rememberSaveable { mutableStateOf("") }
    var kind by rememberSaveable { mutableStateOf("") }
    var isBusy by remember { mutableStateOf(false) }
    var isPulled by remember { mutableStateOf(false) }
    var shelf by remember { mutableStateOf(Shelf()) }
    var shown by remember { mutableStateOf<ShelfItem?>(null) }
    val grid = rememberLazyGridState()
    val query = text.trim()

    // The old things stay until the new ones are here, so the page does not blink.
    val readAgain: suspend () -> Unit = {
        val next = Shelf()
        next.more(query, kind, isStarred)
        shelf = next
    }
    LaunchedEffect(query, kind, isStarred) {
        if (query.isNotEmpty()) delay(TYPING)
        readAgain()
        grid.scrollToItem(0)
    }
    LaunchedEffect(shelf) {
        snapshotFlow { grid.layoutInfo.run { (visibleItemsInfo.lastOrNull()?.index ?: 0) >= totalItemsCount - 6 } }
            .filter { it && shelf.isRead }
            .collect { shelf.more(query, kind, isStarred) }
    }
    val pick =
        rememberLauncherForActivityResult(OpenMultipleDocuments()) { picked ->
            scope.launch {
                isBusy = true
                for (address in picked) {
                    attempt {
                        val (file, name, mime) = ChatApp.copies.take(address)
                        Api.upload(file, name, mime)
                    }
                }
                readAgain()
                isBusy = false
            }
        }
    val open = { item: ShelfItem ->
        when {
            item.isArtifact -> nav.page("/a/${item.uid}", item.name)
            item.kind == "image" -> shown = item
            item.kind == "video" -> nav.page("/video/${item.uid}", item.name)
            item.kind == "audio" -> nav.page("/sound/${item.uid}", item.name)
            else -> scope.launch { attempt { ChatApp.copies.shareFile(item.uid, item.name) } }
        }
        Unit
    }
    val star = { item: ShelfItem ->
        scope.launch {
            val place = if (item.isArtifact) "artifacts" else "files"
            if (attempt { Api.send("PATCH", "/$place/${item.uid}", "starred" to !item.starred) }) {
                val index = shelf.items.indexOf(item)
                if (index >= 0) {
                    if (isStarred) shelf.items.removeAt(index) else shelf.items[index] = item.copy(starred = !item.starred)
                }
            }
        }
        Unit
    }

    Column(Modifier.fillMaxSize()) {
        PageTitle(if (isStarred) t("Favorites") else t("Library")) {
            IconButton(
                R.drawable.star,
                t("Favorites"),
                color = if (isStarred) colors.brand else colors.text,
                back = if (isStarred) colors.brandSoft else null,
                selected = isStarred,
            ) { nav.isStarred = !isStarred }
            IconButton(R.drawable.upload, t("Upload"), busy = isBusy) { pick.launch(arrayOf("*/*")) }
        }
        SearchField(text, t("Search by name, description and text"), Modifier.padding(horizontal = 16.dp)) { text = it }
        Kinds(kind) { kind = it }
        PullToRefreshBox(
            isPulled,
            {
                scope.launch {
                    isPulled = true
                    readAgain()
                    isPulled = false
                }
            },
        ) {
            LazyVerticalGrid(
                GridCells.Adaptive(160.dp),
                Modifier.fillMaxSize(),
                grid,
                PaddingValues(start = 16.dp, end = 16.dp, bottom = BAR_ROOM),
                verticalArrangement = Arrangement.spacedBy(14.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                if (shelf.items.isEmpty()) {
                    item(span = { GridItemSpan(maxLineSpan) }) {
                        val problem = shelf.problem
                        when {
                            !shelf.isRead -> Waiting()
                            problem != null -> Nothing(R.drawable.library, reason(problem))
                            query.isNotEmpty() || kind.isNotEmpty() -> Nothing(R.drawable.search, t("Nothing found"))
                            isStarred -> Nothing(R.drawable.star, t("No favorites yet"))
                            else -> Nothing(R.drawable.library, t("Everything you make is kept here"))
                        }
                    }
                }
                items(shelf.items, { it.uid }) { item -> Tile(item, { open(item) }) { star(item) } }
            }
        }
    }
    shown?.let { Viewer(it.uid, it.name) { shown = null } }
}

@Composable
private fun Kinds(value: String, onChange: (String) -> Unit) {
    val kinds =
        listOf(
            "" to t("All"),
            "image" to t("Pictures"),
            "video" to t("Video"),
            "audio" to t("Sound"),
            "document" to t("Documents"),
            "artifact" to t("Artifacts"),
        )
    Row(
        Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 12.dp),
        Arrangement.spacedBy(8.dp),
    ) {
        for ((name, title) in kinds) {
            val isOn = name == value
            Box(
                Modifier
                    .clip(CircleShape)
                    .background(if (isOn) colors.primary else colors.fill)
                    .clickable(role = Role.Button) { onChange(name) }
                    .semantics { selected = isOn }
                    .heightIn(min = 38.dp)
                    .padding(horizontal = 15.dp),
                Alignment.Center,
            ) { Txt(title, size = Size.SMALL, weight = Weight.MEDIUM, color = if (isOn) colors.onPrimary else colors.text) }
        }
    }
}

@Composable
private fun Tile(item: ShelfItem, onOpen: () -> Unit, onStar: () -> Unit) {
    val shape = RoundedCornerShape(18.dp)
    val sign =
        when {
            item.isArtifact -> R.drawable.layers
            item.kind == "video" -> R.drawable.video
            item.kind == "audio" -> R.drawable.volume_2
            else -> R.drawable.file_text
        }
    // Rounder corners below would cut the first letters of the date.
    val around = RoundedCornerShape(18.dp, 18.dp, 6.dp, 6.dp)
    Column(Modifier.clip(around).clickable(role = Role.Button, onClick = onOpen), Arrangement.spacedBy(5.dp)) {
        val square = Modifier.fillMaxWidth().aspectRatio(1f).clip(shape)
        if (item.kind == "image" && !item.isArtifact) {
            Picture(item.uid, square, isSmall = true)
        } else {
            Column(square.background(colors.card).padding(14.dp), Arrangement.spacedBy(10.dp)) {
                Sign(sign, 22.dp, colors.brand)
                Txt(item.start.orEmpty().replace(TAGS, " ").trim(), size = Size.TINY, color = colors.muted, lines = 5)
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Txt(item.name, size = Size.SMALL, weight = Weight.MEDIUM, lines = 1)
                Txt(shortDate(item.updatedAt), size = Size.TINY, color = colors.muted)
            }
            IconButton(
                if (item.starred) R.drawable.star_filled else R.drawable.star,
                if (item.starred) t("Remove from favorites") else t("Add to favorites"),
                color = if (item.starred) colors.brand else colors.muted,
                small = true,
                selected = item.starred,
                onClick = onStar,
            )
        }
    }
}
