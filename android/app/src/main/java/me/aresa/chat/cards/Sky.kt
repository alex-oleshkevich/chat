package me.aresa.chat.cards

import androidx.annotation.DrawableRes
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import me.aresa.chat.R
import me.aresa.chat.data.Words.t
import me.aresa.chat.data.capital
import me.aresa.chat.data.kept
import me.aresa.chat.data.num
import me.aresa.chat.data.writtenIn
import me.aresa.chat.ui.Heading
import me.aresa.chat.ui.Rule
import me.aresa.chat.ui.Sign
import me.aresa.chat.ui.Size
import me.aresa.chat.ui.Txt
import me.aresa.chat.ui.Weight
import me.aresa.chat.ui.colors
import java.time.Instant
import java.time.ZoneId
import java.time.ZonedDateTime
import kotlin.math.abs

private enum class Air(val from: Long, val to: Long) {
    CLEAR(0xFF114F9F, 0xFF2673C4),
    NIGHT(0xFF0D1633, 0xFF2A3872),
    RAIN(0xFF263A4E, 0xFF46607A),
    SNOW(0xFF46617D, 0xFF58748F),
    FOG(0xFF55606B, 0xFF67727D),
    THUNDER(0xFF25243F, 0xFF4A4472),
    CLOUDS(0xFF3F5468, 0xFF58708A),
}

private class Sky(val air: Air, @param:DrawableRes val icon: Int, val words: String)

private fun skyOf(name: String): Sky {
    val sky = name.substringBefore('_')
    val isNight = name.endsWith("_night")
    val half = if (isNight) R.drawable.cloud_moon else R.drawable.cloud_sun

    return when {
        "thunder" in sky -> Sky(Air.THUNDER, R.drawable.cloud_lightning, t("Thunderstorm"))
        "sleet" in sky -> Sky(Air.SNOW, R.drawable.cloud_hail, t("Sleet"))
        "snow" in sky -> Sky(Air.SNOW, R.drawable.cloud_snow, t("Snow"))
        sky.startsWith("heavyrain") -> Sky(Air.RAIN, R.drawable.cloud_rain_wind, t("Heavy rain"))
        sky.startsWith("lightrain") -> Sky(Air.RAIN, R.drawable.cloud_drizzle, t("Light rain"))
        "rain" in sky -> Sky(Air.RAIN, R.drawable.cloud_rain, t("Rain"))
        sky == "clearsky" ->
            if (isNight) Sky(Air.NIGHT, R.drawable.moon, t("Clear sky")) else Sky(Air.CLEAR, R.drawable.sun, t("Clear sky"))

        sky == "fair" -> Sky(if (isNight) Air.NIGHT else Air.CLEAR, half, t("Mostly clear"))
        sky == "partlycloudy" -> Sky(if (isNight) Air.NIGHT else Air.CLOUDS, half, t("Partly cloudy"))
        sky == "fog" -> Sky(Air.FOG, R.drawable.cloud_fog, t("Fog"))
        else -> Sky(if (isNight) Air.NIGHT else Air.CLOUDS, R.drawable.cloud, t("Cloudy"))
    }
}

private class Day(val name: String, val hours: List<Hour>, val sky: String) {
    val low = hours.minOf { it.degrees }
    val high = hours.maxOf { it.degrees }
    val rain = hours.sumOf { it.rain }
}

private fun daysOf(forecast: List<Hour>, zone: ZoneId): List<Day> {
    fun clock(hour: Hour): ZonedDateTime = Instant.ofEpochMilli(hour.at).atZone(zone)

    return forecast
        .groupBy { clock(it).toLocalDate() }
        .values
        .take(8)
        .mapIndexed { index, hours ->
            Day(
                if (index == 0) t("Today") else writtenIn(zone, hours[0].at, "EEEd").capital(),
                hours,
                hours.minBy { abs(clock(it).hour - 13) }.sky,
            )
        }
}

