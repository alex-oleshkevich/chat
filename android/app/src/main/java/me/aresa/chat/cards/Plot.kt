package me.aresa.chat.cards

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.awaitHorizontalTouchSlopOrCancellation
import androidx.compose.foundation.gestures.horizontalDrag
import androidx.compose.foundation.gestures.waitForUpOrCancellation
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import me.aresa.chat.ui.Size
import me.aresa.chat.ui.Txt
import me.aresa.chat.ui.Weight
import me.aresa.chat.ui.colors
import me.aresa.chat.ui.floating
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt

private val HEIGHT = 176.dp

/** Round numbers for the scale at the side. */
fun ticksOf(low: Double, high: Double): List<Double> {
    val rough = listOf(high - low, abs(high), 1.0).first { it > 0 } / 3
    val power = 10.0.pow(floor(log10(rough)))
    val step = listOf(1.0, 2.0, 2.5, 5.0, 10.0).map { it * power }.firstOrNull { it >= rough } ?: rough
    val first = floor(low / step).toInt()
    val last = max(ceil(high / step).toInt(), first + 1)

    return (first..last).map { it * step }
}

/** The names under a chart that have room. */
private fun marksOf(count: Int, isBars: Boolean): List<Int> {
    val stride = if (count > 8) ceil(count / 5.0).toInt() else 2

    return when {
        count <= 5 -> (0 until count).toList()
        isBars -> (0 until count step stride).toList()
        else -> listOf(0, ((count - 1) / 2.0).roundToInt(), count - 1)
    }
}

