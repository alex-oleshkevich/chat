package me.aresa.chat.data

/** How fast voices usually read. It is needed only until the first part is heard. */
private const val LETTERS_A_SECOND = 15.0

data class Place(val part: Int, val share: Double)

/** An answer read aloud comes in parts, and the length of a part is known only after it has come. */
data class Track(
    /** Letters in every part. */
    val letters: List<Int> = emptyList(),
    /** Seconds in the parts that have come. */
    val seconds: Map<Int, Double> = emptyMap(),
) {
    val whole get() = before(letters.size)

    fun secondsOf(part: Int): Double {
        val read = seconds.keys.sumOf { letters.getOrElse(it) { 0 } }
        val pace = if (read > 0) seconds.values.sum() / read else 1 / LETTERS_A_SECOND

        return seconds[part] ?: (letters.getOrElse(part) { 0 } * pace)
    }

    fun before(part: Int) = (0 until part).sumOf(::secondsOf)

    /** The part a moment falls into, and the share of the part that is over by then. */
    fun placeOf(at: Double): Place {
        var part = 0
        var left = at.coerceAtLeast(0.0)
        while (part + 1 < letters.size && left >= secondsOf(part)) {
            left -= secondsOf(part)
            part += 1
        }
        val length = secondsOf(part).takeIf { it > 0 } ?: 1.0

        return Place(part, (left / length).coerceAtMost(0.99))
    }
}
