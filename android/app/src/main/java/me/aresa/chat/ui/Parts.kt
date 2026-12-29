package me.aresa.chat.ui

import androidx.annotation.DrawableRes
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.SliderState
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.ripple
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import me.aresa.chat.R
import me.aresa.chat.data.Words.t

enum class Size(val points: Double, val line: Int, val spacing: Double = 0.0) {
    DISPLAY(30.0, 36, -0.026),
    TITLE(20.0, 26, -0.02),
    BODY(16.0, 23),
    SMALL(14.0, 19),
    TINY(12.5, 17),
}

enum class Weight(val font: FontWeight) {
    NORMAL(FontWeight.Normal),
    MEDIUM(FontWeight.Medium),
    BOLD(FontWeight.SemiBold),
}

fun styleOf(size: Size, weight: Weight = Weight.NORMAL, family: FontFamily = Geist) =
    TextStyle(
        fontFamily = family,
        fontWeight = weight.font,
        fontSize = size.points.sp,
        lineHeight = size.line.sp,
        letterSpacing = size.spacing.em,
    )

@Composable
fun Txt(
    text: AnnotatedString,
    modifier: Modifier = Modifier,
    size: Size = Size.BODY,
    weight: Weight = Weight.NORMAL,
    color: Color = colors.text,
    lines: Int = Int.MAX_VALUE,
    align: TextAlign? = null,
    family: FontFamily = Geist,
) {
    Text(
        text,
        modifier,
        color,
        style = styleOf(size, weight, family),
        maxLines = lines,
        overflow = TextOverflow.Ellipsis,
        textAlign = align,
    )
}

@Composable
fun Txt(
    text: String,
    modifier: Modifier = Modifier,
    size: Size = Size.BODY,
    weight: Weight = Weight.NORMAL,
    color: Color = colors.text,
    lines: Int = Int.MAX_VALUE,
    align: TextAlign? = null,
    family: FontFamily = Geist,
) = Txt(AnnotatedString(text), modifier, size, weight, color, lines, align, family)

/** The name of a page or a part of it. */
@Composable
fun Heading(
    text: String,
    modifier: Modifier = Modifier,
    size: Size = Size.TITLE,
    weight: Weight = Weight.BOLD,
    color: Color = colors.text,
    lines: Int = 2,
    align: TextAlign? = null,
) = Txt(text, modifier.semantics { heading() }, size, weight, color, lines, align)

@Composable
fun Sign(@DrawableRes icon: Int, size: Dp = 19.dp, color: Color = colors.text, modifier: Modifier = Modifier) =
    Icon(painterResource(icon), null, modifier.size(size), color)

/** The only shadow: for what lies over the page. */
fun Modifier.floating(shape: Shape) =
    shadow(12.dp, shape, ambientColor = Color(0x3314141E), spotColor = Color(0x3314141E))

@Composable
fun Spinner(size: Dp = 20.dp, color: Color = colors.muted, modifier: Modifier = Modifier) =
    CircularProgressIndicator(modifier.size(size), color, 2.dp)

@Composable
fun IconButton(
    @DrawableRes icon: Int,
    label: String,
    modifier: Modifier = Modifier,
    color: Color? = null,
    back: Color? = null,
    /** Stands on its own circle, over the page. */
    raised: Boolean = false,
    small: Boolean = false,
    busy: Boolean = false,
    enabled: Boolean = true,
    selected: Boolean? = null,
    onClick: () -> Unit,
) {
    val tint = color ?: if (small) colors.muted else colors.text
    val side = if (small) 36.dp else 44.dp

    Box(
        modifier
            .size(side)
            .alpha(if (enabled) 1f else 0.35f)
            .then(if (raised) Modifier.floating(CircleShape) else Modifier)
            .clip(CircleShape)
            .background(back ?: if (raised) colors.card else Color.Transparent)
            .clickable(enabled = enabled && !busy, role = Role.Button, onClick = onClick)
            .semantics {
                contentDescription = label
                selected?.let { this.selected = it }
            },
        Alignment.Center,
    ) {
        if (busy) Spinner(if (small) 16.dp else 20.dp, tint) else Sign(icon, if (small) 18.dp else 21.dp, tint)
    }
}

enum class Kind { PRIMARY, PLAIN, DANGER }

@Composable
fun Button(
    text: String,
    modifier: Modifier = Modifier,
    kind: Kind = Kind.PRIMARY,
    @DrawableRes icon: Int? = null,
    small: Boolean = false,
    busy: Boolean = false,
    enabled: Boolean = true,
    onClick: () -> Unit,
) {
    val (back, front) =
        when (kind) {
            Kind.PRIMARY -> colors.primary to colors.onPrimary
            Kind.PLAIN -> colors.fill to colors.text
            Kind.DANGER -> colors.badSoft to colors.bad
        }

    Row(
        modifier
            .heightIn(min = if (small) 38.dp else 48.dp)
            .alpha(if (enabled && !busy) 1f else 0.5f)
            .clip(CircleShape)
            .background(back)
            .clickable(enabled = enabled && !busy, role = Role.Button, onClick = onClick)
            .padding(horizontal = if (small) 14.dp else 20.dp),
        Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
        Alignment.CenterVertically,
    ) {
        if (busy) Spinner(17.dp, front) else icon?.let { Sign(it, 17.dp, front) }
        Txt(text, size = if (small) Size.SMALL else Size.BODY, weight = Weight.MEDIUM, color = front, lines = 1)
    }
}

