set positional-arguments

default:
    @just --list

# Install everything and create a local database
setup:
    npm ci
    test -f .env || cp .env.example .env
    grep -q '^APP_KEY=.' .env || cargo run -- key:generate
    just db
    cargo run -- migrate

# A Postgres for development and tests on 127.0.0.1:54329, shared by the worktrees of this machine
db:
    docker start chat-postgres 2>/dev/null || docker run -d --name chat-postgres --cpus 2 --cpu-shares 256 \
        -p 127.0.0.1:54329:5432 -e POSTGRES_USER=chat -e POSTGRES_PASSWORD=chat -e POSTGRES_DB=chat \
        -v chat-postgres:/var/lib/postgresql postgres:18-alpine
    docker exec chat-postgres sh -c 'until pg_isready -q -h 127.0.0.1 -U chat; do sleep 1; done'

# Install the agent skills pinned in apm.yml into .agents/skills
install-skills *args:
    uvx --from apm-cli==0.40.2 apm install "$@"

# Server and frontend with reload: http://localhost:8000
dev:
    #!/usr/bin/env bash
    trap 'kill 0' EXIT
    npm run dev &
    cargo run

# Everything CI checks
check:
    cargo fmt --check
    cargo clippy --all-targets -- -D warnings
    cargo test
    npm run types:check
    npm run check

test *args:
    cargo test "$@"

uc := env("UC", "uc")

# Build here, pack the image on the server and replace the running version
deploy $TAG=datetime("%Y%m%d-%H%M%S"):
    just with-secrets true
    npm run build
    cargo build --release
    docker -H ssh://root@ssh.aresa.me build -t chat:$TAG .
    just with-secrets {{ uc }} -c default deploy --no-build --yes
    git push origin HEAD:master

# Run a command with the secrets of the live service from .secrets/ in its environment
with-secrets *command:
    #!/usr/bin/env bash
    set -euo pipefail
    key=~/.config/chat/age-deploy.txt
    if [ -z "${SOPS_AGE_KEY:-}${SOPS_AGE_KEY_FILE:-}" ] && [ -f "$key" ]; then export SOPS_AGE_KEY_FILE="$key"; fi
    account=$(sops --decrypt .secrets/firebase-service-account.json | base64 -w0)
    export FIREBASE_SERVICE_ACCOUNT="$account"
    exec "$@"

# Create an admin of the live service, or give one a new link to choose a password
admin email name:
    {{ uc }} -c default exec chat ./chat admin {{ quote(email) }} --name {{ quote(name) }}

# Build the app for Android with the live settings and put it where the site gives it out
publish-android:
    #!/usr/bin/env bash
    set -euo pipefail
    (cd android && nice -n 15 ./gradlew -Psettings="$HOME/.config/chat/android.properties" :app:assembleRelease)
    apk=android/app/build/outputs/apk/release/app-release.apk
    signer=$(ls "${ANDROID_HOME:-$HOME/Android/Sdk}"/build-tools/*/apksigner | sort -V | tail -1)
    certificate=$("$signer" verify --print-certs "$apk")
    # A phone refuses an update signed with any other key.
    grep -qx 'V2 Signer: certificate SHA-256 digest: be75cf2638d37146284d269f5451fee8e49b629b1083ea2c00dd9d872c94dc4b' <<<"$certificate"
    folder=/var/lib/docker/volumes/chat-data/_data/public
    scp "$apk" "root@ssh.aresa.me:$folder/.chat-$$.apk"
    ssh root@ssh.aresa.me "chmod 644 $folder/.chat-$$.apk && mv $folder/.chat-$$.apk $folder/chat.apk"
