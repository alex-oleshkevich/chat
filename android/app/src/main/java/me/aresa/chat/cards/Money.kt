package me.aresa.chat.cards

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import me.aresa.chat.R
import me.aresa.chat.data.MEASURES
import me.aresa.chat.data.Words.t
import me.aresa.chat.data.Words.tn
import me.aresa.chat.data.cash
import me.aresa.chat.data.convert
import me.aresa.chat.data.num
import me.aresa.chat.data.precise
import me.aresa.chat.data.shortNum
import me.aresa.chat.data.unitName
import me.aresa.chat.ui.Card
import me.aresa.chat.ui.IconButton
import me.aresa.chat.ui.ListRow
import me.aresa.chat.ui.Sheet
import me.aresa.chat.ui.Sign
import me.aresa.chat.ui.Size
import me.aresa.chat.ui.Tick
import me.aresa.chat.ui.Txt
import me.aresa.chat.ui.Weight
import me.aresa.chat.ui.colors
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.pow
import kotlin.math.roundToInt

/** What is still owed after every year. */
fun owed(amount: Double, monthly: Double, rate: Double, years: Double): List<Double> =
    (1..ceil(years).toInt()).runningFold(amount) { owed, year ->
        val rest = (1..12).fold(owed) { left, _ -> max(0.0, left * (1 + rate) - monthly) }
        if (year >= years) 0.0 else rest
    }

fun payment(amount: Double, rate: Double, months: Int) =
    if (rate == 0.0) amount / months else amount * rate / (1 - (1 + rate).pow(-months))

@Composable
fun Loan(data: LoanData) {
    val currency = data.currency
    var amount by remember { mutableDoubleStateOf(data.amount) }
    var rate by remember { mutableDoubleStateOf(data.rate) }
    var years by remember { mutableDoubleStateOf(data.years) }
    val months = (years * 12).roundToInt().coerceAtLeast(1)
    val monthly = payment(amount, rate / 1200, months)
    val interest = monthly * months - amount
    val step = 10.0.pow(max(0.0, floor(log10(data.amount)) - 1))
    val leastYears = if (data.years < 5) 0.5 else 1.0

    Shell {
        Head(data.title)
        Column(Modifier.padding(horizontal = 18.dp), Arrangement.spacedBy(8.dp)) {
            Column(Modifier.semantics { liveRegion = LiveRegionMode.Polite }) {
                Txt(t("Every month"), size = Size.SMALL, color = colors.muted)
                Big(cash(monthly, currency, if (monthly >= 1000) 0 else 2))
            }
            Parted(amount, interest, colors.series[0], colors.series[1], 12)
            Legend(
                listOf(
                    t("The loan: :sum", "sum" to cash(amount, currency, 0)),
                    t("Interest: :sum", "sum" to cash(interest, currency, 0)),
                ),
            )
        }
        Column(Modifier.padding(horizontal = 18.dp, vertical = 16.dp), Arrangement.spacedBy(10.dp)) {
            Slide(t("Amount"), cash(amount, currency, 0), amount, step..ceil(data.amount * 2.5 / step) * step, step) { amount = it }
            Slide(t("Rate a year"), "${num(rate, 2)}%", rate, 0.0..max(20.0, ceil(data.rate * 1.5)), 0.1) { rate = it }
            Slide(
                t("Term"),
                if (years < 2 || years % 1 != 0.0) tn(months, ":count month", ":count months")
                else tn(years.toInt(), ":count year", ":count years"),
                years,
                leastYears..max(10.0, ceil(data.years * 1.6).coerceAtMost(50.0)),
                leastYears,
            ) { years = it }
        }
        Part(14.dp) {
            val label = t("Still to pay by the end of a year")
            val left = owed(amount, monthly, rate / 1200, years)
            Txt(label, size = Size.SMALL, color = colors.muted)
            Plot(
                label,
                left.indices.map { tn(it, ":count year", ":count years") },
                listOf(Series(t("Still to pay"), left)),
                Look.AREA,
                format = ::shortNum,
            )
        }
    }
}

