package me.aresa.chat.ui

import android.net.Uri
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import me.aresa.chat.R
import me.aresa.chat.data.Api
import me.aresa.chat.data.Store
import me.aresa.chat.data.Task
import me.aresa.chat.data.Words.t
import me.aresa.chat.data.capital
import me.aresa.chat.data.describe
import me.aresa.chat.data.reason

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Tasks() {
    val nav = LocalNav.current
    val scope = rememberCoroutineScope()
    var isPulled by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { Store.tasks.refresh() }
    val tasks = Store.tasks.data
    val problem = Store.tasks.problem

    Column(Modifier.fillMaxSize()) {
        PageTitle(t("Tasks")) {
            Button(t("New task"), icon = R.drawable.plus, small = true) { nav.page("/loops/new", t("New task")) }
        }
        PullToRefreshBox(
            isPulled,
            {
                scope.launch {
                    isPulled = true
                    Store.tasks.refresh().join()
                    isPulled = false
                }
            },
        ) {
            LazyColumn(
                Modifier.fillMaxSize(),
                contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = BAR_ROOM),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                when {
                    !tasks.isNullOrEmpty() -> items(tasks, { it.uid }) { TaskCard(it) }
                    problem != null -> item { Nothing(R.drawable.repeat, reason(problem)) }
                    tasks == null -> item { Waiting() }
                    else -> item { NoTasks() }
                }
            }
        }
    }
}

@Composable
private fun TaskCard(task: Task) {
    val nav = LocalNav.current
    val scope = rememberCoroutineScope()
    var turning by remember { mutableStateOf<Boolean?>(null) }

    Card(Modifier.widthIn(max = 720.dp)) {
        Row(Modifier.clickable(role = Role.Button) { nav.page("/loops/${task.uid}", task.title) }.padding(16.dp), Arrangement.spacedBy(12.dp)) {
            Column(Modifier.weight(1f), Arrangement.spacedBy(3.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Txt(
                        task.title,
                        Modifier.weight(1f, fill = false),
                        weight = Weight.BOLD,
                        color = if (task.state == "paused") colors.muted else colors.text,
                        lines = 2,
                    )
                    if (Store.isNews("/loops/${task.uid}")) NewsDot()
                }
                Last(task)
                Txt(
                    (if (task.state == "paused") t("off") else describe(task.cadence)).capital(),
                    size = Size.SMALL,
                    color = colors.muted,
                )
            }
            Toggle(turning ?: (task.state == "on"), task.title, turning == null) { isOn ->
                scope.launch {
                    turning = isOn
                    attempt { Api.send("PUT", "/loops/${task.uid}/state", "on" to isOn) }
                    Store.tasks.refresh().join()
                    turning = null
                }
            }
        }
    }
}

@Composable
private fun Last(task: Task) {
    when {
        task.last == "running" ->
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                Spinner(16.dp, colors.brand)
                Txt(t("Preparing a new result"))
            }

        task.state == "stopped" -> Txt(t("Turned off after two failures in a row"), color = colors.bad)
        task.last == "failed" -> Txt(t("It did not work last time"), color = colors.bad)
        !task.gist.isNullOrEmpty() -> Txt(task.gist, color = colors.muted, lines = 2)
    }
}

@Composable
private fun NoTasks() {
    val nav = LocalNav.current
    val ideas =
        listOf(
            t("Every Monday at 9 collect the news about electric cars and send me the main points"),
            t("Every day look at this page and tell me if the price changes"),
            t("On the first day of the month remind me what to pay and ask for receipts"),
        )
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Nothing(R.drawable.repeat, t("Let it repeat without you"))
        for (idea in ideas) {
            Card(Modifier.widthIn(max = 720.dp)) {
                Txt(
                    idea,
                    Modifier.clickable(role = Role.Button) { nav.page("/loops/new?text=${Uri.encode(idea)}", t("New task")) }.padding(16.dp),
                )
            }
        }
    }
}
