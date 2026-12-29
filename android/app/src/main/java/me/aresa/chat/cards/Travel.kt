package me.aresa.chat.cards

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import me.aresa.chat.R
import me.aresa.chat.data.Words.t
import me.aresa.chat.data.Words.tn
import me.aresa.chat.data.capital
import me.aresa.chat.data.cash
import me.aresa.chat.data.dayWords
import me.aresa.chat.data.duration
import me.aresa.chat.data.momentOf
import me.aresa.chat.data.noonOf
import me.aresa.chat.data.written
import me.aresa.chat.data.writtenIn
import me.aresa.chat.ui.Button
import me.aresa.chat.ui.Heading
import me.aresa.chat.ui.Kind
import me.aresa.chat.ui.Pill
import me.aresa.chat.ui.Sign
import me.aresa.chat.ui.Size
import me.aresa.chat.ui.Txt
import me.aresa.chat.ui.Weight
import me.aresa.chat.ui.colors
import me.aresa.chat.ui.follow
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import kotlin.math.roundToInt
import kotlin.math.roundToLong

@Composable
fun Trip(data: TripData) {
    val (title, days) = data
    var chosen by remember { mutableIntStateOf(0) }
    val day = days[chosen]

    Shell {
        Head(title, tn(days.size, ":count day", ":count days"))
        Body {
            if (days.size > 1) {
                Choices(days.indices.map { it to t("Day :number", "number" to it + 1) }, chosen, t("Days")) { chosen = it }
            }
            Column {
                Heading(day.title, size = Size.BODY, weight = Weight.MEDIUM, lines = 6)
                day.date?.let { Txt(written(noonOf(it), "EEEEdMMMM").capital(), size = Size.SMALL, color = colors.muted) }
            }
            Column {
                day.stops.forEachIndexed { index, stop ->
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Num(stop.time.orEmpty(), Modifier.width(42.dp).padding(top = 2.dp), Size.SMALL, color = colors.muted, align = TextAlign.End)
                        Threaded(index == day.stops.lastIndex, { Dot(colors.brand) }) {
                            Txt(stop.name, weight = Weight.MEDIUM)
                            stop.note?.let { Txt(it, color = colors.muted) }
                            stop.address?.let { Link(mapOf("${stop.name}, $it"), it) }
                        }
                    }
                }
            }
        }
    }
}

private enum class PlaceOrder { GIVEN, RATING, PRICE }

@Composable
fun Places(data: PlacesData) {
    val places = data.places
    var order by remember { mutableStateOf(PlaceOrder.GIVEN) }
    val sorted =
        when (order) {
            PlaceOrder.GIVEN -> places
            PlaceOrder.RATING -> places.sortedByDescending { it.rating ?: 0.0 }
            PlaceOrder.PRICE -> places.sortedBy { it.price ?: 9.0 }
        }

    Shell {
        Head(data.title)
        if (places.size > 2 && places.any { it.rating != null || it.price != null }) {
            val orders =
                listOf(PlaceOrder.GIVEN to t("Advised"), PlaceOrder.RATING to t("Best rated"), PlaceOrder.PRICE to t("Cheaper"))
            Box(Modifier.padding(start = 18.dp, end = 18.dp, bottom = 6.dp)) { Choices(orders, order, t("Order")) { order = it } }
        }
        Rows(sorted) { _, place -> PlaceRow(place) }
    }
}

@Composable
private fun PlaceRow(place: PlacesData.Place) {
    val context = LocalContext.current
    Column(Modifier.padding(vertical = 13.dp), Arrangement.spacedBy(3.dp)) {
        Beside {
            Txt(place.name, Modifier.weight(1f, fill = false), weight = Weight.MEDIUM)
            place.rating?.let { Stars(it) }
            place.price?.roundToInt()?.coerceIn(1, 4)?.let { level ->
                val label = t("Price :level of 4", "level" to level)
                Txt("$".repeat(level), Modifier.semantics { contentDescription = label }, Size.SMALL, color = colors.muted)
            }
        }
        Txt(listOfNotNull(place.kind, place.hours).joinToString(" · "), size = Size.SMALL, color = colors.muted)
        place.note?.let { Txt(it) }
        Link(mapOf("${place.name}, ${place.address}"), place.address)
        place.link?.let { link ->
            Button(t("Site"), Modifier.padding(top = 6.dp), Kind.PLAIN, small = true) { context.follow(link) }
        }
    }
}

private enum class FlightOrder { PRICE, MINUTES, DEPARTS }

@Composable
fun Flights(data: FlightsData) {
    val (title, currency, flights) = data
    var order by remember { mutableStateOf(FlightOrder.PRICE) }
    val sorted =
        when (order) {
            FlightOrder.PRICE -> flights.sortedBy { it.price ?: Double.MAX_VALUE }
            FlightOrder.MINUTES -> flights.sortedBy { it.minutes }
            FlightOrder.DEPARTS -> flights.sortedBy { it.departs }
        }
    val cheapest = flights.mapNotNull { it.price }.minOrNull()

    Shell {
        Head(title)
        if (flights.size > 1) {
            val orders =
                listOf(FlightOrder.PRICE to t("Cheaper"), FlightOrder.MINUTES to t("Faster"), FlightOrder.DEPARTS to t("Earlier"))
            Box(Modifier.padding(start = 18.dp, end = 18.dp, bottom = 4.dp)) { Choices(orders, order, t("Order")) { order = it } }
        }
        Rows(sorted) { _, flight -> FlightRow(flight, currency, flights.size > 1 && flight.price != null && flight.price == cheapest) }
    }
}

