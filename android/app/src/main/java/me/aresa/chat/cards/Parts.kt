package me.aresa.chat.cards

import android.content.ClipData
import android.net.Uri
import androidx.annotation.DrawableRes
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.toClipEntry
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import me.aresa.chat.R
import me.aresa.chat.data.KeptValue
import me.aresa.chat.data.Words
import me.aresa.chat.data.kept
import me.aresa.chat.data.num
import me.aresa.chat.ui.Heading
import me.aresa.chat.ui.IconButton
import me.aresa.chat.ui.Rule
import me.aresa.chat.ui.Sign
import me.aresa.chat.ui.Size
import me.aresa.chat.ui.Slider
import me.aresa.chat.ui.Txt
import me.aresa.chat.ui.Weight
import me.aresa.chat.ui.colors
import me.aresa.chat.ui.follow
import me.aresa.chat.ui.styleOf
import java.text.DecimalFormatSymbols
import kotlin.math.roundToInt
import kotlin.math.roundToLong

/** What a person ticks on a card is kept under this name. */
val CardId = staticCompositionLocalOf { "" }

@Composable
inline fun <reified T> cardState(initial: T): KeptValue<T> = kept("card:${CardId.current}", initial)

/** The time now, told again every so often. */
@Composable
fun now(every: Long, isOn: Boolean = true): Long {
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(every, isOn) {
        while (isOn) {
            now = System.currentTimeMillis()
            delay(every)
        }
    }

    return now
}

class Copying(val text: String?, val copy: (String) -> Unit) {
    operator fun component1() = text

    operator fun component2() = copy
}

/** Puts words into the clipboard and tells for a moment which ones. */
@Composable
fun copying(): Copying {
    val clipboard = LocalClipboard.current
    val scope = rememberCoroutineScope()
    var copied by remember { mutableStateOf<String?>(null) }

    return Copying(copied) { text ->
        scope.launch {
            clipboard.setClipEntry(ClipData.newPlainText("", text).toClipEntry())
            copied = text
            delay(1_500)
            copied = null
        }
    }
}

fun mapOf(address: String) = "https://www.google.com/maps/search/?api=1&query=${Uri.encode(address)}"

fun digits(text: String, longest: Int, isSigned: Boolean = false) =
    text.filter { it.isDigit() || it == '.' || it == ',' || isSigned && it == '-' }.take(longest)

fun numberOf(text: String) = text.replace(',', '.').toDoubleOrNull() ?: 0.0

/** As a person would type it. */
fun plain(value: Double) =
    if (value % 1.0 == 0.0) value.toLong().toString()
    else value.toString().replace('.', DecimalFormatSymbols.getInstance(Words.locale).decimalSeparator)

/** Numbers that do not jump when they change. */
@Composable
fun Num(
    text: String,
    modifier: Modifier = Modifier,
    size: Size = Size.BODY,
    weight: Weight = Weight.NORMAL,
    color: Color = colors.text,
    lines: Int = Int.MAX_VALUE,
    align: TextAlign? = null,
) = Text(
    text,
    modifier,
    color,
    style = styleOf(size, weight).copy(fontFeatureSettings = "tnum"),
    maxLines = lines,
    overflow = TextOverflow.Ellipsis,
    textAlign = align,
)

@Composable
fun Big(
    text: String,
    modifier: Modifier = Modifier,
    points: Int = 34,
    color: Color = colors.text,
    lines: Int = Int.MAX_VALUE,
    align: TextAlign? = null,
) = Text(
    text,
    modifier,
    color,
    style =
        styleOf(Size.TITLE, Weight.BOLD).copy(
            fontSize = points.sp,
            lineHeight = (points * 1.18).sp,
            letterSpacing = (-0.03).em,
            fontFeatureSettings = "tnum",
        ),
    maxLines = lines,
    overflow = TextOverflow.Ellipsis,
    textAlign = align,
)

@Composable
fun Shell(content: @Composable ColumnScope.() -> Unit) {
    val shape = RoundedCornerShape(20.dp)
    Column(
        Modifier.widthIn(max = 576.dp).fillMaxWidth().clip(shape).background(colors.card).border(0.7.dp, colors.line, shape),
        content = content,
    )
}

@Composable
fun Head(title: String, note: String? = null, end: (@Composable () -> Unit)? = null) {
    Row(
        Modifier.fillMaxWidth().padding(start = 18.dp, end = 18.dp, top = 16.dp, bottom = 12.dp),
        Arrangement.spacedBy(14.dp),
    ) {
        Column(Modifier.weight(1f)) {
            Heading(title, size = Size.BODY, lines = 6)
            if (!note.isNullOrEmpty()) Txt(note, size = Size.SMALL, color = colors.muted)
        }
        end?.invoke()
    }
}

/** The body of a card between its head and its end. */
@Composable
fun Body(space: Dp = 14.dp, top: Dp = 0.dp, content: @Composable ColumnScope.() -> Unit) =
    Column(
        Modifier.fillMaxWidth().padding(start = 18.dp, end = 18.dp, top = top, bottom = 18.dp),
        Arrangement.spacedBy(space),
        content = content,
    )