@Composable
fun Weather(data: WeatherData) {
    val zone = remember(data) { runCatching { ZoneId.of(data.timezone) }.getOrDefault(ZoneId.systemDefault()) }
    val (isFahrenheit, setFahrenheit) = kept("fahrenheit", false)
    var chosen by remember { mutableIntStateOf(0) }
    val days = daysOf(data.forecast, zone)
    val day = days[chosen]
    val now = if (chosen == 0) data.forecast[0] else day.hours.maxBy { it.degrees }
    val sky = skyOf(if (chosen == 0) now.sky else day.sky)
    // A short rest of today is continued with the night.
    val hours = if (chosen == 0) data.forecast.take(24) else day.hours
    val degrees = { value: Double -> "${num(if (isFahrenheit) value * 1.8 + 32 else value, 0).replace("-0", "0").replace('-', '−')}°" }
    val time = { at: Long -> writtenIn(zone, at, "HHmm") }

    Shell {
        Column(
            Modifier.fillMaxWidth().background(Brush.linearGradient(listOf(Color(sky.air.from), Color(sky.air.to)))).padding(18.dp),
            Arrangement.spacedBy(14.dp),
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                Column(Modifier.weight(1f)) {
                    Heading(data.place, size = Size.BODY, color = Color.White, lines = 1)
                    Txt(if (chosen == 0) t("Now, :time", "time" to time(now.at)) else day.name, size = Size.SMALL, color = Color.White)
                }
                Scales(isFahrenheit, setFahrenheit)
            }
            Beside(14.dp) {
                Sign(sky.icon, 52.dp, Color.White)
                Big(degrees(now.degrees), points = 54, color = Color.White)
                Column(Modifier.weight(1f)) {
                    Txt(sky.words, weight = Weight.MEDIUM, color = Color.White)
                    Txt(t("Feels like :degrees", "degrees" to degrees(now.feels)), size = Size.SMALL, color = Color.White)
                }
            }
            Wrapped(18.dp) {
                Measure(R.drawable.wind, t("Wind"), t(":speed m/s", "speed" to num(now.wind, 0)))
                Measure(R.drawable.droplets, t("Humidity"), "${num(now.humidity, 0)}%")
                Measure(R.drawable.umbrella, t("Rain"), t(":count mm", "count" to num(day.rain, 1)))
            }
        }
        key(chosen) { Hours(hours, chosen == 0, degrees, time) }
        Rule(0.dp)
        Column(Modifier.padding(8.dp)) {
            val (low, high) = days.minOf { it.low } to days.maxOf { it.high }
            days.forEachIndexed { index, one ->
                DayRow(one, index == chosen, degrees, { ((it - low) / (high - low).coerceAtLeast(1.0)).toFloat() }) { chosen = index }
            }
        }
        Note(t("Forecast of :time, MET Norway", "time" to writtenIn(zone, data.forecast[0].at, "dMMMMHHmm")))
    }
}

@Composable
private fun Scales(isFahrenheit: Boolean, onChange: (Boolean) -> Unit) {
    val label = t("Degrees")
    Row(
        Modifier
            .background(Color.Black.copy(alpha = 0.2f), RoundedCornerShape(10.dp))
            .semantics { contentDescription = label }
            .padding(2.dp),
    ) {
        for ((one, name) in listOf(false to "°C", true to "°F")) {
            val isOn = one == isFahrenheit
            Box(
                Modifier
                    .clip(RoundedCornerShape(8.dp))
                    .background(if (isOn) Color.White else Color.Transparent)
                    .clickable(role = Role.Button) { onChange(one) }
                    .semantics { selected = isOn }
                    .widthIn(min = 36.dp)
                    .height(32.dp),
                Alignment.Center,
            ) { Txt(name, size = Size.SMALL, weight = Weight.MEDIUM, color = if (isOn) Color(0xFF18181C) else Color.White) }
        }
    }
}

@Composable
private fun Measure(icon: Int, name: String, value: String) =
    Beside(6.dp) {
        Sign(icon, 15.dp, Color.White)
        Txt(name, size = Size.SMALL, color = Color.White)
        Txt(value, size = Size.SMALL, weight = Weight.MEDIUM, color = Color.White)
    }

@Composable
private fun Hours(hours: List<Hour>, isToday: Boolean, degrees: (Double) -> String, time: (Long) -> String) {
    val isWet = hours.any { it.rain >= 0.1 }
    LazyRow(contentPadding = PaddingValues(horizontal = 10.dp, vertical = 12.dp)) {
        itemsIndexed(hours) { index, hour ->
            val sky = skyOf(hour.sky)
            Column(Modifier.widthIn(min = 54.dp), Arrangement.spacedBy(6.dp), Alignment.CenterHorizontally) {
                Num(if (isToday && index == 0) t("Now") else time(hour.at), size = Size.SMALL, color = colors.muted)
                Sign(sky.icon, 20.dp, modifier = Modifier.semantics { contentDescription = sky.words })
                Num(degrees(hour.degrees), size = Size.SMALL, weight = Weight.MEDIUM)
                if (isWet) Num(if (hour.rain >= 0.1) num(hour.rain, 1) else " ", size = Size.TINY, color = colors.brand)
            }
        }
    }
}

@Composable
private fun DayRow(day: Day, isOn: Boolean, degrees: (Double) -> String, share: (Double) -> Float, onClick: () -> Unit) {
    val sky = skyOf(day.sky)
    val weight = if (isOn) Weight.MEDIUM else Weight.NORMAL
    Beside(
        modifier =
            Modifier
                .clip(RoundedCornerShape(10.dp))
                .background(if (isOn) colors.fill else Color.Transparent)
                .clickable(role = Role.Button, onClick = onClick)
                .semantics { selected = isOn }
                .heightIn(min = 44.dp)
                .padding(horizontal = 10.dp),
    ) {
        Txt(day.name, Modifier.width(66.dp), Size.SMALL, weight, lines = 1)
        Sign(sky.icon, 19.dp, modifier = Modifier.semantics { contentDescription = sky.words })
        Num(degrees(day.low), Modifier.width(34.dp), Size.SMALL, color = colors.muted, align = TextAlign.End)
        BoxWithConstraints(Modifier.weight(1f).height(6.dp).background(colors.edge, CircleShape)) {
            val start = maxWidth * share(day.low)
            val length = (maxWidth * share(day.high) - start).coerceAtLeast(6.dp)
            Box(
                Modifier
                    .padding(start = start.coerceAtMost(maxWidth - 6.dp))
                    .width(length)
                    .height(6.dp)
                    .background(colors.brand, CircleShape),
            )
        }
        Num(degrees(day.high), Modifier.width(34.dp), Size.SMALL, weight)
    }
}
