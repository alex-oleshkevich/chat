package me.aresa.chat.push

import android.Manifest
import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.os.bundleOf
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.messaging.FirebaseMessaging
import kotlinx.coroutines.suspendCancellableCoroutine
import me.aresa.chat.BuildConfig
import me.aresa.chat.ChatApp
import me.aresa.chat.MainActivity
import me.aresa.chat.R
import me.aresa.chat.data.Api
import me.aresa.chat.data.Kept
import me.aresa.chat.data.Words.t
import me.aresa.chat.data.pageOf
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** A notice as the server sends it, and what the person has pressed under it. */
data class Tap(val link: String, val reference: String?, val answer: Boolean?)

object Push {
    private const val CHANNEL = "default"
    private const val LINK = "link"
    private const val REFERENCE = "reference"
    private const val ANSWER = "answer"

    /** Only a phone the server knows may show notices, so one that comes after leaving is thrown away. */
    private const val KNOWN = "phone"

    /** Without a project of Firebase the app has no notices. */
    val isPossible = BuildConfig.FIREBASE_APP.isNotEmpty()

    fun begin(context: Context) {
        if (isPossible) {
            val project =
                FirebaseOptions
                    .Builder()
                    .setProjectId(BuildConfig.FIREBASE_PROJECT)
                    .setApplicationId(BuildConfig.FIREBASE_APP)
                    .setApiKey(BuildConfig.FIREBASE_KEY)
                    .setGcmSenderId(BuildConfig.FIREBASE_SENDER)
                    .build()
            FirebaseApp.initializeApp(context, project)
        }
    }

    fun isAllowed(context: Context) =
        NotificationManagerCompat.from(context).areNotificationsEnabled() &&
            (
                Build.VERSION.SDK_INT < 33 ||
                    ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
                    PackageManager.PERMISSION_GRANTED
            )

    /** Tells the server where to send notices, if the person has allowed them. */
    suspend fun register(): Boolean {
        if (!isPossible || !isAllowed(ChatApp.instance)) {
            return false
        }
        val token = token()
        Api.send("POST", "/phones", "token" to token)
        Kept.set(KNOWN, token)

        return true
    }

    /** This phone must not get the notices of a person who has left it. */
    suspend fun unregister() {
        val token = Kept.get(KNOWN, "").ifEmpty { return }
        Kept.set(KNOWN, "")
        Api.send("DELETE", "/phones", "token" to token)
    }

    /** The address dies here, so nothing comes even when the server was out of reach. */
    fun forget(context: Context) {
        if (isPossible) {
            FirebaseMessaging.getInstance().deleteToken()
        }
        NotificationManagerCompat.from(context).cancelAll()
    }

    @SuppressLint("MissingPermission")
    fun show(context: Context, notice: Map<String, String>) {
        if (Kept.get(KNOWN, "").isEmpty() || !isAllowed(context)) {
            return
        }
        val link = notice[LINK] ?: "/"
        val reference = notice[REFERENCE]
        // A second notice about the same thing takes the place of the first.
        val tag = reference ?: link
        val body = notice["body"].orEmpty()
        val built =
            NotificationCompat
                .Builder(context, channel(context))
                .setSmallIcon(R.drawable.ic_notice)
                .setColor(context.getColor(R.color.brand))
                .setContentTitle(notice["title"])
                .setContentText(body)
                .setStyle(NotificationCompat.BigTextStyle().bigText(body))
                .setNumber(notice["unread"]?.toIntOrNull() ?: 0)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                .setAutoCancel(true)
                .addExtras(bundleOf(LINK to link))
                .setContentIntent(opening(context, link, reference, null))
        if (notice["answers"] == "true") {
            // Both answers open the app, so a locked phone asks for its owner first.
            built.addAction(0, t("No"), opening(context, link, reference, false))
            built.addAction(0, t("Yes, do it"), opening(context, link, reference, true))
        }
        NotificationManagerCompat.from(context).notify(tag, 0, built.build())
    }

    /** What is seen in the app does not stay in the list of the phone. */
    fun seen(context: Context, page: String) {
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.activeNotifications
            .filter { it.notification.extras.getString(LINK)?.let(::pageOf) == page }
            .forEach { manager.cancel(it.tag, it.id) }
    }

    fun tapOf(intent: Intent?): Tap? {
        val link = intent?.getStringExtra(LINK) ?: return null
        val answer = if (intent.hasExtra(ANSWER)) intent.getBooleanExtra(ANSWER, false) else null
        val tag = intent.getStringExtra(REFERENCE) ?: link
        NotificationManagerCompat.from(ChatApp.instance).cancel(tag, 0)

        return Tap(link, intent.getStringExtra(REFERENCE), answer)
    }

    private fun opening(context: Context, link: String, reference: String?, answer: Boolean?): PendingIntent {
        val intent =
            Intent(context, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra(LINK, link)
                .putExtra(REFERENCE, reference)
        answer?.let { intent.putExtra(ANSWER, it) }
        val code = listOf(link, reference, answer).hashCode()

        return PendingIntent.getActivity(context, code, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    private fun channel(context: Context): String {
        val channel = NotificationChannel(CHANNEL, t("Notifications"), NotificationManager.IMPORTANCE_HIGH)
        context.getSystemService(NotificationManager::class.java).createNotificationChannel(channel)

        return CHANNEL
    }

    private suspend fun token(): String =
        suspendCancellableCoroutine { waiting ->
            FirebaseMessaging.getInstance().token.addOnCompleteListener {
                val problem = it.exception
                if (problem == null) waiting.resume(it.result) else waiting.resumeWithException(problem)
            }
        }
}
