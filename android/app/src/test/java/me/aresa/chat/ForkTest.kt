package me.aresa.chat

import me.aresa.chat.data.Api
import me.aresa.chat.data.ChatCard
import me.aresa.chat.data.ChatItem
import me.aresa.chat.data.Model
import me.aresa.chat.data.groupsOf
import me.aresa.chat.data.percentTogether
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ForkTest {
    @Test
    fun `a chat knows where it came from even when the old one is gone`() {
        val card =
            Api.json.decodeFromString<ChatCard>(
                """{"uid":"b","origin":{"uid":null,"title":null,"message_id":null,"copied_until":null},"forks":[{"message_id":4,"uid":"c","title":"Mugs"}]}""",
            )

        assertNull(card.origin?.uid)
        assertEquals(4L, card.forks.single().messageId)
        assertNull(Api.json.decodeFromString<ChatCard>("""{"uid":"a","origin":null,"forks":[]}""").origin)
    }

    @Test
    fun `only the owner starts a new chat and never from a temporary one`() {
        assertTrue(ChatCard("a").mayFork)
        assertFalse(ChatCard("a", role = "reader").mayFork)
        assertFalse(ChatCard("a", temporary = true).mayFork)
    }

    @Test
    fun `forks stand under their chat and alone when it is not in the list`() {
        val groups =
            groupsOf(
                listOf(
                    ChatItem("main", updatedAt = 1),
                    ChatItem("new", updatedAt = 9, under = "main"),
                    ChatItem("old", updatedAt = 4, under = "main"),
                    ChatItem("lost", updatedAt = 3, under = "elsewhere"),
                ),
            )

        assertEquals(listOf("main", "lost"), groups.map { it.main.uid })
        assertEquals(listOf("new", "old"), groups.first().forks.map { it.uid })
        assertEquals(9L, groups.first().updatedAt)
    }

    @Test
    fun `a fork read before its chat went under another one stands there too`() {
        val chats = listOf(ChatItem("first"), ChatItem("second", under = "first"), ChatItem("third", under = "second"))

        assertEquals(listOf("second", "third"), groupsOf(chats).single().forks.map { it.uid })
    }

    @Test
    fun `the parts of the plan are added up`() {
        fun models(vararg percents: Double?) = percents.map { Model(1, "", answerPercent = it) }

        assertEquals("12", percentTogether(models(3.2, 8.4)))
        assertEquals("2", percentTogether(models(0.15, 0.15 * 9)))
        assertEquals("1", percentTogether(models(0.08 * 1.3, 0.08 * 11.2)))
        assertEquals("< 1", percentTogether(models(0.2, 0.3)))
        assertNull(percentTogether(models(null, null)))
        assertNull(percentTogether(models(0.0, 0.0)))
    }
}
