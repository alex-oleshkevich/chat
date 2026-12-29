package me.aresa.chat.cards

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import me.aresa.chat.R
import me.aresa.chat.data.Words.t
import me.aresa.chat.data.cash
import me.aresa.chat.data.num
import me.aresa.chat.data.shortNum
import me.aresa.chat.ui.Button
import me.aresa.chat.ui.IconButton
import me.aresa.chat.ui.Kind
import me.aresa.chat.ui.Pill
import me.aresa.chat.ui.Rule
import me.aresa.chat.ui.Sign
import me.aresa.chat.ui.Size
import me.aresa.chat.ui.Txt
import me.aresa.chat.ui.Weight
import me.aresa.chat.ui.colors
import kotlin.math.abs
import kotlin.math.roundToInt

private val Look.sign
    get() =
        when (this) {
            Look.LINE, Look.AREA -> R.drawable.chart_line
            Look.BAR -> R.drawable.chart_column
            Look.DONUT -> R.drawable.chart_pie
            Look.TABLE -> R.drawable.table_2
        }

private val Look.words
    get() =
        when (this) {
            Look.LINE, Look.AREA -> t("Line")
            Look.BAR -> t("Columns")
            Look.DONUT -> t("Shares")
            Look.TABLE -> t("Table")
        }

@Composable
fun Chart(data: ChartData) {
    val (title, given, labels, series, unit, note) = data
    var look by remember { mutableStateOf(given) }
    var hidden by remember { mutableStateOf(emptyList<Int>()) }
    val shown = series.indices - hidden.toSet()
    val values = series.flatMap { it.values }
    val isLarge = values.maxOf(::abs) >= 100_000
    val short = { value: Double -> if (isLarge) shortNum(value) else num(value, 2) }
    val format = { value: Double ->
        short(value) +
            when (unit) {
                null -> ""
                "%" -> "%"
                else -> " $unit"
            }
    }
    val isWhole = series.size == 1 && labels.size <= 6 && values.all { it >= 0 }
    val looks =
        listOfNotNull(
            if (given == Look.AREA) Look.AREA else Look.LINE,
            Look.BAR,
            Look.DONUT.takeIf { isWhole },
            Look.TABLE,
        )

    Shell {
        Head(title, note ?: unit?.takeIf { it.length > 2 }) {
            Row(Modifier.background(colors.fill, CircleShape).padding(2.dp)) {
                for (one in looks) {
                    val isOn = one == look
                    IconButton(
                        one.sign,
                        one.words,
                        color = if (isOn) colors.text else colors.muted,
                        back = if (isOn) colors.card else null,
                        small = true,
                        selected = isOn,
                    ) { look = one }
                }
            }
        }
        Body(10.dp, 8.dp) {
            when (look) {
                Look.TABLE ->
                    Table(
                        listOf("") + series.map { it.name },
                        labels.mapIndexed { row, label -> listOf(label) + series.map { format(it.values[row]) } },
                    )

                Look.DONUT -> Donut(labels, series[0].values, format)
                else -> {
                    Plot(title, labels, shown.map { series[it] }, look, shown, short.takeIf { (unit?.length ?: 0) > 2 }, format)
                    if (series.size > 1) {
                        Legend(series.map { it.name }, hidden) { index ->
                            val next = if (index in hidden) hidden - index else hidden + index
                            hidden = if (next.size == series.size) emptyList() else next
                        }
                    }
                }
            }
        }
    }
}

private const val LETTER = 7.6f

@Composable
private fun Table(head: List<String>, rows: List<List<String>>) {
    val all = listOf(head) + rows
    val widths = head.indices.map { column -> (all.maxOf { it[column].length } * LETTER).coerceAtLeast(48f).plus(16).coerceAtMost(200f).dp }
    Column(Modifier.horizontalScroll(rememberScrollState())) {
        all.forEachIndexed { index, row ->
            Row {
                row.forEachIndexed { column, cell ->
                    Num(
                        cell,
                        Modifier.width(widths[column]).padding(end = 14.dp, top = 9.dp, bottom = 9.dp),
                        Size.SMALL,
                        if (index == 0) Weight.MEDIUM else Weight.NORMAL,
                        if (column == 0 && index > 0) colors.muted else colors.text,
                    )
                }
            }
            if (index < all.lastIndex) {
                Box(Modifier.width(widths.fold(0.dp) { sum, one -> sum + one }).height(0.7.dp).background(colors.line))
            }
        }
    }
}

