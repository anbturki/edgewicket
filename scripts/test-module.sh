#!/bin/sh
# Runs the gateway in front of a real module, rowdoor, with a throwaway Postgres.
set -eu
cd "$(dirname "$0")/.."

env_file="$(mktemp)"
compose() { docker compose --env-file "$env_file" -f test/module/compose.yaml "$@"; }
trap 'compose down --volumes >/dev/null 2>&1; rm -f "$env_file"' EXIT INT TERM

docker run --rm ghcr.io/anbturki/rowdoor:0.1.0-alpha.1 keys > "$env_file"
compose up -d --wait rowdoor
compose exec -T postgres psql -q -v ON_ERROR_STOP=1 -U postgres -d app < test/module/todos.sql
USER_TOKEN="$(compose exec -T rowdoor /rowdoor token ada)"
PUBLISHABLE_KEY="$(sed -n 's/^DATA_API_PUBLISHABLE_KEYS=//p' "$env_file")"
export USER_TOKEN PUBLISHABLE_KEY
# The server reads a new table within about two seconds.
sleep 3
bun test --timeout 30000 test/module
