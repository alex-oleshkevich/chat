package me.aresa.chat.data

import androidx.compose.runtime.Immutable
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/** A question on its way to the server. */
@Immutable
data class Asking(
    val clientId: String,
    val content: String,
    val files: List<FileCard>,
    val parentId: Long?,
    val depth: Depth,
)

/** One change of a chat. Which fields are there depends on the type. */
@Serializable
data class ChatEvent(
    val type: String,
    val id: Long = 0,
    val text: String = "",
    val message: Message? = null,
    val step: Step? = null,
    @SerialName("call_id") val callId: String = "",
    val seq: Long = 0,
)

/** The arguments of a call that makes an artifact, as far as the model has written them. */
data class Draft(val id: Long, val callId: String, val text: String)

@Immutable
data class ChatState(
    val known: Map<Long, Message> = emptyMap(),
    val head: Long? = null,
    val asking: Asking? = null,
    /** The answers whose models are thinking now. */
    val thinking: Set<Long> = emptySet(),
    val draft: Draft? = null,
    /** The number of the last event already applied. */
    val cursor: Long = 0,
    /** The events no longer add up to the chat, so the page must be read again. */
    val lost: Boolean = false,
) {
    /** The visible branch: from the newest message up through its parents. */
    val path: List<Message> by lazy(LazyThreadSafetyMode.PUBLICATION) {
        val tip = if (asking != null) asking.parentId else head
        generateSequence(tip?.let(known::get)) { message -> message.parentId?.let(known::get) }.toList().asReversed()
    }

    /** The answers given together with those of the branch, by the id of the one that stands in it. */
    val together: Map<Long, List<Message>> by lazy(LazyThreadSafetyMode.PUBLICATION) {
        val compared = path.filter { it.comparison != null }
        if (compared.isEmpty()) {
            emptyMap()
        } else {
            val groups = known.values.filter { it.comparison != null }.groupBy { it.comparison?.id }
            compared.associate { message ->
                // An answer asked for again stands in the place of the old one.
                val places = groups[message.comparison?.id].orEmpty().groupBy { it.comparison?.place ?: 0 }
                message.id to places.toSortedMap().values.map { same -> same.maxBy { it.id } }
            }
        }
    }

    val isAnswering get() = asking != null || path.any { it.isGrowing } || together.values.any { all -> all.any { it.isGrowing } }

    /** The message of the branch that shows this one: an answer nobody chose is seen beside the chosen one. */
    fun seenAt(id: Long) = path.find { it.id == id || together[it.id].orEmpty().any { answer -> answer.id == id } }?.id

    fun asked(question: Asking) =
        // The reply to the first try can be lost after the answer has come.
        if (known.values.any { it.clientId == question.clientId }) this else copy(asking = question)

    fun refused() = copy(asking = null)

    fun older(page: MessagePage) = copy(known = known + page.all)

    fun reopened(page: MessagePage): ChatState {
        val all = known + page.all
        val newest = page.messages.lastOrNull()?.id

        return copy(
            known = all,
            head = newest,
            asking = asking.takeUnless { isAnswered(all, newest) },
            cursor = page.cursor,
            lost = false,
        )
    }

    fun after(events: List<ChatEvent>) = events.fold(this) { state, event -> state.after(event) }.titled()

    private fun after(event: ChatEvent): ChatState {
        if (event.seq <= cursor) {
            return this
        }
        val next = copy(cursor = event.seq)

        return when (event.type) {
            "message" -> event.message?.let(next::with) ?: next
            "delta" -> next.change(event.id) { it.copy(content = it.content + event.text) }.copy(thinking = thinking - event.id)
            "step" -> {
                val step = event.step ?: return next
                next
                    .change(event.id) { message ->
                        val rest = message.steps.filter { it.callId != step.callId }
                        message.copy(steps = (rest + step).sortedBy { it.seq })
                    }.copy(thinking = thinking - event.id)
            }

            "thinking" -> next.copy(thinking = thinking + event.id)
            "draft" -> {
                val before = draft?.takeIf { it.callId == event.callId }?.text.orEmpty()
                next.copy(draft = Draft(event.id, event.callId, before + event.text))
            }

            "head" ->
                next.copy(
                    head = event.id,
                    lost = lost || event.id !in known,
                    asking = asking.takeUnless { isAnswered(known, event.id) },
                )

            else -> next
        }
    }

    private fun with(message: Message): ChatState {
        val all = known.toMutableMap()
        all[message.id] = message
        // A compared answer that nobody chose knows only of itself.
        val isHidden = message.comparison != null && message.comparison.pickedId != message.id
        for (id in if (isHidden) emptyList() else message.versions) {
            val version = all[id]
            if (version != null && version.versions.size != message.versions.size) {
                all[id] = version.copy(versions = message.versions)
            }
        }
        val isMaking = message.steps.any { it.callId == draft?.callId && it.isRunning }

        return copy(
            known = all,
            thinking = thinking - message.id,
            draft = draft.takeUnless { it?.id == message.id && !isMaking },
        )
    }

    private fun change(id: Long, how: (Message) -> Message): ChatState {
        val message = known[id] ?: return this

        return copy(known = known + (id to how(message)))
    }

    /** The name of a thing is known before the thing is ready. */
    private fun titled(): ChatState {
        val draft = draft ?: return this
        val title = titleOf(draft.text).ifEmpty { return this }

        return change(draft.id) { message ->
            message.copy(steps = message.steps.map { if (it.callId == draft.callId && it.title.isEmpty()) it.copy(title = title) else it })
        }
    }

    private fun isAnswered(messages: Map<Long, Message>, head: Long?): Boolean {
        val newest = head?.let(messages::get) ?: return false
        val question = if (newest.isQuestion) newest else newest.parentId?.let(messages::get)

        return asking != null && question?.clientId == asking.clientId
    }

    companion object {
        fun open(page: MessagePage) =
            ChatState(
                known = page.all,
                head = page.messages.lastOrNull()?.id,
                cursor = page.cursor,
            )
    }
}

private val MessagePage.all get() = (beside + messages).associateBy { it.id }

// A quote inside a string is always escaped, so this name is found only outside of the strings.
private val TITLE = Regex(""""title"\s*:\s*("(?:[^"\\]|\\.)*")""")

fun titleOf(arguments: String) =
    TITLE.find(arguments)?.let { runCatching { Api.json.decodeFromString<String>(it.groupValues[1]) }.getOrNull() }.orEmpty()
