package me.aresa.chat.cards

import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import androidx.core.graphics.toColorInt
import kotlinx.serialization.Serializable
import me.aresa.chat.R
import me.aresa.chat.data.Words.t
import me.aresa.chat.ui.Button
import me.aresa.chat.ui.Kind
import me.aresa.chat.ui.Mono
import me.aresa.chat.ui.Size
import me.aresa.chat.ui.Txt
import me.aresa.chat.ui.Weight
import me.aresa.chat.ui.follow

@Composable
fun Palette(data: PaletteData) {
    val (copied, copy) = copying()
    val css =
        data.colors
            .mapIndexed { index, paint -> "--color-${index + 1}: ${paint.hex}; /* ${paint.name} */" }
            .joinToString("\n")
    val isCopied = copied == css

    Shell {
        Head(data.title, t("Press a color to copy it"))
        for ((name, hex) in data.colors) {
            val color = Color(hex.toColorInt())
            // Black or white, whichever is easier to read on this color.
            val ink = if (color.luminance() > 0.179f) Color.Black else Color.White
            Beside(
                modifier =
                    Modifier
                        .fillMaxWidth()
                        .background(color)
                        .clickable(role = Role.Button) { copy(hex) }
                        .heightIn(min = 58.dp)
                        .padding(horizontal = 18.dp),
            ) {
                Txt(name, Modifier.weight(1f), weight = Weight.MEDIUM, color = ink, lines = 1)
                Txt(if (copied == hex) t("Copied") else hex, size = Size.SMALL, color = ink, family = Mono)
            }
        }
        Part {
            Wrapped {
                Button(
                    if (isCopied) t("Copied") else t("Copy for CSS"),
                    kind = Kind.PLAIN,
                    icon = if (isCopied) R.drawable.check else R.drawable.copy,
                    small = true,
                ) { copy(css) }
            }
        }
    }
}

@Serializable
private data class Edited(val subject: String, val text: String)

@Composable
fun Letter(data: LetterData) {
    val (title, to, versions) = data
    val context = LocalContext.current
    val (copied, copy) = copying()
    var chosen by remember { mutableIntStateOf(0) }
    val (edited, setEdited) = cardState(emptyMap<Int, Edited>())
    val given = versions[chosen]
    val letter = edited[chosen] ?: Edited(given.subject.orEmpty(), given.text)
    val write = { next: Edited -> setEdited(edited + (chosen to next)) }
    val isCopied = copied == letter.text

    Shell {
        Head(title, to?.let { t("To: :name", "name" to it) })
        Body(10.dp) {
            if (versions.size > 1) {
                Choices(versions.mapIndexed { index, version -> index to version.name }, chosen, t("Tone")) { chosen = it }
            }
            if (given.subject != null) {
                Typed(letter.subject, t("Subject")) { write(letter.copy(subject = it)) }
            }
            Typed(letter.text, t("Text"), Modifier.heightIn(min = 128.dp), isLong = true) { write(letter.copy(text = it)) }
        }
        Part {
            Wrapped {
                Button(
                    if (isCopied) t("Copied") else t("Copy"),
                    icon = if (isCopied) R.drawable.check else R.drawable.copy,
                    small = true,
                ) { copy(letter.text) }
                Button(t("Open in the mail"), kind = Kind.PLAIN, icon = R.drawable.mail, small = true) {
                    val address = to?.takeIf { '@' in it }.orEmpty()
                    context.follow("mailto:${Uri.encode(address)}?subject=${Uri.encode(letter.subject)}&body=${Uri.encode(letter.text)}")
                }
            }
        }
    }
}