@Composable
fun Plot(
    label: String,
    labels: List<String>,
    series: List<Series>,
    look: Look,
    /** Places of the series in the palette, so a hidden one does not repaint the rest. */
    places: List<Int> = series.indices.toList(),
    /** For the scale at the side, when it needs fewer words. */
    formatTick: ((Double) -> String)? = null,
    format: (Double) -> String,
) {
    var at by remember { mutableStateOf<Int?>(null) }
    val colors = colors
    val shades = places.map { colors.series[it % colors.series.size] }
    val isBars = look == Look.BAR
    val all = series.flatMap { it.values } + if (look == Look.LINE) emptyList() else listOf(0.0)
    val ticks = remember(series, look) { ticksOf(all.min(), all.max()) }
    val (bottom, top) = ticks.first() to ticks.last()
    val last = labels.lastIndex
    val share = { value: Double -> ((value - bottom) / (top - bottom)).toFloat() }
    val across = { index: Int ->
        when {
            isBars -> (index + 0.5f) / labels.size
            last > 0 -> index.toFloat() / last
            else -> 0.5f
        }
    }
    val told = at?.let { index -> "${labels[index]}: " + series.joinToString { "${it.name} ${format(it.values[index])}" } }
    val point by rememberUpdatedState { place: Float ->
        at = (if (isBars) floor(place * labels.size).toInt() else (place * last).roundToInt()).coerceIn(0, last)
    }

    Column {
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            BoxWithConstraints(
                Modifier
                    .weight(1f)
                    .height(HEIGHT)
                    .semantics {
                        contentDescription = label
                        told?.let { stateDescription = it }
                    }.pointerInput(Unit) {
                        awaitEachGesture {
                            val down = awaitFirstDown()
                            point(down.position.x / size.width)
                            // A finger that goes up or down scrolls the chat.
                            val drag = awaitHorizontalTouchSlopOrCancellation(down.id) { change, _ -> change.consume() }
                            if (drag != null) {
                                horizontalDrag(drag.id) {
                                    point(it.position.x / size.width)
                                    it.consume()
                                }
                            } else {
                                waitForUpOrCancellation()
                            }
                            at = null
                        }
                    },
            ) {
                Canvas(Modifier.fillMaxSize()) {
                    val y = { value: Double -> size.height * (1 - share(value)) }
                    for (tick in ticks) {
                        val color = if (tick == 0.0) colors.edge else colors.line
                        drawLine(color, Offset(0f, y(tick)), Offset(size.width, y(tick)), 0.7.dp.toPx())
                    }
                    if (isBars) {
                        val room = size.width / labels.size
                        val gap = 2.dp.toPx()
                        val wide = min(24.dp.toPx(), (room * 0.94f - gap * (series.size - 1)) / series.size)
                        for (index in labels.indices) {
                            val left = room * (index + 0.5f) - (wide * series.size + gap * (series.size - 1)) / 2
                            series.forEachIndexed { place, line ->
                                val value = line.values[index]
                                val x = left + place * (wide + gap)
                                val box = Rect(x, min(y(value), y(0.0)), x + wide, max(y(value), y(0.0)))
                                val round = CornerRadius(4.dp.toPx())
                                val shape =
                                    if (value < 0) RoundRect(box, bottomLeft = round, bottomRight = round)
                                    else RoundRect(box, topLeft = round, topRight = round)
                                drawPath(Path().apply { addRoundRect(shape) }, shades[place], if (at == null || at == index) 1f else 0.45f)
                            }
                        }
                    } else {
                        series.forEachIndexed { place, line ->
                            val path = Path()
                            line.values.forEachIndexed { index, value ->
                                val x = size.width * across(index)
                                if (index == 0) path.moveTo(x, y(value)) else path.lineTo(x, y(value))
                            }
                            if (look == Look.AREA) {
                                val area =
                                    Path().apply {
                                        addPath(path)
                                        lineTo(size.width, y(0.0))
                                        lineTo(0f, y(0.0))
                                        close()
                                    }
                                drawPath(area, shades[place], 0.12f)
                            }
                            drawPath(path, shades[place], style = Stroke(2.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
                        }
                        at?.let { index ->
                            val x = size.width * across(index)
                            drawLine(colors.muted, Offset(x, 0f), Offset(x, size.height), 1.dp.toPx(), alpha = 0.6f)
                            series.forEachIndexed { place, line ->
                                val center = Offset(x, y(line.values[index]))
                                drawCircle(colors.card, 6.dp.toPx(), center)
                                drawCircle(shades[place], 4.dp.toPx(), center)
                            }
                        }
                    }
                }
                at?.let { index ->
                    val x = maxWidth * across(index)
                    val isLeft = across(index) > 0.5f
                    val shape = RoundedCornerShape(12.dp)
                    Column(
                        Modifier
                            .align(if (isLeft) Alignment.TopEnd else Alignment.TopStart)
                            .offset(if (isLeft) x - maxWidth - 10.dp else x + 10.dp, (-8).dp)
                            .floating(shape)
                            .background(colors.background, shape)
                            .widthIn(max = 220.dp)
                            .padding(horizontal = 12.dp, vertical = 8.dp),
                    ) {
                        Txt(labels[index], size = Size.TINY, color = colors.muted)
                        series.forEachIndexed { place, line ->
                            Beside(7.dp) {
                                Dot(shades[place])
                                if (series.size > 1) Txt(line.name, Modifier.weight(1f, fill = false), Size.SMALL, lines = 1)
                                Num(format(line.values[index]), size = Size.SMALL, weight = Weight.MEDIUM)
                            }
                        }
                    }
                }
            }
            Box(Modifier.height(HEIGHT)) {
                for (tick in ticks) {
                    Num(
                        (formatTick ?: format)(tick),
                        Modifier.align(Alignment.BottomStart).offset(y = 8.dp - HEIGHT * share(tick)),
                        Size.TINY,
                        color = colors.muted,
                        lines = 1,
                    )
                }
            }
        }
        Names(labels, marksOf(labels.size, isBars), isBars, across)
    }
}

@Composable
private fun Names(labels: List<String>, marks: List<Int>, isBars: Boolean, across: (Int) -> Float) {
    BoxWithConstraints(Modifier.fillMaxWidth().padding(top = 8.dp, end = 40.dp).height(17.dp)) {
        val room = maxWidth / marks.size
        marks.forEachIndexed { place, index ->
            val left = maxWidth * across(index) - room / 2
            Txt(
                labels[index],
                Modifier.offset(if (isBars) left else left.coerceIn(0.dp, maxWidth - room)).width(room),
                Size.TINY,
                color = colors.muted,
                lines = 1,
                align =
                    when {
                        isBars || marks.size == 1 -> TextAlign.Center
                        place == 0 -> TextAlign.Start
                        place == marks.lastIndex -> TextAlign.End
                        else -> TextAlign.Center
                    },
            )
        }
    }
}

@Composable
fun Spark(values: List<Double>) {
    val color = colors.series[0]
    val (low, high) = values.min() to values.max()
    Canvas(Modifier.fillMaxWidth().height(32.dp)) {
        val path = Path()
        values.forEachIndexed { index, value ->
            val x = size.width * index / values.lastIndex
            val y = (28 - (value - low) / (if (high > low) high - low else 1.0) * 24).dp.toPx()
            if (index == 0) path.moveTo(x, y) else path.lineTo(x, y)
        }
        val area =
            Path().apply {
                addPath(path)
                lineTo(size.width, size.height)
                lineTo(0f, size.height)
                close()
            }
        drawPath(area, color, 0.1f)
        drawPath(path, color, style = Stroke(2.dp.toPx(), join = StrokeJoin.Round))
    }
}

@Composable
fun Legend(names: List<String>, hidden: List<Int> = emptyList(), onToggle: ((Int) -> Unit)? = null) {
    Wrapped(16.dp) {
        names.forEachIndexed { index, name ->
            Beside(
                6.dp,
                Modifier
                    .alpha(if (index in hidden) 0.5f else 1f)
                    .then(if (onToggle == null) Modifier else Modifier.clickable(role = Role.Checkbox) { onToggle(index) }.heightIn(min = 38.dp)),
            ) {
                Dot(colors.series[index % colors.series.size])
                Txt(name, size = Size.SMALL)
            }
        }
    }
}