@Composable
private fun Donut(labels: List<String>, values: List<Double>, format: (Double) -> String) {
    var active by remember { mutableStateOf<Int?>(null) }
    val total = values.sum()
    val shares = values.map { if (total > 0) it / total else 0.0 }

    Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(12.dp), Alignment.CenterHorizontally) {
        Ring(shares.mapIndexed { index, share -> Share(share, colors.series[index % 6]) }, 168.dp, 20.dp, active) {
            Big(format(active?.let { values[it] } ?: total), points = 20)
            Txt(active?.let { labels[it] } ?: t("Total"), Modifier.padding(horizontal = 28.dp), Size.SMALL, color = colors.muted, lines = 1)
        }
        Column {
            labels.forEachIndexed { index, label ->
                val isOn = active == index
                Beside(
                    modifier =
                        Modifier
                            .clip(RoundedCornerShape(10.dp))
                            .background(if (isOn) colors.fill else Color.Transparent)
                            .clickable(role = Role.Button) { active = if (isOn) null else index }
                            .semantics { selected = isOn }
                            .heightIn(min = 44.dp)
                            .padding(horizontal = 8.dp),
                ) {
                    Dot(colors.series[index % 6])
                    Txt(label, Modifier.weight(1f))
                    Num(format(values[index]))
                    Num("${num(shares[index] * 100, 0)}%", Modifier.width(44.dp), color = colors.muted, align = TextAlign.End)
                }
            }
        }
    }
}

@Composable
fun Numbers(data: NumbersData) {
    Shell {
        Head(data.title)
        for (pair in data.items.chunked(2)) {
            Rule(0.dp)
            Row {
                pair.forEachIndexed { index, item ->
                    Figure(item, Modifier.weight(1f))
                    if (index < pair.lastIndex) Box(Modifier.padding(vertical = 14.dp).width(0.7.dp).height(48.dp).background(colors.line))
                }
            }
        }
    }
}

@Composable
private fun Figure(item: NumbersData.Item, modifier: Modifier) {
    Column(modifier.padding(horizontal = 18.dp, vertical = 14.dp)) {
        Txt(item.label, size = Size.SMALL, color = colors.muted)
        Big(item.value, points = 24)
        item.change?.let { change ->
            val isDown = change < 0
            val color =
                when {
                    change == 0.0 -> colors.muted
                    isDown == item.lessIsBetter -> colors.good
                    else -> colors.bad
                }
            Shift(
                if (isDown) R.drawable.arrow_down_right else R.drawable.arrow_up_right,
                "${if (isDown) "−" else "+"}${num(abs(change), 1)}%",
                color,
            )
        }
        if (item.trend.size > 1) {
            Box(Modifier.padding(top = 10.dp)) { Spark(item.trend) }
        }
    }
}

private enum class Order { GIVEN, PRICE, RATING }