@Composable
fun Card(modifier: Modifier = Modifier, back: Color = colors.card, content: @Composable ColumnScope.() -> Unit) =
    Column(modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(back), content = content)

/** A hairline between rows. */
@Composable
fun Rule(inset: Dp = 16.dp, modifier: Modifier = Modifier) =
    Box(modifier.padding(start = inset).fillMaxWidth().height(0.7.dp).background(colors.line))

@Composable
fun ListRow(
    title: AnnotatedString,
    modifier: Modifier = Modifier,
    @DrawableRes icon: Int? = null,
    detail: AnnotatedString? = null,
    color: Color = colors.text,
    iconColor: Color = color,
    enabled: Boolean = true,
    selected: Boolean? = null,
    end: @Composable RowScope.() -> Unit = {},
    onClick: () -> Unit,
) {
    Row(
        modifier
            .fillMaxWidth()
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
            .semantics { selected?.let { this.selected = it } }
            .heightIn(min = 52.dp)
            .padding(horizontal = 16.dp, vertical = 10.dp),
        Arrangement.spacedBy(13.dp),
        Alignment.CenterVertically,
    ) {
        icon?.let { Sign(it, color = iconColor) }
        Column(Modifier.weight(1f)) {
            Txt(title, color = color, lines = 2)
            if (!detail.isNullOrEmpty()) {
                Txt(detail, size = Size.SMALL, color = colors.muted, lines = 3)
            }
        }
        end()
    }
}

@Composable
fun ListRow(
    title: String,
    modifier: Modifier = Modifier,
    @DrawableRes icon: Int? = null,
    detail: String? = null,
    color: Color = colors.text,
    enabled: Boolean = true,
    selected: Boolean? = null,
    end: @Composable RowScope.() -> Unit = {},
    onClick: () -> Unit,
) = ListRow(AnnotatedString(title), modifier, icon, detail?.let(::AnnotatedString), color, color, enabled, selected, end, onClick)

@Composable
fun Tick(isOn: Boolean) {
    if (isOn) Sign(R.drawable.check, 18.dp, colors.brand)
}

@Composable
fun Onward() = Sign(R.drawable.chevron_right, 18.dp, colors.muted)

/** Two to five kinds of one thing, one of them open. */
@Composable
fun <T> Segments(
    options: List<Pair<T, String>>,
    value: T,
    modifier: Modifier = Modifier,
    /** Stands beside the name. */
    mark: @Composable (T) -> Unit = {},
    onChange: (T) -> Unit,
) {
    Row(modifier.fillMaxWidth().background(colors.card, RoundedCornerShape(16.dp)).padding(3.dp)) {
        for ((key, name) in options) {
            val isOn = key == value
            Row(
                Modifier
                    .weight(1f)
                    .clip(RoundedCornerShape(13.dp))
                    .background(if (isOn) colors.fill else Color.Transparent)
                    .clickable(role = Role.Tab) { onChange(key) }
                    .semantics { selected = isOn }
                    .heightIn(min = 44.dp)
                    .padding(horizontal = 8.dp),
                Arrangement.spacedBy(5.dp, Alignment.CenterHorizontally),
                Alignment.CenterVertically,
            ) {
                Txt(
                    name,
                    Modifier.weight(1f, fill = false),
                    Size.SMALL,
                    Weight.MEDIUM,
                    if (isOn) colors.text else colors.muted,
                    2,
                    TextAlign.Center,
                )
                mark(key)
            }
        }
    }
}

@Composable
fun Toggle(isOn: Boolean, label: String, enabled: Boolean = true, onChange: (Boolean) -> Unit) =
    Switch(
        isOn,
        onChange,
        Modifier.semantics { contentDescription = label },
        enabled = enabled,
        colors =
            SwitchDefaults.colors(
                checkedThumbColor = Color.White,
                checkedTrackColor = colors.brand,
                checkedBorderColor = colors.brand,
                uncheckedThumbColor = Color.White,
                uncheckedTrackColor = colors.edge,
                uncheckedBorderColor = colors.edge,
            ),
    )