/** A part under a line. */
@Composable
fun Part(space: Dp = 0.dp, modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Rule(0.dp)
    Column(
        modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 12.dp),
        Arrangement.spacedBy(space),
        content = content,
    )
}

@Composable
fun Note(text: String) = Part { Txt(text, size = Size.SMALL, color = colors.muted) }

@Composable
fun <T> Rows(items: List<T>, content: @Composable (Int, T) -> Unit) {
    Column(Modifier.padding(start = 18.dp, end = 18.dp, bottom = 6.dp)) {
        items.forEachIndexed { index, item ->
            if (index > 0) Rule(0.dp)
            content(index, item)
        }
    }
}

/** Two things at the ends of a line. */
@Composable
fun Between(modifier: Modifier = Modifier, content: @Composable RowScope.() -> Unit) =
    Row(modifier.fillMaxWidth(), Arrangement.spacedBy(12.dp, Alignment.CenterHorizontally), Alignment.CenterVertically, content)

@Composable
fun Beside(space: Dp = 10.dp, modifier: Modifier = Modifier, content: @Composable RowScope.() -> Unit) =
    Row(modifier, Arrangement.spacedBy(space), Alignment.CenterVertically, content)

@Composable
fun Wrapped(space: Dp = 8.dp, content: @Composable () -> Unit) =
    FlowRow(horizontalArrangement = Arrangement.spacedBy(space), verticalArrangement = Arrangement.spacedBy(8.dp)) { content() }

@Composable
fun Link(to: String, text: String, modifier: Modifier = Modifier, size: Size = Size.SMALL, weight: Weight = Weight.NORMAL) {
    val context = LocalContext.current
    Txt(text, modifier.clickable(role = Role.Button) { context.follow(to) }, size, weight, colors.brand)
}

/** A few choices side by side, one of them taken. */
@Composable
fun <T> Choices(options: List<Pair<T, String>>, value: T, label: String, onChange: (T) -> Unit) {
    Row(
        Modifier
            .clip(RoundedCornerShape(12.dp))
            .background(colors.fill)
            .semantics { contentDescription = label }
            .horizontalScroll(rememberScrollState())
            .padding(3.dp),
    ) {
        for ((key, name) in options) {
            val isOn = key == value
            Box(
                Modifier
                    .clip(RoundedCornerShape(9.dp))
                    .background(if (isOn) colors.card else Color.Transparent)
                    .clickable(role = Role.Button) { onChange(key) }
                    .semantics { selected = isOn }
                    .heightIn(min = 36.dp)
                    .padding(horizontal = 12.dp),
                Alignment.Center,
            ) { Txt(name, size = Size.SMALL, weight = Weight.MEDIUM, color = if (isOn) colors.text else colors.muted, lines = 1) }
        }
    }
}

@Composable
fun Stepper(label: String, value: Int, shown: String = "$value", onChange: (Int) -> Unit) {
    Row(Modifier.background(colors.fill, CircleShape), verticalAlignment = Alignment.CenterVertically) {
        IconButton(R.drawable.minus, "$label −1", small = true, enabled = value > 1) { onChange(value - 1) }
        Num(shown, Modifier.widthIn(min = 28.dp), Size.SMALL, Weight.MEDIUM, align = TextAlign.Center)
        IconButton(R.drawable.plus, "$label +1", small = true, enabled = value < 99) { onChange(value + 1) }
    }
}

@Composable
fun Slide(
    label: String,
    shown: String,
    value: Double,
    range: ClosedFloatingPointRange<Double>,
    step: Double,
    modifier: Modifier = Modifier,
    onChange: (Double) -> Unit,
) {
    Column(modifier) {
        Between {
            Txt(label, Modifier.weight(1f), Size.SMALL, color = colors.muted)
            Num(shown, size = Size.SMALL, weight = Weight.MEDIUM)
        }
        Slider(value.toFloat(), range.start.toFloat()..range.endInclusive.toFloat(), label, shown) { next ->
            val rounded = range.start + ((next - range.start) / step).roundToInt() * step
            onChange((rounded.coerceIn(range) * 10_000).roundToLong() / 10_000.0)
        }
    }
}

@Composable
fun Ticked(isDone: Boolean, onChange: () -> Unit, content: @Composable () -> Unit) {
    val shape = RoundedCornerShape(6.dp)
    Row(
        Modifier
            .fillMaxWidth()
            .toggleable(isDone, role = Role.Checkbox) { onChange() }
            .heightIn(min = 44.dp)
            .padding(vertical = 11.dp),
        Arrangement.spacedBy(12.dp),
    ) {
        Box(
            Modifier
                .padding(top = 1.5.dp)
                .size(20.dp)
                .background(if (isDone) colors.brand else Color.Transparent, shape)
                .border(1.5.dp, if (isDone) colors.brand else colors.edge, shape),
            Alignment.Center,
        ) { if (isDone) Sign(R.drawable.check, 14.dp, colors.onBrand) }
        Box(Modifier.weight(1f).alpha(if (isDone) 0.55f else 1f)) { content() }
    }
}

