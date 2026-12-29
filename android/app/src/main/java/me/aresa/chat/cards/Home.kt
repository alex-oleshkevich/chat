package me.aresa.chat.cards

import android.media.MediaPlayer
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import kotlinx.serialization.Serializable
import me.aresa.chat.R
import me.aresa.chat.data.Words.t
import me.aresa.chat.data.Words.tn
import me.aresa.chat.data.capital
import me.aresa.chat.data.clockText
import me.aresa.chat.data.duration
import me.aresa.chat.data.momentOf
import me.aresa.chat.data.num
import me.aresa.chat.data.written
import me.aresa.chat.ui.Button
import me.aresa.chat.ui.Heading
import me.aresa.chat.ui.IconButton
import me.aresa.chat.ui.Kind
import me.aresa.chat.ui.Rule
import me.aresa.chat.ui.Sign
import me.aresa.chat.ui.Size
import me.aresa.chat.ui.Txt
import me.aresa.chat.ui.Weight
import me.aresa.chat.ui.colors
import me.aresa.chat.ui.follow
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import kotlin.math.roundToInt

private const val LATE = 3_000

/** Counts down to a moment and rings once, but not for a moment that passed while the app was closed. */
@Composable
private fun alarm(until: Long?, onEnd: () -> Unit): Double? {
    val context = LocalContext.current
    val touch = LocalHapticFeedback.current
    val end by rememberUpdatedState(onEnd)
    val now = now(200, until != null)
    val isOver = until != null && now >= until
    LaunchedEffect(isOver, until) {
        if (isOver) {
            if (System.currentTimeMillis() - until < LATE) {
                touch.performHapticFeedback(HapticFeedbackType.LongPress)
                MediaPlayer.create(context, R.raw.bell)?.apply {
                    setOnCompletionListener { release() }
                    start()
                }
            }
            end()
        }
    }

    return until?.let { ((it - now) / 1000.0).coerceAtLeast(0.0) }
}

private fun after(seconds: Double) = System.currentTimeMillis() + (seconds * 1000).toLong()

private fun <T> List<T>.turned(item: T) = if (item in this) this - item else this + item

@Composable
private fun StepTimer(minutes: Double) {
    var until by remember { mutableStateOf<Long?>(null) }
    val left = alarm(until) { until = null }
    val color = if (left == null) colors.text else colors.brand
    val label = if (left == null) t("Start a timer for :time", "time" to duration(minutes)) else t("Stop the timer")
    Beside(
        6.dp,
        Modifier
            .clip(RoundedCornerShape(10.dp))
            .background(if (left == null) colors.fill else colors.brandSoft)
            .clickable(role = Role.Button) { until = if (left == null) after(minutes * 60) else null }
            .semantics { contentDescription = label }
            .heightIn(min = 38.dp)
            .padding(horizontal = 11.dp),
    ) {
        Sign(R.drawable.timer, 15.dp, color)
        Num(left?.let(::clockText) ?: duration(minutes), size = Size.SMALL, weight = Weight.MEDIUM, color = color)
    }
}

@Serializable
private data class Cooked(val portions: Int, val have: List<Int> = emptyList(), val done: List<Int> = emptyList())

@Composable
fun Recipe(data: RecipeData) {
    val (cooked, setCooked) = cardState(Cooked(data.portions.roundToInt().coerceAtLeast(1)))

    Shell {
        Head(data.title, duration(data.minutes)) {
            Stepper(t("Portions"), cooked.portions, tn(cooked.portions, ":count portion", ":count portions")) {
                setCooked(cooked.copy(portions = it))
            }
        }
        Txt(t("What you need"), Modifier.padding(horizontal = 18.dp), weight = Weight.MEDIUM)
        Rows(data.ingredients) { index, item ->
            Ticked(index in cooked.have, { setCooked(cooked.copy(have = cooked.have.turned(index))) }) {
                Between {
                    Txt(item.name, Modifier.weight(1f))
                    val amount = item.amount?.let { num(it * cooked.portions / data.portions) }
                    Num(listOfNotNull(amount, item.unit).joinToString(" "), color = colors.muted)
                }
            }
        }
        Body(12.dp, 12.dp) {
            Txt(t("How to cook"), weight = Weight.MEDIUM)
            data.steps.forEachIndexed { index, step ->
                val isDone = index in cooked.done
                val label = t("Step :number is done", "number" to index + 1)
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Box(
                        Modifier
                            .size(32.dp)
                            .clip(CircleShape)
                            .background(if (isDone) colors.brand else colors.fill)
                            .toggleable(isDone, role = Role.Checkbox) { setCooked(cooked.copy(done = cooked.done.turned(index))) }
                            .semantics { contentDescription = label },
                        Alignment.Center,
                    ) {
                        Num("${index + 1}", size = Size.SMALL, weight = Weight.MEDIUM, color = if (isDone) colors.onBrand else colors.text)
                    }
                    Column(Modifier.weight(1f).padding(top = 4.dp), Arrangement.spacedBy(6.dp)) {
                        Txt(step.text, color = if (isDone) colors.muted else colors.text)
                        step.minutes?.takeIf { it > 0 }?.let { StepTimer(it) }
                    }
                }
            }
        }
        data.note?.let { Note(it) }
    }
}

