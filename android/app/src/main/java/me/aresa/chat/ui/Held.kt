package me.aresa.chat.ui

import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.layout
import kotlinx.coroutines.flow.filter

/**
 * Keeps the words the person reads in their place while the answer grows below them.
 * The list of messages is counted from its end, so a row that grows would push away everything above.
 */
class Held(private val list: LazyListState) {
    /** By how much the rows are away from their place until the list has scrolled after them. */
    private var grown by mutableIntStateOf(0)

    val place =
        Modifier.layout { measurable, constraints ->
            val rows = measurable.measure(constraints)
            layout(rows.width, rows.height) { rows.place(0, grown) }
        }

    /** At the very end the person follows what is being written, so there is nothing to keep. */
    fun change(key: Any, by: Int) =
        Snapshot.withoutReadObservation {
            val isReadInside = list.firstVisibleItemScrollOffset > 0 && list.layoutInfo.visibleItemsInfo.firstOrNull()?.key == key
            if (by != 0 && isReadInside) grown += by
        }

    suspend fun follow() =
        snapshotFlow { grown }.filter { it != 0 }.collect {
            val by = grown
            grown = 0
            list.dispatchRawDelta(by.toFloat())
        }
}

@Composable
fun rememberHeld(list: LazyListState): Held {
    val held = remember(list) { Held(list) }
    LaunchedEffect(held) { held.follow() }

    return held
}

/** A row of the list, by its key there. */
@Composable
fun Modifier.heldBy(held: Held, key: Any): Modifier {
    val last = remember(held, key) { intArrayOf(0, 0) }

    return layout { measurable, constraints ->
        val row = measurable.measure(constraints)
        // Of another width it is another text, not a longer one.
        if (last[0] == row.width) held.change(key, row.height - last[1])
        last[0] = row.width
        last[1] = row.height
        layout(row.width, row.height) { row.place(0, 0) }
    }
}
