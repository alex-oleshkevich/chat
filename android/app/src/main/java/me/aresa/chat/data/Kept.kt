package me.aresa.chat.data

import android.content.Context
import android.content.SharedPreferences
import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.remember
import androidx.core.content.edit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.encodeToString

/** What a person has chosen and ticked on this device. It is still there after the app is opened again. */
object Kept {
    private var place: SharedPreferences? = null
    private val values = mutableStateMapOf<String, String>()

    fun begin(context: Context) {
        val found = context.getSharedPreferences("kept", Context.MODE_PRIVATE)
        place = found
        found.all.forEach { (key, value) -> values[key] = "$value" }
    }

    fun read(key: String) = values[key]

    fun write(key: String, value: String) {
        values[key] = value
        place?.edit { putString(key, value) }
    }

    /** Is on the disk when it comes back, even if the app is killed right after. */
    suspend fun keep(key: String, value: String) {
        values[key] = value
        withContext(Dispatchers.IO) { place?.edit(commit = true) { putString(key, value) } }
    }

    fun forget(key: String) {
        values.remove(key)
        place?.edit { remove(key) }
    }

    inline fun <reified T> get(key: String, initial: T): T =
        read(key)?.let { runCatching { Api.json.decodeFromString<T>(it) }.getOrNull() } ?: initial

    inline fun <reified T> set(key: String, value: T) = write(key, Api.json.encodeToString(value))

    /** The next person must not find it. */
    fun clear() {
        values.clear()
        place?.edit { clear() }
    }
}

class KeptValue<T>(val value: T, val set: (T) -> Unit) {
    operator fun component1() = value

    operator fun component2() = set
}

@Composable
inline fun <reified T> kept(key: String, initial: T): KeptValue<T> {
    val text = Kept.read(key)
    val value = remember(key, text) { Kept.get(key, initial) }

    return KeptValue(value) { Kept.set(key, it) }
}
