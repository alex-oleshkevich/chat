package me.aresa.chat.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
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
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.launch
import me.aresa.chat.R
import me.aresa.chat.data.Depth
import me.aresa.chat.data.Me
import me.aresa.chat.data.Model
import me.aresa.chat.data.Store
import me.aresa.chat.data.Words.t
import kotlin.math.roundToInt

private const val SEARCH_FROM = 8

/** The list closes before the server knows of the choice. */
private val scope = MainScope()

@Composable
fun ModelList(
    title: String,
    models: List<Model>,
    value: Long? = null,
    /** Shows the way to the settings of models. */
    withSettings: Boolean = false,
    onClose: () -> Unit,
    onChoose: (Long) -> Unit,
) {
    val nav = LocalNav.current
    var isAll by remember { mutableStateOf(false) }
    var text by remember { mutableStateOf("") }
    val short = models.filter { it.shown || it.id == value }
    val shown = (if (isAll) models else short).filter { "${it.name} ${it.maker}".contains(text.trim(), ignoreCase = true) }

    Sheet(
        if (isAll) t("All models") else title,
        onClose,
        end = { if (isAll) Button(t("Back"), kind = Kind.PLAIN, small = true) { isAll = false } },
    ) {
        if (isAll || short.size >= SEARCH_FROM) {
            SearchField(text, t("Find a model")) { text = it }
        }
        Card {
            shown.forEachIndexed { index, model ->
                if (index > 0) Rule()
                val isChosen = model.id == value
                Row(verticalAlignment = Alignment.CenterVertically) {
                    ListRow(
                        model.name,
                        Modifier.weight(1f),
                        detail = (listOfNotNull(model.maker.takeIf { isAll }) + goodFor(model)).filter { it.isNotEmpty() }.joinToString(" · "),
                        selected = isChosen,
                        end = {
                            weightOf(model)?.let { Txt(it, size = Size.SMALL, color = colors.muted) }
                            Tick(isChosen)
                        },
                    ) {
                        if (!model.shown) scope.launch { Store.show(model, true) }
                        onClose()
                        onChoose(model.id)
                    }
                    if (!isAll && model.shown && !model.featured && !model.main) {
                        IconButton(R.drawable.x, t("Remove :name from the list", "name" to model.name), small = true) {
                            scope.launch { Store.show(model, false) }
                        }
                    }
                }
            }
            if (shown.isEmpty()) {
                Txt(t("Nothing found"), Modifier.padding(16.dp), color = colors.muted)
            }
            if (!isAll && short.size < models.size) {
                Rule()
                ListRow(t("All models"), end = { Onward() }) { isAll = true }
            }
            if (!isAll && withSettings) {
                Rule()
                ListRow(t("Set up models"), end = { Onward() }) {
                    onClose()
                    nav.page("/settings/models", t("Models"))
                }
            }
        }
    }
}

/** What to choose the model for. The price tells how strong it is, the rest is known from its maker. */
private fun goodFor(model: Model) =
    listOfNotNull(
        when {
            model.weight >= 2 -> t("for hard tasks")
            model.weight <= 0.5 -> t("for simple questions")
            else -> t("for everyday tasks")
        },
        t("only talks, without the internet and files").takeUnless { model.usesTools },
        t("does not see pictures").takeUnless { model.seesImages },
    )

/** How fast the model uses up the plan beside the first one of the list. */
fun weightOf(model: Model) =
    when {
        model.weight <= 0.5 -> t("lasts longer")
        model.weight >= 2 -> t("takes ×:times", "times" to model.weight.roundToInt())
        else -> null
    }

private val Depth.sign
    get() =
        when (this) {
            Depth.USUAL -> R.drawable.gauge
            Depth.THINK -> R.drawable.lightbulb
            Depth.RESEARCH -> R.drawable.telescope
        }

private val Depth.words
    get() =
        when (this) {
            Depth.USUAL -> t("Usual answer")
            Depth.THINK -> t("Think longer")
            Depth.RESEARCH -> t("Deep research")
        }

/** The depths one can ask this model for. A research has a model of its own to search. One is no choice. */
fun depthsOf(me: Me, model: Model?) =
    listOfNotNull(
        Depth.USUAL,
        Depth.THINK.takeIf { model?.thinks == true },
        Depth.RESEARCH.takeIf { model != null && me.internet },
    )

@Composable
fun DepthRows(depths: List<Depth>, value: Depth, onChange: (Depth) -> Unit) {
    if (depths.size < 2) {
        return
    }
    Card {
        depths.forEachIndexed { index, depth ->
            if (index > 0) Rule(48.dp)
            ListRow(depth.words, icon = depth.sign, selected = depth == value, end = { Tick(depth == value) }) { onChange(depth) }
        }
    }
}

/** Stands above the field while the next question asks for more than a usual answer. */
@Composable
fun DepthChip(depth: Depth, onDrop: () -> Unit) {
    if (depth == Depth.USUAL) {
        return
    }
    val label = t("How to answer: :name", "name" to depth.words)
    Row(
        Modifier
            .clip(RoundedCornerShape(18.dp))
            .background(colors.brandSoft)
            .clickable(onClickLabel = t("Remove"), role = Role.Button, onClick = onDrop)
            .semantics { contentDescription = label }
            .heightIn(min = 36.dp)
            .padding(horizontal = 13.dp),
        Arrangement.spacedBy(7.dp),
        Alignment.CenterVertically,
    ) {
        Sign(depth.sign, 15.dp, colors.brand)
        Txt(depth.words, size = Size.SMALL, weight = Weight.MEDIUM, color = colors.brand)
        Sign(R.drawable.x, 15.dp, colors.brand)
    }
}

/** Stands above a question that asked for more than a usual answer. */
@Composable
fun DepthNote(depth: Depth) {
    if (depth != Depth.USUAL) Aside(depth.sign, depth.words)
}

/** A few quiet words beside a small sign. */
@Composable
fun Aside(icon: Int, text: String) =
    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
        Sign(icon, 14.dp, colors.muted)
        Box { Txt(text, size = Size.SMALL, color = colors.muted, lines = 1) }
    }
