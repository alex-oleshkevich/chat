package me.aresa.chat

import android.Manifest
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.media.AudioManager
import android.media.MediaPlayer
import android.os.Build
import android.os.Bundle
import android.os.Looper
import android.os.Process
import android.os.SystemClock
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebView
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry
import androidx.test.runner.lifecycle.Stage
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
import me.aresa.chat.data.Store
import me.aresa.chat.data.Words.t
import me.aresa.chat.push.Push
import me.aresa.chat.sound.Speaker
import org.json.JSONObject
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.FixMethodOrder
import org.junit.Test
import org.junit.runner.RunWith
import org.junit.runners.MethodSorters
import java.io.File
import java.time.LocalTime
import java.util.Locale
import java.util.concurrent.CompletableFuture
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.regex.Pattern

private const val SOON = 20_000L
private const val ANSWER = 90_000L
private const val FIELD = "android.widget.EditText"

/** Clerk sends no letters to such addresses, their code is always this one. */
private const val CODE = "424242"
private const val ASKED = "Say only the word ready"

/** Walks through the app on a real phone, signed in to a real server as a new person. */
@RunWith(AndroidJUnit4::class)
@FixMethodOrder(MethodSorters.NAME_ASCENDING)
class PhoneWalk {
    private val tools = InstrumentationRegistry.getInstrumentation()
    private val app = tools.targetContext
    private val phone = UiDevice.getInstance(tools)
    private val email =
        InstrumentationRegistry.getArguments().getString("email") ?: "phone-${System.currentTimeMillis()}+clerk_test@example.com"
    private val folder = File(app.getExternalFilesDir(null), "shots").apply { mkdirs() }
    private var shots = folder.list { _, name -> name.endsWith(".png") }.orEmpty().size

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

        newChat()
        ask("Say only the word ready")
        wait(By.desc(t("Read aloud")), ANSWER)
        shot("answer")

