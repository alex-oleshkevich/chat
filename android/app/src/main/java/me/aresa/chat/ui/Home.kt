package me.aresa.chat.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.activity.compose.BackHandler
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.toRoute
import androidx.navigation.NavDestination.Companion.hasRoute
import me.aresa.chat.R
import me.aresa.chat.data.Me
import me.aresa.chat.data.Store
import me.aresa.chat.data.Words.t

/** The room lists leave under themselves for the bar that floats over them. */
val BAR_ROOM = 112.dp

private class Section(val tab: Tab, val icon: Int, val name: String, val news: String?)

private fun sections() =
    listOf(
        Section(Tab.CHATS, R.drawable.message_square, t("Chats"), "/c/"),
        Section(Tab.TASKS, R.drawable.repeat, t("Tasks"), "/loops/"),
        Section(Tab.LIBRARY, R.drawable.library, t("Library"), null),
    )

@Composable
fun Home(me: Me) {
    val nav = LocalNav.current
    val rooms = rememberSaveableStateHolder()
    val wide = isWide
    BackHandler(nav.tab != Tab.CHATS) { nav.home() }

    Box(Modifier.fillMaxSize()) {
        rooms.SaveableStateProvider(nav.tab) {
            when (nav.tab) {
                // The list is already at the side of a tablet.
                Tab.CHATS -> if (wide) NewChat(me) else Chats(me)
                Tab.TASKS -> Tasks()
                Tab.LIBRARY -> Library()
            }
        }
        if (!wide) {
            TabBar(Modifier.align(Alignment.BottomCenter))
        }
    }
}

@Composable
private fun Chats(me: Me) {
    val nav = LocalNav.current
    Column(Modifier.fillMaxSize()) {
        PageTitle(t("Chats")) {
            Bell()
            val label = t("Settings")
            Box(Modifier.clip(CircleShape).clickable(role = Role.Button) { nav.account() }.semantics { contentDescription = label }.padding(4.dp)) {
                Face(me.user.name)
            }
        }
        ChatList(bottom = BAR_ROOM)
    }
}

@Composable
private fun TabBar(modifier: Modifier) {
    val nav = LocalNav.current
    Row(
        modifier.navigationBarsPadding().padding(horizontal = 14.dp).padding(bottom = 12.dp),
        Arrangement.spacedBy(10.dp),
        Alignment.CenterVertically,
    ) {
        Row(
            Modifier
                .weight(1f, fill = false)
                .widthIn(max = 440.dp)
                .floating(RoundedCornerShape(32.dp))
                .background(colors.card, RoundedCornerShape(32.dp))
                .padding(5.dp),
        ) {
            for (section in sections()) {
                val isOn = nav.tab == section.tab
                Column(
                    Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(27.dp))
                        .background(if (isOn) colors.fill else Color.Transparent)
                        .clickable(role = Role.Tab) { nav.open(section.tab) }
                        .semantics { selected = isOn }
                        .heightIn(min = 54.dp),
                    Arrangement.Center,
                    Alignment.CenterHorizontally,
                ) {
                    val color = if (isOn) colors.text else colors.muted
                    Box {
                        Sign(section.icon, 21.dp, color)
                        if (!isOn && section.news?.let(Store::isNews) == true) {
                            NewsDot(Modifier.align(Alignment.TopEnd))
                        }
                    }
                    Txt(section.name, Modifier.padding(top = 1.dp), Size.TINY, Weight.MEDIUM, color, 1)
                }
            }
        }
        IconButton(
            R.drawable.plus,
            t("New chat"),
            Modifier.size(58.dp),
            color = colors.onPrimary,
            back = colors.primary,
            raised = true,
        ) { nav.begin() }
    }
}

