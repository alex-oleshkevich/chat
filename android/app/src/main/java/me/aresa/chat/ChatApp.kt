package me.aresa.chat

import android.app.Application
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import coil3.ImageLoader
import coil3.PlatformContext
import coil3.SingletonImageLoader
import coil3.network.okhttp.OkHttpNetworkFetcherFactory
import coil3.request.crossfade
import com.clerk.api.Clerk
import me.aresa.chat.data.Api
import me.aresa.chat.data.Copies
import me.aresa.chat.data.Drafts
import me.aresa.chat.data.Kept
import me.aresa.chat.data.QuestionId
import me.aresa.chat.data.Store
import me.aresa.chat.data.Words
import me.aresa.chat.push.Push
import me.aresa.chat.sound.Speaker
import me.aresa.chat.ui.forgetBrowser

class ChatApp : Application(), SingletonImageLoader.Factory {
    override fun onCreate() {
        super.onCreate()
        instance = this
        copies = Copies(this)
        Kept.begin(this)
        Words.begin(assets)
        Push.begin(this)
        Clerk.initialize(this, BuildConfig.CLERK_KEY)
        ProcessLifecycleOwner.get().lifecycle.addObserver(Screen)
    }

    override fun newImageLoader(context: PlatformContext) =
        ImageLoader
            .Builder(context)
            .components {
                add(OkHttpNetworkFetcherFactory(Api.client.newBuilder().addInterceptor(Api.pictures).build()))
            }.crossfade(120)
            .build()

    /** What one person has read, typed and saved must not greet the next one. */
    fun forgetPerson() {
        Speaker.hush()
        Store.forget()
        Drafts.clear()
        QuestionId.arrived()
        Push.forget(this)
        Kept.clear()
        copies.drop()
        forgetBrowser(this)
        SingletonImageLoader.get(this).run {
            memoryCache?.clear()
            diskCache?.clear()
        }
    }

    private object Screen : DefaultLifecycleObserver {
        override fun onStart(owner: LifecycleOwner) = Drafts.refresh()

        override fun onStop(owner: LifecycleOwner) = Drafts.refresh()
    }

    companion object {
        lateinit var instance: ChatApp
            private set
        lateinit var copies: Copies
            private set
    }
}
