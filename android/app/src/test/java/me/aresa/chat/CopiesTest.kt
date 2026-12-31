package me.aresa.chat

import me.aresa.chat.data.isReadable
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class CopiesTest {
    @Test
    fun `only documents open in another app`() {
        listOf(
            "text/plain",
            "application/pdf",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        ).forEach { assertTrue(it, isReadable(it)) }
        listOf(
            "application/vnd.android.package-archive",
            "text/html",
            "image/svg+xml",
            "application/xhtml+xml",
            "text/xml",
            "application/octet-stream",
        ).forEach { assertFalse(it, isReadable(it)) }
    }
}