@Composable
fun Sidebar(me: Me) {
    val nav = LocalNav.current
    val entry by nav.controller.currentBackStackEntryAsState()
    val place = entry?.destination
    val current = if (place?.hasRoute<ChatPlace>() == true) entry?.toRoute<ChatPlace>()?.uid else null
    val isHome = place?.hasRoute<HomePlace>() == true

    Row(Modifier.width(300.dp).fillMaxHeight()) {
        Column(Modifier.weight(1f).statusBarsPadding().padding(top = 12.dp)) {
            Row(
                Modifier.padding(horizontal = 16.dp).padding(bottom = 10.dp),
                Arrangement.spacedBy(8.dp),
                Alignment.CenterVertically,
            ) {
                Txt(me.workspace.name, Modifier.weight(1f), weight = Weight.MEDIUM, lines = 1)
                Bell()
                IconButton(R.drawable.plus, t("New chat"), color = colors.onPrimary, back = colors.primary) { nav.begin() }
            }
            Column(Modifier.padding(horizontal = 8.dp).padding(bottom = 12.dp)) {
                SidePlace(R.drawable.repeat, t("Tasks"), isHome && nav.tab == Tab.TASKS, Store.isNews("/loops/")) {
                    nav.open(Tab.TASKS)
                }
                SidePlace(R.drawable.library, t("Library"), isHome && nav.tab == Tab.LIBRARY && !nav.isStarred) {
                    nav.open(Tab.LIBRARY)
                }
                SidePlace(R.drawable.star, t("Favorites"), isHome && nav.tab == Tab.LIBRARY && nav.isStarred) {
                    nav.open(Tab.LIBRARY, isStarred = true)
                }
            }
            ChatList(Modifier.weight(1f), current)
            Rule(0.dp)
            Row(
                Modifier
                    .clickable(role = Role.Button) { nav.account() }
                    .navigationBarsPadding()
                    .padding(horizontal = 16.dp, vertical = 12.dp),
                Arrangement.spacedBy(10.dp),
                Alignment.CenterVertically,
            ) {
                Face(me.user.name)
                Txt(me.user.name, Modifier.weight(1f), weight = Weight.MEDIUM, lines = 1)
                if (!me.plan.ownKeys) {
                    val label = t(":percent % of the plan is used", "percent" to me.plan.percent)
                    val isNear = me.plan.percent >= 80
                    Txt(
                        "${me.plan.percent} %",
                        Modifier.semantics { contentDescription = label },
                        Size.SMALL,
                        if (isNear) Weight.MEDIUM else Weight.NORMAL,
                        if (isNear) colors.attn else colors.muted,
                    )
                }
            }
        }
        Box(Modifier.width(0.7.dp).fillMaxHeight().background(colors.line))
    }
}

@Composable
private fun SidePlace(icon: Int, name: String, isOn: Boolean, isNews: Boolean = false, onClick: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(if (isOn) colors.fill else Color.Transparent)
            .clickable(role = Role.Button, onClick = onClick)
            .semantics { selected = isOn }
            .heightIn(min = 44.dp)
            .padding(horizontal = 12.dp),
        Arrangement.spacedBy(12.dp),
        Alignment.CenterVertically,
    ) {
        Sign(icon, 18.dp, colors.muted)
        Txt(name, Modifier.weight(1f), weight = if (isOn) Weight.MEDIUM else Weight.NORMAL)
        if (isNews) NewsDot()
    }
}

/** The name of a page in large letters. */
@Composable
fun PageTitle(title: String, end: @Composable RowScope.() -> Unit = {}) {
    Row(
        Modifier.fillMaxWidth().statusBarsPadding().heightIn(min = 70.dp).padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 12.dp),
        Arrangement.spacedBy(8.dp),
        Alignment.CenterVertically,
    ) {
        Heading(title, Modifier.weight(1f), Size.DISPLAY, lines = 1)
        end()
    }
}

/** The way back, the name in the middle and what can be done here. */
@Composable
fun Header(title: String, detail: String? = null, end: (@Composable () -> Unit)? = null) {
    val nav = LocalNav.current
    val wide = isWide
    Row(
        Modifier.fillMaxWidth().statusBarsPadding().padding(start = 12.dp, end = 12.dp, top = 6.dp, bottom = 8.dp),
        Arrangement.spacedBy(8.dp),
        Alignment.CenterVertically,
    ) {
        if (wide) {
            Box(Modifier.width(4.dp))
        } else {
            IconButton(R.drawable.chevron_left, t("Back"), raised = true) { nav.back() }
        }
        Column(Modifier.weight(1f), horizontalAlignment = if (wide) Alignment.Start else Alignment.CenterHorizontally) {
            Heading(title, size = Size.BODY, weight = Weight.MEDIUM, lines = 1, align = TextAlign.Center)
            if (!detail.isNullOrEmpty()) {
                Txt(detail, size = Size.TINY, color = colors.muted, lines = 1)
            }
        }
        if (end == null) Box(Modifier.size(44.dp)) else end()
    }
}
