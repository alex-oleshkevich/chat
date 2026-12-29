set positional-arguments

default:
    @just --list

# Install everything and create a local database
setup:
    npm ci
    test -f .env || cp .env.example .env
    grep -q '^APP_KEY=.' .env || cargo run -- key:generate
    cargo run -- migrate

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
    npm run build
    cargo build --release
    docker -H ssh://root@ssh.aresa.me build -t chat:$TAG .
    {{ uc }} -c default deploy --no-build --yes
    git push origin HEAD:master

# Create an admin of the live service, or give one a new link to choose a password
admin email name:
    {{ uc }} -c default exec chat ./chat admin {{ quote(email) }} --name {{ quote(name) }}
