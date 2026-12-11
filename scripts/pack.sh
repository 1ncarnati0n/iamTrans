#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

node test.js

VERSION="$(node -e "console.log(JSON.parse(require('fs').readFileSync('manifest.json','utf8')).version)")"
if [[ -z "$VERSION" ]]; then
  echo "manifest.json version not found" >&2
  exit 1
fi

OUT_DIR="$ROOT/dist"
OUT_ZIP="$OUT_DIR/iamTrans-v${VERSION}.zip"
mkdir -p "$OUT_DIR"
rm -f "$OUT_ZIP"

FILES=(
  manifest.json
  background.js
  vault.js
  lib.js
  content.js
  content.css
  popup.html
  popup.js
  LICENSE
  icons/icon16.png
  icons/icon32.png
  icons/icon48.png
  icons/icon128.png
)

zip -X -9 "$OUT_ZIP" "${FILES[@]}"

# Ensure only whitelisted files are packaged (no .env, .DS_Store, tests, docs, scripts, etc.).
ALLOWED_PATTERN="^(manifest\.json|background\.js|vault\.js|lib\.js|content\.js|content\.css|popup\.html|popup\.js|LICENSE|icons/icon(16|32|48|128)\.png)$"
while IFS= read -r entry; do
  if [[ ! "$entry" =~ $ALLOWED_PATTERN ]]; then
    echo "Unexpected file in archive: $entry" >&2
    rm -f "$OUT_ZIP"
    exit 1
  fi
done < <(unzip -Z1 "$OUT_ZIP")

SIZE="$(wc -c < "$OUT_ZIP" | tr -d ' ')"
echo "Created $OUT_ZIP (${SIZE} bytes)"
