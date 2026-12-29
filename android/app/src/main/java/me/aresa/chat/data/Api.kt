package me.aresa.chat.data

import android.os.LocaleList
import android.webkit.MimeTypeMap
import com.clerk.api.Clerk
import com.clerk.api.network.serialization.ClerkResult
import com.clerk.api.session.fetchToken
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.encodeToJsonElement
import me.aresa.chat.BuildConfig
import me.aresa.chat.data.Words.t
import okhttp3.Call
import okhttp3.Callback
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.asRequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** A problem in words a person can read. */
open class Problem(message: String) : Exception(message)

/** The plan or the monthly stop of an own key is used up. */
class OverProblem(message: String) : Problem(message)

/** Whatever was asked for is not there, or not for this person. */
class GoneProblem(message: String) : Problem(message)

private const val MOST_BYTES = 50L * 1024 * 1024

object Api {
    val SITE: String = BuildConfig.SITE
    val ROOT = "$SITE/api/v1"

    val json = Json {
        ignoreUnknownKeys = true
        coerceInputValues = true
        explicitNulls = false
    }

    val client: OkHttpClient =
        OkHttpClient
            .Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(120, TimeUnit.SECONDS)
            .writeTimeout(120, TimeUnit.SECONDS)
            // A new person gets the language of the phone.
            .addInterceptor { it.proceed(it.request().newBuilder().header("Accept-Language", LocaleList.getDefault().toLanguageTags()).build()) }
            // The server may write a brief for three minutes, and an earlier end would look like a lost connection.
            .addInterceptor {
                val isBrief = it.request().url.encodedPath.endsWith("/${ForkKind.BRIEF.path}")
                (if (isBrief) it.withReadTimeout(200, TimeUnit.SECONDS) else it).proceed(it.request())
            }.build()

    /** The stream of a chat is quiet for as long as nobody writes. */
    val listening: OkHttpClient = client.newBuilder().readTimeout(90, TimeUnit.SECONDS).build()

    suspend inline fun <reified T> get(path: String): T = json.decodeFromString(send("GET", path))

    suspend inline fun <reified T> ask(method: String, path: String, vararg body: Pair<String, Any?>): T =
        json.decodeFromString(send(method, path, *body))

    /** What is null is not sent at all. */
    suspend fun send(method: String, path: String, vararg body: Pair<String, Any?>): String {
        val content =
            when {
                body.isNotEmpty() -> body.toMap().toJson().toString().toRequestBody(JSON)
                method == "GET" || method == "DELETE" -> null
                else -> ByteArray(0).toRequestBody()
            }

        return read(Request.Builder().url(ROOT + path).method(method, content))
    }

    /** A file sent with a question goes away together with its chat when that is a temporary one. */
    suspend fun upload(file: File, name: String, mime: String, withQuestion: Boolean = false): FileCard {
        if (file.length() > MOST_BYTES) {
            throw Problem(t("The file is larger than 50 MB."))
        }
        val form =
            MultipartBody
                .Builder()
                .setType(MultipartBody.FORM)
                .addFormDataPart("file", name, file.asRequestBody(mime.toMediaTypeOrNull()))
        if (withQuestion) {
            form.addFormDataPart("with_question", "true")
        }

        return json.decodeFromString(post("/files", form.build()))
    }

    /** The words of a recording. */
    suspend fun hear(sound: File): String {
        val form =
            MultipartBody
                .Builder()
                .setType(MultipartBody.FORM)
                .addFormDataPart("audio", sound.name, sound.asRequestBody("audio/mp4".toMediaType()))
                .build()
        val answer = json.decodeFromString<JsonObject>(post("/voice", form))

        return (answer["text"] as? JsonPrimitive)?.contentOrNull.orEmpty().trim()
    }

    suspend fun download(path: String, to: File): File {
        val response = open(Request.Builder().url(ROOT + path))
        withContext(Dispatchers.IO) {
            response.use { answer -> to.outputStream().use { answer.body.byteStream().copyTo(it) } }
        }

        return to
    }

