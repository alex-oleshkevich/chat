package me.aresa.chat.ui

import android.Manifest
import android.content.Intent
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts.RequestPermission
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import me.aresa.chat.R
import me.aresa.chat.data.Me
import me.aresa.chat.data.Words.t
import me.aresa.chat.push.Push

private class Place(val icon: Int, val title: String, val path: String)

private fun placesOf(me: Me) =
    listOf(
        listOf(
            Place(R.drawable.user, t("Profile and look"), "/settings"),
            Place(R.drawable.lock, t("Sign-in and security"), "/settings/access"),
            Place(R.drawable.gauge, t("Plan"), "/settings/plan"),
            Place(R.drawable.bell, t("Notifications"), "/settings/notifications"),
        ),
        listOfNotNull(
            Place(R.drawable.sparkles, t("Models"), "/settings/models"),
            Place(R.drawable.key_round, t("My own keys"), "/settings/keys").takeIf { me.ownKeysOpen },
            Place(R.drawable.square_slash, t("Skills"), "/skills"),
            Place(R.drawable.plug, t("Connections"), "/connections"),
            Place(R.drawable.palette, t("Brand"), "/settings/brand"),
            Place(R.drawable.brain, t("Memory"), "/settings/memory"),
            Place(R.drawable.repeat, t("Tasks"), "/loops"),
        ),
        listOfNotNull(
            Place(R.drawable.users, t("People"), "/team").takeIf { me.workspace.role != "member" },
            Place(R.drawable.archive, t("Archive"), "/archive"),
            Place(R.drawable.download, t("Your data"), "/settings/data"),
        ),
    )

@Composable
fun Account(me: Me) {
    val nav = LocalNav.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var isLeaving by remember { mutableStateOf(false) }
    val register = {
        scope.launch {
            attempt {
                if (Push.register()) {
                    Toaster.show(t("Notifications work."))
                } else {
                    Toaster.show(t("Allow notifications in the settings of the phone."), t("Open")) {
                        context.startActivity(
                            Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName),
                        )
                    }
                }
            }
        }
        Unit
    }
    val allow = rememberLauncherForActivityResult(RequestPermission()) { register() }

    Column(Modifier.fillMaxSize()) {
        Header(t("Settings"))
        Box(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).navigationBarsPadding(), Alignment.TopStart) {
            Column(Modifier.widthIn(max = 640.dp).padding(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 24.dp), Arrangement.spacedBy(14.dp)) {
                Card {
                    Row(Modifier.padding(16.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
                        Face(me.user.name)
                        Column(Modifier.weight(1f)) {
                            Txt(me.user.name, weight = Weight.MEDIUM)
                            Txt(me.user.email, size = Size.SMALL, color = colors.muted, lines = 1)
                        }
                    }
                }
                if (!me.plan.ownKeys) PlanCard(me.plan)
                for (group in placesOf(me)) {
                    Card {
                        group.forEachIndexed { index, place ->
                            if (index > 0) Rule(48.dp)
                            ListRow(place.title, icon = place.icon, end = { Onward() }) { nav.go(place.path, place.title) }
                        }
                    }
                }
                Card {
                    if (Push.isPossible) {
                        ListRow(t("Notify me on this phone"), icon = R.drawable.bell) {
                            if (Build.VERSION.SDK_INT >= 33 && !Push.isAllowed(context)) {
                                allow.launch(Manifest.permission.POST_NOTIFICATIONS)
                            } else {
                                register()
                            }
                        }
                        Rule(48.dp)
                    }
                    ListRow(
                        t("Sign out"),
                        icon = R.drawable.log_out,
                        color = colors.bad,
                        enabled = !isLeaving,
                        end = { if (isLeaving) Spinner(18.dp) },
                    ) {
                        scope.launch {
                            isLeaving = true
                            leave()
                            isLeaving = false
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun PlanCard(plan: Me.Plan) {
    val isNear = plan.percent >= 80
    Card {
        Column(Modifier.padding(16.dp), Arrangement.spacedBy(8.dp)) {
            Row {
                Txt(plan.name ?: t("Trial"), Modifier.weight(1f), weight = Weight.MEDIUM)
                Txt("${plan.percent} %", color = if (isNear) colors.attn else colors.muted)
            }
            Box(Modifier.fillMaxWidth().height(6.dp).background(colors.fill, CircleShape)) {
                Box(
                    Modifier
                        .fillMaxWidth((plan.percent / 100f).coerceIn(0f, 1f))
                        .height(6.dp)
                        .background(if (isNear) colors.attn else colors.brand, CircleShape),
                )
            }
        }
    }
}