@Composable
fun Products(data: ProductsData) {
    val (title, currency, items) = data
    var isTable by remember { mutableStateOf(false) }
    var order by remember { mutableStateOf(Order.GIVEN) }
    val specs = items.flatMap { item -> item.specs.map { it.name } }.distinct()

    Shell {
        Head(title)
        if (specs.isNotEmpty() && items.size > 1) {
            Box(Modifier.padding(start = 18.dp, end = 18.dp, bottom = 8.dp)) {
                Choices(listOf(false to t("Main points"), true to t("Side by side")), isTable, t("How to show it")) { isTable = it }
            }
        }
        if (isTable) {
            Body {
                Table(
                    listOf("") + items.map { it.name },
                    listOf(listOf(t("Price")) + items.map { cash(it.price, currency) }) +
                        specs.map { name -> listOf(name) + items.map { item -> item.specs.find { it.name == name }?.value ?: "–" } },
                )
            }
        } else {
            if (items.size > 2) {
                Row(Modifier.padding(horizontal = 18.dp), Arrangement.spacedBy(16.dp)) {
                    for ((one, name) in listOf(Order.GIVEN to t("Advised"), Order.PRICE to t("Cheaper"), Order.RATING to t("Best rated"))) {
                        val isOn = one == order
                        Box(
                            Modifier.clickable(role = Role.Button) { order = one }.semantics { selected = isOn }.heightIn(min = 38.dp),
                            Alignment.Center,
                        ) {
                            Txt(
                                name,
                                size = Size.SMALL,
                                weight = if (isOn) Weight.MEDIUM else Weight.NORMAL,
                                color = if (isOn) colors.text else colors.muted,
                            )
                        }
                    }
                }
            }
            val sorted =
                when (order) {
                    Order.GIVEN -> items
                    Order.PRICE -> items.sortedBy { it.price }
                    Order.RATING -> items.sortedByDescending { it.rating ?: 0.0 }
                }
            Rows(sorted) { _, item -> Product(item, currency) }
        }
    }
}

@Composable
private fun Product(item: ProductsData.Item, currency: String) {
    Column(Modifier.padding(vertical = 14.dp), Arrangement.spacedBy(6.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Column(Modifier.weight(1f), Arrangement.spacedBy(4.dp)) {
                if (item.link == null) Txt(item.name, weight = Weight.MEDIUM)
                else Link(item.link, item.name, size = Size.BODY, weight = Weight.MEDIUM)
                if (item.best) Pill(t("Best choice"), colors.brandSoft, colors.brand)
                item.rating?.let { Stars(it) }
            }
            Num(cash(item.price, currency), weight = Weight.BOLD)
        }
        for ((text, isPlus) in item.pluses.map { it to true } + item.minuses.map { it to false }) {
            val label = if (isPlus) t("Plus") else t("Minus")
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Sign(
                    if (isPlus) R.drawable.check else R.drawable.minus,
                    16.dp,
                    if (isPlus) colors.good else colors.muted,
                    Modifier.padding(top = 2.dp).semantics { contentDescription = label },
                )
                Txt(text, Modifier.weight(1f), Size.SMALL, color = if (isPlus) colors.text else colors.muted)
            }
        }
    }
}

@Composable
fun Decision(data: DecisionData) {
    val (title, options, criteria) = data
    var weights by remember { mutableStateOf(criteria.map { it.weight.coerceIn(0.0, 5.0) }) }
    val whole = weights.sum().takeIf { it > 0 } ?: 1.0
    val scores = options.indices.map { option -> criteria.indices.sumOf { criteria[it].scores[option] * weights[it] } / whole }
    val best = scores.max()
    val words = listOf(t("not important"), t("a little"), t("some"), t("important"), t("very"), t("most of all"))

    Shell {
        Head(title, t("Move what matters to you and the winner may change"))
        Body(12.dp) {
            options.forEachIndexed { index, option ->
                val isBest = scores[index] == best
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Between {
                        Txt(option, Modifier.weight(1f), weight = if (isBest) Weight.BOLD else Weight.NORMAL)
                        Num(num(scores[index], 1), weight = Weight.MEDIUM)
                    }
                    Bar((scores[index] / 10).toFloat(), height = 10.dp, color = if (isBest) colors.brand else colors.edge)
                }
            }
        }
        Part(8.dp) {
            criteria.forEachIndexed { index, one ->
                Slide(one.name, words[weights[index].roundToInt()], weights[index], 0.0..5.0, 1.0) { weight ->
                    weights = weights.mapIndexed { at, known -> if (at == index) weight else known }
                }
            }
        }
    }
}

private const val FIRST_EVENTS = 6