@Composable
fun Slider(
    value: Float,
    range: ClosedFloatingPointRange<Float>,
    label: String,
    /** The value in words. */
    shown: String,
    modifier: Modifier = Modifier,
    onEnd: () -> Unit = {},
    onChange: (Float) -> Unit,
) {
    val state = remember(range) { SliderState(value, trackRange = range) }
    state.value = value.coerceIn(range)
    androidx.compose.material3.Slider(
        state,
        onChange,
        modifier.height(38.dp).semantics {
            contentDescription = label
            stateDescription = shown
        },
        onValueChangeFinished = onEnd,
        thumb = { Box(Modifier.size(20.dp).background(colors.brand, CircleShape).padding(2.dp).background(colors.card, CircleShape)) },
        track = {
            val share = (it.value - range.start) / (range.endInclusive - range.start).coerceAtLeast(0.0001f)
            Box(Modifier.fillMaxWidth().height(6.dp).background(colors.edge, CircleShape)) {
                Box(Modifier.fillMaxWidth(share.coerceIn(0f, 1f)).height(6.dp).background(colors.brand, CircleShape))
            }
        },
    )
}

@Composable
fun Pill(text: String, back: Color = colors.fill, front: Color = colors.muted, modifier: Modifier = Modifier) =
    Txt(
        text,
        modifier.background(back, RoundedCornerShape(10.dp)).padding(horizontal = 9.dp, vertical = 3.dp),
        Size.TINY,
        Weight.MEDIUM,
        front,
        1,
    )

@Composable
fun Nothing(
    @DrawableRes icon: Int,
    title: String,
    modifier: Modifier = Modifier,
    action: @Composable ColumnScope.() -> Unit = {},
) {
    Box(modifier.fillMaxWidth(), Alignment.Center) {
        Column(
            Modifier.widthIn(max = 440.dp).padding(horizontal = 32.dp, vertical = 64.dp),
            Arrangement.spacedBy(10.dp),
            Alignment.CenterHorizontally,
        ) {
            Sign(icon, 30.dp, colors.muted)
            Heading(title, lines = 6, align = TextAlign.Center)
            action()
        }
    }
}

@Composable
fun Waiting(modifier: Modifier = Modifier) =
    Box(modifier.fillMaxWidth().heightIn(min = 160.dp), Alignment.Center) { Spinner(28.dp) }

@Composable
fun Field(
    value: String,
    label: String,
    modifier: Modifier = Modifier,
    longest: Int = Int.MAX_VALUE,
    singleLine: Boolean = true,
    onDone: (() -> Unit)? = null,
    onChange: (String) -> Unit,
) {
    BasicTextField(
        value,
        { onChange(it.take(longest)) },
        modifier.fillMaxWidth().semantics { contentDescription = label },
        textStyle = styleOf(Size.BODY).copy(color = colors.text),
        singleLine = singleLine,
        cursorBrush = SolidColor(colors.brand),
        keyboardOptions = KeyboardOptions(imeAction = if (onDone == null) ImeAction.Default else ImeAction.Done),
        keyboardActions = KeyboardActions { onDone?.invoke() },
        decorationBox = { words ->
            Box(
                Modifier
                    .background(colors.card, RoundedCornerShape(14.dp))
                    .heightIn(min = 48.dp)
                    .padding(horizontal = 14.dp, vertical = 11.dp),
                if (singleLine) Alignment.CenterStart else Alignment.TopStart,
            ) {
                if (value.isEmpty()) Txt(label, color = colors.muted)
                words()
            }
        },
    )
}

@Composable
fun SearchField(value: String, label: String, modifier: Modifier = Modifier, onChange: (String) -> Unit) {
    Row(
        modifier.fillMaxWidth().background(colors.card, RoundedCornerShape(14.dp)).heightIn(min = 46.dp).padding(start = 14.dp, end = 4.dp),
        Arrangement.spacedBy(9.dp),
        Alignment.CenterVertically,
    ) {
        Sign(R.drawable.search, 18.dp, colors.muted)
        BasicTextField(
            value,
            onChange,
            Modifier.weight(1f).semantics { contentDescription = label },
            textStyle = styleOf(Size.BODY).copy(color = colors.text),
            singleLine = true,
            cursorBrush = SolidColor(colors.brand),
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
            decorationBox = { words ->
                Box(Modifier.padding(vertical = 10.dp)) {
                    if (value.isEmpty()) Txt(label, color = colors.muted, lines = 1)
                    words()
                }
            },
        )
        if (value.isNotEmpty()) {
            IconButton(R.drawable.x, t("Clear"), small = true) { onChange("") }
        }
    }
}

@Composable
fun Face(name: String) =
    Box(Modifier.size(36.dp).background(colors.brandSoft, CircleShape), Alignment.Center) {
        Txt(name.take(1).uppercase(), size = Size.SMALL, weight = Weight.BOLD, color = colors.brand)
    }

@Composable
fun NewsDot(modifier: Modifier = Modifier) {
    val label = t("Something new")
    Spacer(modifier.size(8.dp).background(colors.brand, CircleShape).semantics { contentDescription = label })
}

/** A row that also answers to a long press. */
@Composable
fun Modifier.pressed(onLongClick: (() -> Unit)? = null, longLabel: String? = null, onClick: () -> Unit) =
    combinedClickable(
        interactionSource = remember { MutableInteractionSource() },
        indication = ripple(),
        role = Role.Button,
        onLongClick = onLongClick,
        onLongClickLabel = longLabel,
        onClick = onClick,
    )
