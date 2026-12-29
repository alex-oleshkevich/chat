---
name: live-testing
description: Running this app for a live check beside other sessions. Use when asked to live-test, try a change in the browser, run the walk or the frame check, or before a dogfood pass.
---

# Live testing

The live check runs against your own server from your own worktree, never chat.aresa.me. Other sessions use ports 8000 and 4010, so pick a free pair.

`.env` needs the Clerk development keys (`CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`). The walk needs an empty database; keep it outside `storage/app/database.sqlite`.

```shell
test -f .env || cp .env.example .env
grep -q '^APP_KEY=.' .env || cargo run -- key:generate
npm ci && npx playwright install chromium
npm run build && cargo build

unset DB_WRITE_URL DB_READ_HOSTS
export MAIL_MAILER=log APP_DEBUG=false APP_URL=http://localhost:8137 PROVIDER_URL=http://127.0.0.1:4137/v1
export DATABASE_URL="sqlite://storage/app/walk.sqlite?mode=rwc&journal_mode=wal"
export COMPANY_NAME="Cups Ltd" COMPANY_ADDRESS="1 Clay street" COMPANY_EMAIL=help@cups.test
rm -f storage/app/walk.sqlite*
./target/debug/chat migrate --force
trap 'kill $provider $server 2>/dev/null; rm -f storage/app/walk.sqlite*' EXIT
PORT=4137 node tests/browser/provider.mjs & provider=$!
./target/debug/chat serve --port 8137 & server=$!
sleep 5
# A taken port kills ours, and the walk would then drive another session's process.
kill -0 $provider && kill -0 $server && FRAMES=1 node --env-file=.env tests/browser/walk.mjs
```

- The server reads the Vite manifest and `lang/` once: restart it after `npm run build` or a change in `lang/`.
- `ONLY=<names>` runs some parts of the walk; the names stand in `tests/browser/walk.mjs`. Screens land in `storage/app/shots`.
- Kill only the processes you started, by their ids.
- The walk signs up test people and deletes them at its end, so let it finish.
- Exploratory testing: the `dogfood` skill. The Android app: `android/README.md`.
