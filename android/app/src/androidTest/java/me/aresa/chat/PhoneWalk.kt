package me.aresa.chat

import android.Manifest
import android.content.Intent
import android.media.AudioManager
import android.media.MediaPlayer
import android.os.Build
import android.os.Bundle
import android.os.Looper
import android.os.SystemClock
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.BySelector
import androidx.test.uiautomator.StaleObjectException
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.UiObject2
import androidx.test.uiautomator.Until
import com.google.android.gms.tasks.Tasks
import com.google.firebase.messaging.FirebaseMessaging
import kotlinx.coroutines.runBlocking
import me.aresa.chat.data.Api
import me.aresa.chat.data.Kept
import me.aresa.chat.data.Words.t
import me.aresa.chat.push.Push
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.Locale
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.regex.Pattern

private const val SOON = 20_000L
private const val ANSWER = 90_000L
private const val FIELD = "android.widget.EditText"

/** Clerk sends no letters to such addresses, their code is always this one. */
private const val CODE = "424242"

/** Walks through the app on a real phone, signed in to a real server as a new person. */
@RunWith(AndroidJUnit4::class)
class PhoneWalk {
    private val tools = InstrumentationRegistry.getInstrumentation()
    private val app = tools.targetContext
    private val phone = UiDevice.getInstance(tools)
    private val email =
        InstrumentationRegistry.getArguments().getString("email") ?: "phone-${System.currentTimeMillis()}+clerk_test@example.com"
    private var shots = 0

    @Before
    fun allow() {
        val wanted = listOfNotNull(Manifest.permission.RECORD_AUDIO, Manifest.permission.POST_NOTIFICATIONS.takeIf { Build.VERSION.SDK_INT >= 33 })
        for (permission in wanted) phone.executeShellCommand("pm grant ${app.packageName} $permission")
        phone.wakeUp()
        phone.pressHome()
    }

    @Test
    fun walk() {
        open()
        signIn()

        press(By.desc(t("New chat")))
        ask("Say only the word ready")
        wait(By.desc(t("Read aloud")), ANSWER)
        shot("answer")

        press(By.desc(t("Say it by voice")))
        find(By.desc(t("Finish and write it down")))
        SystemClock.sleep(2_000)
        shot("dictation")
        press(By.desc(t("Finish and write it down")))
        phone.wait(Until.hasObject(By.desc(t("Send"))), SOON)
        // A phone that heard a noise has words in the field, and they hide the conversation by voice.
        shot("dictated")
        find(By.clazz(FIELD)).text = ""

        press(By.desc(t("Read aloud")))
        SystemClock.sleep(6_000)
        shot("aloud")

        press(By.desc(t("Conversation by voice")))
        SystemClock.sleep(5_000)
        shot("talk")
        phone.pressBack()

        signOut()
        assertFalse(phone.hasObject(By.desc(t("New chat"))))
    }

    @Test
    fun photo() {
        open()
        signIn()

        press(By.desc(t("New chat")))
        press(By.desc(t("Add")))
        press(By.text(t("Camera")))
        // The first start of a camera asks about places and shows its news.
        val shutter = By.res(Pattern.compile(".*shutter_button.*"))
        repeat(6) {
            if (!phone.wait(Until.hasObject(shutter), 3_000)) {
                phone.findObject(By.text(Pattern.compile("(?i)(don.t allow|deny|skip|no thanks|got it|next|ok|while using the app)")))?.click()
            }
        }
        shot("camera")
        press(shutter)
        press(By.desc(Pattern.compile("(?i)(done|ok).*")))
        find(By.desc(t("Remove")))
        shot("taken")

        ask("Describe this photo in one sentence")
        wait(By.desc(t("Read aloud")), ANSWER)
        shot("described")

        signOut()
    }

    /** The microphone of the phone hears its loudspeaker. */
    @Test
    fun voice() {
        open()
        signIn()

        val (first, second) = record("What is the capital of France?") to record("And what is the capital of Poland?")
        press(By.desc(t("New chat")))
        press(By.desc(t("Say it by voice")))
        find(By.desc(t("Finish and write it down")))
        first.say()
        press(By.desc(t("Finish and write it down")))
        wait(By.clazz(FIELD).text(Pattern.compile("(?s).*France.*")), ANSWER)
        shot("dictated")
        press(By.desc(t("Send")))
        wait(By.desc(t("Read aloud")), ANSWER)

        press(By.desc(t("Conversation by voice")))
        find(By.text(t("Listening")))
        SystemClock.sleep(1_500)
        second.say()
        // It listens again only after it has answered aloud.
        check(phone.wait(Until.gone(By.text(t("Listening"))), SOON)) { "Nothing was heard" }
        shot("heard")
        wait(By.text(t("Listening")), ANSWER)
        press(By.text(t("End the conversation")))
        wait(By.text(Pattern.compile("(?s).*Warsaw.*")), SOON)
        shot("talked")

        signOut()
    }

    /** Needs a server that may send notices through Firebase. */
    @Test
    fun notice() {
        open()
        signIn()

        press(By.desc(t("New chat")))
        // Only an answer somebody had to wait for comes as a notice.
        ask("Write a story of about 2500 words about a lighthouse")
        phone.pressHome()
        val asked = SystemClock.uptimeMillis()
        phone.openNotification()
        val news = By.text(t("There is news for you."))
        val notice = phone.wait(Until.findObject(news), 2 * ANSWER) ?: run {
            traceNotice()
            wait(news, SOON)
        }
        val long = SystemClock.uptimeMillis() - asked
        shot("notice")
        notice.click()
        find(By.clazz(FIELD))
        shot("opened")

        ask("Write a story of about 2500 words about a mill")
        signOut()
        phone.pressHome()
        phone.openNotification()
        assertFalse("A notice came after the sign-out", phone.wait(Until.hasObject(news), 2 * long) ?: false)
        shot("silence")
    }