    /** The token lives for a minute, so every request takes a fresh one. */
    suspend fun token(): String? =
        when (val found = Clerk.session?.fetchToken()) {
            null -> null
            is ClerkResult.Success -> found.value.jwt
            is ClerkResult.Failure -> throw offline()
        }

    /** Pictures of the person open only with their token. */
    val pictures =
        Interceptor { chain ->
            val request = chain.request()
            val own = request.url.host == SITE.toHttpUrl().host && request.url.encodedPath.startsWith("/api/v1/")
            val token = if (own) kotlinx.coroutines.runBlocking { runCatching { token() }.getOrNull() } else null
            chain.proceed(if (token == null) request else request.newBuilder().bearer(token).build())
        }

    private suspend fun post(path: String, body: RequestBody) = read(Request.Builder().url(ROOT + path).post(body))

    private suspend fun read(request: Request.Builder): String {
        val response = open(request)

        return withContext(Dispatchers.IO) {
            try {
                response.use { it.body.string() }
            } catch (_: IOException) {
                throw offline()
            }
        }
    }

    private suspend fun open(request: Request.Builder): Response {
        token()?.let(request::bearer)
        val response =
            try {
                client.newCall(request.header("Accept", "application/json").build()).await()
            } catch (_: IOException) {
                throw offline()
            }
        if (!response.isSuccessful) {
            throw problemOf(response.code, withContext(Dispatchers.IO) { response.use { it.body.string() } })
        }

        return response
    }

    private suspend fun problemOf(status: Int, body: String): Problem {
        // A proxy in front of the server answers with a page.
        val said = runCatching { json.decodeFromString<JsonObject>(body)["message"] as? JsonPrimitive }.getOrNull()
        val message = said?.contentOrNull?.ifEmpty { null } ?: t("Something went wrong. Please try again.")

        return when (status) {
            401 -> {
                Clerk.auth.signOut()
                Problem(message)
            }

            402 -> OverProblem(message)
            403, 404 -> GoneProblem(message)
            else -> Problem(message)
        }
    }

    private fun offline() = Problem(t("No connection. Check the internet and try again."))
}

private val JSON = "application/json".toMediaType()

fun Request.Builder.bearer(token: String) = header("Authorization", "Bearer $token")

suspend fun Call.await(): Response =
    suspendCancellableCoroutine { waiting ->
        waiting.invokeOnCancellation { cancel() }
        enqueue(
            object : Callback {
                override fun onFailure(call: Call, e: IOException) {
                    if (waiting.isActive) waiting.resumeWithException(e)
                }

                override fun onResponse(call: Call, response: Response) {
                    waiting.resume(response) { _, unused, _ -> unused.close() }
                }
            },
        )
    }

fun Any?.toJson(): JsonElement =
    when (this) {
        null -> JsonNull
        is JsonElement -> this
        is Boolean -> JsonPrimitive(this)
        is Number -> JsonPrimitive(this)
        is Depth -> JsonPrimitive(name.lowercase())
        is Wish -> Api.json.encodeToJsonElement(this)
        is Map<*, *> -> JsonObject(filterValues { it != null }.entries.associate { (key, value) -> "$key" to value.toJson() })
        is Iterable<*> -> JsonArray(map { it.toJson() })
        else -> JsonPrimitive(toString())
    }

fun reason(problem: Throwable) =
    (problem as? Problem)?.message ?: t("Something went wrong. Please try again.")

/** Like runCatching, but a cancelled coroutine stays cancelled. */
inline fun <T> tried(work: () -> T): Result<T> =
    try {
        Result.success(work())
    } catch (stopped: CancellationException) {
        throw stopped
    } catch (problem: Exception) {
        Result.failure(problem)
    }

fun mimeOf(name: String) =
    MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.', "").lowercase())
        ?: "application/octet-stream"
