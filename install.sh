#!/bin/sh
# Sync the plugin source from ~/Projects into the Omarchy plugin folder and
# put it on the bar. The validator rejects symlinked plugin folders, so this
# installs a real copy.
set -eu

SRC=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
ID=omarchy-russian-orders
DEST="$HOME/.config/omarchy/plugins/$ID"

mkdir -p "$HOME/.config/omarchy/plugins"
rm -rf "$DEST"
mkdir -p "$DEST"
cp -a "$SRC/manifest.json" "$SRC/orders.js" "$SRC/README.md" "$SRC/README-ru.md" \
  "$SRC/TECHNICAL.md" "$SRC/LICENSE" "$DEST/"
cp -a "$SRC"/*.qml "$DEST/"
cp -a "$SRC/i18n" "$SRC/lib" "$SRC/markets" "$SRC/docs" "$DEST/"

omarchy plugin validate "$DEST"
omarchy-shell shell rescanPlugins >/dev/null 2>&1 || true
sleep 1
omarchy bar put "$ID" --section right

# The long-lived shell caches compiled QML by plugin URL, so an edited widget
# is not picked up by a plain rescan. Restart the shell to load the new code.
omarchy-restart-shell >/dev/null 2>&1 || omarchy-shell shell reloadPlugins >/dev/null 2>&1 || true
echo "Installed $ID to $DEST"