    /** Where a notice got lost: the answer, the server, the address of the phone or its line to Firebase. */
    private fun traceNotice() {
        val known = Kept.get("phone", "")
        val address = runCatching { Tasks.await(FirebaseMessaging.getInstance().token, 20, TimeUnit.SECONDS) }
        val inbox = runCatching { runBlocking { Api.send("GET", "/inbox") } }
        val line = phone.executeShellCommand("dumpsys activity service com.google.android.gms/.gcm.GcmService")
        File(app.getExternalFilesDir(null), "shots/notice.txt").writeText(
            "allowed ${Push.isAllowed(app)}\nknown $known\naddress $address\ninbox $inbox\n\n$line",
        )
    }

    private fun open() {
        app.startActivity(launch().addFlags(Intent.FLAG_ACTIVITY_CLEAR_TASK))
        shot("start")
    }

    private fun launch() = app.packageManager.getLaunchIntentForPackage(app.packageName)!!.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

    /** The screens of Clerk come in the order its settings ask for. */
    private fun signIn() {
        val until = SystemClock.uptimeMillis() + ANSWER
        var stage = ""
        while (!phone.wait(Until.hasObject(By.desc(t("New chat"))), 3_000)) {
            check(SystemClock.uptimeMillis() < until) { "Still not signed in after: $stage" }
            val field = phone.findObject(By.clazz(FIELD)) ?: continue
            // The list of chats has a field too.
            if (phone.hasObject(By.desc(t("New chat")))) break
            val next =
                when {
                    phone.hasObject(By.text(Pattern.compile("(?i).*(verification code|check your email|проверьте|код).*"))) -> CODE
                    phone.hasObject(By.text(Pattern.compile("(?i).*(password|парол).*"))) -> "Walk-$CODE-${email.hashCode()}"
                    else -> email
                }
            if (next != stage) {
                stage = next
                field.text = next
                shot("sign-in")
            }
            phone.findObject(By.text(Pattern.compile("(?i)(continue|продолжить)")))?.click()
        }
        shot("signed-in")
    }

    /** Android silences other programs in the background, so the app itself plays the words. */
    private fun record(words: String): MediaPlayer {
        val file = File(app.cacheDir, "${words.hashCode()}.wav")
        val (ready, done) = CountDownLatch(1) to CountDownLatch(1)
        val speech = TextToSpeech(app) { ready.countDown() }
        ready.await(20, TimeUnit.SECONDS)
        speech.language = Locale.US
        speech.setOnUtteranceProgressListener(
            object : UtteranceProgressListener() {
                override fun onStart(id: String) = Unit

                override fun onDone(id: String) = done.countDown()

                @Deprecated("Deprecated in Java")
                override fun onError(id: String) = done.countDown()
            },
        )
        speech.synthesizeToFile(words, Bundle(), file, "words")
        check(done.await(30, TimeUnit.SECONDS)) { "The words were not recorded" }
        speech.shutdown()
        app.getSystemService(AudioManager::class.java).run {
            setStreamVolume(AudioManager.STREAM_MUSIC, getStreamMaxVolume(AudioManager.STREAM_MUSIC), 0)
        }

        return MediaPlayer().apply {
            setDataSource(file.path)
            prepare()
        }
    }

    private fun MediaPlayer.say() {
        start()
        SystemClock.sleep(duration + 700L)
        release()
    }

    private fun signOut() {
        repeat(4) {
            if (!phone.wait(Until.hasObject(By.desc(t("Settings"))), 3_000)) phone.pressBack()
        }
        press(By.desc(t("Settings")))
        repeat(6) {
            if (!phone.hasObject(By.text(t("Sign out")))) phone.swipe(phone.displayWidth / 2, phone.displayHeight * 3 / 4, phone.displayWidth / 2, phone.displayHeight / 4, 20)
        }
        shot("settings")
        press(By.text(t("Sign out")))
        assertNotNull(phone.wait(Until.findObject(By.clazz(FIELD)), SOON))
        shot("signed-out")
    }

    private fun ask(words: String) {
        // A page that is still sliding in takes no words.
        phone.waitForIdle()
        press(By.clazz(FIELD))
        find(By.clazz(FIELD).focused(true)).text = words
        shot("typed")
        press(By.desc(t("Send")))
    }

    /** What is found on a page that slides in may be drawn anew before it is pressed. */
    private fun press(what: BySelector) {
        repeat(5) {
            try {
                return find(what).click()
            } catch (_: StaleObjectException) {
                phone.waitForIdle()
            }
        }
        error("Never stands still: $what")
    }

    private fun find(what: BySelector) = wait(what, SOON)

    private fun wait(what: BySelector, long: Long): UiObject2 =
        phone.wait(Until.findObject(what), long) ?: run {
            // A frozen app gives no screen, only what it waits for.
            val frozen = Looper.getMainLooper().thread.stackTrace.joinToString("\n")
            File(app.getExternalFilesDir(null), "shots/main-thread.txt").writeText(frozen)
            shot("missing")
            error("Not on the screen: $what")
        }

    private fun shot(name: String) {
        // The tree of the screen is ahead of its picture.
        SystemClock.sleep(500)
        val folder = File(app.getExternalFilesDir(null), "shots").apply { mkdirs() }
        val file = File(folder, "%02d-%s.png".format(++shots, name))
        phone.takeScreenshot(file)
        phone.dumpWindowHierarchy(File(folder, "${file.nameWithoutExtension}.xml"))
    }
}
