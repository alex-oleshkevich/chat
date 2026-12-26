<img src="assets/icon.svg" width="64" height="64" alt="">

# Chat

One workspace for many AI models: chats with branches and versions, folders with their own rules, a queue of questions, search, teams, and the price of every answer. Live at <https://chat.aresa.me>.

Backend: Rust on [Laravel for Rust](https://laravel.com) 0.5 and SQLite. Frontend: Inertia, React, Tailwind, shadcn. How the parts fit together: [docs/architecture.md](docs/architecture.md).

## Run it

You need Rust 1.99+, Node 24 and [just](https://just.systems).

```shell
just setup
just dev      # http://localhost:8000
```

Sign up, then open the operator area to your account and connect a provider there:

```shell
cargo run -- operator you@example.com
```

Without a provider key, run a stand-in and connect it as "OpenAI compatible" with the address `http://127.0.0.1:4010/v1`:

```shell
node tests/browser/provider.mjs
```

## Check it

```shell
just check
```

Two more checks drive a real browser against a running server and the stand-in provider. The walk needs an empty database:

```shell
REQUIRE_VERIFIED_EMAIL=false APP_DEBUG=false cargo run
node tests/browser/walk.mjs             # every screen, accessibility included
node tests/browser/frames.mjs <email>   # the main thread stays within 8.3 ms per frame
```

The server reads the Vite manifest and the language files once, at start. Restart it after `npm run build` or a change in `lang/`.

## Deploy it

```shell
just deploy
just operator you@example.com
```

`just deploy` builds here, packs the image on the server and rolls it out with [Uncloud](https://uncloud.run). Settings come from `.env.production`, which is not in git.

- **Keep `APP_KEY`.** Provider keys are encrypted with it; without it they have to be entered again.
- **One server process per database.** Answers are written by the process that started them, so a second one would close them as interrupted. That is why the old version stops before the new one starts.
- **Exactly one proxy in front.** The app trusts the address the proxy reports, and sign-in limits count by that address.
- **`APP_DEBUG=false`.** It also turns on the content security policy.
- **A worker** (`chat queue:work`) sends email. Set `MAIL_MAILER=resend`, `RESEND_API_KEY` and a `MAIL_FROM_ADDRESS` on a domain verified there. Until then nobody can confirm an address, and unconfirmed accounts cannot ask models anything. `REQUIRE_VERIFIED_EMAIL=false` lifts that rule.
- **Back up** the `chat-data` volume; the database is one SQLite file in it.