        signOut()
        assertFalse(phone.hasObject(By.desc(t("New chat"))))
    }

    /** Whoever takes the phone after a sign-out finds no chats and no pictures of the person before. */
    @Test
    fun traces() {
        open()
        signIn()
        newChat()
        ask(ASKED)
        wait(By.desc(t("Read aloud")), ANSWER)
        toList()
        openPage()
        toList()
        SystemClock.sleep(3_000)
        val before = traces("before", ASKED, person)
        signOut()
        SystemClock.sleep(5_000)
        val after = traces("after", ASKED, person)
        check(before.isNotEmpty()) { "There was nothing to erase, so there is nothing to check" }
        check(after.isEmpty()) { "Still on the phone: $after" }
    }

    /** Files with these words; the list of all files is kept beside the pictures of the screen. */
    private fun traces(name: String, vararg words: String): List<String> {
        val files = listOfNotNull(app.dataDir, app.externalCacheDir).flatMap { it.walkTopDown().filter { file -> file.isFile && file.length() > 0 } }
        val found = files.flatMap { file ->
            // Clerk keeps the last email to offer it at the next sign-in.
            val text = if (file.name == "clerk_preferences.xml") "" else runCatching { file.readText(Charsets.ISO_8859_1) }.getOrDefault("")
            words.filter { it in text }.map { "$it in $file" }
        }
        File(folder, "traces-$name.txt").writeText((found + "" + files.map { "${it.length()} $it" }).joinToString("\n"))

        return found
    }

    /** Costs nothing: what the microphone records is thrown away, and a conversation closed in silence sends nothing. */
    @Test
    fun microphone() {
        open()
        signIn()
        press(By.desc(t("New chat")))

        listen("dictation")
        // The conversation takes the microphone from a dictation that still goes on.
        talk("talk-instead")
        talk("talk-again")
        listen("dictation-again")
        toList()
        signOut()
    }

    private fun listen(name: String) {
        press(By.desc(t("Say it by voice")))
        find(By.desc(t("Finish and write it down")))
        SystemClock.sleep(2_000)
        shot(name)
    }

    private fun talk(name: String) {
        press(By.desc(t("Conversation by voice")))
        find(By.text(t("End the conversation")))
        // A microphone that does not respond ends the conversation after five seconds.
        SystemClock.sleep(7_000)
        shot(name)
        wait(By.text(t("Listening")), SOON)
        press(By.text(t("End the conversation")))
        find(By.clazz(FIELD))
    }

    @Test
    fun aloud() {
        paid()
        open()
        signIn()
        newChat()
        ask("Say only the word ready")
        wait(By.desc(t("Read aloud")), ANSWER).click()
        SystemClock.sleep(6_000)
        shot("aloud")
        signOut()
    }

    @Test
    fun photo() {
        paid()
        open()
        signIn()

        newChat()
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
        paid()
        open()
        signIn()

        val (first, second) = record("What is the capital of France?") to record("And what is the capital of Poland?")
        newChat()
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

        // Only an answer that took half a minute comes as a notice, and the cheapest model is too quick for that.
        newChat("GPT-6 Luna")
        ask("Write a story of about 7000 words about a lighthouse")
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

        ask("Write a story of about 7000 words about a mill")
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

    /** Never presses "Run now" or "Try it once": on the real site they cost money. */
    @Test
    fun tasks() {
        // A new task goes off at nine by the clock of the phone.
        check(LocalTime.now().hour !in 8..9) { "It is too close to nine, the task would really run" }
        val name = "Walk $person"
        open()
        signIn()
        assertFalse("The tasks are still in the bar", phone.hasObject(By.text(t("Tasks"))))
        shot("no-tasks-in-bar")

        openTasks()
        touch(t("New task"), "a, button")
        touch(t("I will fill it in myself"))
        type("title", name)
        type("prompt", "Say hello")
        shot("new-task")
        touch(t("Turn on"))

        until("The task is not on") { isOn() == "true" }
        shot("tasks")
        touch(name, "[role=switch]")
        until("The task has not stopped") { isOn() == "false" }
        SystemClock.sleep(2_000)
        shot("task-stopped")
        openTasksAgain()
        check(isOn() == "false") { "The stop is not kept" }
        touch(name, "[role=switch]")
        until("The task has not started") { isOn() == "true" }
        SystemClock.sleep(2_000)
        shot("task-started")

        touch(name, "a")
        touch(t("Run now"))
        wait(By.desc(t("Read aloud")), ANSWER)
        assertFalse("The result has opened inside the page of the site", phone.hasObject(By.clazz("android.webkit.WebView")))
        shot("task-result")

        openTasksAgain()
        touch(name, "a")
        touch(t("History"), "[role=tab]")
        SystemClock.sleep(1_000)
        shot("task-history")
        touch(t("More"))
        touch(t("Delete"), "[role=menuitem]")
        touch(t("Delete"), "button")
        until("The task is still there") { js("return location.pathname + ' ' + document.querySelectorAll('[role=switch]').length") == "/loops 0" }
        shot("task-deleted")
        signOut()
    }

    /** The voice here is a minute of silence of a stand-in, so it costs nothing: what is checked is the player. */
    @Test
    fun listen() {
        open()
        signIn()
        newChat()
        ask(ASKED)
        wait(By.desc(t("Read aloud")), ANSWER).click()
        find(By.desc(t("Pause")))
        until("It does not play") { now() > 1 }
        shot("plays")

        press(By.desc(t("Pause")))
        val held = now()
        SystemClock.sleep(3_000)
        check(now() - held < 0.5) { "It goes on after a pause: $held, ${now()}" }
        shot("paused")
        press(By.desc(t("Play")))
        until("It does not play on") { now() > held + 1 }

        var before = now()
        press(By.desc(t("Forward :count seconds", "count" to Speaker.STEP)))
        SystemClock.sleep(500)
        check(now() - before in 14.0..20.0) { "Forward went from $before to ${now()}" }
        before = now()
        press(By.desc(t("Back :count seconds", "count" to Speaker.STEP)))
        SystemClock.sleep(500)
        check(before - now() in 9.0..15.5) { "Back went from $before to ${now()}" }

        repeat(4) { press(By.descStartsWith(t("Speed :speed", "speed" to "").trim())) }
        check(Speaker.speed == 2f) { "The speed is ${Speaker.speed}" }
        before = now()
        SystemClock.sleep(5_000)
        val gone = now() - before
        check(gone in 8.0..12.5) { "At double speed 5 seconds are $gone" }
        shot("twice-as-fast")
        press(By.desc(t("Close")))
        check(phone.wait(Until.gone(By.desc(t("Pause"))), SOON)) { "The player is still there" }
        signOut()
    }

    private fun now(): Double {
        var now = -1.0
        tools.runOnMainSync { now = Speaker.speech?.now ?: -1.0 }

        return now
    }

    /** A page may talk the model into a link of its own, so a report links only to its sources. */
    @Test
    fun report() {
        open()
        signIn()
        newChat("Fake Large")
        press(By.desc(t("Add")))
        press(lower(By.text(t("Deep research"))))
        phone.wait(Until.gone(By.text(t("Usual answer"))), 5_000)
        if (phone.hasObject(By.text(t("Usual answer")))) phone.pressBack()
        ask("Which small kiln shall I buy")
        shot("terms")
        wait(By.text(t("Begin")), ANSWER)
        // It takes no press until the terms are known.
        until("The research has not begun") {
            phone.findObject(By.text(t("Begin")))?.click()
            phone.wait(Until.gone(By.text(t("Begin"))), 1_000)
        }
        val text = wait(By.textContains("Take a kiln"), 4 * ANSWER)
        SystemClock.sleep(2_000)
        shot("report")
        val links = wait(By.textContains("Take a kiln"), SOON).findObjects(By.clickable(true)).sortedWith(compareBy({ it.visibleBounds.top }, { it.visibleBounds.left }))
        File(folder, "links.txt").writeText(links.joinToString("\n") { "${it.visibleBounds} ${it.text} ${it.contentDescription}" })
        // Two numbers of sources and the review; the discount is not a source.
        check(links.size == 3) { "The report has ${links.size} links in ${text.text}" }
        links.last().click()
        check(phone.wait(Until.gone(By.pkg(app.packageName)), SOON)) { "The source has not opened" }
        SystemClock.sleep(2_000)
        shot("source")
        app.startActivity(launch())
        find(By.pkg(app.packageName))
        signOut()
    }

    /** Every page of the site the app leads to is there, and the person of the app is signed in on it. */
    @Test
    fun pages() {
        open()
        signIn()
        for ((title, path) in listOf(
            "Profile and look" to "/settings", "Plan" to "/settings/plan", "Notifications" to "/settings/notifications",
            "Models" to "/settings/models", "Skills" to "/skills", "Connections" to "/connections", "Brand" to "/settings/brand",
            "Memory" to "/settings/memory", "People" to "/team", "Archive" to "/archive", "Your data" to "/settings/data",
        )) {
            press(gear)
            press(lower(By.text(t(title))))
            shown(path)
            if (path == "/skills") {
                touch(t("New skill"), "a, button")
                until("The new skill has not opened") { js("return location.pathname") == "/skills/new" }
                SystemClock.sleep(1_000)
                shot("new-skill")
                back()
                until("Back does not lead from the skill to the list") { js("return location.pathname") == "/skills" }
            }
            back()
            wait(By.text(t("Settings")), SOON)
            toList()
        }

        newChat()
        ask("Say only the word ready")
        press(lower(By.text(t("Continue on the site"))))
        shown("/c/")
        SystemClock.sleep(3_000)
        check(js("return String(location.pathname.startsWith('/c/'))") == "true") { "The chat has not stayed on the site" }
        back()
        find(By.desc(t("Read aloud")))
        toList()

        val picture = File(app.cacheDir, "cup.png")
        picture.outputStream().use { out ->
            Bitmap.createBitmap(300, 200, Bitmap.Config.ARGB_8888).apply { eraseColor(Color.RED) }.compress(Bitmap.CompressFormat.PNG, 100, out)
        }
        val film = File(app.cacheDir, "film.mp4")
        tools.context.assets.open("film.mp4").use { from -> film.outputStream().use(from::copyTo) }
        val note = File(app.cacheDir, "note.txt").apply { writeText("A cup of tea") }
        runBlocking {
            Api.upload(picture, "cup.png", "image/png")
            Api.upload(film, "film.mp4", "video/mp4")
            Api.upload(note, "note.txt", "text/plain")
        }
        for (file in listOf(picture, film, note)) file.delete()

        press(By.text(t("Library")))
        press(lower(By.text("cup.png")))
        SystemClock.sleep(2_000)
        shot("picture")
        press(By.text(t("Edit")))
        shown("/photo/")
        check(js("return String(document.querySelectorAll('header a:not([download])').length)") == "0") { "The editor has a Back of its own" }
        touch(t("Square"))
        back()
        until("The app does not ask about the edit") { says("Leave without saving?") }
        SystemClock.sleep(500)
        shot("not-saved")
        touch(t("Cancel"))
        until("The question stays") { !says("Leave without saving?") }
        phone.pressBack()
        until("The Back of Android does not ask about the edit") { says("Leave without saving?") }
        touch(t("Cancel"))
        until("The question stays") { !says("Leave without saving?") }
        if (isTablet) {
            press(By.text(t("Library")))
            until("The list of the tablet does not ask about the edit") { says("Leave without saving?") }
            touch(t("Cancel"))
            until("The question stays") { !says("Leave without saving?") }
        }
        // Every saved version is a page of its own, and Back still leads out.
        touch(t("Save"))
        val first = js("return location.pathname")
        until("The edit is not saved") { js("return location.pathname") != first }
        SystemClock.sleep(1_500)
        touch(t("Mirror"))
        back()
        until("The app does not ask about the second edit") { says("Leave without saving?") }
        touch(t("Leave"))
        look(By.text("cup.png"), SOON) ?: error("Back does not lead from the photo to the library")
        press(lower(By.text("film.mp4")))
        shown("/video/")
        back()
        press(lower(By.text("note.txt")))
        // The phone asks which app is to open it.
        look(By.text("HTML Viewer"), SOON)?.click()
        look(By.text("Just once"), 2_000)?.click()
        SystemClock.sleep(3_000)
        shot("text-file")
        check(phone.hasObject(By.textContains("A cup of tea"))) { "The text file is not open" }
        app.startActivity(launch())
        SystemClock.sleep(1_000)
        if (!isTablet) press(By.text(t("Chats")))
        signOut()
    }

    private fun shown(path: String) {
        until("$path has not opened") { js("return String(location.pathname.startsWith('$path') && document.body.innerText.trim().length > 20)") == "true" }
        SystemClock.sleep(1_500)
        shot(path.trim('/').replace('/', '-'))
        // An editor has panels of its own.
        if (!path.endsWith("/")) check(js("return String(document.querySelectorAll('aside, nav').length)") == "0") { "$path has the frame of the site" }
        check(js("return String(document.documentElement.innerHTML.includes('$person'))") == "true") { "$path is not signed in" }
    }

    private fun openTasks() {
        press(gear)
        press(lower(By.text(t("Tasks"))))
    }

    private fun openTasksAgain() {
        toList()
        openTasks()
        until("The list of tasks is empty") { isOn() != "" }
    }

    private fun isOn() = js("return document.querySelector('[role=switch]')?.getAttribute('aria-checked') ?? ''")

    private fun js(code: String): String {
        val found = CompletableFuture<String>()
        onWebView { it.evaluateJavascript("(() => { $code })()") { answer -> found.complete(answer) } }

        return found.get(30, TimeUnit.SECONDS).trim('"')
    }

    private fun until(fault: String, isDone: () -> Boolean) {
        repeat(60) {
            if (runCatching(isDone).getOrDefault(false)) return
            SystemClock.sleep(500)
        }
        shot("missing")
        error(fault)
    }

    /**
     * A finger on a thing of the page. Without a screen reader the browser tells Android of only a part of the page,
     * so the place is asked from the page itself.
     */
    private fun touch(name: String, kind: String = "button, input, textarea") {
        var before = ""
        until("Not on the page: $name") {
            val place =
                js(
                    """
                    const name = ${JSONObject.quote(name)};
                    const named = (it) => it.id === name || (it.getAttribute('aria-label') ?? it.innerText.trim().split('\n')[0]) === name;
                    const it = [...document.querySelectorAll('$kind')].find((it) => named(it) && it.getClientRects().length && !it.matches(':disabled, [data-disabled]') && !it.closest('[inert], [aria-hidden=true]'));
                    if (!it) return '';
                    it.scrollIntoView({ block: 'center' });
                    const { left, top, width, height } = it.getBoundingClientRect();
                    return [(left + width / 2) / innerWidth, (top + height / 2) / innerWidth].join(' ');
                    """,
                )
            // It must stand still: a keyboard and a dialog move the page.
            val stands = place != "" && place == before
            before = place
            stands
        }
        val (x, y) = before.split(' ').map { it.toFloat() }
        val corner = IntArray(2)
        var wide = 0
        onWebView {
            it.getLocationOnScreen(corner)
            wide = it.width
        }
        phone.click(corner[0] + (x * wide).toInt(), corner[1] + (y * wide).toInt())
    }

    private fun type(field: String, words: String) {
        touch(field)
        until("$field takes no words") { js("return document.activeElement.id") == field }
        tools.sendStringSync(words)
        until("$field has other words") { js("return document.activeElement.value") == words }
    }

    /** The browser gives the name of a thing now as its text and now as its description. */
    private fun named(name: String): List<UiObject2> {
        if (Build.VERSION.SDK_INT >= 34) tools.uiAutomation.clearCache()

        return phone.findObjects(onPage(By.text(name))) + phone.findObjects(onPage(By.desc(name)))
    }


    /** "Run now" and the history of a task lead to a chat the way Inertia goes there, without loading a page. */
    @Test
    fun chatFromPage() {
        open()
        signIn()
        newChat()
        ask("Say only the word ready")
        wait(By.desc(t("Read aloud")), ANSWER)
        val uid = checkNotNull(Store.side.data?.chats?.firstOrNull()?.uid) { "The list has no chat" }
        toList()

        for ((name, script) in listOf("push" to "history.pushState({}, '', '/c/$uid')", "load" to "location.href = '/c/$uid'")) {
            press(gear)
            press(lower(By.text(t("Tasks"))))
            check((1..60).any { SystemClock.sleep(1_000); named(t("New task")).isNotEmpty() }) { "The page of the tasks has not opened" }
            SystemClock.sleep(3_000)
            shot("$name-before")
            onWebView { it.evaluateJavascript(script, null) }
            find(By.desc(t("Read aloud")))
            find(By.clazz(FIELD))
            SystemClock.sleep(2_000)
            shot("$name-chat")
            assertFalse("The chat has opened inside the page of the site", phone.hasObject(By.clazz("android.webkit.WebView")))
            phone.pressBack()
            SystemClock.sleep(2_000)
            shot("$name-back")
            assertTrue("Back does not lead to the list of chats", phone.hasObject(By.desc(t("New chat"))))
        }
        signOut()
    }

    /** The keyboard has settings of its own. */
    private val isTablet get() = phone.displayWidth > phone.displayHeight

    /** On a tablet the way to the settings is the row of the person under the list, with the used part of the plan. */
    private val gear
        get() =
            if (isTablet) By.clickable(true).pkg(app.packageName).hasDescendant(By.text(Pattern.compile("\\d+ %")))
            else By.desc(t("Settings")).pkg(app.packageName)

    private fun back() = press(By.desc(t("Back")).pkg(app.packageName))

    private fun says(text: String) = js("return String(document.body.innerText.includes(${JSONObject.quote(t(text))}))") == "true"

    private fun toList() {
        repeat(4) {
            // The Back of Android goes from page to page first, the one of the app leaves the pages.
            if (!phone.wait(Until.hasObject(gear), 3_000)) phone.findObject(By.desc(t("Back")).pkg(app.packageName))?.click() ?: phone.pressBack()
        }
    }

    private fun onWebView(work: (WebView) -> Unit) =
        tools.runOnMainSync {
            val windows = ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(Stage.RESUMED).map { it.window.decorView }
            work(windows.firstNotNullOf { root -> root.pages().firstOrNull() })
        }

    private fun onPage(what: BySelector): BySelector = what.hasAncestor(By.clazz("android.webkit.WebView"))

    /** Scrolls down until it is on the screen. */
    private fun lower(what: BySelector): BySelector {
        if (look(what, SOON / 2) == null) {
            repeat(6) {
                if (look(what, 1_000) == null) {
                    phone.swipe(phone.displayWidth / 2, phone.displayHeight / 2, phone.displayWidth / 2, phone.displayHeight / 4, 20)
                }
            }
        }

        return what
    }

    /** The first half: the chats started from another one are folded away. It needs the orchestrator, for the process dies here. */
    @Test
    fun forksLeft() {
        open()
        signIn()
        newChat()
        ask("Say only the word ready")
        wait(By.desc(t("Read aloud")), ANSWER)
        phone.waitForIdle()
        // The header of the chat has such a button too.
        phone.findObjects(By.desc(t("More"))).maxBy { it.visibleBounds.top }.click()
        press(By.text(t("Continue in a new chat")))
        phone.wait(Until.gone(By.text(t("Continue in a new chat"))), SOON)
        SystemClock.sleep(5_000)
        shot("fork")
        toList()

        val fold = By.desc(t("Chats started from here"))
        check(find(fold).isChecked) { "The forks are hidden before anybody has folded them" }
        shot("unfolded")
        press(fold)
        find(By.desc(t("Chats started from here")).checked(false))
        SystemClock.sleep(2_000)
        shot("folded")
        Process.killProcess(Process.myPid())
    }

    /** The second half: they are still folded after a new start. */
    @Test
    fun forksNext() {
        open()
        val fold = find(By.desc(t("Chats started from here")))
        shot("folded-after-start")
        assertFalse("The forks have unfolded", fold.isChecked)
        signOut()
    }

    /** The first half: Android closes the app while a page of the site is open. It needs the orchestrator, for the process dies here. */
    @Test
    fun pageLeft() {
        open()
        signIn()
        openPage()
        val (shown, answered) = personsOfPage()
        check(shown == person && answered == person) { "The page knows $shown and $answered, not $person" }
        first.writeText(person)
        shot("page-of-first")
        CookieManager.getInstance().flush()
        Process.killProcess(Process.myPid())
    }

    /** The second half: the next person on this phone finds nothing of the one before. */
    @Test
    fun pageNext() {
        val before = first.readText()
        open()
        find(By.desc(t("New chat")))
        assertNotNull("The page has left nothing, so there is nothing to check", cookies())
        signOut()
        SystemClock.sleep(3_000)
        assertNull("The browser still remembers the first person", cookies())
        assertFalse("The app does not know that its browser is clean", File(app.noBackupFilesDir, "browser").exists())

        signIn()
        openPage()
        val (shown, answered) = personsOfPage()
        shot("page-of-second")
        check(before != person && shown == person && answered == person) { "After $before the page knows $shown and $answered, not $person" }
        signOut()
    }

    /** The email and the password are changed on a screen of the app, not on a page. */
    @Test
    fun access() {
        open()
        signIn()
        press(gear)
        press(lower(By.text(t("Sign-in and security"))))
        find(By.textContains(person))
        SystemClock.sleep(3_000)
        shot("access")
        assertFalse("It is a page", phone.hasObject(By.clazz("android.webkit.WebView")))
        phone.pressBack()
        signOut()
    }

    /** A page that slides away leaves the session to the next one, and a session that has run out is brought again. */
    @Test
    fun pageAfterPage() {
        open()
        signIn()
        openPage()
        toList()
        press(gear)
        press(lower(By.text(t("Memory"))))
        SystemClock.sleep(300)
        phone.pressBack()
        press(lower(By.text(t("Tasks"))))
        check((1..60).any { SystemClock.sleep(1_000); named(t("New task")).isNotEmpty() }) { "The page of the tasks has not opened" }
        SystemClock.sleep(3_000)
        check(personsOfPage().second == person) { "The session of the page is gone" }
        shot("second-page")
        CookieManager.getInstance().removeAllCookies(null)
        onWebView { it.evaluateJavascript("location.reload()", null) }
        SystemClock.sleep(8_000)
        check((1..30).any { SystemClock.sleep(1_000); named(t("New task")).isNotEmpty() }) { "The page has not come in again" }
        check(personsOfPage().second == person) { "The page is not signed in again" }
        shot("came-in-again")
        signOut()
    }

    /** Whoever signs out on a page is signed out of the app too. */
    @Test
    fun pageOut() {
        open()
        signIn()
        openPage()
        shot("page")
        onWebView {
            it.evaluateJavascript(
                """
                (() => {
                  const token = decodeURIComponent((document.cookie.match(/XSRF-TOKEN=([^;]+)/) || ['', ''])[1]);
                  fetch('/logout', { method: 'POST', headers: { 'X-XSRF-TOKEN': token } }).then((answer) => { location.href = answer.url; });
                })()
                """,
                null,
            )
        }
        check(phone.wait(Until.gone(By.clazz("android.webkit.WebView")), ANSWER)) { "The page is still there" }
        find(By.clazz(FIELD))
        SystemClock.sleep(2_000)
        shot("signed-out-by-page")
        assertFalse("The app is still signed in", phone.hasObject(By.desc(t("New chat"))))
    }

    private val person get() = email.substringBefore('+')
    private val first get() = File(app.getExternalFilesDir(null), "first.txt")

    private fun cookies(): String? = CookieManager.getInstance().getCookie(Api.SITE)?.ifEmpty { null }

    private fun openPage() {
        press(By.desc(t("New chat")))
        press(By.text(t("Hand over what repeats")))
        wait(By.clazz(FIELD).hasAncestor(By.clazz("android.webkit.WebView")), ANSWER)
        SystemClock.sleep(3_000)
    }

    /** Who the page was made for, and who the site takes its session for now. */
    private fun personsOfPage(): Pair<String?, String?> {
        val found = CompletableFuture<String>()
        onWebView { page ->
            page.evaluateJavascript(
                """
                (() => {
                  const person = (text) => (text.match(/phone-\d{13}/) || [''])[0];
                  const request = new XMLHttpRequest();
                  request.open('GET', '/loops/new', false);
                  request.send();
                  return person(document.documentElement.innerHTML) + ' ' + person(request.responseText);
                })()
                """,
            ) { found.complete(it) }
        }
        val (shown, answered) = found.get(30, TimeUnit.SECONDS).trim('"').split(' ')

        return shown to answered
    }

    private fun View.pages(): Sequence<WebView> =
        when (this) {
            is WebView -> sequenceOf(this)
            is ViewGroup -> (0 until childCount).asSequence().flatMap { getChildAt(it).pages() }
            else -> emptySequence()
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
            if (SystemClock.uptimeMillis() > until) {
                shot("not-signed-in")
                error("Still not signed in after: $stage")
            }
            val field = phone.findObject(By.clazz(FIELD)) ?: continue
            // The list of chats has a field too.
            if (phone.hasObject(By.desc(t("New chat")))) break
            val next =
                when {
                    phone.hasObject(By.text(Pattern.compile("(?i).*(verification code|check your email|проверьте|код).*"))) -> CODE
                    phone.hasObject(By.text(Pattern.compile("(?i).*(password|парол).*"))) -> "Walk-$CODE-${email.hashCode()}"
                    else -> email
                }
            // Clerk's page of the code is not ready at once and drops what came too early.
            if (next != stage || (next == CODE && field.text != CODE)) {
                if (next == CODE) SystemClock.sleep(2_000)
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
            // The Back of Android goes from page to page first, the one of the app leaves the pages.
            if (!phone.wait(Until.hasObject(gear), 3_000)) phone.findObject(By.desc(t("Back")).pkg(app.packageName))?.click() ?: phone.pressBack()
        }
        press(gear)
        repeat(6) {
            if (!phone.hasObject(By.text(t("Sign out")))) phone.swipe(phone.displayWidth / 2, phone.displayHeight * 3 / 4, phone.displayWidth / 2, phone.displayHeight / 4, 20)
        }
        shot("settings")
        press(By.text(t("Sign out")))
        assertNotNull(phone.wait(Until.findObject(By.clazz(FIELD)), SOON))
        shot("signed-out")
    }

    /** Sound and pictures go to paid models, so these tests run only when the owner of the site has said yes. */
    private fun paid() = assumeTrue(InstrumentationRegistry.getArguments().getString("paid") == "yes")

    /** Opens a new chat with the cheapest model, or with the named one. The app keeps the choice for the next chats. */
    private fun newChat(name: String? = null) {
        press(By.desc(t("New chat")))
        press(By.desc(t("Add")))
        val models = checkNotNull(Store.me.data).models
        val model = models.find { it.name == name } ?: models.minBy { it.weight }
        press(lower(By.text(t("Model"))))
        press(lower(By.text(model.name)))
        phone.wait(Until.gone(By.text(t("All models"))), SOON)
        check(Kept.get("model", 0L) == model.id) { "${model.name} is not chosen" }
        shot("model")
    }

    private fun ask(words: String) {
        // A page that is still sliding in takes no words.
        phone.waitForIdle()
        // A tablet has the search of its list above the field of the chat.
        find(By.clazz(FIELD))
        phone.findObjects(By.clazz(FIELD)).maxBy { it.visibleBounds.top }.click()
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

    /** A page of the site does not tell Android of every change, so what Android remembers of it is thrown away. */
    private fun look(what: BySelector, long: Long): UiObject2? {
        val until = SystemClock.uptimeMillis() + long
        do {
            if (Build.VERSION.SDK_INT >= 34) tools.uiAutomation.clearCache()
            phone.wait(Until.findObject(what), 1_000)?.let { return it }
        } while (SystemClock.uptimeMillis() < until)

        return null
    }

    private fun wait(what: BySelector, long: Long): UiObject2 =
        look(what, long) ?: run {
            // A frozen app gives no screen, only what it waits for.
            val frozen = Looper.getMainLooper().thread.stackTrace.joinToString("\n")
            File(app.getExternalFilesDir(null), "shots/main-thread.txt").writeText(frozen)
            shot("missing")
            error("Not on the screen: $what")
        }

    private fun shot(name: String) {
        // The tree of the screen is ahead of its picture.
        SystemClock.sleep(500)
        val file = File(folder, "%02d-%s.png".format(++shots, name))
        phone.takeScreenshot(file)
        phone.dumpWindowHierarchy(File(folder, "${file.nameWithoutExtension}.xml"))
    }
}
