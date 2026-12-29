package me.aresa.chat

import android.Manifest
import android.content.Intent
import android.os.Build
import android.os.SystemClock
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.BySelector
import androidx.test.uiautomator.StaleObjectException
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.UiObject2
import androidx.test.uiautomator.Until
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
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
        for (permission in wanted) tools.uiAutomation.grantRuntimePermission(app.packageName, permission)
        phone.wakeUp()
        phone.pressHome()
    }

    @Test
    fun walk() {
        open()
        signIn()

        press(By.desc("New chat"))
        ask("Say only the word ready")
        wait(By.desc("Copy"), ANSWER)
        shot("answer")

        press(By.desc("Say it by voice"))
        find(By.desc("Finish and write it down"))
        SystemClock.sleep(2_000)
        shot("dictation")
        press(By.desc("Finish and write it down"))
        wait(By.desc("Say it by voice"), ANSWER)

        press(By.desc("Read aloud"))
        SystemClock.sleep(6_000)
        shot("aloud")

        press(By.desc("Conversation by voice"))
        SystemClock.sleep(5_000)
        shot("talk")
        phone.pressBack()

        press(By.desc("Add"))
        press(By.text("Camera"))
        SystemClock.sleep(6_000)
        shot("camera")
        app.startActivity(launch())

        signOut()
        assertFalse(phone.hasObject(By.desc("New chat")))
    }

    /** Needs a server that may send notices through Firebase. */
    @Test
    fun notice() {
        open()
        signIn()

        press(By.desc("New chat"))
        // Only an answer somebody had to wait for comes as a notice.
        ask("Write a story of about 1500 words about a lighthouse")
        phone.pressHome()
        phone.openNotification()
        val notice = wait(By.text("There is news for you."), 2 * ANSWER)
        shot("notice")
        notice.click()
        find(By.desc("Message"))
        shot("opened")

        signOut()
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
        while (!phone.wait(Until.hasObject(By.desc("New chat")), 3_000)) {
            check(SystemClock.uptimeMillis() < until) { "Still not signed in after: $stage" }
            val field = phone.findObject(By.clazz(FIELD)) ?: continue
            val next =
                when {
                    phone.hasObject(By.text(Pattern.compile("(?i).*(verification code|check your email).*"))) -> CODE
                    phone.hasObject(By.text(Pattern.compile("(?i).*password.*"))) -> "Walk-$CODE-${email.hashCode()}"
                    else -> email
                }
            if (next != stage) {
                stage = next
                field.text = next
                shot("sign-in")
            }
            phone.findObject(By.text(Pattern.compile("(?i)continue")))?.click()
        }
        shot("signed-in")
    }

    private fun signOut() {
        repeat(4) {
            if (!phone.hasObject(By.desc("Settings"))) {
                phone.pressBack()
                phone.waitForIdle()
            }
        }
        press(By.desc("Settings"))
        repeat(6) {
            if (!phone.hasObject(By.text("Sign out"))) phone.swipe(phone.displayWidth / 2, phone.displayHeight * 3 / 4, phone.displayWidth / 2, phone.displayHeight / 4, 20)
        }
        shot("settings")
        press(By.text("Sign out"))
        assertNotNull(phone.wait(Until.findObject(By.clazz(FIELD)), SOON))
        shot("signed-out")
    }

    private fun ask(words: String) {
        // A page that is still sliding in takes no words.
        phone.waitForIdle()
        press(By.clazz(FIELD))
        find(By.clazz(FIELD).focused(true)).text = words
        shot("typed")
        press(By.desc("Send"))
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
            shot("missing")
            error("Not on the screen: $what")
        }

    private fun shot(name: String) {
        phone.waitForIdle(2_000)
        val folder = File(app.getExternalFilesDir(null), "shots").apply { mkdirs() }
        val file = File(folder, "%02d-%s.png".format(++shots, name))
        phone.takeScreenshot(file)
        phone.dumpWindowHierarchy(File(folder, "${file.nameWithoutExtension}.xml"))
    }
}
