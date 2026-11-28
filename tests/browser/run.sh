#!/usr/bin/env bash
# Build, serve and run the browser smoke test.
#
# Headless Chromium needs libnspr4 / libnss3 / libasound2. Where those are not installed
# system-wide and you have no root, they can be unpacked into ~/.local/chromedeps:
#
#   mkdir -p ~/.local/chromedeps/debs && cd ~/.local/chromedeps/debs
#   # fetch libnspr4, libnss3 and libasound2t64 .debs matching your glibc, then:
#   for d in *.deb; do dpkg-deb -x "$d" ~/.local/chromedeps/root; done
#
# This script adds that prefix to LD_LIBRARY_PATH when it exists.
set -euo pipefail
cd "$(dirname "$0")/../.."

DEPS="$HOME/.local/chromedeps/root/usr/lib/x86_64-linux-gnu"
[ -d "$DEPS" ] && export LD_LIBRARY_PATH="$DEPS:${LD_LIBRARY_PATH:-}"

PORT="${PORT:-4173}"
npm run build

if ! curl -sS -o /dev/null "http://127.0.0.1:$PORT/" 2>/dev/null; then
  echo "starting preview server on $PORT"
  npx vite preview --port "$PORT" --host 127.0.0.1 >/tmp/rallygame-preview.log 2>&1 &
  SERVER=$!
  trap 'kill $SERVER 2>/dev/null || true' EXIT
  for _ in $(seq 1 40); do
    curl -sS -o /dev/null "http://127.0.0.1:$PORT/" 2>/dev/null && break
    sleep 0.25
  done
fi

node tests/browser/smoke.mjs "http://127.0.0.1:$PORT/"
