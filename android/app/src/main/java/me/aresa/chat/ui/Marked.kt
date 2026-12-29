package me.aresa.chat.ui

import androidx.compose.runtime.Composable
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle

private val SIGNS = Regex("""\]\([^)]*\)?|[*_`#\[\]|]+""")
private val SPACES = Regex("""\s+""")

/** The server puts the found words between two control characters. */
@Composable
fun marked(text: String): AnnotatedString {
    val style = SpanStyle(color = colors.text, fontWeight = FontWeight.Medium)
    val pieces = text.replace(SIGNS, "").replace(SPACES, " ").split('\u0002')

    return buildAnnotatedString {
        append(pieces.first())
        for (piece in pieces.drop(1)) {
            withStyle(style) { append(piece.substringBefore('\u0003')) }
            append(piece.substringAfter('\u0003', ""))
        }
    }
}
