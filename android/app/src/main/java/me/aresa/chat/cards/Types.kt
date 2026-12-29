package me.aresa.chat.cards

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

// The data of every card, as src/actions/cards.rs lets it through.

@Serializable
data class WeatherData(val place: String, val timezone: String, val forecast: List<Hour>)

@Serializable
data class Hour(
    val at: Long,
    val degrees: Double,
    val feels: Double,
    val sky: String,
    val rain: Double,
    val wind: Double,
    val humidity: Double,
)

@Serializable
data class Rate(val date: String, val rate: Double)

@Serializable
data class RatesData(val base: String, val quote: String, val amount: Double, val history: List<Rate>)

@Serializable
data class CryptoData(val coin: String, val currency: String, val history: List<Rate>)

@Serializable
data class VideoData(val id: String, val title: String, val author: String, val chapters: List<Chapter>) {
    @Serializable
    data class Chapter(val at: Double, val title: String)
}

@Serializable
data class BeforeAfterData(val title: String, val before: String, val after: String)

@Serializable
data class RecipeData(
    val title: String,
    val portions: Double,
    val minutes: Double,
    val ingredients: List<Ingredient>,
    val steps: List<Cooking>,
    val note: String? = null,
) {
    @Serializable
    data class Ingredient(val name: String, val amount: Double? = null, val unit: String? = null)

    @Serializable
    data class Cooking(val text: String, val minutes: Double? = null)
}

@Serializable
data class TimerData(val title: String, val phases: List<Phase>, val repeat: Int) {
    @Serializable
    data class Phase(val name: String, val seconds: Double)
}

@Serializable
data class ChecklistData(val title: String, val groups: List<Group>) {
    @Serializable
    data class Group(val name: String? = null, val items: List<String>)
}

@Serializable
data class CountdownData(val title: String, val date: String, val note: String? = null)

@Serializable
data class EventData(
    val title: String,
    val start: String,
    val end: String,
    val place: String? = null,
    val note: String? = null,
)

@Serializable
data class NutritionData(
    val title: String,
    val portions: Double,
    val calories: Double,
    val protein: Double,
    val fat: Double,
    val carbs: Double,
    val items: List<Item>,
) {
    @Serializable
    data class Item(val name: String, val calories: Double)
}

@Serializable
data class WorkoutData(val title: String, val exercises: List<Exercise>) {
    @Serializable
    data class Exercise(
        val name: String,
        val sets: Int,
        val reps: String,
        val weight: String? = null,
        val rest: Double,
    )
}

@Serializable
data class LoanData(val title: String, val currency: String, val amount: Double, val rate: Double, val years: Double)

@Serializable
data class SplitData(val title: String, val currency: String, val total: Double, val people: Double, val tip: Double)

@Serializable
data class UnitsData(val quantity: String, val from: String, val to: String, val amount: Double)

@Serializable
data class TripData(val title: String, val days: List<Day>) {
    @Serializable
    data class Day(val title: String, val date: String? = null, val stops: List<Stop>)

    @Serializable
    data class Stop(val time: String? = null, val name: String, val note: String? = null, val address: String? = null)
}

@Serializable
data class PlacesData(val title: String, val places: List<Place>) {
    @Serializable
    data class Place(
        val name: String,
        val kind: String,
        val address: String,
        val rating: Double? = null,
        val price: Double? = null,
        val hours: String? = null,
        val note: String? = null,
        val link: String? = null,
    )
}

@Serializable
data class FlightsData(val title: String, val currency: String, val flights: List<Flight>) {
    @Serializable
    data class Flight(
        val airline: String,
        val number: String,
        val from: String,
        val to: String,
        val departs: String,
        val arrives: String,
        val minutes: Double,
        val stops: Int,
        val price: Double? = null,
        val link: String? = null,
    )
}

@Serializable
data class ClockData(val title: String, val cities: List<City>) {
    @Serializable
    data class City(val name: String, val timezone: String)
}

@Serializable
enum class Look {
    @SerialName("line")
    LINE,

    @SerialName("area")
    AREA,

    @SerialName("bar")
    BAR,

    @SerialName("donut")
    DONUT,

    /** Never given, only chosen by a person. */
    TABLE,
}

@Serializable
data class Series(val name: String, val values: List<Double>)

@Serializable
data class ChartData(
    val title: String,
    val look: Look,
    val labels: List<String>,
    val series: List<Series>,
    val unit: String? = null,
    val note: String? = null,
)

@Serializable
data class NumbersData(val title: String, val items: List<Item>) {
    @Serializable
    data class Item(
        val label: String,
        val value: String,
        val change: Double? = null,
        @SerialName("less_is_better") val lessIsBetter: Boolean = false,
        val trend: List<Double> = emptyList(),
    )
}

@Serializable
data class ProductsData(val title: String, val currency: String, val items: List<Item>) {
    @Serializable
    data class Item(
        val name: String,
        val price: Double,
        val rating: Double? = null,
        val best: Boolean = false,
        val pluses: List<String> = emptyList(),
        val minuses: List<String> = emptyList(),
        val specs: List<Spec> = emptyList(),
        val link: String? = null,
    )

    @Serializable
    data class Spec(val name: String, val value: String)
}

@Serializable
data class DecisionData(val title: String, val options: List<String>, val criteria: List<Criterion>) {
    @Serializable
    data class Criterion(val name: String, val weight: Double, val scores: List<Double>)
}

@Serializable
data class TimelineData(val title: String, val events: List<Moment>) {
    @Serializable
    data class Moment(@SerialName("when") val time: String, val title: String, val text: String = "")
}

@Serializable
data class GameData(
    val competition: String,
    val status: String,
    val home: String,
    val away: String,
    @SerialName("home_score") val homeScore: Double,
    @SerialName("away_score") val awayScore: Double,
    val events: List<Moment> = emptyList(),
    val stats: List<Stat> = emptyList(),
) {
    @Serializable
    data class Moment(val minute: String, val side: String, val text: String)

    @Serializable
    data class Stat(val name: String, val home: Double, val away: Double)
}

@Serializable
data class QuizData(val title: String, val questions: List<Question>) {
    @Serializable
    data class Question(val question: String, val options: List<String>, val right: Int, val why: String = "")
}

@Serializable
data class FlashcardsData(val title: String, val cards: List<Sides>) {
    @Serializable
    data class Sides(val front: String, val back: String)
}

@Serializable
data class WordData(
    val word: String,
    val language: String,
    val sound: String? = null,
    val kind: String = "",
    val meanings: List<Meaning>,
) {
    @Serializable
    data class Meaning(val meaning: String, val example: String = "", val translation: String = "")
}

@Serializable
data class GuideData(val title: String, val steps: List<Step>) {
    @Serializable
    data class Step(val title: String, val text: String)
}

@Serializable
data class PaletteData(val title: String, val colors: List<Paint>) {
    @Serializable
    data class Paint(val name: String, val hex: String)
}

@Serializable
data class LetterData(val title: String, val to: String? = null, val versions: List<Version>) {
    @Serializable
    data class Version(val name: String, val subject: String? = null, val text: String)
}
