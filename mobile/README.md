# The app for phones and tablets

One Expo app for iPhone, iPad and Android. It talks to the server through [`/api/v1`](../docs/api.md) and shares code with the website: `@/…` looks in `mobile/src` first and then in `../resources/js`. The translations are the files of `../lang`.

Chats with their folders and cards, the bell, tasks, the library, the settings menu and voice are screens of the app. Everything else opens as a page of the website inside the app, signed in as the same person.

## Run it

You need Node 24, Java 21 and the Android SDK, or a Mac with Xcode for the iPhone. The app has native parts, so it does not run in Expo Go.

```shell
npm install
cp .env.example .env     # the address of the server and the publishable key of Clerk
npm run android          # or npm run ios
```

- `EXPO_PUBLIC_API_URL` is the address of the server as the phone sees it. `http://10.0.2.2:8000` is this computer for a virtual Android device; the iPhone Simulator uses `http://localhost:8000`.
- In the Clerk dashboard the **Native API** must be on, with `me.aresa.chat` added as a native application.

`android/` and `ios/` are made from `app.json` by `npx expo prebuild` and are not in git.

## Notices

The server hands notices to the push service of Expo, which passes them to Apple and Google. The switch in the account appears once the app has a project:

1. `npx eas-cli init` writes the project id into `app.json`.
2. Android: a Firebase project, `google-services.json` beside `app.json` with `"googleServicesFile": "./google-services.json"` under `android`, and the key of its service account uploaded with `npx eas-cli credentials`.
3. iPhone: a paid Apple developer account; `npx eas-cli credentials` makes the key.

Yes and No under a notice open the app first, so a locked phone asks for its owner.

## Check it

```shell
npm run types:check
npm test
```
