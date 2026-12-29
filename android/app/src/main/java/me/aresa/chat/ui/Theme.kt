package me.aresa.chat.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import me.aresa.chat.R

@Immutable
data class Colors(
    val canvas: Color,
    val background: Color,
    val card: Color,
    val text: Color,
    val muted: Color,
    val fill: Color,
    val line: Color,
    /** Edges of fields and the pale part of a bar. */
    val edge: Color,
    val primary: Color,
    val onPrimary: Color,
    val brand: Color,
    val onBrand: Color,
    val brandSoft: Color,
    val brandMid: Color,
    val mark: Color,
    val bad: Color,
    val badSoft: Color,
    val attn: Color,
    val attnSoft: Color,
    val good: Color,
    val goodSoft: Color,
    val shade: Color,
    /** The lines and parts of a chart. */
    val series: List<Color>,
)

private val light =
    Colors(
        canvas = Color(0xFFF3F3F5),
        background = Color(0xFFFFFFFF),
        card = Color(0xFFFFFFFF),
        text = Color(0xFF18181C),
        muted = Color(0xFF5F5F6A),
        fill = Color(0xFFE9E9ED),
        line = Color(0xFFE8E8EC),
        edge = Color(0xFFDCDCE2),
        primary = Color(0xFF18181C),
        onPrimary = Color(0xFFFFFFFF),
        brand = Color(0xFF2B59F5),
        onBrand = Color(0xFFFFFFFF),
        brandSoft = Color(0xFFEAF0FF),
        brandMid = Color(0xFFB9CAFD),
        mark = Color(0xFFD9E4FF),
        bad = Color(0xFFC9302C),
        badSoft = Color(0xFFFDEEED),
        attn = Color(0xFFB34700),
        attnSoft = Color(0xFFFFF0E2),
        good = Color(0xFF0B7A4B),
        goodSoft = Color(0xFFE3F5EC),
        shade = Color(0x5214141E),
        series =
            listOf(0xFF2B59F5, 0xFFEB6834, 0xFF1BAA7A, 0xFFEDA100, 0xFF8A5CF0, 0xFFE87BA4).map { Color(it) },
    )

private val dark =
    Colors(
        canvas = Color(0xFF0C0C0E),
        background = Color(0xFF141416),
        card = Color(0xFF1B1B1E),
        text = Color(0xFFECECEF),
        muted = Color(0xFFA0A0AB),
        fill = Color(0xFF26262B),
        line = Color(0xFF29292E),
        edge = Color(0xFF3A3A41),
        primary = Color(0xFFF2F2F4),
        onPrimary = Color(0xFF141416),
        brand = Color(0xFF86A5FF),
        onBrand = Color(0xFF0D1330),
        brandSoft = Color(0xFF1E2847),
        brandMid = Color(0xFF3B4F91),
        mark = Color(0xFF2C3C70),
        bad = Color(0xFFFF918A),
        badSoft = Color(0xFF3B1F1E),
        attn = Color(0xFFFFB27A),
        attnSoft = Color(0xFF3A2716),
        good = Color(0xFF5FD3A0),
        goodSoft = Color(0xFF15332A),
        shade = Color(0x99000000),
        series =
            listOf(0xFF5B84FF, 0xFFE76624, 0xFF12A06F, 0xFFD28E05, 0xFF9887EF, 0xFFE24D8B).map { Color(it) },
    )

private val LocalColors = staticCompositionLocalOf { light }

val colors: Colors
    @Composable get() = LocalColors.current

val Geist =
    FontFamily(
        Font(R.font.geist_regular, FontWeight.Normal),
        Font(R.font.geist_medium, FontWeight.Medium),
        Font(R.font.geist_semibold, FontWeight.SemiBold),
    )

val Mono = FontFamily(Font(R.font.jetbrains_mono))

private const val WIDE = 840

/** A tablet on its side has room for the list and the chat together. */
val isWide: Boolean
    @Composable get() = LocalWindowInfo.current.containerDpSize.width.value >= WIDE

@Composable
fun Theme(content: @Composable () -> Unit) {
    val isDark = isSystemInDarkTheme()
    val own = if (isDark) dark else light
    val scheme =
        (if (isDark) darkColorScheme() else lightColorScheme()).copy(
            primary = own.brand,
            onPrimary = own.onBrand,
            background = own.canvas,
            surface = own.card,
            surfaceContainerLow = own.canvas,
            onSurface = own.text,
            onSurfaceVariant = own.muted,
            onBackground = own.text,
        )

    MaterialTheme(colorScheme = scheme) {
        CompositionLocalProvider(LocalColors provides own, LocalContentColor provides own.text, content = content)
    }
}