@Serializable
private data class Ticking(
    /** Which phase of all the repeats. */
    val at: Int = 0,
    val left: Double,
    val until: Long? = null,
)

@Composable
fun Timer(data: TimerData) {
    val (title, phases, repeat) = data
    val all = remember(data) { List(repeat.coerceAtLeast(1)) { phases }.flatten() }
    val fresh = Ticking(left = all[0].seconds)
    val (state, setState) = cardState(fresh)
    val phase = all[state.at.coerceAtMost(all.lastIndex)]
    val isOver = state.at == all.lastIndex && state.left == 0.0
    val isRunning = state.until != null

    fun go(at: Int, runs: Boolean) {
        val next = all.getOrNull(at)
        setState(
            if (next == null) Ticking(all.lastIndex, 0.0)
            else Ticking(at, next.seconds, if (runs) after(next.seconds) else null),
        )
    }

    val left = alarm(state.until) { go(state.at + 1, true) } ?: state.left

    Shell {
        Head(title, t("Round :number of :total", "number" to state.at / phases.size + 1, "total" to repeat).takeIf { repeat > 1 })
        Column(
            Modifier.fillMaxWidth().padding(start = 18.dp, end = 18.dp, bottom = 20.dp),
            Arrangement.spacedBy(18.dp),
            Alignment.CenterHorizontally,
        ) {
            Ring(listOf(Share(left / phase.seconds, colors.brand)), 200.dp, 10.dp) {
                Big(clockText(left), points = 46)
                Txt(if (isOver) t("Time is up") else phase.name, Modifier.widthIn(max = 140.dp), Size.SMALL, color = colors.muted, lines = 1)
            }
            Beside {
                IconButton(R.drawable.rotate_ccw, t("From the start"), back = colors.fill) { setState(fresh) }
                Button(
                    if (isRunning) t("Pause") else t("Start the timer"),
                    Modifier.widthIn(min = 130.dp),
                    icon = if (isRunning) R.drawable.pause else R.drawable.play,
                ) { if (isOver) go(0, true) else setState(state.copy(left = left, until = if (isRunning) null else after(left))) }
                if (all.size > 1) {
                    IconButton(R.drawable.skip_forward, t("Next"), back = colors.fill, enabled = !isOver) { go(state.at + 1, isRunning) }
                } else {
                    val label = t("One more minute")
                    Button("+1:00", Modifier.semantics { contentDescription = label }, Kind.PLAIN, small = true) {
                        setState(state.copy(left = left + 60, until = if (isRunning) after(left + 60) else null))
                    }
                }
            }
            if (phases.size > 1) {
                Wrapped {
                    phases.forEachIndexed { index, one ->
                        val isOn = index == state.at % phases.size
                        Num(
                            "${one.name} ${clockText(one.seconds)}",
                            Modifier
                                .background(if (isOn) colors.brandSoft else colors.fill, RoundedCornerShape(9.dp))
                                .padding(horizontal = 10.dp, vertical = 4.dp),
                            Size.SMALL,
                            color = if (isOn) colors.brand else colors.muted,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun Ready(words: String, share: Double) =
    Beside {
        Num(words, size = Size.SMALL, color = colors.muted)
        Ring(listOf(Share(share, colors.brand)), 24.dp, 4.dp)
    }

@Composable
fun Checklist(data: ChecklistData) {
    val (done, setDone) = cardState(emptyList<String>())
    val total = data.groups.sumOf { it.items.size }

    Shell {
        Head(data.title) { Ready(t(":number of :total", "number" to done.size, "total" to total), done.size.toDouble() / total) }
        data.groups.forEachIndexed { place, group ->
            group.name?.let { Txt(it, Modifier.padding(start = 18.dp, end = 18.dp, top = 6.dp), weight = Weight.MEDIUM) }
            Rows(group.items) { index, item ->
                val key = "$place.$index"
                val isDone = key in done
                Ticked(isDone, { setDone(done.turned(key)) }) {
                    Txt(AnnotatedString(item, SpanStyle(textDecoration = if (isDone) TextDecoration.LineThrough else null)))
                }
            }
        }
        if (done.isNotEmpty()) {
            Part { Button(t("Clear the ticks"), kind = Kind.PLAIN, small = true) { setDone(emptyList()) } }
        }
    }
}

@Composable
fun Countdown(data: CountdownData) {
    val moment = remember(data) { momentOf(data.date) }
    val left = ((moment - now(1_000)) / 1000).coerceAtLeast(0).toInt()
    val (days, hours, minutes) = Triple(left / 86_400, left / 3600 % 24, left / 60 % 60)
    val cells =
        listOf(
            num(days.toDouble(), 0) to tn(days, "day", "days"),
            "%02d".format(hours) to tn(hours, "hour", "hours"),
            "%02d".format(minutes) to tn(minutes, "minute", "minutes"),
            "%02d".format(left % 60) to tn(left % 60, "second", "seconds"),
        )

    Shell {
        Head(data.title, written(moment, "EEEEdMMMMHHmm").capital())
        if (left == 0) {
            Big(t("The time has come"), Modifier.padding(start = 18.dp, end = 18.dp, bottom = 20.dp), 26)
        } else {
            Row(Modifier.padding(start = 10.dp, end = 10.dp, top = 10.dp, bottom = 18.dp)) {
                for ((value, name) in cells) {
                    Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
                        Big(value)
                        Txt(name, size = Size.SMALL, color = colors.muted, lines = 1)
                    }
                }
            }
        }
        data.note?.let { Note(it) }
    }
}

private val PLAIN = DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss'Z'").withZone(ZoneOffset.UTC)

private fun plainDate(at: Long) = PLAIN.format(Instant.ofEpochMilli(at))

@Composable
fun Event(event: EventData) {
    val context = LocalContext.current
    val (start, end) = remember(event) { momentOf(event.start) to momentOf(event.end) }
    val time = { at: Long -> written(at, "HHmm") }
    val day = { at: Long -> written(at, "EEEEdMMMM") }
    val shape = RoundedCornerShape(14.dp)

    Shell {
        Row(Modifier.padding(18.dp), Arrangement.spacedBy(14.dp)) {
            Column(
                Modifier.width(62.dp).clip(shape).border(0.7.dp, colors.line, shape),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Txt(
                    written(start, "LLL").replace(".", "").capital(),
                    Modifier.fillMaxWidth().background(colors.bad).padding(vertical = 3.dp),
                    Size.SMALL,
                    Weight.MEDIUM,
                    colors.background,
                    align = TextAlign.Center,
                )
                Big(written(start, "d"), Modifier.padding(vertical = 4.dp), 28)
            }
            Column(Modifier.weight(1f), Arrangement.spacedBy(3.dp)) {
                Heading(event.title, size = Size.BODY, lines = 6)
                Txt(
                    if (day(start) == day(end)) "${written(start, "EEEE").capital()}, ${time(start)} – ${time(end)}"
                    else "${day(start).capital()}, ${time(start)} – ${day(end)}, ${time(end)}",
                )
                event.place?.let {
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Sign(R.drawable.map_pin, 16.dp, colors.brand, Modifier.padding(top = 3.dp))
                        Link(mapOf(it), it, Modifier.weight(1f), Size.BODY)
                    }
                }
                event.note?.let { Txt(it, Modifier.padding(top = 4.dp), color = colors.muted) }
            }
        }
        Part {
            Button(t("Add to the calendar"), icon = R.drawable.calendar_plus, small = true) {
                val address =
                    Uri
                        .parse("https://calendar.google.com/calendar/render")
                        .buildUpon()
                        .appendQueryParameter("action", "TEMPLATE")
                        .appendQueryParameter("text", event.title)
                        .appendQueryParameter("dates", "${plainDate(start)}/${plainDate(end)}")
                        .appendQueryParameter("location", event.place.orEmpty())
                        .appendQueryParameter("details", event.note.orEmpty())
                        .build()
                context.follow(address.toString())
            }
        }
    }
}

private class Nutrient(val name: String, val grams: Double, val calories: Double, val place: Int)

@Composable
fun Nutrition(data: NutritionData) {
    var portions by remember { mutableIntStateOf(data.portions.roundToInt().coerceAtLeast(1)) }
    val parts =
        listOf(
            Nutrient(t("Protein"), data.protein, data.protein * 4, 0),
            Nutrient(t("Fat"), data.fat, data.fat * 9, 3),
            Nutrient(t("Carbs"), data.carbs, data.carbs * 4, 2),
        )
    val all = parts.sumOf { it.calories }.takeIf { it > 0 } ?: 1.0

    Shell {
        Head(data.title) {
            Stepper(t("Portions"), portions, tn(portions, ":count portion", ":count portions")) { portions = it }
        }
        Beside(20.dp, Modifier.padding(start = 18.dp, end = 18.dp, bottom = 18.dp)) {
            Ring(parts.map { Share(it.calories / all, colors.series[it.place]) }, 112.dp) {
                Big(num(data.calories * portions, 0), points = 26)
                Txt(t("kcal"), size = Size.SMALL, color = colors.muted)
            }
            Column(Modifier.weight(1f)) {
                for (part in parts) {
                    Beside(8.dp, Modifier.padding(vertical = 7.dp)) {
                        Dot(colors.series[part.place])
                        Txt(part.name, Modifier.weight(1f), lines = 1)
                        Num(t(":count g", "count" to num(part.grams * portions, 0)), weight = Weight.MEDIUM)
                        Num("${num(part.calories / all * 100, 0)}%", Modifier.width(38.dp), color = colors.muted, align = TextAlign.End)
                    }
                }
            }
        }
        if (data.items.isNotEmpty()) {
            Part {
                for (item in data.items) {
                    Between(Modifier.padding(vertical = 5.dp)) {
                        Txt(item.name, Modifier.weight(1f))
                        Num("${num(item.calories * portions, 0)} ${t("kcal")}", color = colors.muted)
                    }
                }
            }
        }
    }
}

private class Rest(val until: Long, val whole: Double)

@Composable
fun Workout(data: WorkoutData) {
    val exercises = data.exercises
    val (done, setDone) = cardState(emptyMap<Int, Int>())
    var rest by remember { mutableStateOf<Rest?>(null) }
    val left = alarm(rest?.until) { rest = null }
    val (total, ready) = exercises.sumOf { it.sets } to done.values.sum()

    fun mark(index: Int, set: Int) {
        val known = done[index] ?: 0
        val next = if (set < known) set else set + 1
        val exercise = exercises[index]
        setDone(done + (index to next))
        rest = if (next > known && exercise.rest > 0 && next < exercise.sets) Rest(after(exercise.rest), exercise.rest) else null
    }

    Shell {
        Head(data.title) {
            Ready(t(":number of :total sets", "number" to ready, "total" to total), ready.toDouble() / total.coerceAtLeast(1))
        }
        Rows(exercises) { index, exercise ->
            Column(Modifier.padding(vertical = 12.dp), Arrangement.spacedBy(8.dp)) {
                Column {
                    Txt(exercise.name, weight = Weight.MEDIUM)
                    Txt(listOfNotNull(exercise.reps, exercise.weight).joinToString(" · "), size = Size.SMALL, color = colors.muted)
                }
                Wrapped(7.dp) {
                    for (set in 0 until exercise.sets) {
                        val isOn = set < (done[index] ?: 0)
                        val label = "${exercise.name}. ${t("Set :number", "number" to set + 1)}"
                        Box(
                            Modifier
                                .size(44.dp)
                                .clip(CircleShape)
                                .background(if (isOn) colors.brand else colors.fill)
                                .clickable(role = Role.Button) { mark(index, set) }
                                .semantics {
                                    contentDescription = label
                                    selected = isOn
                                },
                            Alignment.Center,
                        ) { Num("${set + 1}", weight = Weight.MEDIUM, color = if (isOn) colors.onBrand else colors.text) }
                    }
                }
            }
        }
        val now = rest
        if (left != null && now != null) {
            Rule(0.dp)
            Beside(modifier = Modifier.background(colors.brandSoft).padding(horizontal = 18.dp, vertical = 12.dp)) {
                Ring(listOf(Share(left / now.whole, colors.brand)), 28.dp, 4.dp)
                Txt(t("Rest"), Modifier.weight(1f))
                Num(clockText(left), weight = Weight.BOLD)
                Button(t("Skip"), kind = Kind.PLAIN, small = true) { rest = null }
            }
        }
    }
}
