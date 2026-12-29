package me.aresa.chat

import me.aresa.chat.data.Me
import me.aresa.chat.data.Message
import me.aresa.chat.data.problemWords
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class FreeTest {
    private val offer = Me.Free(Me.Free.Who("Gemma"), agreed = true, left = 3)

    private fun person(plan: Me.Plan) = Me(Me.User(1, "Ann"), Me.Workspace(1, "Home"), plan)

    @Test
    fun `a free model answers only when the plan is used up and nobody else writes here`() {
        assertNull(person(Me.Plan(free = offer)).free(isRefused = false))
        assertEquals(offer, person(Me.Plan(free = offer)).free(isRefused = true))
        assertEquals(offer, person(Me.Plan(over = true, free = offer)).free(isRefused = false))
        assertNull(person(Me.Plan(over = true, free = offer)).free(isRefused = true, isRoom = true))
        assertNull(person(Me.Plan(over = true, ownKeys = true, free = offer)).free(isRefused = true))
        assertNull(person(Me.Plan(over = true)).free(isRefused = true))
    }

    @Test
    fun `a yes and a free answer for today are both needed`() {
        assertEquals(listOf(true, false, false), listOf(offer, offer.copy(agreed = false), offer.copy(left = 0)).map { it.isReady })
    }

    @Test
    fun `nobody is sent to another model when there is none`() {
        val failed = Message(1, role = "assistant", status = "failed", errorCode = "provider_down")

        assertEquals("The model does not respond. Try again or choose another one.", problemWords(failed))
        assertEquals("Try again in a minute.", problemWords(failed, isAlone = true))
        assertEquals("The model returned nothing.", problemWords(failed.copy(errorCode = "empty"), isAlone = true))
    }
}
