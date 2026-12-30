package me.aresa.chat.cards

import android.annotation.SuppressLint
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import coil3.compose.AsyncImage
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import me.aresa.chat.ChatApp
import me.aresa.chat.R
import me.aresa.chat.data.Api
import me.aresa.chat.data.Words.t
import me.aresa.chat.data.clockText
import me.aresa.chat.data.num
import me.aresa.chat.sound.Speaker
import me.aresa.chat.ui.IconButton
import me.aresa.chat.ui.LocalNav
import me.aresa.chat.ui.Sign
import me.aresa.chat.ui.Size
import me.aresa.chat.ui.Txt
import me.aresa.chat.ui.Weight
import me.aresa.chat.ui.attempt
import me.aresa.chat.ui.browser
import me.aresa.chat.ui.colors

private val INK = Color(0xFF18181C)

/** The player asks which page it stands on, so it gets one with the address of the site. */
private fun playerOf(id: String, from: Double) =
    """<!doctype html>
<meta name="viewport" content="width=device-width">
<meta name="referrer" content="strict-origin-when-cross-origin">
<style>html,body,iframe{margin:0;width:100%;height:100%;border:0;background:#000}</style>
<iframe src="https://www.youtube-nocookie.com/embed/${Uri.encode(id)}?autoplay=1&playsinline=1&rel=0&start=${from.toInt()}"
 allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>"""

