package me.aresa.chat.ui

import android.content.Context
import android.content.Intent
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.core.net.toUri
import androidx.navigation.NavHostController
import kotlinx.serialization.Serializable
import me.aresa.chat.data.chatOf

@Serializable
object HomePlace

@Serializable
data class NewPlace(val folder: Long? = null, val file: String? = null, val name: String = "")

@Serializable
data class ChatPlace(val uid: String, val talk: Boolean = false, val at: Long? = null)

@Serializable
data class WebPlace(val path: String, val title: String = "")

@Serializable
object AccountPlace

@Serializable
object AccessPlace

/** The site has a page of it too, but that one knows only the browser it was signed in with. */
const val ACCESS = "/settings/access"

enum class Tab { CHATS, LIBRARY }

val LocalNav = staticCompositionLocalOf<Nav> { error("There is no way to other screens here") }

class Nav(val controller: NavHostController) {
    var tab by mutableStateOf(Tab.CHATS)
        private set
    var isStarred by mutableStateOf(false)

    /** Grows when a new chat is asked for again, so that its page begins anew. */
    var beginnings by mutableIntStateOf(0)
        private set

    /** Stands on the way out of a page that may have work not saved yet, and lets the person through after asking. */
    var guard: ((() -> Unit) -> Unit)? = null

    private fun leaving(way: () -> Unit) = guard?.invoke(way) ?: way()

    fun open(tab: Tab, isStarred: Boolean = false) =
        leaving {
            this.tab = tab
            this.isStarred = isStarred
            controller.popBackStack(HomePlace, inclusive = false)
        }

    fun begin(folder: Long? = null, file: String? = null, name: String = "") =
        leaving {
            beginnings += 1
            controller.navigate(NewPlace(folder, file, name)) { popUpTo(HomePlace) }
        }

    fun chat(uid: String, talk: Boolean = false, at: Long? = null) =
        leaving { controller.navigate(ChatPlace(uid, talk, at)) { popUpTo(HomePlace) } }

    fun page(path: String, title: String = "") = leaving { controller.navigate(WebPlace(path, title)) }

    fun account() = leaving { controller.navigate(AccountPlace) { launchSingleTop = true } }

    fun back() {
        if (!controller.popBackStack()) home()
    }

    fun home() = open(Tab.CHATS)

    /** Opens an address of the website: on a screen of the app when there is one, and otherwise as a page. */
    fun go(link: String, title: String = "") {
        val chat = chatOf(link)
        when {
            chat != null -> chat(chat.uid, at = chat.message)
            link == "/" -> home()
            link == "/library" -> open(Tab.LIBRARY)
            link.toUri().path == ACCESS -> leaving { controller.navigate(AccessPlace) { launchSingleTop = true } }
            else -> page(link, title)
        }
    }
}

private val OUTSIDE = Regex("^(https?:|mailto:|tel:)", RegexOption.IGNORE_CASE)

/** The words of a model must not open other apps by addresses of their own. */
fun Context.follow(address: String) {
    if (OUTSIDE.containsMatchIn(address)) {
        runCatching { startActivity(Intent(Intent.ACTION_VIEW, address.toUri()).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }
}
