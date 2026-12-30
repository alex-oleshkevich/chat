package me.aresa.chat.ui

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.net.Uri
import android.webkit.CookieManager
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.net.toUri
import androidx.lifecycle.compose.LifecycleStartEffect
import kotlinx.coroutines.launch
import me.aresa.chat.R
import me.aresa.chat.data.Api
import me.aresa.chat.data.Store
import me.aresa.chat.data.Words.t
import me.aresa.chat.data.chatOf
import me.aresa.chat.data.tried
import java.io.File

/** Opens the site signed in as the person whose token comes with the request. */
private const val ENTRY = "/enter"

private enum class Opening { WAITS, READY, FAILED }

private val Uri.origin get() = "$scheme://$encodedAuthority".lowercase()

/** Pages that have no screen of their own, signed in as the person of the app. */
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun WebPage(path: String, title: String) {
    val nav = LocalNav.current
    val scope = rememberCoroutineScope()
    val site = Api.SITE.toUri().origin
    val isOwn = path.startsWith("/") && !path.startsWith("//")
    var opening by remember { mutableStateOf(Opening.WAITS) }
    var tries by remember { mutableIntStateOf(0) }
    var isDeep by remember { mutableStateOf(false) }
    var page by remember { mutableStateOf<WebView?>(null) }
    var picked by remember { mutableStateOf<ValueCallback<Array<Uri>>?>(null) }
    val pick =
        rememberLauncherForActivityResult(StartActivityForResult()) { found ->
            picked?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(found.resultCode, found.data))
            picked = null
        }

    LifecycleStartEffect(path) {
        Store.seen(path)
        onStopOrDispose {}
    }
    BackHandler(isDeep) { page?.goBack() }
    LaunchedEffect(page, tries) {
        val view = page ?: return@LaunchedEffect
        opening = Opening.WAITS
        val token = tried { Api.token() }.getOrNull()
        if (token == null) {
            opening = Opening.FAILED
        } else {
            view.loadUrl("${Api.SITE}$ENTRY?to=${Uri.encode(if (isOwn) path else "/")}", mapOf("Authorization" to "Bearer $token"))
        }
    }

    Column(Modifier.fillMaxSize().imePadding().navigationBarsPadding()) {
        Header(title)
        Box(Modifier.weight(1f)) {
            AndroidView(
                { context ->
                    browser(context).apply {
                        settings.javaScriptEnabled = true
                        settings.domStorageEnabled = true
                        settings.mediaPlaybackRequiresUserGesture = false
                        webChromeClient =
                            object : WebChromeClient() {
                                override fun onShowFileChooser(
                                    view: WebView,
                                    onPicked: ValueCallback<Array<Uri>>,
                                    asked: FileChooserParams,
                                ): Boolean {
                                    picked?.onReceiveValue(null)
                                    picked = onPicked

                                    return runCatching { pick.launch(asked.createIntent()) }.onFailure { picked = null }.isSuccess
                                }
                            }
                        webViewClient =
                            object : WebViewClient() {
                                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                                    if (!request.isForMainFrame || request.url.origin == site) {
                                        return false
                                    }
                                    context.follow(request.url.toString())

                                    return true
                                }

                                override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
                                    if (url.toUri().let { it.origin == site && it.path != ENTRY }) opening = Opening.READY
                                }

                                override fun doUpdateVisitedHistory(view: WebView, url: String, isReload: Boolean) {
                                    isDeep = view.canGoBack()
                                    if (url.toUri().origin != site) return
                                    when (url.toUri().path) {
                                        "/settings/access" -> nav.go("/settings/access")
                                        // The person has signed out on the page.
                                        "/login" -> scope.launch { leave() }
                                        else -> chatOf(url.drop(Api.SITE.length))?.let { nav.chat(it.uid, at = it.message) }
                                    }
                                }

                                override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                                    if (request.isForMainFrame) opening = Opening.FAILED
                                }

                                override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
                                    if (request.isForMainFrame && request.url.path == ENTRY) opening = Opening.FAILED
                                }
                            }
                        page = this
                    }
                },
                Modifier.fillMaxSize(),
                onRelease = {
                    page = null
                    it.destroy()
                    forgetPages()
                },
            )
            if (opening != Opening.READY) {
                Box(Modifier.fillMaxSize().background(colors.canvas), Alignment.TopCenter) {
                    if (opening == Opening.WAITS) {
                        Waiting()
                    } else {
                        Nothing(R.drawable.globe, t("The page did not open.")) {
                            Button(t("Try again"), small = true) { tries += 1 }
                            if (isWide) Button(t("Back"), kind = Kind.PLAIN, small = true) { nav.back() }
                        }
                    }
                }
            }
        }
    }
}

/** Stands on the disk from the first page until everything a person left in the browser is gone. */
private fun traceOf(context: Context) = File(context.noBackupFilesDir, "browser")

private var opened = 0

fun browser(context: Context) =
    WebView(context).also {
        opened += 1
        traceOf(context).createNewFile()
    }

/** Nothing of this person stays in the browser of the app after the page. */
private fun forgetPages(onDone: () -> Unit = {}) {
    WebStorage.getInstance().deleteAllData()
    CookieManager.getInstance().run {
        removeAllCookies {
            // Otherwise the session is still on the disk when Android closes the app right now.
            flush()
            onDone()
        }
    }
}

/** A page that was open when Android closed the app has left its session here, and what was seen on pages is kept too. */
fun forgetBrowser(context: Context) {
    val trace = traceOf(context)
    // The browser starts slowly, so it stays asleep when there is nothing to forget.
    if (trace.exists()) {
        // There is no browser while Android updates it. The trace stays, so the next start tries again.
        runCatching {
            WebView(context).run {
                clearCache(true)
                destroy()
            }
            // The next person may already have a page open.
            val before = opened
            forgetPages { if (opened == before) trace.delete() }
        }
    }
}
