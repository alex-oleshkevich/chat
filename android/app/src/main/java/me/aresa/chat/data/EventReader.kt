package me.aresa.chat.data

data class ServerSentEvent(val event: String, val data: String, val id: String? = null)

/** Cuts a stream of server-sent events into events, one line after another. */
class EventReader {
    private var event = ""
    private var id: String? = null
    private val data = mutableListOf<String>()

    /** Gives an event when this line, an empty one, ends it. */
    fun read(line: String): ServerSentEvent? {
        if (line.isEmpty()) {
            return finish()
        }
        val name = line.substringBefore(':')
        val value = line.substringAfter(':', "").removePrefix(" ")
        when (name) {
            "data" -> data += value
            "event" -> event = value
            "id" -> id = value
        }

        return null
    }

    private fun finish(): ServerSentEvent? {
        val found =
            if (data.isEmpty() && event.isEmpty()) null
            else ServerSentEvent(event.ifEmpty { "message" }, data.joinToString("\n"), id)
        event = ""
        id = null
        data.clear()

        return found
    }
}
