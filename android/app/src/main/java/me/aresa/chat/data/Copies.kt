package me.aresa.chat.data

import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.util.UUID

/** Files another app may show at once. The rest could run something, like an app or a web page, so a person only sends them on. */
private val READABLE =
    Regex(
        "text/(plain|csv|comma-separated-values|markdown|rtf)|application/(pdf|rtf|msword|vnd\\.ms-(excel|powerpoint)|" +
            "vnd\\.openxmlformats-officedocument\\..+|vnd\\.oasis\\.opendocument\\..+)",
    )

fun isReadable(mime: String) = READABLE.matches(mime)

data class Picked(val file: File, val name: String, val mime: String)

/** Copies of things of the person on this device. All of them go away when the person leaves. */
class Copies(private val context: Context) {
    private val place get() = File(context.cacheDir, "copies")

    fun at(key: String, name: String): File {
        val plain = name.replace(Regex("""[/\\]"""), " ").trimStart('.', ' ')

        return File(File(place, key).apply { mkdirs() }, plain.ifEmpty { "file" })
    }

    fun fresh(name: String) = at(UUID.randomUUID().toString(), name)

    fun drop() {
        place.deleteRecursively()
    }

    /** The address other apps may read the file by. */
    fun addressOf(file: File): Uri = FileProvider.getUriForFile(context, "${context.packageName}.files", file)

    suspend fun take(address: Uri): Picked =
        withContext(Dispatchers.IO) {
            val resolver = context.contentResolver
            val mime = resolver.getType(address)
            val name = resolver.nameOf(address) ?: "file"
            val copy = fresh(name)
            resolver.openInputStream(address)?.use { from -> copy.outputStream().use { from.copyTo(it) } }
            Picked(copy, name, mime ?: mimeOf(name))
        }

    fun share(file: File) {
        val address = addressOf(file)
        val sending =
            Intent(Intent.ACTION_SEND)
                .setType(mimeOf(file.name))
                .putExtra(Intent.EXTRA_STREAM, address)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        sending.clipData = android.content.ClipData.newRawUri(null, address)
        context.startActivity(Intent.createChooser(sending, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    /** Opens a document in another app, or offers to send the file when that is not possible. */
    suspend fun openFile(uid: String, name: String) {
        val file = Api.download("/files/$uid?download=true", at(uid, name))
        val mime = mimeOf(file.name)
        if (!isReadable(mime)) return share(file)
        val viewing =
            Intent(Intent.ACTION_VIEW)
                .setDataAndType(addressOf(file), mime)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        tried { context.startActivity(viewing) }.onFailure { share(file) }
    }

    suspend fun shareFile(uid: String, name: String) = share(Api.download("/files/$uid?download=true", at(uid, name)))

    suspend fun shareAnswer(chat: String, id: Long, format: String) =
        share(Api.download("/chats/$chat/messages/$id/download?format=$format", at(chat, "answer-$id.$format")))
}

private fun ContentResolver.nameOf(address: Uri): String? =
    query(address, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
        if (it.moveToFirst()) it.getString(0) else null
    }
