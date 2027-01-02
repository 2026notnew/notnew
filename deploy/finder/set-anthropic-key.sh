#!/usr/bin/env bash
# Store the Anthropic API key the site's scripts use, without it ever showing on screen.
# Type or paste it at the prompt: nothing is echoed, and it isn't kept in shell history.
# Replaces every ANTHROPIC_API_KEY line in env/.env.local and the bare copy in env/anthropic.env.
set -euo pipefail
NOTNEW_HOME="${NOTNEW_HOME:-$HOME/notnew-server}"
ENV_FILE="$NOTNEW_HOME/env/.env.local"
BARE="$NOTNEW_HOME/env/anthropic.env"
[[ -t 0 ]] || { echo "run this in a terminal: it asks for the key" >&2; exit 2; }
[[ -f $ENV_FILE ]] || { echo "$ENV_FILE not found" >&2; exit 1; }
read -rsp "Anthropic API key (hidden): " key
echo
key="${key//[[:space:]]/}"
[[ $key =~ ^sk-ant-[A-Za-z0-9_-]{20,}$ ]] || { echo "that doesn't look like an Anthropic API key; nothing changed" >&2; exit 1; }
# Headers go in on standard input so the key never appears in the process list. Listing models is free.
code=$(curl -sS -m 20 -o /dev/null -w '%{http_code}' -H @- https://api.anthropic.com/v1/models <<<"x-api-key: $key
anthropic-version: 2023-06-01") || code=000
[[ $code == 200 ]] || { echo "Anthropic answered $code to that key; nothing changed" >&2; exit 1; }
umask 077
tmp=$(mktemp "$ENV_FILE.XXXXXX")
trap 'rm -f "$tmp"' EXIT
{ grep -vE '^[[:space:]]*(export[[:space:]]+)?ANTHROPIC_API_KEY=' "$ENV_FILE" || true; printf 'ANTHROPIC_API_KEY=%s\n' "$key"; } >"$tmp"
mv "$tmp" "$ENV_FILE"
if [[ -f $BARE ]]; then printf '%s\n' "$key" >"$BARE"; fi
echo "Saved. Restart the web service if it writes descriptions on this machine, so it picks up the new key."