@Composable
fun Split(data: SplitData) {
    val currency = data.currency
    var total by remember { mutableStateOf(plain(data.total)) }
    var people by remember { mutableIntStateOf(data.people.roundToInt().coerceAtLeast(1)) }
    var tip by remember { mutableDoubleStateOf(data.tip) }
    val sum = numberOf(total) * (1 + tip / 100)

    Shell {
        Head(data.title)
        Body {
            Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                val label = t("The bill, :currency", "currency" to currency)
                Txt(label, size = Size.SMALL, color = colors.muted)
                Typed(total, label, isNumber = true) { total = digits(it, 12) }
            }
            Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                Txt(t("Tip"), size = Size.SMALL, color = colors.muted)
                val tips = listOf(0.0, 10.0, 15.0, data.tip).distinct().sorted()
                Choices(tips.map { it to "${num(it, 1)}%" }, tip, t("Tip")) { tip = it }
            }
            Between {
                Txt(t("People"), Modifier.weight(1f), Size.SMALL, color = colors.muted)
                Stepper(t("People"), people) { people = it }
            }
            Column(
                Modifier
                    .fillMaxWidth()
                    .background(colors.fill, RoundedCornerShape(16.dp))
                    .padding(16.dp)
                    .semantics { liveRegion = LiveRegionMode.Polite },
            ) {
                Txt(t("From each"), size = Size.SMALL, color = colors.muted)
                Big(cash(sum / people, currency))
                Num(t(":sum together", "sum" to cash(sum, currency)), size = Size.SMALL, color = colors.muted)
            }
        }
    }
}

private enum class End { FROM, TO }

@Composable
fun Units(data: UnitsData) {
    val quantity = data.quantity
    var amount by remember { mutableStateOf(plain(data.amount)) }
    var from by remember { mutableStateOf(data.from) }
    var to by remember { mutableStateOf(data.to) }
    var choosing by remember { mutableStateOf<End?>(null) }
    val units = MEASURES[quantity].orEmpty().keys.toList()
    val result = { unit: String -> precise(convert(quantity, numberOf(amount), from, unit), 6) }

    Shell {
        Row(Modifier.padding(18.dp), Arrangement.spacedBy(4.dp)) {
            Column(Modifier.weight(1f), Arrangement.spacedBy(8.dp)) {
                Typed(amount, t("Amount"), isNumber = true) { amount = digits(it, 14, isSigned = true) }
                Pick(t("From"), from) { choosing = End.FROM }
            }
            IconButton(R.drawable.arrow_left_right, t("Swap")) { from = to.also { to = from } }
            Column(Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite }, Arrangement.spacedBy(8.dp)) {
                Outcome(result(to), colors.brandSoft, Weight.BOLD)
                Pick(t("To"), to) { choosing = End.TO }
            }
        }
        if (units.size > 2) {
            Part {
                for (unit in units - setOf(from, to)) {
                    Between(Modifier.padding(vertical = 4.dp)) {
                        Txt(unitName(unit), Modifier.weight(1f), Size.SMALL, color = colors.muted)
                        Num(result(unit), size = Size.SMALL)
                    }
                }
            }
        }
    }
    choosing?.let { end ->
        Sheet(if (end == End.FROM) t("From") else t("To"), { choosing = null }) {
            Card {
                for (unit in units) {
                    val isOn = unit == if (end == End.FROM) from else to
                    ListRow(unitName(unit), selected = isOn, end = { Tick(isOn) }) {
                        if (end == End.FROM) from = unit else to = unit
                        choosing = null
                    }
                }
            }
        }
    }
}

@Composable
private fun Pick(label: String, unit: String, onClick: () -> Unit) {
    val words = "$label: ${unitName(unit)}"
    Beside(
        6.dp,
        Modifier
            .clip(RoundedCornerShape(12.dp))
            .background(colors.fill)
            .clickable(role = Role.Button, onClick = onClick)
            .semantics { contentDescription = words }
            .heightIn(min = 44.dp)
            .padding(horizontal = 12.dp),
    ) {
        Txt(unitName(unit), Modifier.weight(1f), Size.SMALL, lines = 1)
        Sign(R.drawable.chevron_down, 16.dp, colors.muted)
    }
}
