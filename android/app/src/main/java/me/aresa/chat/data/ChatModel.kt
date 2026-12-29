package me.aresa.chat.data

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.clerk.api.Clerk
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import me.aresa.chat.ui.Toaster
import okhttp3.Request
import java.io.IOException
import java.util.UUID

private const val RECONNECT_AFTER = 2_500L

/** Words are shown a few times a second, so a long answer does not keep the phone busy. */
private const val SHOW_EVERY = 70L

/** A new chat goes on being made when the person leaves the old one. */
private val making = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

/** The same question sent again after a lost connection keeps its number, and the server does not ask twice. */
object QuestionId {
    private var unsure: Pair<String, String>? = null

    fun of(question: Outgoing): String {
        val content = (listOf(question.text) + question.files.map { it.uid }).joinToString()

        return unsure?.takeIf { it.first == content }?.second
            ?: UUID.randomUUID().toString().also { unsure = content to it }
    }

    fun arrived() {
        unsure = null
    }
}

class ChatModel(val uid: String) : ViewModel() {
    var card by mutableStateOf<ChatCard?>(null)
        private set
    var state by mutableStateOf(ChatState())
        private set
    var line by mutableStateOf(Line())
        private set
    var problem by mutableStateOf<Throwable?>(null)
        private set

    /** The plan is used up, in the words of the server. */
    var over by mutableStateOf<String?>(null)
        private set
    var isGone by mutableStateOf(false)
        private set

    /** The answer a new chat is being made from. */
    var forking by mutableStateOf<Long?>(null)
        private set

    /** What goes on while the plan is used up. */
    val free get() = Store.me.data?.free(over != null, card?.room == true)
    private val isFree get() = free?.isReady == true
    var modelId by mutableStateOf<Long?>(null)
    var web by mutableStateOf(true)
    private var compared by mutableStateOf<List<Long>>(emptyList())

    /** The models that answer together. A model may have gone since they were chosen. */
    val compare: List<Long>
        get() {
            val left = compared.filter { id -> Store.me.data?.models.orEmpty().any { it.id == id } }

            return if (left.size > 1) left else emptyList()
        }

    private val base = "/chats/$uid"
    private var watching: Job? = null
    private var showing: Job? = null
    private var isLoadingOlder = false
    private val waiting = mutableListOf<ChatEvent>()
    private var starting = CompletableDeferred(Unit)
    private var linesHeard = 0

    fun load() {
        if (card != null) {
            return
        }
        viewModelScope.launch {
            problem = null
            tried {
                coroutineScope {
                    val chat = async { Api.get<ChatCard>(base) }
                    val page = async { Api.get<MessagePage>("$base/messages") }
                    awaitAll(chat, page)
                    chat.await() to page.await()
                }
            }.onSuccess { (chat, page) ->
                modelId = chat.modelId
                web = chat.web
                compared = chat.compare
                state = ChatState.open(page)
                card = chat
            }.onFailure { problem = it }
        }
    }

    /** Follows the chat until the screen goes away. An open stream tells the server that somebody is looking. */
    fun watch() {
        if (watching?.isActive == true) {
            return
        }
        watching =
            viewModelScope.launch {
                while (isActive && !isGone) {
                    if (state.lost) {
                        readAgain()
                    }
                    follow()
                }
            }
    }

    fun rest() {
        watching?.cancel()
        show()
    }

    private suspend fun readAgain() {
        while (state.lost && !isGone) {
            tried { Api.get<MessagePage>("$base/messages") }
                .onSuccess {
                    waiting.clear()
                    state = state.reopened(it)
                }.onFailure {
                    if (it is GoneProblem) isGone = true else delay(RECONNECT_AFTER)
                }
        }
    }

    private suspend fun follow() {
        val since = System.currentTimeMillis()
        try {
            events(waiting.lastOrNull()?.seq ?: state.cursor).collect { (event, data, id) ->
                when (event) {
                    "chat" -> {
                        waiting += Api.json.decodeFromString<ChatEvent>(data).copy(seq = id?.toLongOrNull() ?: 0)
                        showSoon()
                    }

                    "queue" -> {
                        linesHeard++
                        take(Api.json.decodeFromString(data))
                    }

                    "reset" -> {
                        state = state.copy(lost = true)
                        throw IOException("reset")
                    }

                    "gone" -> {
                        isGone = true
                        throw IOException("gone")
                    }
                }
            }
        } catch (_: IOException) {
            // The network is away.
        } catch (_: Problem) {
            // The token did not come.
        }
        // The server closes every stream after five minutes, and the next one begins at once.
        if (!state.lost && !isGone && System.currentTimeMillis() - since < RECONNECT_AFTER) {
            delay(RECONNECT_AFTER)
        }
    }

