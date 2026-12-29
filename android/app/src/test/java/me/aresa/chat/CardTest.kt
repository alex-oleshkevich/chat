package me.aresa.chat

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import me.aresa.chat.cards.cardOf
import me.aresa.chat.data.Api
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class CardTest {
    /** The samples of the website: resources/js/components/cards/samples. */
    private val samples =
        Api.json.decodeFromString<JsonArray>(checkNotNull(javaClass.getResource("/cards.json")).readText()).map { it.jsonObject }

    @Test
    fun `every card of the website is understood`() {
        assertEquals(31, samples.map { it.getValue("card").jsonPrimitive.content }.toSet().size)
        for (sample in samples) assertNotNull("${sample["card"]}", cardOf(sample))
    }

    @Test
    fun `a card of a newer website is not drawn`() {
        assertNull(cardOf(Api.json.decodeFromString("""{"card": "hologram"}""")))
    }
}
