package me.aresa.chat.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

/** Every menu, choice and small form. It comes from below and is at most 560 wide. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Sheet(
    title: String,
    onClose: () -> Unit,
    /** Stands beside the title. */
    end: @Composable () -> Unit = {},
    /** Stays over what scrolls. */
    head: (@Composable () -> Unit)? = null,
    /** Stays under what scrolls. */
    footer: (@Composable ColumnScope.() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    ModalBottomSheet(
        onClose,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        sheetMaxWidth = 560.dp,
        shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp),
        containerColor = colors.canvas,
        contentColor = colors.text,
        tonalElevation = 0.dp,
        scrimColor = colors.shade,
        dragHandle = {
            Box(Modifier.padding(top = 8.dp, bottom = 14.dp).width(38.dp).height(5.dp).background(colors.edge, CircleShape))
        },
        contentWindowInsets = { WindowInsets() },
    ) {
        Box {
            Column(Modifier.imePadding().navigationBarsPadding().padding(horizontal = 16.dp).padding(bottom = 12.dp)) {
                Row(
                    Modifier.fillMaxWidth().padding(bottom = 12.dp),
                    Arrangement.spacedBy(12.dp),
                    Alignment.CenterVertically,
                ) {
                    Heading(title, Modifier.weight(1f))
                    end()
                }
                head?.let { Box(Modifier.padding(bottom = 12.dp)) { it() } }
                Column(
                    Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState()),
                    Arrangement.spacedBy(12.dp),
                    content = content,
                )
                footer?.let { Column(Modifier.padding(top = 12.dp), Arrangement.spacedBy(8.dp), content = it) }
            }
            Toasts()
        }
    }
}
