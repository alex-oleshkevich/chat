# The app for Android

A native app in Kotlin and Jetpack Compose for phones and tablets, from Android 8. It talks to the server through [`/api/v1`](../docs/api.md) and takes its translations from [`lang/`](../lang).

Chats with their folders and cards, the bell, the library, the account and voice are screens of the app. Everything else opens as a page of the website inside the app, signed in as the same person.

## Run it

You need Java 21 and the Android SDK.

```shell
cp app.properties.example app.properties     # the address of the server and the publishable key of Clerk
./gradlew :app:installDebug
```

`app.properties` is not in git. In the Clerk dashboard the **Native API** must be on, with `me.aresa.chat` added as a native application.

## Notices

The server hands notices to Firebase, and the app draws them. Without Firebase the app works and has no notices.

1. The app: copy the four `firebase.*` values from `google-services.json` of the Firebase project into `app.properties`.
2. The server: make a key for a service account that may send messages, and put the file in base64 into `FIREBASE_SERVICE_ACCOUNT`.

Yes and No under a notice open the app first, so a locked phone asks for its owner.

## Check it

```shell
./gradlew :app:testDebugUnitTest :app:lintDebug
```

`PhoneWalk` goes through the app on a real phone as a new person: sign-in, a question, dictation, reading aloud, a notice, voice, the camera and the way out. It needs a server whose Clerk instance is a development one, because only that accepts test addresses. Run it with a connected phone or in Firebase Test Lab:

```shell
./gradlew :app:connectedDebugAndroidTest
```

By default a real server is asked only for one-word answers of its cheapest model. With a server that answers with the stand-in of the models (`tests/browser/provider.mjs`), add `-Pandroid.testInstrumentationRunnerArguments.standin=yes`; for the notice, sound and pictures, which a real one charges for, add `...paid=yes`.

## Publish it

People take the app from the menu of the website, "Install the app", on a phone with Android. The file is `storage/app/public/chat.apk` on the server, so it is replaced without a release of the site.

1. Put the version of the release into `release` in `app/build.gradle.kts`.
2. `just publish-android` builds the app with the live server, checks its key and puts it on the server.

The computer that publishes has the values of the live app in `~/.config/chat/android.properties` and the key in `~/.config/chat/android.jks`. Keep a copy of both files: without them nobody can update the app, only install it anew.

## Where things are

Everything is under `app/src/main/java/me/aresa/chat/`.

- `data/`: the server, the state of a chat and what is kept on the phone.
- `ui/`: the screens and the parts they are made of.
- `cards/`: the cards inside an answer, one function for each kind.
- `sound/`: dictation, reading aloud and voice conversation.
- `push/`: notices.
