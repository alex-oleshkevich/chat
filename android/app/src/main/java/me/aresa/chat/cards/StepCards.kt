package me.aresa.chat.cards

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.decodeFromJsonElement
import me.aresa.chat.data.Api
import me.aresa.chat.data.Step
import me.aresa.chat.data.Words.t
import me.aresa.chat.ui.Txt
import me.aresa.chat.ui.colors

internal class Drawn(val content: @Composable () -> Unit)

/** Reads the data once and gives back how to draw it. Broken data stops here and not in the middle of the chat. */
private inline fun <reified T> drawn(card: JsonObject, crossinline draw: @Composable (T) -> Unit): Drawn {
    val data = Api.json.decodeFromJsonElement<T>(card)

    return Drawn { draw(data) }
}

internal fun cardOf(card: JsonObject): Drawn? =
    when ((card["card"] as? JsonPrimitive)?.contentOrNull) {
        "weather" -> drawn<WeatherData>(card) { Weather(it) }
        "rates" -> drawn<RatesData>(card) { Rates(it) }
        "crypto" -> drawn<CryptoData>(card) { Crypto(it) }
        "video" -> drawn<VideoData>(card) { Video(it) }
        "before_after" -> drawn<BeforeAfterData>(card) { BeforeAfter(it) }
        "recipe" -> drawn<RecipeData>(card) { Recipe(it) }
        "timer" -> drawn<TimerData>(card) { Timer(it) }
        "checklist" -> drawn<ChecklistData>(card) { Checklist(it) }
        "countdown" -> drawn<CountdownData>(card) { Countdown(it) }
        "event" -> drawn<EventData>(card) { Event(it) }
        "nutrition" -> drawn<NutritionData>(card) { Nutrition(it) }
        "workout" -> drawn<WorkoutData>(card) { Workout(it) }
        "loan" -> drawn<LoanData>(card) { Loan(it) }
        "split" -> drawn<SplitData>(card) { Split(it) }
        "units" -> drawn<UnitsData>(card) { Units(it) }
        "trip" -> drawn<TripData>(card) { Trip(it) }
        "places" -> drawn<PlacesData>(card) { Places(it) }
        "flights" -> drawn<FlightsData>(card) { Flights(it) }
        "clock" -> drawn<ClockData>(card) { Clock(it) }
        "chart" -> drawn<ChartData>(card) { Chart(it) }
        "numbers" -> drawn<NumbersData>(card) { Numbers(it) }
        "products" -> drawn<ProductsData>(card) { Products(it) }
        "decision" -> drawn<DecisionData>(card) { Decision(it) }
        "timeline" -> drawn<TimelineData>(card) { Timeline(it) }
        "game" -> drawn<GameData>(card) { Game(it) }
        "quiz" -> drawn<QuizData>(card) { Quiz(it) }
        "flashcards" -> drawn<FlashcardsData>(card) { Flashcards(it) }
        "word" -> drawn<WordData>(card) { Word(it) }
        "guide" -> drawn<GuideData>(card) { Guide(it) }
        "palette" -> drawn<PaletteData>(card) { Palette(it) }
        "letter" -> drawn<LetterData>(card) { Letter(it) }
        // The website learned a new card and this app is not updated yet.
        else -> null
    }

/** The cards of an answer, and a place for those on their way. */
@Composable
fun StepCards(steps: List<Step>, message: Long) {
    for (step in steps.filter { it.tool == "show_card" }) {
        key(step.callId) {
            val card = step.detail?.card
            if (card != null) {
                val drawn = remember(card) { runCatching { cardOf(card) }.getOrNull() }
                if (drawn == null) {
                    Txt(t("This card could not be shown."), color = colors.muted)
                } else {
                    CompositionLocalProvider(CardId provides "$message.${step.callId}", content = drawn.content)
                }
            } else if (step.isRunning) {
                CardComes()
            }
        }
    }
}

@Composable
private fun CardComes() {
    val label = t("A card is being made")
    Shell {
        Column(Modifier.padding(18.dp).semantics { contentDescription = label }, Arrangement.spacedBy(12.dp)) {
            for ((width, height) in listOf(0.4f to 16.dp, 1f to 96.dp, 0.75f to 16.dp)) {
                Box(Modifier.fillMaxWidth(width).height(height).background(colors.fill, RoundedCornerShape(8.dp)))
            }
        }
    }
}