private fun dayOf(moment: String) = runCatching { LocalDate.parse(moment.take(10)) }.getOrNull()

/** The clocks of the airport, whatever the offset after them says. */
private fun clockOf(moment: String) = written(momentOf(moment.take(16)), "HHmm")

@Composable
private fun FlightRow(flight: FlightsData.Flight, currency: String, isCheapest: Boolean) {
    val (leaves, lands) = dayOf(flight.departs) to dayOf(flight.arrives)
    val nights = if (leaves != null && lands != null) ChronoUnit.DAYS.between(leaves, lands) else 0

    Column(Modifier.padding(vertical = 14.dp), Arrangement.spacedBy(2.dp)) {
        Beside(12.dp) {
            Big(clockOf(flight.departs), points = 20)
            Box(Modifier.weight(1f).height(1.dp).background(colors.edge))
            Sign(R.drawable.plane, 16.dp, colors.muted, Modifier.rotate(45f))
            Box(Modifier.weight(1f).height(1.dp).background(colors.edge))
            Row {
                Big(clockOf(flight.arrives), points = 20)
                if (nights > 0) Txt(" +$nights", size = Size.TINY, color = colors.attn)
            }
        }
        Between {
            val stops = if (flight.stops == 0) t("direct") else tn(flight.stops, ":count stop", ":count stops")
            Txt(flight.from, size = Size.SMALL, color = colors.muted)
            Txt("${duration(flight.minutes)}, $stops", Modifier.weight(1f), Size.SMALL, color = colors.muted, align = TextAlign.Center)
            Txt(flight.to, size = Size.SMALL, color = colors.muted)
        }
        Beside(modifier = Modifier.padding(top = 6.dp)) {
            flight.price?.let { Num(cash(it, currency), weight = Weight.BOLD) }
            if (isCheapest) Pill(t("Cheapest"), colors.brandSoft, colors.brand)
            Spacer(Modifier.weight(1f))
            val name = "${flight.airline} ${flight.number}"
            if (flight.link == null) Txt(name, size = Size.SMALL, color = colors.muted) else Link(flight.link, name)
        }
    }
}

private const val HALF_HOUR = 1_800_000L

private class CityTime(val name: String, val zone: ZoneId, at: Long, today: LocalDate) {
    private val clock = Instant.ofEpochMilli(at).atZone(zone)
    val hour = clock.hour + clock.minute / 60f
    val days = ChronoUnit.DAYS.between(today, clock.toLocalDate()).toInt()
    val isAtWork = hour >= 9 && hour < 18
    val words =
        when {
            isAtWork -> t("Working hours")
            hour >= 23 || hour < 7 -> t("Night")
            else -> t("Free time")
        } + if (days == 0) "" else ", ${dayWords(days).lowercase()}"
}

@Composable
fun Clock(data: ClockData) {
    val now = now(10_000)
    var shift by remember { mutableIntStateOf(0) }
    val at = if (shift == 0) now else (now.toDouble() / HALF_HOUR).roundToLong() * HALF_HOUR + shift * HALF_HOUR
    val today = LocalDate.now()
    val cities =
        data.cities.mapNotNull { city ->
            runCatching { ZoneId.of(city.timezone) }.getOrNull()?.let { CityTime(city.name, it, at, today) }
        }

    Shell {
        Head(data.title) { if (cities.all { it.isAtWork }) Pill(t("Everyone is at work"), colors.brandSoft, colors.brand) }
        Rows(cities) { _, city ->
            Column(Modifier.padding(vertical = 12.dp), Arrangement.spacedBy(8.dp)) {
                Between {
                    Column(Modifier.weight(1f)) {
                        Txt(city.name, weight = Weight.MEDIUM, lines = 1)
                        Txt(city.words, size = Size.SMALL, color = colors.muted)
                    }
                    Big(writtenIn(city.zone, at, "HHmm"), points = 24)
                }
                BoxWithConstraints(Modifier.fillMaxWidth().height(14.dp), Alignment.CenterStart) {
                    Box(Modifier.fillMaxWidth().height(6.dp).background(colors.fill, CircleShape))
                    Box(Modifier.offset(maxWidth * 0.375f).width(maxWidth * 0.375f).height(6.dp).background(colors.mark, CircleShape))
                    Box(
                        Modifier
                            .offset((maxWidth - 14.dp) * (city.hour / 24))
                            .size(14.dp)
                            .background(if (city.isAtWork) colors.brand else colors.muted, CircleShape)
                            .border(2.dp, colors.card, CircleShape),
                    )
                }
            }
        }
        Part {
            Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.Bottom) {
                Slide(
                    t("Look ahead"),
                    if (shift == 0) t("Now") else "+${duration(shift * 30.0)}",
                    shift.toDouble(),
                    0.0..48.0,
                    1.0,
                    Modifier.weight(1f),
                ) { shift = it.roundToInt() }
                Button(t("Now"), kind = Kind.PLAIN, small = true, enabled = shift != 0) { shift = 0 }
            }
        }
    }
}
