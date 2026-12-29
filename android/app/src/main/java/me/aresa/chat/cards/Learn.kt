package me.aresa.chat.cards

import android.speech.tts.TextToSpeech
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import me.aresa.chat.R
import me.aresa.chat.data.Words.t
import me.aresa.chat.data.Words.tn
import me.aresa.chat.sound.Speaker
import me.aresa.chat.ui.Button
import me.aresa.chat.ui.IconButton
import me.aresa.chat.ui.Kind
import me.aresa.chat.ui.Sign
import me.aresa.chat.ui.Size
import me.aresa.chat.ui.Txt
import me.aresa.chat.ui.Weight
import me.aresa.chat.ui.colors
import java.util.Locale

@Composable
fun Quiz(data: QuizData) {
    val (title, questions) = data
    val (answers, setAnswers) = cardState(emptyList<Int>())
    var at by remember { mutableIntStateOf(answers.size) }
    val question = questions.getOrNull(at)
    val right = answers.zip(questions).count { (answer, asked) -> answer == asked.right }

    Shell {
        if (question == null) {
            val share = right.toDouble() / questions.size
            Head(title)
            Column(
                Modifier.fillMaxWidth().padding(start = 18.dp, end = 18.dp, bottom = 22.dp),
                Arrangement.spacedBy(14.dp),
                Alignment.CenterHorizontally,
            ) {
                Ring(listOf(Share(share, colors.brand)), 148.dp) {
                    Big(t(":number of :total", "number" to right, "total" to questions.size), points = 26)
                }
                Txt(
                    when {
                        right == questions.size -> t("Everything is right!")
                        share >= 0.6 -> t("Good, a little is left")
                        else -> t("Worth going over once more")
                    },
                    weight = Weight.MEDIUM,
                )
                Button(t("Again"), kind = Kind.PLAIN, icon = R.drawable.rotate_ccw, small = true) {
                    setAnswers(emptyList())
                    at = 0
                }
            }
            return@Shell
        }

        val given = answers.getOrNull(at)
        Head(title) {
            Num(t(":number of :total", "number" to at + 1, "total" to questions.size), size = Size.SMALL, color = colors.muted)
        }
        Progress(answers.size.toFloat() / questions.size, t("Answered"))
        Body(9.dp, 18.dp) {
            Txt(question.question, Modifier.padding(bottom = 4.dp), weight = Weight.MEDIUM)
            question.options.forEachIndexed { index, option ->
                Option(option, given != null, given != null && index == question.right, index == given && given != question.right) {
                    setAnswers(answers + index)
                }
            }
            if (given != null) {
                Column(
                    Modifier.padding(top = 6.dp).semantics { liveRegion = LiveRegionMode.Polite },
                    Arrangement.spacedBy(12.dp),
                ) {
                    if (question.why.isNotEmpty()) Txt(question.why, color = colors.muted)
                    Button(if (at == questions.lastIndex) t("The result") else t("Next"), Modifier.align(Alignment.End)) { at += 1 }
                }
            }
        }
    }
}

@Composable
private fun Option(text: String, isAnswered: Boolean, isRight: Boolean, isWrong: Boolean, onClick: () -> Unit) {
    val shape = RoundedCornerShape(14.dp)
    val (color, back) =
        when {
            isRight -> colors.good to colors.goodSoft
            isWrong -> colors.bad to colors.badSoft
            isAnswered -> colors.muted to Color.Transparent
            else -> colors.text to Color.Transparent
        }
    Beside(
        modifier =
            Modifier
                .fillMaxWidth()
                .clip(shape)
                .background(back)
                .border(1.dp, colors.line, shape)
                .clickable(!isAnswered, role = Role.Button, onClick = onClick)
                .heightIn(min = 48.dp)
                .padding(horizontal = 15.dp, vertical = 11.dp),
    ) {
        Txt(text, Modifier.weight(1f), weight = if (isRight) Weight.MEDIUM else Weight.NORMAL, color = color)
        if (isRight || isWrong) {
            val label = if (isRight) t("Right") else t("Wrong")
            Sign(if (isRight) R.drawable.check else R.drawable.x, 18.dp, color, Modifier.semantics { contentDescription = label })
        }
    }
}

@Composable
private fun Flip(card: FlashcardsData.Sides, isOpen: Boolean, onClick: () -> Unit) {
    val turn by animateFloatAsState(if (isOpen) 180f else 0f, tween(320), label = "turn")
    val isBack = turn > 90
    Box(
        Modifier
            .fillMaxWidth()
            .height(176.dp)
            .graphicsLayer {
                rotationY = turn
                cameraDistance = 12 * density
            }.clip(RoundedCornerShape(16.dp))
            .background(if (isBack) colors.brandSoft else colors.fill)
            .clickable(role = Role.Button, onClick = onClick)
            .padding(20.dp),
        Alignment.Center,
    ) {
        if (isBack) {
            Txt(card.back, Modifier.graphicsLayer { rotationY = 180f }, align = TextAlign.Center)
        } else {
            Big(card.front, points = 22, align = TextAlign.Center)
        }
    }
}