@SuppressLint("SetJavaScriptEnabled")
@Composable
fun Video(data: VideoData) {
    var from by remember { mutableStateOf<Double?>(null) }
    val begin = { at: Double ->
        Speaker.hush()
        from = at
    }

    Shell {
        Box(Modifier.fillMaxWidth().aspectRatio(16 / 9f).background(Color.Black)) {
            val start = from
            if (start == null) {
                val label = t("Play :title", "title" to data.title)
                Box(
                    Modifier.fillMaxSize().clickable(role = Role.Button) { begin(0.0) }.semantics { contentDescription = label },
                    Alignment.Center,
                ) {
                    AsyncImage("${Api.SITE}/cards/video/${data.id}", null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
                    Box(Modifier.size(60.dp).background(Color.White, CircleShape), Alignment.Center) {
                        Sign(R.drawable.play, 26.dp, INK)
                    }
                }
            } else {
                key(start) {
                    AndroidView(
                        { context ->
                            browser(context).apply {
                                settings.javaScriptEnabled = true
                                settings.mediaPlaybackRequiresUserGesture = false
                                setBackgroundColor(android.graphics.Color.BLACK)
                                loadDataWithBaseURL(Api.SITE, playerOf(data.id, start), "text/html", "utf-8", null)
                            }
                        },
                        Modifier.fillMaxSize(),
                        onRelease = { it.destroy() },
                    )
                }
            }
        }
        Head(data.title, data.author)
        if (data.chapters.isNotEmpty()) {
            Column(
                Modifier
                    .heightIn(max = 230.dp)
                    .verticalScroll(rememberScrollState())
                    .padding(start = 8.dp, end = 8.dp, bottom = 8.dp),
            ) {
                for (chapter in data.chapters) {
                    val isOn = from == chapter.at
                    Beside(
                        modifier =
                            Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .background(if (isOn) colors.fill else Color.Transparent)
                                .clickable(role = Role.Button) { begin(chapter.at) }
                                .semantics { selected = isOn }
                                .heightIn(min = 44.dp)
                                .padding(horizontal = 10.dp),
                    ) {
                        Num(clockText(chapter.at), Modifier.widthIn(min = 48.dp), Size.SMALL, color = colors.brand)
                        Txt(chapter.title, Modifier.weight(1f), Size.SMALL)
                    }
                }
            }
        }
    }
}

/** A picture of the person by its name, or a picture of the internet by its address. */
private fun addressOf(picture: String) =
    when {
        picture.startsWith("/") -> Api.SITE + picture
        picture.startsWith("http") || picture.startsWith("data:") -> picture
        else -> "${Api.ROOT}/files/$picture?small=true"
    }

@Composable
fun BeforeAfter(data: BeforeAfterData) {
    var share by remember { mutableFloatStateOf(0.5f) }
    var shape by remember { mutableFloatStateOf(4 / 3f) }
    val label = t("How much of the first picture is seen")

    Shell {
        Box(
            Modifier
                .fillMaxWidth()
                .aspectRatio(shape.coerceAtLeast(0.7f))
                .clipToBounds()
                .semantics {
                    contentDescription = label
                    progressBarRangeInfo = ProgressBarRangeInfo(share, 0f..1f)
                    setProgress { next ->
                        share = next.coerceIn(0f, 1f)
                        true
                    }
                }.pointerInput(Unit) { detectTapGestures { share = (it.x / size.width).coerceIn(0f, 1f) } }
                .pointerInput(Unit) {
                    detectHorizontalDragGestures { change, _ -> share = (change.position.x / size.width).coerceIn(0f, 1f) }
                },
        ) {
            AsyncImage(
                addressOf(data.after),
                null,
                Modifier.fillMaxSize(),
                contentScale = ContentScale.Crop,
                onSuccess = {
                    val image = it.result.image
                    if (image.height > 0) shape = image.width.toFloat() / image.height
                },
            )
            AsyncImage(
                addressOf(data.before),
                null,
                Modifier.fillMaxSize().drawWithContent {
                    clipRect(right = size.width * share) { this@drawWithContent.drawContent() }
                    val x = size.width * share
                    drawLine(Color.White, Offset(x, 0f), Offset(x, size.height), 2.dp.toPx())
                    drawCircle(Color.White, 20.dp.toPx(), Offset(x, size.height / 2))
                    drawCircle(INK, 3.dp.toPx(), Offset(x - 6.dp.toPx(), size.height / 2))
                    drawCircle(INK, 3.dp.toPx(), Offset(x + 6.dp.toPx(), size.height / 2))
                },
                contentScale = ContentScale.Crop,
            )
            if (share > 0.18f) Named(t("Before"), Modifier.align(Alignment.BottomStart))
            if (share < 0.82f) Named(t("After"), Modifier.align(Alignment.BottomEnd))
        }
        Head(data.title)
    }
}

@Composable
private fun Named(text: String, modifier: Modifier) =
    Txt(
        text,
        modifier
            .padding(12.dp)
            .background(Color.Black.copy(alpha = 0.65f), RoundedCornerShape(9.dp))
            .padding(horizontal = 10.dp, vertical = 4.dp),
        Size.SMALL,
        Weight.MEDIUM,
        Color.White,
    )

private val SPEEDS = listOf(1f, 1.25f, 1.5f, 2f)

/** Sound of an answer. It is taken whole, because the token would run out in the middle of a long one. */
@Composable
fun Sound(uid: String, name: String) {
    val nav = LocalNav.current
    val scope = rememberCoroutineScope()
    var player by remember { mutableStateOf<ExoPlayer?>(null) }
    var isPlaying by remember { mutableStateOf(false) }
    var isLoading by remember { mutableStateOf(false) }
    var speed by remember { mutableFloatStateOf(1f) }
    var at by remember { mutableStateOf(0.0) }
    var whole by remember { mutableStateOf(0.0) }
    DisposableEffect(Unit) { onDispose { player?.release() } }
    LaunchedEffect(isPlaying) {
        while (isPlaying) {
            at = (player?.currentPosition ?: 0) / 1000.0
            delay(250)
        }
    }

    suspend fun load(): ExoPlayer {
        val ending = name.substringAfterLast('.', "mp3")
        val copy = ChatApp.copies.at(uid, "sound.$ending")
        if (!copy.exists()) Api.download("/files/$uid", copy)

        return ExoPlayer.Builder(ChatApp.instance).build().apply {
            setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(), true)
            setHandleAudioBecomingNoisy(true)
            addListener(
                object : Player.Listener {
                    override fun onIsPlayingChanged(playing: Boolean) {
                        isPlaying = playing
                    }

                    override fun onPlaybackStateChanged(state: Int) {
                        if (state == Player.STATE_READY) whole = duration.coerceAtLeast(0) / 1000.0
                    }
                },
            )
            setMediaItem(MediaItem.fromUri(copy.toURI().toString()))
            setPlaybackSpeed(speed)
            prepare()
            player = this
        }
    }

    fun press() {
        if (isPlaying) {
            player?.pause()
            return
        }
        Speaker.hush()
        scope.launch {
            isLoading = true
            attempt {
                val ready = player ?: load()
                if (ready.playbackState == Player.STATE_ENDED) ready.seekTo(0)
                ready.play()
            }
            isLoading = false
        }
    }

    Shell {
        Column(Modifier.padding(14.dp), Arrangement.spacedBy(4.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                IconButton(
                    if (isPlaying) R.drawable.pause else R.drawable.play,
                    if (isPlaying) t("Pause") else t("Play"),
                    color = colors.onPrimary,
                    back = colors.primary,
                    busy = isLoading,
                    onClick = ::press,
                )
                Txt(name.substringBeforeLast('.'), Modifier.weight(1f), weight = Weight.MEDIUM, lines = 1)
                val shown = num(speed.toDouble(), 2)
                val label = t("Speed :speed", "speed" to shown)
                Box(
                    Modifier
                        .clip(CircleShape)
                        .clickable(role = Role.Button) {
                            speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.size]
                            player?.setPlaybackSpeed(speed)
                        }.semantics { contentDescription = label }
                        .widthIn(min = 40.dp)
                        .heightIn(min = 40.dp),
                    Alignment.Center,
                ) { Num("$shown×", size = Size.SMALL, weight = Weight.MEDIUM, color = colors.muted) }
                IconButton(R.drawable.scissors, t("Cut or join"), small = true) { nav.page("/sound/$uid", name) }
                IconButton(R.drawable.share, t("Share"), small = true) {
                    scope.launch { attempt { ChatApp.copies.shareFile(uid, name) } }
                }
            }
            if (whole > 0) {
                Slide(clockText(at.toInt().toDouble()), clockText(whole), at.coerceAtMost(whole), 0.0..whole, 0.1) {
                    at = it
                    player?.seekTo((it * 1000).toLong())
                }
            }
        }
    }
}