    private fun events(after: Long): Flow<ServerSentEvent> =
        callbackFlow {
            val request = Request.Builder().url("${Api.ROOT}$base/events?after=$after").header("Accept", "text/event-stream")
            Api.token()?.let(request::bearer)
            val call = Api.listening.newCall(request.build())
            launch(Dispatchers.IO) {
                try {
                    call.execute().use { response ->
                        when (response.code) {
                            401 -> Clerk.auth.signOut()
                            403, 404 -> send(ServerSentEvent("gone", ""))
                        }
                        if (response.isSuccessful) {
                            val (reader, source) = EventReader() to response.body.source()
                            while (true) {
                                reader.read(source.readUtf8Line() ?: break)?.let { send(it) }
                            }
                        }
                    }
                    close()
                } catch (problem: IOException) {
                    close(problem)
                }
            }
            awaitClose { call.cancel() }
        }

    /** The answer to a request may come after a fresher event of the stream, and then the event is right. */
    private suspend fun changeLine(request: suspend () -> Line) {
        val before = linesHeard
        val next = request()
        if (linesHeard == before) take(next)
    }

    private fun take(next: Line) {
        if (next.isUsedUp) {
            refuse(next.reason)
        } else if (line.isUsedUp && !isFree) {
            over = null
        }
        line = next
    }

    private fun refuse(words: String?) {
        over = words
        Store.me.refresh()
    }

    private fun showSoon() {
        if (showing?.isActive != true) {
            showing =
                viewModelScope.launch {
                    delay(SHOW_EVERY)
                    show()
                }
        }
    }

    private fun show() {
        val events = waiting.toList()
        waiting.clear()
        if (events.isEmpty()) {
            return
        }
        state = state.after(events)
        if (state.lost) {
            watching?.cancel()
            watch()
        }
        if (events.any { it.type == "title" || it.type == "message" }) {
            Store.side.refresh()
        }
        if (events.any { it.message?.isQuestion == false }) {
            Store.me.refresh()
        }
    }

    /** Sends the question at once, or puts it in line while another one is being answered. */
    suspend fun submit(question: Outgoing, replaces: Long? = null): Boolean {
        // A research is agreed for the chat as it is now, so it never waits in line.
        val mayWait = replaces == null && question.depth != Depth.RESEARCH
        val waits = state.isAnswering || (line.questions.isNotEmpty() && !line.paused)

        return if (waits && mayWait) wait(question) else ask(question, replaces)
    }

    suspend fun ask(question: Outgoing, replaces: Long? = null): Boolean {
        val asking =
            Asking(
                clientId = QuestionId.of(question),
                content = question.text,
                files = question.files,
                parentId = if (replaces == null) state.head else state.known[replaces]?.parentId,
                depth = question.depth,
            )
        state = state.asked(asking)
        val accepted =
            begin {
                Api.send(
                    "POST",
                    "$base/messages",
                    *fieldsOf(question, asking.clientId),
                    "replaces" to replaces,
                    "aloud" to question.aloud,
                )
            }
        if (accepted) QuestionId.arrived() else state = state.refused()

        return accepted
    }

    private suspend fun wait(question: Outgoing): Boolean =
        attempt {
            changeLine { Api.ask("POST", "$base/queue", *fieldsOf(question, QuestionId.of(question)), "calls_ai" to true) }
            QuestionId.arrived()
        }

    private fun fieldsOf(question: Outgoing, clientId: String): Array<Pair<String, Any?>> =
        arrayOf(
            "client_id" to clientId,
            "content" to question.text,
            "files" to question.files.map { it.uid },
            "web" to web,
            "model_id" to modelId,
            "depth" to question.depth,
            "research" to question.research,
            "compare" to question.compare,
            "free" to isFree,
        )

    /** False when the question has just gone to the chat, so there is nothing to take out. */
    suspend fun takeOut(id: String): Boolean {
        var isThere = true
        val done =
            attempt {
                try {
                    Api.send("DELETE", "$base/queue/$id")
                } catch (_: GoneProblem) {
                    isThere = false
                }
            }
        if (done && isThere) {
            line = line.copy(questions = line.questions.filter { it.clientId != id })
        }

        return done && isThere
    }

    fun goOn(forFree: Boolean = isFree) {
        viewModelScope.launch {
            attempt { changeLine { Api.ask("PUT", "$base/queue", "web" to web, "model_id" to modelId, "free" to forFree) } }
        }
    }

    /** What waits does not have to be sent again. */
    fun agreed() {
        if (line.paused) {
            goOn(forFree = true)
        }
    }

    /** Without a model a compared answer is written again in its place. */
    fun retry(answer: Message, model: Long? = modelId) {
        viewModelScope.launch {
            begin { Api.send("POST", "$base/messages/${answer.id}/answers", "model_id" to model, "free" to isFree) }
        }
    }

