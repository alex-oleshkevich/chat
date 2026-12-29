package me.aresa.chat.data

import android.content.res.AssetManager
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.time.format.TextStyle
import java.util.Locale

/** The words of the website. A phrase in English is its own key. */
object Words {
    private val LANGUAGES = setOf("pl", "ru", "uk")
    private var assets: AssetManager? = null
    private var entries: Map<String, JsonElement> = emptyMap()

    var language by mutableStateOf("en")
        private set

    val locale: Locale get() = Locale.forLanguageTag(language)

    fun begin(from: AssetManager) {
        assets = from
        speak(Locale.getDefault().language)
    }

    fun speak(wanted: String) {
        if (wanted == language) {
            return
        }
        entries =
            if (wanted in LANGUAGES) {
                val text = assets?.open("$wanted.json")?.bufferedReader()?.use { it.readText() } ?: "{}"
                Api.json.decodeFromString<JsonObject>(text)
            } else {
                emptyMap()
            }
        language = wanted
    }

    fun t(text: String, vararg values: Pair<String, Any>): String {
        val entry = (entries[text] as? JsonPrimitive)?.contentOrNull

        return fill(if (entry.isNullOrEmpty()) text else entry, values)
    }

    fun tn(count: Int, one: String, many: String, vararg values: Pair<String, Any>): String {
        val forms = entries[many] as? JsonObject
        val found = forms?.let { it[form(language, count)] ?: it["other"] } as? JsonPrimitive

        return fill(found?.contentOrNull ?: if (count == 1) one else many, arrayOf("count" to count, *values))
    }
}

private val NAME = Regex(":([a-z_]+)")

fun fill(text: String, values: Array<out Pair<String, Any>>): String {
    if (values.isEmpty()) {
        return text
    }
    val known = values.toMap()

    return NAME.replace(text) { found -> known[found.groupValues[1]]?.toString() ?: found.value }
}

fun form(language: String, count: Int): String {
    val (ten, hundred) = count % 10 to count % 100

    return when {
        language == "en" -> if (count == 1) "one" else "other"
        if (language == "pl") count == 1 else ten == 1 && hundred != 11 -> "one"
        ten in 2..4 && hundred !in 12..14 -> "few"
        else -> "many"
    }
}

private fun at(ms: Long): ZonedDateTime = Instant.ofEpochMilli(ms).atZone(ZoneId.systemDefault())

fun written(ms: Long, pattern: String): String = writtenIn(ZoneId.systemDefault(), ms, pattern)

/** On the clocks of another place. */
fun writtenIn(zone: ZoneId, ms: Long, pattern: String): String =
    Instant.ofEpochMilli(ms).atZone(zone).format(
        DateTimeFormatter.ofPattern(android.text.format.DateFormat.getBestDateTimePattern(Words.locale, pattern), Words.locale),
    )

/** The hour today, and the day before that. */
fun shortDate(ms: Long): String {
    val today = LocalDate.now()
    val day = at(ms).toLocalDate()

    return written(
        ms,
        when {
            day == today -> "Hm"
            day.year == today.year -> "dMMM"
            else -> "dMMMy"
        },
    )
}

fun describe(cadence: Cadence): String =
    when (cadence.every) {
        "hour" -> Words.t("every hour at :minute min", "minute" to cadence.time.substringAfter(':', "00"))
        "day" -> Words.t("every day, :time", "time" to cadence.time)
        "week" ->
            cadence.weekdays.sorted().joinToString { DayOfWeek.of(it).getDisplayName(TextStyle.FULL_STANDALONE, Words.locale) } +
                ", ${cadence.time}"

        else -> Words.t("on day :day of the month, :time", "day" to cadence.monthDay, "time" to cadence.time)
    }

fun String.capital() = replaceFirstChar { it.titlecase(Words.locale) }
