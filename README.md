<img src="assets/icon.svg" width="64" height="64" alt="">

# Chat

One workspace for many AI models: chats with branches and versions, folders with their own rules, a queue of questions, artifacts, tasks, skills, connections, shared chats and teams. Live at <https://chat.aresa.me>.

Backend: Rust on [Laravel for Rust](https://laravel.com) 0.7 and Postgres 18. Frontend: Inertia, React, Tailwind, shadcn. How the parts fit together: [docs/architecture.md](docs/architecture.md).

## Run it

You need Rust 1.99+, Node 24 and [just](https://just.systems).

```shell
just setup
just dev      # http://localhost:8000
```

People sign in through [Clerk](https://clerk.com): put the keys of a development instance into `.env` (`CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`).

Admins are separate from customers, with their own table and sign-in at `/admin`. Create one, open the link it prints to choose a password, and connect a model provider there:

```shell
cargo run -- admin you@example.com --name You
```

Without a provider key, run a stand-in and connect it as "OpenAI compatible" with the address `http://127.0.0.1:4010/v1`:

```shell
node tests/browser/provider.mjs
```

The Android app has its own instructions: [android/README.md](android/README.md).

## Check it

```shell
just check
```

Two more checks drive a real browser against a running server and the stand-in provider. The walk needs an empty database and the Clerk development keys; it signs up a test person and deletes them at the end:

```shell
APP_DEBUG=false cargo run
node tests/browser/walk.mjs             # every screen, accessibility included
node tests/browser/frames.mjs <email>   # the main thread stays within 8.3 ms per frame
```

The server reads the Vite manifest and the language files once, at start. Restart it after `npm run build` or a change in `lang/`.

## Release it

A pushed tag builds the server for Linux x86_64 and macOS arm64, starts each build once, and publishes both as a GitHub release:

```shell
git tag v20261230.1 && git push origin v20261230.1
```

On macOS the work with files has no limit of memory, so run a server for strangers on Linux.

Each archive carries an attestation of the commit and workflow that built it:

```shell
gh attestation verify chat-v20261230.1-linux-x86_64.tar.gz --repo alex-oleshkevich/chat
```

## Deploy it

```shell
just deploy
just admin you@example.com You
```

`just deploy` builds here, packs the image on the server and rolls it out with [Uncloud](https://uncloud.run), then pushes the released commit to `master` on GitHub. Settings come from `.env.production`, which is not in git. It refuses to start when the branch lacks the newest `master` or `DATABASE_URL` is not a Postgres address.

The Firebase key that sends notices to phones is in git, encrypted with [sops](https://github.com/getsops/sops) and [age](https://github.com/FiloSottile/age): `.secrets/firebase-service-account.json`. `just deploy` opens it itself; any other `uc deploy` goes through `just with-secrets`. The machine needs a private key named in `.sops.yaml`: the one of the deploy in `~/.config/chat/age-deploy.txt`, or your own in `SOPS_AGE_KEY_FILE`.

- **Keep `APP_KEY`.** Provider keys are encrypted with it; without it they have to be entered again.
- **One server process per database.** Answers are written by the process that started them, so a second one would close them as interrupted. That is why the old version stops before the new one starts.
- **Exactly one proxy in front.** The app trusts the address the proxy reports, and the limits on requests count by that address.
- **`APP_DEBUG=false`.** It also turns on the content security policy.
- **Clerk.** Production needs its own instance with the DNS records it asks for, the two keys, and a webhook to `/webhooks/clerk` (`session.revoked`, `session.removed`, `user.updated`, `user.deleted`) with its secret in `CLERK_WEBHOOK_SECRET`. Without the webhook a session ended in Clerk stays open here.
- **Payments.** `PAYMENTS=paddle` or `PAYMENTS=bepaid` chooses who sells the plans in this installation.
  Each service keeps its own prices. Before upgrading, set `PAYMENTS` to the service whose prices are in Plans. The migration treats those prices as BYN when bePaid is selected and a dollar rate is set, and as USD otherwise. Set prices for the other service in Plans before selling through it.
- **Paddle.** Until the three `PADDLE_*` settings are filled in, people see the plans but cannot buy one. Create four monthly prices, put their ids into Plans in the admin area, and send `transaction.completed`, `adjustment.created`, `adjustment.updated` and every `subscription.*` event to `/webhooks/paddle`. A client token that starts with `live_` switches from the sandbox to real money.
- **bePaid.** It needs `BEPAID_SHOP_ID`, `BEPAID_SECRET_KEY` and `BEPAID_PUBLIC_KEY` from the back office of the shop, and `APP_URL` that bePaid can reach. Then open Plans in the admin area, write the prices in rubles, what a dollar costs and the fee of the contract, and save: nothing is sold before that. Subscriptions report to `/webhooks/bepaid` by themselves; for refunds made in the back office, set the same address as the notification URL of the shop. `BEPAID_TEST=false` takes real money.
- **A worker** (`chat queue:work`) sends email: invitations and finished tasks. Set `MAIL_MAILER=resend`, `RESEND_API_KEY` and a `MAIL_FROM_ADDRESS` on a domain verified there.
- **Back up** the `chat-data` volume with the files of people, and the database in the `chat-db` service with `pg_dump`.
