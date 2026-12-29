package me.aresa.chat

import me.aresa.chat.data.ChatLink
import me.aresa.chat.data.EventReader
import me.aresa.chat.data.Message
import me.aresa.chat.data.ServerSentEvent
import me.aresa.chat.data.StepLink
import me.aresa.chat.data.blocksOf
import me.aresa.chat.data.chatOf
import me.aresa.chat.data.closest
import me.aresa.chat.data.form
import me.aresa.chat.data.merge
import me.aresa.chat.data.placeOf
import me.aresa.chat.data.stepOf
import me.aresa.chat.data.wordsOf
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class TextTest {
    @Test
    fun `lines of a stream make events`() {
        val stream = "event: chat\nid: 7\ndata: {\"type\":\"delta\"}\n\n: still here\n\nevent: gone\ndata: \n\n"
        val reader = EventReader()

        assertEquals(
            listOf(ServerSentEvent("chat", "{\"type\":\"delta\"}", "7"), ServerSentEvent("gone", "")),
            stream.lines().dropLast(1).mapNotNull(reader::read),
        )
    }

    @Test
    fun `finished blocks of a growing answer stay the same`() {
        val (before, after) = listOf("# One\n\nTwo **thr", "# One\n\nTwo **three** four").map { blocksOf(it, isGrowing = true) }

        assertEquals(before[0], after[0])
        assertEquals("Two thr", wordsOf(before[1].node))
        assertEquals(1, blocksOf("Text\n\n| Item | Pri", isGrowing = true).size)
    }

    @Test
    fun `a notice points to its chat and to the step that waits`() {
        assertEquals(ChatLink("abc", 12), chatOf("/c/abc?at=12"))
        assertEquals(ChatLink("abc"), chatOf("/c/abc"))
        assertNull(chatOf("/loops/abc"))
        assertEquals(StepLink(12, "call:1"), stepOf("step:12:call:1"))
        assertNull(stepOf("login:3"))
    }

    @Test
    fun `a report links only to its sources`() {
        val answer = Message(1, role = "assistant", sources = listOf(Message.Source(1, "https://example.com/a")))

        assertNull(answer.links)
        assertEquals(setOf("https://example.com/a"), answer.copy(research = Message.Research("done")).links)
        assertEquals(emptySet<String>(), Message(1, role = "assistant", research = Message.Research("writing")).links)
    }

    @Test
    fun `words typed on two devices are both kept`() {
        assertEquals("mine", merge("", "mine", ""))
        assertEquals("theirs", merge("old", "old", "theirs"))
        assertEquals("old and new", merge("old", "old and new", "old"))
        assertEquals("buy milk, bread", merge("milk", "milk, bread", "buy milk"))
        assertEquals("theirs\n\nmine", merge("", "mine", "theirs"))
        assertEquals("so $& more", merge("$&", "$& more", "so $&"))
    }

    @Test
    fun `the place of a source is the paragraph with the same words`() {
        val paragraphs = listOf("Tea is grown in China.", "The museum opens at ten every morning.", "Tickets cost five euro.")

        assertEquals(1, closest(paragraphs, "It opens every morning at ten [1]."))
        assertEquals(-1, closest(paragraphs, "Nothing alike"))
    }

    @Test
    fun `words follow the count`() {
        assertEquals(listOf("one", "few", "many", "many", "one"), listOf(1, 3, 5, 12, 21).map { form("ru", it) })
        assertEquals(listOf("one", "few", "many", "many"), listOf(1, 22, 5, 21).map { form("pl", it) })
    }

    @Test
    fun `a quote is found behind the marks of its source`() {
        val shown = "It costs 900 euro\u20092\u2009 and lasts long."

        assertEquals("900 euro\u20092\u2009 and lasts", shown.substring(placeOf(shown, "**900 euro** [2] and\nlasts")!!))
        assertNull(placeOf(shown, "1000 euro"))
        assertNull(placeOf(shown, "** "))
    }
}
