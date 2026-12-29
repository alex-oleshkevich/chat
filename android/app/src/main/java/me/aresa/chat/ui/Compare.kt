package me.aresa.chat.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import me.aresa.chat.R
import me.aresa.chat.data.Model
import me.aresa.chat.data.Words.t
import me.aresa.chat.data.Words.tn
import me.aresa.chat.data.kept

/** As many as the server lets answer together. */
private const val MOST = 3

/** Stands above the field while several models answer: a press opens their list, the cross goes back to one model. */
@Composable
fun CompareChip(count: Int, onOpen: () -> Unit, onOff: () -> Unit) {
    val name = tn(count, ":count model", ":count models")
    val label = t("Comparison: :name", "name" to name)
    val off = t("Turn off the comparison")
    Row(Modifier.clip(RoundedCornerShape(18.dp)).background(colors.brandSoft), verticalAlignment = Alignment.CenterVertically) {
        Row(
            Modifier
                .clickable(role = Role.Button, onClick = onOpen)
                .semantics { contentDescription = label }
                .heightIn(min = 36.dp)
                .padding(start = 13.dp, end = 4.dp),
            Arrangement.spacedBy(7.dp),
            Alignment.CenterVertically,
        ) {
            Sign(R.drawable.columns_2, 15.dp, colors.brand)
            Txt(name, size = Size.SMALL, weight = Weight.MEDIUM, color = colors.brand)
        }
        Box(
            Modifier.clickable(role = Role.Button, onClick = onOff).semantics { contentDescription = off }.size(40.dp, 36.dp),
            Alignment.Center,
        ) { Sign(R.drawable.x, 15.dp, colors.brand) }
    }
}

@Composable
fun CompareSheet(models: List<Model>, chosen: List<Long>, onClose: () -> Unit, onChoose: (List<Long>) -> Unit) {
    val short = models.filter { it.shown || it.id in chosen }.takeIf { it.size > 1 } ?: models
    val (last, setLast) = kept("compare", emptyList<Long>())
    var ids by remember { mutableStateOf(chosen.ifEmpty { last }.filter { id -> short.any { it.id == id } }) }

    Sheet(
        t("Compare models"),
        onClose,
        footer = {
            Button(if (chosen.isEmpty()) t("Turn on") else t("Save"), Modifier.fillMaxWidth(), enabled = ids.size > 1) {
                val inOrder = short.map { it.id }.filter { it in ids }
                setLast(inOrder)
                onClose()
                onChoose(inOrder)
            }
        },
    ) {
        Card {
            short.forEachIndexed { index, model ->
                if (index > 0) Rule()
                val isOn = model.id in ids
                val isOpen = isOn || ids.size < MOST
                ListRow(
                    model.name,
                    color = if (isOpen) colors.text else colors.muted,
                    enabled = isOpen,
                    selected = isOn,
                    end = {
                        weightOf(model)?.let { Txt(it, size = Size.SMALL, color = colors.muted) }
                        Tick(isOn)
                    },
                ) { ids = if (isOn) ids - model.id else ids + model.id }
            }
        }
    }
}
