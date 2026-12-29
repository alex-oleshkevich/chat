package me.aresa.chat

import me.aresa.chat.data.Level
import me.aresa.chat.data.Outline
import me.aresa.chat.data.ResearchSize
import me.aresa.chat.data.Wish
import me.aresa.chat.data.closestLevel
import me.aresa.chat.data.levelsOf
import me.aresa.chat.data.percentOf
import me.aresa.chat.data.ready
import me.aresa.chat.data.toJson
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.util.Locale

class ResearchTest {
    @Test
    fun `the percent is never less than the price`() {
        assertEquals("0.4", percentOf(4, Locale.ENGLISH))
        assertEquals("2,9", percentOf(29, Locale.forLanguageTag("ru")))
        assertEquals("28", percentOf(277, Locale.ENGLISH))
        assertEquals("100", percentOf(1_000, Locale.ENGLISH))
    }

    @Test
    fun `steps that little money has made the same are shown once`() {
        assertEquals(Level.entries, levelsOf(listOf(277, 415, 829)))
        assertEquals(listOf(Level.LESS, Level.USUAL), levelsOf(listOf(978, 997, 997)))
        assertEquals(Level.USUAL, closestLevel(levelsOf(listOf(978, 997, 997)), Level.MORE))
        assertEquals(Level.LESS, closestLevel(levelsOf(listOf(997, 997, 997)), Level.USUAL))
    }

    @Test
    fun `a plan goes out without empty lines and extra parts`() {
        val plan = Outline(listOf(" Price? ", "", "Power?", "Repairs?"), listOf(" "))

        assertEquals(Outline(listOf("Price?", "Power?")), plan.ready(2))
        assertNull(Outline(listOf(""), emptyList()).ready(3))
    }

    @Test
    fun `the choice is told in the words of the server`() {
        val wish = Wish(ResearchSize.SHORT, Level.LESS, Level.MORE, modelId = 2, share = 277, plan = null)

        assertEquals("""{"size":"short","money":"less","time":"more","model_id":2,"share":277}""", wish.toJson().toString())
    }
}
