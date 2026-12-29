package me.aresa.chat.data

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancelChildren
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.joinAll
import kotlinx.coroutines.launch
import java.time.ZoneId

private const val REFRESH_EVERY = 60_000L

/** Something read from the server that several screens show. */
class Query<T : Any>(private val scope: CoroutineScope, private val read: suspend () -> T) {
    var data by mutableStateOf<T?>(null)
        private set
    var problem by mutableStateOf<Throwable?>(null)
        private set
    private var reading: Job? = null

    /** What was asked before the change does not know of it, so it is asked again. */
    fun refresh(): Job {
        reading?.cancel()

        return scope
            .launch {
                tried { read() }.onSuccess {
                    data = it
                    problem = null
                }.onFailure { problem = it }
            }.also { reading = it }
    }

    fun change(how: (T) -> T) {
        data = data?.let(how)
    }

    fun forget() {
        data = null
        problem = null
    }
}

/** Everything the app knows of the person who is signed in. */
object Store {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var rounds: Job? = null

    val me =
        Query(scope) {
            Api.get<Me>("/me").also {
                Words.speak(it.user.locale)
                tellClock(it)
            }
        }
    val side = Query(scope) { Api.get<Side>("/chats") }
    val inbox = Query(scope) { Api.get<Items<Notice>>("/inbox").items }
    val tasks = Query(scope) { Api.get<Items<Task>>("/loops").items }

    /** The pages somebody has not seen since they changed. */
    val news get() = side.data?.news.orEmpty().map(::pageOf)

    fun isNews(page: String) = news.any { it.startsWith(page) }

    /** The app is on the screen: the lists are kept fresh. */
    fun wake() {
        rounds?.cancel()
        rounds =
            scope.launch {
                me.refresh()
                while (isActive) {
                    side.refresh()
                    delay(REFRESH_EVERY)
                }
            }
    }

    fun sleep() {
        rounds?.cancel()
    }

    /** What is new, and so are the chats and tasks it is about. */
    suspend fun refreshNews() = listOf(inbox.refresh(), side.refresh(), tasks.refresh()).joinAll()

    /** Marks as read what the person is looking at. */
    fun seen(link: String) {
        val page = pageOf(link)
        if (page !in news) {
            return
        }
        side.change { all -> all.copy(news = all.news.filter { pageOf(it) != page }) }
        scope.launch {
            tried { Api.send("PUT", "/inbox?about=${android.net.Uri.encode(page)}") }
            refreshNews()
        }
    }

    fun forget() {
        scope.coroutineContext.cancelChildren()
        listOf(me, side, inbox, tasks).forEach { it.forget() }
    }

    /** Puts a model into the short list of this person or takes it out. */
    suspend fun show(model: Model, isShown: Boolean) {
        me.change { all -> all.copy(models = all.models.map { if (it.id == model.id) it.copy(shown = isShown) else it }) }
        tried { Api.send("PUT", "/picker/${model.id}", "shown" to isShown) }
        me.refresh()
    }

    private fun tellClock(me: Me) {
        val here = ZoneId.systemDefault().id
        if (me.user.timezone != here) {
            scope.launch { tried { Api.send("PUT", "/timezone", "timezone" to here) } }
        }
    }
}