@Composable
fun Timeline(data: TimelineData) {
    val (title, events) = data
    var isAll by remember { mutableStateOf(events.size <= FIRST_EVENTS + 1) }
    val shown = if (isAll) events else events.take(FIRST_EVENTS)

    Shell {
        Head(title)
        Body(0.dp) {
            shown.forEachIndexed { index, event ->
                Threaded(
                    index == shown.lastIndex,
                    { Box(Modifier.size(12.dp).background(colors.card, CircleShape).border(2.dp, colors.brand, CircleShape)) },
                ) {
                    Num(event.time, size = Size.SMALL, weight = Weight.MEDIUM, color = colors.brand)
                    Txt(event.title, weight = Weight.MEDIUM)
                    if (event.text.isNotEmpty()) Txt(event.text, color = colors.muted)
                }
            }
        }
        if (!isAll) {
            Part {
                Button(t("Show the rest: :count", "count" to events.size - FIRST_EVENTS), kind = Kind.PLAIN, small = true) { isAll = true }
            }
        }
    }
}

private fun crest(name: String): String {
    val words = name.split(' ').filter { it.isNotEmpty() }

    return (if (words.size > 1) words.joinToString("") { it.take(1) } else name).take(3).uppercase()
}

@Composable
private fun RowScope.Team(name: String, color: Color, hasWon: Boolean) {
    Column(Modifier.weight(1f), Arrangement.spacedBy(7.dp), Alignment.CenterHorizontally) {
        Box(Modifier.size(48.dp).border(2.dp, color, CircleShape), Alignment.Center) {
            Txt(crest(name), size = Size.SMALL, weight = Weight.BOLD)
        }
        Txt(name, weight = if (hasWon) Weight.BOLD else Weight.NORMAL, align = TextAlign.Center)
    }
}

@Composable
fun Game(data: GameData) {
    val (homeColor, awayColor) = colors.series
    val (events, stats) = data.events to data.stats
    var isEvents by remember { mutableStateOf(events.isNotEmpty()) }

    Shell {
        Column(Modifier.fillMaxWidth().padding(18.dp), Arrangement.spacedBy(12.dp), Alignment.CenterHorizontally) {
            Txt(data.competition, size = Size.SMALL, color = colors.muted, align = TextAlign.Center)
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Team(data.home, homeColor, data.homeScore > data.awayScore)
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Big("${num(data.homeScore, 0)} : ${num(data.awayScore, 0)}")
                    Txt(data.status, size = Size.SMALL, color = colors.muted)
                }
                Team(data.away, awayColor, data.awayScore > data.homeScore)
            }
            if (events.isNotEmpty() && stats.isNotEmpty()) {
                Choices(listOf(true to t("Events"), false to t("Numbers")), isEvents, t("Details")) { isEvents = it }
            }
        }
        if (isEvents && events.isNotEmpty()) {
            Part {
                for (event in events) {
                    Row(Modifier.padding(vertical = 5.dp), Arrangement.spacedBy(8.dp)) {
                        Txt(if (event.side == "home") event.text else "", Modifier.weight(1f), Size.SMALL, align = TextAlign.End)
                        Num(event.minute, Modifier.width(44.dp), Size.SMALL, color = colors.muted, align = TextAlign.Center)
                        Txt(if (event.side == "away") event.text else "", Modifier.weight(1f), Size.SMALL)
                    }
                }
            }
        }
        if (!isEvents && stats.isNotEmpty()) {
            Part(12.dp) {
                for (stat in stats) {
                    Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                        Between {
                            Num(num(stat.home, 1), weight = Weight.MEDIUM)
                            Txt(stat.name, Modifier.weight(1f), Size.SMALL, color = colors.muted, align = TextAlign.Center)
                            Num(num(stat.away, 1), weight = Weight.MEDIUM)
                        }
                        Parted(stat.home, stat.away, homeColor, awayColor, 6)
                    }
                }
            }
        }
    }
}

/** A line of two colors, by how much each side has. */
@Composable
fun Parted(first: Double, second: Double, firstColor: Color, secondColor: Color, height: Int) =
    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(4.dp)), Arrangement.spacedBy(2.dp)) {
        for ((share, color) in listOf(first to firstColor, second to secondColor)) {
            Box(Modifier.weight(share.toFloat().coerceAtLeast(0.01f)).height(height.dp).background(color))
        }
    }