    /** Another research on the same question. It may begin with what an earlier report has found. */
    fun researchAgain(answer: Message, model: Long?, research: Wish, clientId: String, continues: Long?) {
        viewModelScope.launch {
            begin {
                Api.send(
                    "POST",
                    "$base/messages/${answer.id}/answers",
                    "model_id" to model,
                    "client_id" to clientId,
                    "research" to research,
                    "continues" to continues,
                    "free" to isFree,
                )
            }
        }
    }

    /** Ends the search and asks for the report now. */
    suspend fun writeUp(answer: Message) = attempt { Api.send("POST", "$base/messages/${answer.id}/report") }

    /** An empty list goes back to one model. */
    fun compareWith(ids: List<Long>) {
        compared = ids
        if (card?.role == "owner") {
            viewModelScope.launch { attempt { Api.send("PATCH", base, "compare" to ids) } }
        }
    }

    /** The chat goes on with this answer and its model. */
    fun pick(answer: Message) {
        val comparison = answer.comparison ?: return
        viewModelScope.launch {
            val isPicked = attempt { Api.send("PUT", "$base/comparisons/${comparison.id}", "answer_id" to answer.id) }
            if (isPicked) modelId = answer.modelId ?: modelId
        }
    }

    suspend fun differences(comparison: Long): Differences? {
        var found: Differences? = null
        attempt { found = Api.ask("POST", "$base/comparisons/$comparison/differences") }

        return found
    }

    /** Gives the new chat. The one who asked may be gone when it is ready, and then it is only in the lists. */
    suspend fun fork(answer: Message, kind: ForkKind): String? {
        if (forking != null) {
            return null
        }
        forking = answer.id

        return making.async { make(answer, kind).also { forking = null } }.await()
    }

    private suspend fun make(answer: Message, kind: ForkKind): String? {
        // The same number goes again after a lost connection, so nothing is made or paid for twice.
        val key = "${kind.path}:${answer.id}"
        val clientId = Kept.read(key) ?: UUID.randomUUID().toString().also { Kept.keep(key, it) }
        var made: Begun? = null
        attempt { made = Api.ask("POST", "$base/messages/${answer.id}/${kind.path}", "client_id" to clientId) }
        val uid = made?.uid ?: return null
        Kept.forget(key)
        card = card?.let { it.copy(forks = it.forks + Fork(answer.id, uid, it.title)) }
        Store.side.refresh()

        return uid
    }

    fun openVersion(id: Long) {
        viewModelScope.launch { attempt { Api.send("PUT", "$base/messages/$id/open") } }
    }

    /** Stops one of several answers, or all of them. */
    fun stop(answer: Message? = null) {
        viewModelScope.launch {
            // The server has nothing to stop until the question reaches it.
            starting.await()
            attempt { Api.send("DELETE", if (answer == null) "$base/answer" else "$base/answer?id=${answer.id}") }
        }
    }

    fun loadOlder() {
        val oldest = state.path.firstOrNull()
        if (oldest?.parentId == null || isLoadingOlder) {
            return
        }
        isLoadingOlder = true
        viewModelScope.launch {
            attempt { state = state.older(Api.get("$base/messages?before=${oldest.id}")) }
            isLoadingOlder = false
        }
    }

    /** Loads everything back to this message, so that the list can go to it. Gives the message that shows it. */
    suspend fun loadUntil(id: Long): Long? {
        val oldest = state.path.firstOrNull() ?: return null
        if (state.seenAt(id) == null) {
            val isLoaded = attempt { state = state.older(Api.get("$base/messages?before=${oldest.id}&until=$id")) }
            if (!isLoaded) return null
        }
        // It stands in a version that is closed now.
        if (state.seenAt(id) == null && card?.role != "reader" && !state.isAnswering) {
            tried {
                Api.send("PUT", "$base/messages/$id/open")
                state = state.reopened(Api.get("$base/messages?until=$id"))
            }
        }

        return state.seenAt(id)
    }

    /** The chat is kept, moved or renamed. */
    fun reload() {
        viewModelScope.launch { tried { Api.get<ChatCard>(base) }.onSuccess { card = it } }
    }

    private suspend fun begin(work: suspend () -> Unit): Boolean {
        val mine = CompletableDeferred<Unit>()
        starting = mine
        try {
            return attempt(work)
        } finally {
            mine.complete(Unit)
        }
    }

    private suspend fun attempt(work: suspend () -> Unit): Boolean =
        tried { work() }
            .onSuccess { if (!isFree && !line.isUsedUp) over = null }
            .onFailure { if (it is OverProblem) refuse(it.message) else Toaster.show(reason(it)) }
            .isSuccess
}
