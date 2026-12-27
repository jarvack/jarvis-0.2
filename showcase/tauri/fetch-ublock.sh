#!/bin/bash
# Puts uBlock Origin Lite at src-tauri/ublock/ for the browser in the dashboard (src-tauri/src/web.rs loads it into its own
# profile). Taken unmodified from its author's repository at one commit; Git checks every file against that hash.
# To update the filter lists, put the newest commit of https://github.com/uBlockOrigin/uBOL-home here.
set -euo pipefail
cd "$(dirname "$0")"
COMMIT="1fa52935f7f2c05f6940652bbd65f665275aab63" # 2026.1223.54
OUT="src-tauri/ublock"
if [ "$(cat "$OUT.version" 2>/dev/null)" = "$COMMIT" ] && [ -f "$OUT/manifest.json" ]; then exit 0; fi
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
echo "fetch-ublock: uBlock Origin Lite at ${COMMIT:0:12}" >&2
git init -q "$TMP"
git -C "$TMP" config core.autocrlf false
for n in 1 2 3; do git -C "$TMP" fetch -q --depth 1 https://github.com/uBlockOrigin/uBOL-home "$COMMIT" && break; [ "$n" = 3 ] && exit 1; sleep 5; done
git -C "$TMP" checkout -q FETCH_HEAD -- chromium
rm -rf "$OUT"; cp -R "$TMP/chromium" "$OUT"
echo "$COMMIT" > "$OUT.version"
