package me.aresa.chat

import me.aresa.chat.data.Asking
import me.aresa.chat.data.ChatEvent
import me.aresa.chat.data.ChatState
import me.aresa.chat.data.Depth
import me.aresa.chat.data.Message
import me.aresa.chat.data.MessagePage
import me.aresa.chat.data.Step
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ChatStateTest {
    private val question = Message(id = 1, role = "user", content = "Hi", status = "done", clientId = "a", versions = listOf(1))
    private val answer = Message(id = 2, parentId = 1, role = "assistant", content = "", status = "streaming", versions = listOf(2))
    private val open = ChatState.open(MessagePage(messages = listOf(question), cursor = 5))

    @Test
    fun `an answer grows with its events`() {
        val state =
            open.after(
                listOf(
                    ChatEvent("message", seq = 6, message = answer),
                    ChatEvent("head", id = 2, seq = 7),
                    ChatEvent("delta", id = 2, text = "Hel", seq = 8),
                    ChatEvent("delta", id = 2, text = "lo", seq = 9),
                ),
            )

        assertEquals(listOf("Hi", "Hello"), state.path.map { it.content })
        assertTrue(state.isAnswering)
        assertFalse(state.lost)
    }

    @Test
    fun `an event heard twice counts once`() {
        val events = listOf(ChatEvent("message", seq = 6, message = answer), ChatEvent("delta", id = 2, text = "Hello", seq = 7))
        val state = open.after(events).after(events)

        assertEquals("Hello", state.known.getValue(2).content)
    }

    @Test
    fun `a chat that points to an unknown message is read again`() {
        assertTrue(open.after(listOf(ChatEvent("head", id = 9, seq = 6))).lost)
    }

    @Test
    fun `a question waits until the server has it`() {
        val asking = Asking("b", "And now?", emptyList(), parentId = 1, depth = Depth.USUAL)
        val asked = open.asked(asking)
        assertTrue(asked.isAnswering)
        assertNull(asked.refused().asking)

        val arrived = Message(id = 3, parentId = 1, role = "user", content = "And now?", status = "done", clientId = "b", versions = listOf(3))
        val after = asked.after(listOf(ChatEvent("message", seq = 6, message = arrived), ChatEvent("head", id = 3, seq = 7)))
        assertNull(after.asking)
        assertNull("the reply was lost, the question was not", after.asked(asking).asking)
    }

    @Test
    fun `the name of a thing is known before the thing is ready`() {
        val step = Step(callId = "call", tool = "create_artifact")
        val state =
            open.after(
                listOf(
                    ChatEvent("message", seq = 6, message = answer),
                    ChatEvent("step", id = 2, step = step, seq = 7),
                    ChatEvent("draft", id = 2, callId = "call", text = """{"title": "A \"g""", seq = 8),
                    ChatEvent("draft", id = 2, callId = "call", text = """ood\" page", "text": """, seq = 9),
                ),
            )

        assertEquals("A \"good\" page", state.known.getValue(2).steps.single().title)
    }
}