class Share(val share: Double, val color: Color)

/** A circle filled clockwise from the top. */
@Composable
fun Ring(
    parts: List<Share>,
    size: Dp = 132.dp,
    thickness: Dp = 12.dp,
    /** The part that stands out while others are pale. */
    active: Int? = null,
    content: @Composable ColumnScope.() -> Unit = {},
) {
    val back = colors.fill
    Box(Modifier.size(size), Alignment.Center) {
        Canvas(Modifier.fillMaxSize()) {
            val wide = thickness.toPx()
            val corner = Offset(wide / 2, wide / 2)
            val room = androidx.compose.ui.geometry.Size(this.size.width - wide, this.size.height - wide)
            val gap = if (parts.count { it.share > 0 } > 1) 360 * 2.dp.toPx() / (Math.PI.toFloat() * room.width) else 0f
            drawArc(back, 0f, 360f, false, corner, room, style = Stroke(wide))
            var from = -90f
            parts.forEachIndexed { index, part ->
                val turn = (part.share.coerceIn(0.0, 1.0) * 360).toFloat()
                if (turn > gap) {
                    val alpha = if (active == null || active == index) 1f else 0.3f
                    drawArc(part.color, from, turn - gap, false, corner, room, alpha, Stroke(wide))
                }
                from += turn
            }
        }
        Column(horizontalAlignment = Alignment.CenterHorizontally, content = content)
    }
}

@Composable
fun Stars(rating: Double) =
    Beside(4.dp) {
        Sign(R.drawable.star_filled, 13.dp, colors.series[3])
        Num(num(rating, 1), size = Size.SMALL)
    }

@Composable
fun Progress(share: Float, label: String) =
    Bar(
        share,
        Modifier.padding(horizontal = 18.dp).semantics {
            contentDescription = label
            progressBarRangeInfo = ProgressBarRangeInfo(share, 0f..1f)
        },
    )

@Composable
fun Bar(share: Float, modifier: Modifier = Modifier, height: Dp = 6.dp, color: Color = colors.brand) =
    Box(modifier.fillMaxWidth().height(height).background(colors.fill, CircleShape)) {
        Box(Modifier.fillMaxWidth(share.coerceIn(0f, 1f)).height(height).background(color, CircleShape))
    }

@Composable
fun Typed(
    value: String,
    label: String,
    modifier: Modifier = Modifier,
    isNumber: Boolean = false,
    isLong: Boolean = false,
    onChange: (String) -> Unit,
) {
    val shape = RoundedCornerShape(12.dp)
    BasicTextField(
        value,
        onChange,
        modifier.fillMaxWidth().semantics { contentDescription = label },
        textStyle = styleOf(Size.BODY).copy(color = colors.text),
        singleLine = !isLong,
        cursorBrush = SolidColor(colors.brand),
        keyboardOptions = KeyboardOptions(keyboardType = if (isNumber) KeyboardType.Decimal else KeyboardType.Text),
        decorationBox = { words ->
            Box(
                Modifier
                    .border(1.dp, colors.edge, shape)
                    .heightIn(min = 46.dp, max = 380.dp)
                    .padding(horizontal = 12.dp, vertical = 10.dp),
                if (isLong) Alignment.TopStart else Alignment.CenterStart,
            ) {
                if (value.isEmpty() && !isNumber) Txt(label, color = colors.muted)
                words()
            }
        },
    )
}

/** What came out, on its own background. */
@Composable
fun Outcome(text: String, back: Color = colors.fill, weight: Weight = Weight.MEDIUM) =
    Box(
        Modifier.fillMaxWidth().height(46.dp).background(back, RoundedCornerShape(12.dp)).padding(horizontal = 12.dp),
        Alignment.CenterStart,
    ) { Num(text, weight = weight, lines = 1) }

@Composable
fun Dot(color: Color) = Box(Modifier.size(10.dp).background(color, CircleShape))

/** A mark on a line that goes from one thing to the next. */
@Composable
fun Threaded(isLast: Boolean, mark: @Composable () -> Unit, content: @Composable ColumnScope.() -> Unit) {
    val color = colors.edge
    val line =
        Modifier.drawBehind {
            if (!isLast) {
                val x = 6.dp.toPx()
                drawLine(color, Offset(x, 22.dp.toPx()), Offset(x, size.height), 1.dp.toPx())
            }
        }
    Row(line, Arrangement.spacedBy(14.dp)) {
        Box(Modifier.padding(top = 5.dp).size(12.dp), Alignment.Center) { mark() }
        Column(Modifier.weight(1f).padding(bottom = if (isLast) 0.dp else 18.dp), content = content)
    }
}

@Composable
fun Shift(@DrawableRes icon: Int, text: String, color: Color, size: Dp = 14.dp) =
    Beside(3.dp) {
        Sign(icon, size, color)
        Num(text, size = Size.SMALL, weight = Weight.MEDIUM, color = color)
    }
