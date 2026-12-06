#!/usr/bin/env bash
# Builds:
#   dist/tray-apps-gnome@jgu.shell-extension.zip   (extensions.gnome.org upload / gnome-extensions install)
#   dist/linux-tray-apps-gnome_<version>_all.deb   (system-wide install)
set -euo pipefail
cd "$(dirname "$0")/.."

UUID=tray-apps-gnome@jgu
SCHEMA=org.gnome.shell.extensions.tray-apps-gnome.gschema.xml
PKG=linux-tray-apps-gnome
VERSION=${VERSION:-0.0.4}
META_VERSION=$(sed -n 's/.*"version-name": "\(.*\)".*/\1/p' extension/metadata.json)
[ "$META_VERSION" = "$VERSION" ] || { echo "metadata.json version-name ($META_VERSION) differs from VERSION ($VERSION)"; exit 1; }

gjs -m tests/test-core.js

mkdir -p dist
# Pack by hand (same layout as `gnome-extensions pack`), so the build needs no GNOME Shell
STAGE=$(mktemp -d)
BUILD=$(mktemp -d)
trap 'rm -rf "$STAGE" "$BUILD"' EXIT
cp extension/metadata.json extension/extension.js extension/prefs.js extension/stylesheet.css "$STAGE/"
cp -r extension/lib extension/icons "$STAGE/"
mkdir -p "$STAGE/schemas"
cp "extension/schemas/$SCHEMA" "$STAGE/schemas/"
for po in po/*.po; do
    lang=$(basename "$po" .po)
    mkdir -p "$STAGE/locale/$lang/LC_MESSAGES"
    msgfmt -o "$STAGE/locale/$lang/LC_MESSAGES/tray-apps-gnome.mo" "$po"
done
ZIP="$PWD/dist/$UUID.shell-extension.zip"
rm -f "$ZIP"
(cd "$STAGE" && TZ=UTC find . -exec touch -d @0 {} + && zip -qrX "$ZIP" .)
ZIP="dist/$UUID.shell-extension.zip"

EXT_DIR="$BUILD/usr/share/gnome-shell/extensions/$UUID"
mkdir -p "$EXT_DIR" "$BUILD/DEBIAN" "$BUILD/usr/share/doc/$PKG"
unzip -q "$ZIP" -d "$EXT_DIR"
glib-compile-schemas "$EXT_DIR/schemas"
find "$EXT_DIR" -type d -exec chmod 755 {} +
find "$EXT_DIR" -type f -exec chmod 644 {} +
install -m644 ../README.md "$BUILD/usr/share/doc/$PKG/README.md"
install -m644 ../LICENSE "$BUILD/usr/share/doc/$PKG/copyright"

cat > "$BUILD/DEBIAN/control" <<CONTROL
Package: $PKG
Version: $VERSION
Section: gnome
Priority: optional
Architecture: all
Installed-Size: $(du -sk "$BUILD/usr" | cut -f1)
Depends: gnome-shell (>= 51)
Recommends: gnome-shell-ubuntu-extensions | gnome-shell-extension-appindicator
Maintainer: JGu <noreply@github.com>
Homepage: https://github.com/jgu-linux-apps/$PKG
Description: Tray Apps – the tray icons you choose under one icon in the top bar
 GNOME Shell extension that moves the tray icons of the apps you pick into
 one group icon, so the top bar keeps space. The other apps keep their own
 icon. A badge on the group icon shows when a grouped app has something new;
 desktop notifications are not touched. Works on top of the Ubuntu
 AppIndicators extension. Enable with:
   gnome-extensions enable $UUID
 Created by: JGu. Supported by Claude.
CONTROL

fakeroot dpkg-deb --build -Zxz "$BUILD" "dist/${PKG}_${VERSION}_all.deb" >/dev/null
echo "$ZIP"
echo "dist/${PKG}_${VERSION}_all.deb"
