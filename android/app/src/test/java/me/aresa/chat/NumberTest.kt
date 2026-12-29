package me.aresa.chat

import me.aresa.chat.cards.owed
import me.aresa.chat.cards.numberOf
import me.aresa.chat.cards.payment
import me.aresa.chat.cards.plain
import me.aresa.chat.cards.ticksOf
import me.aresa.chat.data.Place
import me.aresa.chat.data.Track
import me.aresa.chat.data.Words
import me.aresa.chat.data.clockText
import me.aresa.chat.data.convert
import org.junit.Assert.assertEquals
import org.junit.Test

class NumberTest {
    @Test
    fun `a moment of an answer read aloud falls into its part`() {
        val track = Track(listOf(150, 300, 150), mapOf(0 to 20.0))

        assertEquals(40.0, track.secondsOf(1), 0.001)
        assertEquals(80.0, track.whole, 0.001)
        assertEquals(Place(0, 0.0), track.placeOf(0.0))
        assertEquals(Place(1, 0.5), track.placeOf(40.0))
        assertEquals(Place(2, 0.99), track.placeOf(999.0))
        assertEquals(2.0, Track(listOf(30)).secondsOf(0), 0.001)
    }

    @Test
    fun `a loan is paid off by its last year`() {
        val monthly = payment(100_000.0, 0.06 / 12, 120)
        val left = owed(100_000.0, monthly, 0.06 / 12, 10.0)

        assertEquals(1110.21, monthly, 0.01)
        assertEquals(11, left.size)
        assertEquals(0.0, left.last(), 0.0)
        assertEquals(100.0, payment(1200.0, 0.0, 12), 0.0)
    }

    @Test
    fun `the scale of a chart covers its values with round steps`() {
        assertEquals(listOf(0.0, 50.0, 100.0, 150.0), ticksOf(0.0, 130.0))
        assertEquals(listOf(-10.0, 0.0, 10.0, 20.0), ticksOf(-4.0, 16.0))
        assertEquals(2, ticksOf(0.0, 0.0).size)
    }

    @Test
    fun `a number stands in a field as people of that language write it`() {
        val typed =
            listOf("en", "ru").map {
                Words.speak(it)
                plain(26.2)
            }
        Words.speak("en")

        assertEquals(listOf("26.2", "26,2"), typed)
        assertEquals(listOf(26.2, 26.2), typed.map(::numberOf))
        assertEquals("120", plain(120.0))
    }

    @Test
    fun `units turn into each other`() {
        assertEquals(1.609344, convert("length", 1.0, "mi", "km"), 1e-9)
        assertEquals(212.0, convert("temperature", 100.0, "c", "f"), 1e-9)
        assertEquals("1:01:05", clockText(3665.0))
        assertEquals("00:05", clockText(4.2))
    }
}