@Composable
fun Flashcards(data: FlashcardsData) {
    val (title, cards) = data
    val all = cards.indices.toList()
    val (queue, setQueue) = cardState(all)
    var isOpen by remember { mutableStateOf(false) }
    var turns by remember { mutableIntStateOf(0) }
    val card = queue.firstOrNull()?.let(cards::getOrNull)
    val known = cards.size - queue.size
    val next = { knows: Boolean ->
        isOpen = false
        turns += 1
        setQueue(if (knows) queue.drop(1) else queue.drop(1) + queue.first())
    }

    Shell {
        Head(title) {
            Num(t(":number of :total learned", "number" to known, "total" to cards.size), size = Size.SMALL, color = colors.muted)
        }
        Progress(known.toFloat() / cards.size, t("Learned"))
        Column(Modifier.fillMaxWidth().padding(18.dp), Arrangement.spacedBy(14.dp), Alignment.CenterHorizontally) {
            if (card == null) {
                Txt(t("You know all of them"), Modifier.padding(top = 20.dp), Size.TITLE, Weight.BOLD, align = TextAlign.Center)
                Button(t("Again"), Modifier.padding(bottom = 20.dp), Kind.PLAIN, R.drawable.rotate_ccw, small = true) { setQueue(all) }
            } else {
                key(turns) { Flip(card, isOpen) { isOpen = !isOpen } }
                if (isOpen) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(t("Once more"), Modifier.weight(1f), Kind.PLAIN, R.drawable.rotate_ccw) { next(false) }
                        Button(t("I know it"), Modifier.weight(1f), icon = R.drawable.check) { next(true) }
                    }
                } else {
                    Txt(t("Turn over"), size = Size.SMALL, color = colors.muted)
                }
            }
        }
    }
}

/** The voice of the phone itself. It begins to work a moment after it is asked for. */
private class Voice(context: android.content.Context) {
    private var isReady = false
    private var waiting: (() -> Unit)? = null
    private val speech =
        TextToSpeech(context) { status ->
            isReady = status == TextToSpeech.SUCCESS
            if (isReady) waiting?.invoke()
        }

    fun say(text: String, language: String) {
        val work = {
            speech.language = Locale.forLanguageTag(language)
            speech.setSpeechRate(0.9f)
            speech.speak(text, TextToSpeech.QUEUE_FLUSH, null, text)
            Unit
        }
        Speaker.hush()
        if (isReady) work() else waiting = work
    }

    fun close() = speech.shutdown()
}

@Composable
fun Word(data: WordData) {
    val context = LocalContext.current.applicationContext
    val lazyVoice = remember { lazy { Voice(context) } }
    val voice by lazyVoice
    DisposableEffect(Unit) { onDispose { if (lazyVoice.isInitialized()) voice.close() } }

    Shell {
        Beside(14.dp, Modifier.padding(18.dp)) {
            IconButton(R.drawable.volume_2, t("Say it"), color = colors.onPrimary, back = colors.primary) {
                voice.say(data.word, data.language)
            }
            Column(Modifier.weight(1f)) {
                Big(data.word, points = 24)
                Txt(listOfNotNull(data.sound, data.kind).filter { it.isNotEmpty() }.joinToString(" · "), color = colors.muted)
            }
        }
        Rows(data.meanings) { index, meaning ->
            Row(Modifier.padding(vertical = 12.dp), Arrangement.spacedBy(8.dp)) {
                Num("${index + 1}", Modifier.width(20.dp), color = colors.muted)
                Column(Modifier.weight(1f), Arrangement.spacedBy(5.dp)) {
                    Txt(meaning.meaning, weight = Weight.MEDIUM)
                    if (meaning.example.isNotEmpty()) {
                        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                            Column(Modifier.weight(1f)) {
                                Txt(meaning.example)
                                Txt(meaning.translation, color = colors.muted)
                            }
                            IconButton(R.drawable.volume_2, t("Say the example"), small = true) {
                                voice.say(meaning.example, data.language)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun Guide(data: GuideData) {
    val (title, steps) = data
    val (kept, setAt) = cardState(0)
    val at = kept.coerceIn(steps.indices)

    Shell {
        Head(title, tn(steps.size, ":count step", ":count steps"))
        Row(Modifier.padding(horizontal = 18.dp), Arrangement.spacedBy(6.dp)) {
            steps.forEachIndexed { index, step ->
                val label = t("Step :number: :title", "number" to index + 1, "title" to step.title)
                Box(
                    Modifier
                        .weight(1f)
                        .clickable(role = Role.Button) { setAt(index) }
                        .semantics {
                            contentDescription = label
                            selected = index == at
                        }.height(32.dp),
                ) {
                    Box(Modifier.fillMaxWidth().height(6.dp).background(if (index <= at) colors.brand else colors.fill, CircleShape))
                }
            }
        }
        Row(
            Modifier
                .heightIn(min = 120.dp)
                .padding(start = 18.dp, end = 18.dp, bottom = 18.dp)
                .semantics { liveRegion = LiveRegionMode.Polite },
            Arrangement.spacedBy(14.dp),
        ) {
            Big("${at + 1}", points = 44, color = colors.brand)
            Column(Modifier.weight(1f).padding(top = 6.dp), Arrangement.spacedBy(4.dp)) {
                Txt(steps[at].title, weight = Weight.BOLD)
                Txt(steps[at].text)
            }
        }
        Part {
            Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween) {
                Button(t("Back"), kind = Kind.PLAIN, icon = R.drawable.arrow_left, small = true, enabled = at > 0) { setAt(at - 1) }
                if (at < steps.lastIndex) {
                    Button(t("Done, next"), icon = R.drawable.arrow_right, small = true) { setAt(at + 1) }
                } else {
                    Button(t("From the start"), kind = Kind.PLAIN, icon = R.drawable.rotate_ccw, small = true) { setAt(0) }
                }
            }
        }
    }
}
