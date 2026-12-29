package me.aresa.chat.sound

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaRecorder
import android.os.Build
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import me.aresa.chat.ChatApp
import me.aresa.chat.data.Api
import me.aresa.chat.data.Problem
import me.aresa.chat.data.Words.t
import java.io.File

private const val LOUDEST = 32_767f
private const val ANSWERS_WITHIN = 5_000L

/**
 * Android may answer late about its microphone, and the screen must not stand still meanwhile.
 * There is one microphone, so the next recording waits here until the last one has let it go.
 */
private val microphone = CoroutineScope(SupervisorJob() + Dispatchers.IO.limitedParallelism(1))

/** One recording of the microphone. Other sounds of the phone are silent meanwhile. */
class Recorder(private val context: Context) {
    private val file: File = ChatApp.copies.fresh("voice.m4a")
    private val audio = context.getSystemService(AudioManager::class.java)
    private val focus =
        AudioFocusRequest
            .Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE)
            .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANT).build())
            .build()

    @Volatile
    private var recorder: MediaRecorder? = null

    /** From 0 to 1, the loudest since it was asked the last time. */
    val level get() = (recorder?.maxAmplitude ?: 0) / LOUDEST

    suspend fun start() {
        audio.requestAudioFocus(focus)
        val starting = microphone.async { record() }
        try {
            withTimeoutOrNull(ANSWERS_WITHIN) { starting.await() }
                ?: throw Problem(t("The microphone does not respond. Try again."))
        } catch (problem: Exception) {
            drop()
            throw problem
        }
    }

    @Suppress("DEPRECATION")
    private fun record() {
        val made = if (Build.VERSION.SDK_INT >= 31) MediaRecorder(context) else MediaRecorder()
        try {
            made.setAudioSource(MediaRecorder.AudioSource.VOICE_RECOGNITION)
            made.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
            made.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
            made.setAudioChannels(1)
            made.setAudioSamplingRate(24_000)
            made.setAudioEncodingBitRate(32_000)
            made.setOutputFile(file)
            made.prepare()
            made.start()
        } catch (problem: Exception) {
            made.release()
            throw problem
        }
        recorder = made
    }

    /** Ends the recording and gives its words. */
    suspend fun finish(): String {
        audio.abandonAudioFocusRequest(focus)
        try {
            val isWhole = microphone.async { stop() }.await()

            return if (isWhole) Api.hear(file) else ""
        } finally {
            microphone.launch { file.parentFile?.deleteRecursively() }
        }
    }

    fun drop() {
        audio.abandonAudioFocusRequest(focus)
        microphone.launch {
            stop()
            file.parentFile?.deleteRecursively()
        }
    }

    /** False when it was too short to hold any sound. */
    private fun stop(): Boolean {
        val made = recorder ?: return false
        recorder = null

        return try {
            made.stop()
            true
        } catch (_: RuntimeException) {
            false
        } finally {
            made.release()
        }
    }
}

private const val LONGEST = 10 * 60_000L

/** Words said instead of typed. */
class Dictation private constructor(private val recorder: Recorder, scope: CoroutineScope, onLimit: () -> Unit) {
    private val limit =
        scope.launch {
            delay(LONGEST)
            onLimit()
        }

    suspend fun finish(): String {
        limit.cancel()

        return recorder.finish()
    }

    fun drop() {
        limit.cancel()
        recorder.drop()
    }

    companion object {
        suspend fun begin(context: Context, scope: CoroutineScope, onLimit: () -> Unit): Dictation {
            Speaker.hush()
            val recorder = Recorder(context)
            recorder.start()

            return Dictation(recorder, scope, onLimit)
        }
    }
}

private const val TICK = 60L
private const val LEAST_LEVEL = 0.02f
private const val SPEECH = 180L
private const val QUIET = 1_200L
private const val STALE = 15_000L
private const val LONELY = 90_000L

/** Listens for one thing the person says after another. */
class Ear(private val context: Context) {
    private var hum = LEAST_LEVEL

    @Volatile
    var level = 0f
        private set

    /** The next thing the person says, or nothing after a long silence. */
    suspend fun hear(onEnd: () -> Unit): String? {
        val since = System.currentTimeMillis()
        while (System.currentTimeMillis() - since < LONELY) {
            val recorder = Recorder(context)
            recorder.start()
            var isUsed = false
            try {
                if (hasSpoken(recorder)) {
                    onEnd()
                    isUsed = true
                    recorder.finish().ifEmpty { null }?.let { return it }
                }
            } finally {
                level = 0f
                if (!isUsed) recorder.drop()
            }
        }

        return null
    }

    private suspend fun hasSpoken(recorder: Recorder): Boolean {
        val since = System.currentTimeMillis()
        var loud = 0L
        var last = 0L
        while (last > 0 || System.currentTimeMillis() - since < STALE) {
            delay(TICK)
            level = recorder.level
            // The usual noise of the room is learned quickly when it falls and slowly when it grows.
            hum += (level - hum) * (if (level < hum) 0.2f else 0.004f)
            loud = if (level > maxOf(LEAST_LEVEL, hum * 3)) loud + TICK else 0
            if (loud >= SPEECH) {
                last = System.currentTimeMillis()
            } else if (last > 0 && System.currentTimeMillis() - last > QUIET) {
                return true
            }
        }

        return false
    }
}
