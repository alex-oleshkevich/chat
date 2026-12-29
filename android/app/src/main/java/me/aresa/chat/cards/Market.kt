package me.aresa.chat.cards

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import me.aresa.chat.R
import me.aresa.chat.data.Words
import me.aresa.chat.data.Words.t
import me.aresa.chat.data.cash
import me.aresa.chat.data.currencyName
import me.aresa.chat.data.noonOf
import me.aresa.chat.data.num
import me.aresa.chat.data.written
import me.aresa.chat.ui.IconButton
import me.aresa.chat.ui.Size
import me.aresa.chat.ui.Txt
import me.aresa.chat.ui.colors
import java.text.NumberFormat
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.log10

private fun dayName(date: String) = written(noonOf(date), "dMMMy")

/** Enough digits to see a change, whether a coin costs thousands or a part of a cent. */
private fun exact(value: Double): String {
    val size = floor(log10(abs(value).takeIf { it > 0 } ?: 1.0)).toInt()

    return NumberFormat
        .getNumberInstance(Words.locale)
        .apply {
            minimumFractionDigits = 2
            maximumFractionDigits = (4 - size).coerceIn(2, 10)
        }.format(value)
}

private fun signed(change: Double) = "${if (change < 0) "−" else "+"}${num(abs(change), 2)}"

@Composable
private fun History(history: List<Rate>, format: (Double) -> String) {
    var period by remember { mutableIntStateOf(92) }
    val shown = history.takeLast(period)
    val change = (shown.last().rate / shown.first().rate - 1) * 100
    val isDown = change < 0

    Body(16.dp) {
        Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
            Row(Modifier.weight(1f)) {
                Choices(listOf(7 to t("Week"), 31 to t("Month"), 92 to t("3 months"), 366 to t("Year")), period, t("Period")) { period = it }
            }
            Shift(
                if (isDown) R.drawable.arrow_down_right else R.drawable.arrow_up_right,
                "${signed(change)}%",
                if (isDown) colors.bad else colors.good,
                16.dp,
            )
        }
        Plot(
            t("How it changed"),
            shown.map { written(noonOf(it.date), "dMMM") },
            listOf(Series(t("Rate"), shown.map { it.rate })),
            Look.LINE,
            format = format,
        )
    }
}

@Composable
fun Rates(data: RatesData) {
    var isTurned by remember { mutableStateOf(false) }
    var given by remember { mutableStateOf(plain(data.amount)) }
    val (from, to) = if (isTurned) data.quote to data.base else data.base to data.quote
    val days = if (isTurned) data.history.map { it.copy(rate = 1 / it.rate) } else data.history
    val last = days.last()

    Shell {
        Column(Modifier.padding(18.dp), Arrangement.spacedBy(2.dp)) {
            Txt(t(":from to :to", "from" to currencyName(from), "to" to currencyName(to)), size = Size.SMALL, color = colors.muted)
            Big("1 $from = ${exact(last.rate)} $to", points = 24, lines = 1)
            Row(Modifier.padding(top = 14.dp), Arrangement.spacedBy(6.dp), Alignment.Bottom) {
                Column(Modifier.weight(1f), Arrangement.spacedBy(5.dp)) {
                    Txt(from, size = Size.SMALL, color = colors.muted)
                    Typed(given, from, isNumber = true) { given = digits(it, 14) }
                }
                IconButton(R.drawable.arrow_left_right, t("Swap")) { isTurned = !isTurned }
                Column(Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite }, Arrangement.spacedBy(5.dp)) {
                    Txt(to, size = Size.SMALL, color = colors.muted)
                    Outcome(num(numberOf(given) * last.rate, 2))
                }
            }
        }
        History(days, ::exact)
        Note(t("Rates of central banks on :date", "date" to dayName(last.date)))
    }
}

@Composable
fun Crypto(data: CryptoData) {
    val (coin, currency, history) = data
    val last = history.last()
    val dayAgo = history.getOrNull(history.lastIndex - 1) ?: last
    val money = { value: Double ->
        val digits =
            when {
                value >= 1000 -> 0
                value >= 1 -> 2
                else -> 5
            }
        cash(value, currency, digits)
    }

    Shell {
        Column(Modifier.padding(18.dp), Arrangement.spacedBy(14.dp)) {
            Column {
                Txt(t(":coin price", "coin" to coin), size = Size.SMALL, color = colors.muted)
                Big(money(last.rate), points = 30)
                val change = signed((last.rate / dayAgo.rate - 1) * 100)
                Txt(t(":change% since yesterday", "change" to change), size = Size.SMALL, color = colors.muted)
            }
            Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                val year = history.map { it.rate }
                for ((name, value) in listOf(t("Highest in a year") to year.max(), t("Lowest in a year") to year.min())) {
                    Between {
                        Txt(name, Modifier.weight(1f), Size.SMALL, color = colors.muted)
                        Num(money(value), size = Size.SMALL)
                    }
                }
            }
        }
        History(history, money)
        Note(t("Kraken, :date", "date" to dayName(last.date)))
    }
}
