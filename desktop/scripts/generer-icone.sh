#!/bin/sh
# Rend build/icone.svg en build/icon.png : 1024 × 1024, fond TRANSPARENT.
#
# ⚠️  Chrome sans interface et non QuickLook : les vignettes QuickLook d'un SVG
#     sont posées sur du blanc, et l'icône aurait des coins blancs dans le Dock.
#     electron-builder tire de ce PNG l'.icns du Mac et l'.ico de Windows.
set -eu
cd "$(dirname "$0")/.."
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
[ -x "$CHROME" ] || { echo "Google Chrome introuvable : il sert à rendre l'icône." >&2; exit 1; }
TMP=$(mktemp -d)
printf '<!doctype html><html><head><style>html,body{margin:0;background:transparent}svg{display:block;width:1024px;height:1024px}</style></head><body>%s</body></html>' "$(cat build/icone.svg)" > "$TMP/icone.html"
"$CHROME" --headless=new --disable-gpu --hide-scrollbars --default-background-color=00000000 \
  --window-size=1024,1024 --screenshot="$TMP/icon.png" "file://$TMP/icone.html" >/dev/null 2>&1
cp "$TMP/icon.png" build/icon.png
rm -rf "$TMP"
sips -g pixelWidth -g pixelHeight -g hasAlpha build/icon.png
