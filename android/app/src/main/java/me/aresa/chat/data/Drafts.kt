package me.aresa.chat.data

import android.net.Uri
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancelChildren
import kotlinx.coroutines.delay
import kotlinx.coroutines.joinAll
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import me.aresa.chat.data.Words.t
import me.aresa.chat.ui.Toaster

private const val SEND_AFTER = 1_500L
private const val RETRY_AFTER = 30_000L

/** The words of a temporary chat never leave this device. */
const val TEMPORARY = "temporary:"

/**
 * Words that are typed and not sent, by place: the uid of a chat, or `new:` with the folder where a new chat begins.
 * The server gives them to the other devices of the person. Everything here runs on the main thread.
 */
object Drafts {
    private data class Words(
        val text: String = "",
        /** The version the server had last. */
        val version: Long = 0,
        /** The words the server has, while they differ from ours. */
        val base: String? = null,
    )

    @Serializable
    private data class Remote(val content: String = "", val version: Long = 0)

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val known = mutableMapOf<String, Words>()
    private val fields = mutableMapOf<String, (String) -> Unit>()
    private val timers = mutableMapOf<String, Job>()
    private val running = mutableMapOf<String, Job>()

    fun get(place: String) = wordsAt(place).text

    fun set(place: String, typed: String) {
        val before = wordsAt(place)
        val text = typed.ifBlank { "" }
        if (text != before.text) {
            val base = before.base ?: before.text
            known[place] = Words(text, before.version, base.takeIf { it != text })
            sendSoon(place)
        }
    }

    /** Shows in the field what another device has written. */
    fun open(place: String, show: (String) -> Unit) {
        fields[place] = show
        sync(place)
    }

    fun close(place: String, show: (String) -> Unit) {
        if (fields[place] === show) {
            fields.remove(place)
        }
    }

    /** The chat has become temporary or stopped being so, and its words go to where they belong now. */
    fun move(from: String, to: String) {
        val words = get(from)
        set(from, "")
        if (words.isNotEmpty()) {
            set(to, merge("", words, get(to)))
        }
    }

    /** The app goes to the background, where a timer may never fire, or comes back from it. */
    fun refresh() = known.filter { (place, words) -> words.base != null || place in fields }.keys.forEach(::sync)

    /** Gives the server what it does not have yet, before the person leaves. */
    suspend fun save() = known.filterValues { it.base != null }.keys.toList().mapNotNull(::sync).joinAll()

    fun clear() {
        scope.coroutineContext.cancelChildren()
        timers.clear()
        running.clear()
        known.clear()
    }

    private fun wordsAt(place: String) = known[place] ?: Words()

    private fun sendSoon(place: String, after: Long = SEND_AFTER) {
        if (!place.startsWith(TEMPORARY)) {
            timers.remove(place)?.cancel()
            timers[place] =
                scope.launch {
                    delay(after)
                    timers.remove(place)
                    sync(place)
                }
        }
    }

    private fun sync(place: String): Job? {
        if (place.startsWith(TEMPORARY)) {
            return null
        }
        timers.remove(place)?.cancel()

        return running[place]?.takeIf { it.isActive } ?: scope
            .launch {
                tried { exchange(place) }.onFailure {
                    if (it !is GoneProblem && wordsAt(place).base != null) {
                        sendSoon(place, RETRY_AFTER)
                    }
                }
            }.also { running[place] = it }
    }

    private suspend fun exchange(place: String) {
        val (sent, version, base) = wordsAt(place)
        val path = "/drafts/${Uri.encode(place)}"
        val remote =
            if (base == null) Api.get<Remote>(path)
            else Api.ask<Remote>("PUT", path, "content" to sent, "version" to version)
        val mine = get(place)
        if (remote.content == sent.trim()) {
            known[place] = Words(mine, remote.version, sent.takeIf { it != mine })
            if (mine != sent) {
                sendSoon(place)
            }

            return
        }

        val before = base ?: sent
        val all = merge(before, mine, remote.content)
        val isTheirs = all == remote.content
        known[place] = Words(all, remote.version, remote.content.takeUnless { isTheirs })
        fields[place]?.invoke(all)
        if (!isTheirs) {
            sendSoon(place)
        }
        if (place in fields && all != mine && mine != before) {
            Toaster.show(t("Added from another device."))
        }
    }
}
