package me.aresa.chat.sound

import android.util.Base64
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.cancelChildren
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import me.aresa.chat.ChatApp
import me.aresa.chat.data.Api
import me.aresa.chat.data.Track
import me.aresa.chat.data.reason
import me.aresa.chat.data.tried
import me.aresa.chat.ui.Toaster
import java.io.File

private val SPEEDS = listOf(1f, 1.25f, 1.5f, 1.75f, 2f, 0.75f)
private const val LOOK_EVERY = 200L
private const val ASK_AGAIN_AFTER = 300L

@Serializable
private data class Piece(
    /** Nothing while this part of the answer is still being written. */
    val sound: String? = null,
    val parts: Int = 1,
    val letters: List<Int> = emptyList(),
)

private class Loaded(val file: File, val parts: Int, val letters: List<Int>)

/** A part of an answer as a file, as soon as its voice is made. */
private suspend fun loadPart(path: String, part: Int): Loaded {
    while (true) {
        val piece = Api.ask<Piece>("POST", path, "part" to part)
        val sound = piece.sound
        if (sound != null) {
            val file = ChatApp.copies.at("voice", "${path.hashCode()}-$part")
            withContext(Dispatchers.IO) { file.writeBytes(Base64.decode(sound.substringAfter(','), Base64.DEFAULT)) }

            return Loaded(file, piece.parts, piece.letters)
        }
        delay(ASK_AGAIN_AFTER)
    }
}

/** Reads answers aloud, one at a time. Everything here runs on the main thread. */
object Speaker {
    data class Speech(
        /** The answer that is read. */
        val path: String,
        val track: Track = Track(),
        val part: Int = 0,
        /** Seconds in the part. */
        val at: Double = 0.0,
        val isPlaying: Boolean = true,
        /** The voice is being made. */
        val isLoading: Boolean = true,
    ) {
        val now get() = track.before(part) + at
        val whole get() = track.whole
    }

    const val STEP = 15

    var speech by mutableStateOf<Speech?>(null)
        private set
    var speed by mutableStateOf(1f)
        private set

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val sounds = mutableMapOf<Int, Deferred<Loaded>>()

    /** Finished by the player when what a conversation has given it is over. */
    private var ending: CompletableDeferred<Unit>? = null

    private val player by lazy {
        ExoPlayer.Builder(ChatApp.instance).build().apply {
            val voice =
                AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_SPEECH).build()
            setAudioAttributes(voice, true)
            setHandleAudioBecomingNoisy(true)
            addListener(Following)
        }
    }

    fun open(path: String) {
        hush()
        speech = Speech(path)
        scope.launch {
            while (isActive) {
                delay(LOOK_EVERY)
                speech?.takeUnless { it.isLoading }?.let { speech = it.copy(at = player.currentPosition / 1000.0) }
            }
        }
        goTo(0, 0.0)
    }

    fun toggle() {
        val now = speech ?: return
        speech = now.copy(isPlaying = !now.isPlaying)
        if (!now.isLoading) {
            player.playWhenReady = !now.isPlaying
        }
    }

    fun seek(to: Double) {
        val now = speech?.takeIf { it.track.letters.isNotEmpty() } ?: return
        val (part, share) = now.track.placeOf(to)
        val length = now.track.seconds[part]
        if (part == now.part && !now.isLoading && length != null) {
            player.seekTo((share * length * 1000).toLong())
            speech = now.copy(at = share * length)
        } else {
            goTo(part, share)
        }
    }

    fun skip(seconds: Int) {
        speech?.let { seek(it.now + seconds) }
    }

    fun faster() {
        speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.size]
        player.setPlaybackSpeed(speed)
    }

    /** The person begins to speak or another sound begins. */
    fun hush() {
        scope.coroutineContext.cancelChildren()
        sounds.clear()
        ending?.cancel()
        ending = null
        if (speech != null) {
            speech = null
        }
        player.stop()
    }

    /** Reads an answer to the end for a conversation, without the bar of the player. */
    suspend fun read(path: String, onSound: () -> Unit) {
        hush()
        player.setPlaybackSpeed(1f)
        try {
            var part = 0
            var next: Deferred<Loaded>? = scope.async { loadPart(path, 0) }
            while (next != null) {
                val loaded = next.await()
                part += 1
                val after = part
                next = if (after < loaded.parts) scope.async { loadPart(path, after) } else null
                val end = CompletableDeferred<Unit>()
                ending = end
                onSound()
                play(loaded.file, 0)
                player.playWhenReady = true
                end.await()
            }
        } catch (hushed: CancellationException) {
            // A person who interrupts ends the reading and not the conversation.
            currentCoroutineContext().ensureActive()
        } finally {
            hush()
        }
    }

    private fun goTo(part: Int, share: Double) {
        val now = speech ?: return
        speech = now.copy(part = part, at = 0.0, isLoading = true)
        player.pause()
        scope.launch {
            tried { soundOf(now.path, part).await() }
                .onSuccess { loaded ->
                    val latest = speech
                    if (latest?.path == now.path && latest.part == part) {
                        speech = latest.copy(track = latest.track.copy(letters = loaded.letters))
                        val length = latest.track.seconds[part]
                        begins = part to share
                        play(loaded.file, if (length == null) 0 else (share * length * 1000).toLong())
                    }
                }.onFailure {
                    if (speech?.path == now.path && speech?.part == part) {
                        hush()
                        Toaster.show(reason(it))
                    }
                }
        }
    }

    private var begins: Pair<Int, Double>? = null

    private fun soundOf(path: String, part: Int) =
        sounds[part]?.takeUnless { it.isCancelled } ?: scope.async { loadPart(path, part) }.also { sounds[part] = it }

    private fun play(file: File, from: Long) {
        player.setMediaItem(MediaItem.fromUri(file.toURI().toString()), from)
        player.prepare()
    }

    private object Following : Player.Listener {
        override fun onPlaybackStateChanged(state: Int) {
            when (state) {
                Player.STATE_READY -> begin()
                Player.STATE_ENDED -> end()
            }
        }

        /** A call or a pulled plug stops the sound too. */
        override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
            val now = speech
            if (now != null && !now.isLoading && now.isPlaying != playWhenReady) {
                speech = now.copy(isPlaying = playWhenReady)
            }
        }

        override fun onPlayerError(error: PlaybackException) {
            ending?.completeExceptionally(error)
            if (speech != null) {
                hush()
                Toaster.show(reason(error))
            }
        }
    }

    /** The length of a part is known now. */
    private fun begin() {
        val now = speech?.takeIf { it.isLoading } ?: return
        val length = player.duration.coerceAtLeast(1) / 1000.0
        val share = begins?.takeIf { it.first == now.part }?.second ?: 0.0
        begins = null
        if (share > 0 && now.part !in now.track.seconds) {
            player.seekTo((share * length * 1000).toLong())
        }
        speech =
            now.copy(
                track = now.track.copy(seconds = now.track.seconds + (now.part to length)),
                at = share * length,
                isLoading = false,
            )
        player.setPlaybackSpeed(speed)
        player.playWhenReady = now.isPlaying
        if (now.part + 1 < now.track.letters.size) {
            soundOf(now.path, now.part + 1)
        }
    }

    private fun end() {
        ending?.complete(Unit)
        val now = speech?.takeUnless { it.isLoading } ?: return
        if (now.part + 1 < now.track.letters.size) goTo(now.part + 1, 0.0) else hush()
    }
}
