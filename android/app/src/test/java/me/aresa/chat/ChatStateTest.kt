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

    private fun compared(id: Long, place: Int, picked: Long, content: String = "", status: String = "streaming") =
        Message(
            id,
            parentId = 1,
            role = "assistant",
            content = content,
            status = status,
            versions = listOf(id),
            comparison = Message.Comparison(7, place, picked),
        )

    @Test
    fun `answers given together stand beside the one the chat goes on with`() {
        val page = MessagePage(listOf(question, compared(2, 0, picked = 2)), listOf(compared(4, 2, picked = 2), compared(3, 1, picked = 2)), cursor = 5)
        val state = ChatState.open(page)

        assertEquals(listOf(1L, 2L), state.path.map { it.id })
        assertEquals(listOf(2L, 3L, 4L), state.together.getValue(2).map { it.id })
        assertEquals("a search leads to the chosen answer", 2L, state.seenAt(4))
        assertNull(state.seenAt(9))
    }

    @Test
    fun `the chat is busy until the last of the answers is ready`() {
        val state = ChatState.open(MessagePage(listOf(question, compared(2, 0, 2, "One", "done")), listOf(compared(3, 1, 2)), cursor = 5))
        assertTrue(state.isAnswering)

        val after = state.after(listOf(ChatEvent("message", seq = 6, message = compared(3, 1, 2, "Two", "done"))))
        assertFalse(after.isAnswering)
    }

    @Test
    fun `an answer asked for again takes the place of the old one`() {
        val page = MessagePage(listOf(question, compared(2, 0, 2, "One", "done")), listOf(compared(3, 1, 2, status = "failed")), cursor = 5)
        val state = ChatState.open(page).after(listOf(ChatEvent("message", seq = 6, message = compared(5, 1, 2))))

        assertEquals(listOf(2L, 5L), state.together.getValue(2).map { it.id })
    }

    @Test
    fun `several models think at the same time`() {
        val page = MessagePage(listOf(question, compared(2, 0, 2)), listOf(compared(3, 1, 2)), cursor = 5)
        val state =
            ChatState.open(page).after(
                listOf(ChatEvent("thinking", id = 2, seq = 6), ChatEvent("thinking", id = 3, seq = 7), ChatEvent("delta", id = 2, text = "So", seq = 8)),
            )

        assertEquals(setOf(3L), state.thinking)
    }
}
