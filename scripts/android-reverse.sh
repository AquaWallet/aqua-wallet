#!/usr/bin/env bash
# Lets a USB-connected Android phone reach dev servers on this machine through its own localhost:
# Metro (8081) and the local Ankara server (port taken from AQUA_ANKARA_LOCAL_API_URL in .env).
# Rules are lost whenever the phone is unplugged or the adb server restarts — just run this again.
#
# Usage: scripts/android-reverse.sh [extra ports...]
set -euo pipefail

METRO_PORT=8081
DEFAULT_ANKARA_PORT=8000
ENV_FILE="$(cd "$(dirname "$0")/.." && pwd)/.env"

if ! command -v adb >/dev/null 2>&1; then
  echo "adb not found. Install Android platform-tools and put them on PATH." >&2
  exit 1
fi

# Only a localhost URL is served from this machine; a tunnel (e.g. ngrok) needs no reverse rule.
ankara_port() {
  local url
  url=$(grep -E '^AQUA_ANKARA_LOCAL_API_URL=' "$ENV_FILE" 2>/dev/null | tail -n1 | cut -d= -f2- | tr -d '"'"'"' ' || true)
  if [[ -z "$url" ]]; then
    echo "$DEFAULT_ANKARA_PORT"
  elif [[ "$url" =~ ^https?://(localhost|127\.0\.0\.1)(:([0-9]+))?(/.*)?$ ]]; then
    echo "${BASH_REMATCH[3]:-80}"
  else
    echo "AQUA_ANKARA_LOCAL_API_URL is $url (not localhost), skipping the Ankara port." >&2
  fi
}

ports=("$METRO_PORT")
port=$(ankara_port)
[[ -n "$port" ]] && ports+=("$port")
ports+=("$@")

mapfile -t devices < <(adb devices | awk 'NR > 1 && $2 == "device" { print $1 }')
mapfile -t unauthorized < <(adb devices | awk 'NR > 1 && $2 == "unauthorized" { print $1 }')

for serial in "${unauthorized[@]}"; do
  echo "Skipping $serial: unauthorized. Accept the USB debugging prompt on the phone and rerun." >&2
done

if [[ ${#devices[@]} -eq 0 ]]; then
  echo "No authorized Android device connected." >&2
  exit 1
fi

for serial in "${devices[@]}"; do
  for p in "${ports[@]}"; do
    adb -s "$serial" reverse "tcp:$p" "tcp:$p" >/dev/null
  done
  echo "== $serial"
  adb -s "$serial" reverse --list
done

if [[ -n "$port" ]] && command -v curl >/dev/null 2>&1; then
  if ! curl -s -o /dev/null -m 3 "http://localhost:$port/"; then
    echo "Warning: nothing is answering on localhost:$port yet. Start the local Ankara server." >&2
  fi
fi
