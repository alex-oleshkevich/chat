package me.aresa.chat.data

import androidx.compose.runtime.Immutable
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import java.text.NumberFormat
import java.util.Locale

@Serializable
enum class ResearchSize {
    @SerialName("short")
    SHORT,

    @SerialName("usual")
    USUAL,

    @SerialName("detailed")
    DETAILED,
}

/** A step from the usual ceiling of money or time. */
@Serializable
enum class Level {
    @SerialName("less")
    LESS,

    @SerialName("usual")
    USUAL,

    @SerialName("more")
    MORE,
}

/** The parts of a research and what is taken for granted in it. */
@Immutable
@Serializable
data class Outline(val parts: List<String> = emptyList(), val assumptions: List<String> = emptyList())

/** What a research may take, as the window before its start shows it. */
@Immutable
@Serializable
data class Offer(
    val sizes: List<Terms>,
    /** The size to begin with. */
    val size: ResearchSize,
    @SerialName("model_id") val modelId: Long,
    /** The models that can search. */
    val models: List<Searcher> = emptyList(),
    /** Why nothing can start now. */
    val busy: String? = null,
) {
    @Immutable
    @Serializable
    data class Terms(
        val size: ResearchSize,
        /** The ceilings in thousandths of the plan, from less to more. */
        val shares: List<Long>,
        val minutes: List<Long>,
        val parts: Int,
        /** Why there is not enough for this size. */
        val refusal: String? = null,
    )

    @Immutable
    @Serializable
    data class Searcher(val id: Long, val name: String)
}

/** What the person chose in the window. The server never takes more than the `share` they saw. */
@Immutable
@Serializable
data class Wish(
    val size: ResearchSize,
    val money: Level,
    val time: Level,
    @SerialName("model_id") val modelId: Long,
    val share: Long,
    val plan: Outline?,
)

/** Little money left makes the upper steps the same, and one of them is enough. */
fun levelsOf(steps: List<Long>) = Level.entries.filter { it == Level.LESS || steps[it.ordinal] > steps[it.ordinal - 1] }

/** The step that stands for the wanted one among those that are left. */
fun closestLevel(levels: List<Level>, wanted: Level) = levels.lastOrNull { it <= wanted }

/** Thousandths as a percent, rounded up, so nobody pays more than they saw. */
fun percentOf(share: Long, locale: Locale): String =
    NumberFormat.getInstance(locale).run { if (share < 30) format(share / 10.0) else format((share + 9) / 10) }

/** The plan as it goes to the server: without empty lines and with no more parts than the size has. */
fun Outline.ready(most: Int): Outline? {
    val (parts, assumptions) = listOf(parts, assumptions).map { lines -> lines.map { it.trim() }.filter { it.isNotEmpty() } }

    return Outline(parts.take(most), assumptions).takeIf { it != Outline() }
}
