package me.aresa.chat.data

import java.math.MathContext
import java.math.RoundingMode
import java.text.NumberFormat
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.TextStyle
import java.util.Currency
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.log10
import kotlin.math.pow
import kotlin.math.roundToInt

private class Units(val hour: String, val minute: String, val powers: List<String>)

private val UNITS =
    mapOf(
        "en" to Units("hr", "min", listOf("K", "M", "B")),
        "ru" to Units("ч", "мин", listOf(" тыс.", " млн", " млрд")),
        "uk" to Units("год", "хв", listOf(" тис.", " млн", " млрд")),
        "pl" to Units("godz.", "min", listOf(" tys.", " mln", " mld")),
    )

private val units get() = UNITS[Words.language] ?: UNITS.getValue("en")

private fun digitsOf(value: Double) =
    when {
        abs(value) < 1 -> 2
        abs(value) < 10 -> 1
        else -> 0
    }

fun num(value: Double, digits: Int = digitsOf(value)): String =
    NumberFormat
        .getNumberInstance(Words.locale)
        .apply {
            maximumFractionDigits = digits
            roundingMode = RoundingMode.HALF_UP
        }.format(value)

/** With so many digits that mean something. */
fun precise(value: Double, digits: Int): String =
    NumberFormat
        .getNumberInstance(Words.locale)
        .apply { maximumFractionDigits = 12 }
        .format(value.toBigDecimal().round(MathContext(digits, RoundingMode.HALF_UP)))

fun shortNum(value: Double): String {
    val power = (floor(log10(maxOf(1.0, abs(value)))) / 3).toInt().coerceAtMost(3)

    return if (power == 0) num(value, 1) else num(value / 1000.0.pow(power), 1) + units.powers[power - 1]
}

fun cash(value: Double, currency: String, digits: Int? = null): String {
    val least = digits ?: if (value % 1.0 == 0.0) 0 else 2
    val known = runCatching { Currency.getInstance(currency) }.getOrNull()
    val format = if (known == null) NumberFormat.getNumberInstance(Words.locale) else NumberFormat.getCurrencyInstance(Words.locale)
    known?.let { format.currency = it }
    format.maximumFractionDigits = maxOf(least, digits ?: 2)
    format.minimumFractionDigits = least
    format.roundingMode = RoundingMode.HALF_UP

    return if (known == null) "${format.format(value)} $currency" else format.format(value)
}

fun currencyName(code: String): String =
    runCatching { Currency.getInstance(code).getDisplayName(Words.locale) }.getOrDefault(code)

fun clockText(seconds: Double): String {
    val whole = ceil(seconds).toInt().coerceAtLeast(0)
    val rest = "%02d:%02d".format(whole / 60 % 60, whole % 60)

    return if (whole >= 3600) "${whole / 3600}:$rest" else rest
}

fun duration(minutes: Double): String {
    val whole = minutes.roundToInt()
    val (hours, rest) = whole / 60 to whole % 60

    return listOfNotNull(
        "$hours ${units.hour}".takeIf { hours > 0 },
        "$rest ${units.minute}".takeIf { rest > 0 || hours == 0 },
    ).joinToString(" ")
}

/** A day by how far it is from today. Farther ones are called by the day of the week. */
fun dayWords(days: Int): String =
    when (days) {
        -1 -> Words.t("Yesterday")
        0 -> Words.t("Today")
        1 -> Words.t("Tomorrow")
        else -> LocalDate.now().plusDays(days.toLong()).dayOfWeek.getDisplayName(TextStyle.FULL_STANDALONE, Words.locale)
    }

/** A moment as a card gives it: with an offset, on the clocks of the device, or a day alone. */
fun momentOf(text: String): Long {
    val here = ZoneId.systemDefault()

    return runCatching { OffsetDateTime.parse(text).toInstant() }
        .recoverCatching { LocalDateTime.parse(text).atZone(here).toInstant() }
        .recoverCatching { LocalDate.parse(text).atStartOfDay(here).toInstant() }
        .getOrDefault(Instant.EPOCH)
        .toEpochMilli()
}

/** The noon of a day, which is the same day everywhere. */
fun noonOf(date: String) = momentOf("${date.take(10)}T12:00")
