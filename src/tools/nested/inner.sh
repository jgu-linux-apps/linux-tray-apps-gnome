#!/usr/bin/env bash
# Runs inside the private D-Bus session started by run.sh. Do not run directly.
set -uo pipefail
OUT=$1; HERE=$2
LOG="$OUT/tray.log"; : > "$LOG"
SCHEMAS="$OUT/data/gnome-shell/extensions/tray-apps-gnome@jgu/schemas"
TAG="org.gnome.shell.extensions.tray-apps-gnome"
gs() { GSETTINGS_SCHEMA_DIR="$SCHEMAS" gsettings "$@"; }

gsettings set org.gnome.shell disable-user-extensions false
# EXTRA_EXTENSIONS: more installed extensions to run alongside, e.g. "'gnome-aurora-theme@jgu'"
gsettings set org.gnome.shell enabled-extensions "['ubuntu-appindicators@ubuntu.com', 'tray-apps-gnome@jgu', 'tag-test-helper@jgu'${EXTRA_EXTENSIONS:+, $EXTRA_EXTENSIONS}]"
gsettings set org.gnome.desktop.interface color-scheme "${COLOR_SCHEME:-prefer-dark}"

gnome-shell --headless --virtual-monitor 1280x720 > "$OUT/shell.log" 2>&1 &
SHELL_PID=$!
cleanup() { kill $(jobs -p) 2>/dev/null; wait 2>/dev/null; }
trap cleanup EXIT

for _ in $(seq 60); do
    gdbus introspect --session -d org.jgu.TagTest -o /org/jgu/TagTest >/dev/null 2>&1 && break
    sleep 0.5
done
ev() { gdbus call --session -d org.jgu.TagTest -o /org/jgu/TagTest -m org.jgu.TagTest.Eval "$1" | sed -e "s/^('//" -e "s/',)$//"; }
shot() { gdbus call --session -d org.jgu.TagTest -o /org/jgu/TagTest -m org.jgu.TagTest.Screenshot "$OUT/shots/$1.png" >/dev/null; }
step() { echo; echo "== $*"; }

step "shell up"
ev "Main.overview.hide(); return Object.keys(Main.panel.statusArea)"

export WAYLAND_DISPLAY=$(ls "$XDG_RUNTIME_DIR" | grep -E '^wayland-[0-9]+$' | head -1)
python3 "$HERE/fake_tray.py" "$LOG" "fake-weather:weather-few-clouds:Weather" "fake-chat:emblem-default:Chat" "fake-pic:pixmap:3060c0:~Pictures" &
GDK_BACKEND=wayland python3 "$HERE/menu_tray.py" "$LOG" 2>"$OUT/menu_tray.err" &
sleep 4
step "tray icons registered"
ev "return Object.keys(Main.panel.statusArea).filter(k => k.startsWith('appindicator-')).map(k => [k, Main.panel.statusArea[k]._indicator.id, Main.panel.statusArea[k].container.visible])"
gs get $TAG running-ids
shot 01-nothing-grouped

step "group fake-chat, fake-pic and fake-menu (fake-weather stays)"
gs set $TAG grouped-ids "['fake-chat', 'fake-pic', 'fake-menu']"
sleep 1
ev "return Object.keys(Main.panel.statusArea).filter(k => k.startsWith('appindicator-')).map(k => [Main.panel.statusArea[k]._indicator.id, Main.panel.statusArea[k].container.visible])"
ev "const b = Main.panel.statusArea['tray-apps-gnome']; return {rows: [...b._rows.values()].map(r => r._label.text), badge: b._badge.visible ? b._badge.text : ''}"
shot 02-grouped

step "fake-chat (named icon) goes to a name without news -> no badge"
gdbus call --session -d org.jgu.FakeTray -o /org/jgu/FakeTray -m org.jgu.FakeTray.SetIcon fake-chat emblem-important >/dev/null
sleep 6
ev "const b = Main.panel.statusArea['tray-apps-gnome']; return {namedChangeBadge: b._badge.visible ? b._badge.text : ''}"
step "fake-chat named icon says unread -> badge at once"
gdbus call --session -d org.jgu.FakeTray -o /org/jgu/FakeTray -m org.jgu.FakeTray.SetIcon fake-chat mail-unread >/dev/null
sleep 1
ev "const b = Main.panel.statusArea['tray-apps-gnome']; return {unreadBadge: b._badge.visible ? b._badge.text : ''}"
step "back to a calm name -> badge clears without opening the app"
gdbus call --session -d org.jgu.FakeTray -o /org/jgu/FakeTray -m org.jgu.FakeTray.SetIcon fake-chat emblem-default >/dev/null
sleep 1
ev "const b = Main.panel.statusArea['tray-apps-gnome']; return {calmBadge: b._badge.visible ? b._badge.text : ''}"

step "fake-pic (a picture icon) changes -> no badge at once, badge once the picture settles"
gdbus call --session -d org.jgu.FakeTray -o /org/jgu/FakeTray -m org.jgu.FakeTray.SetIcon fake-pic pixmap:c08030 >/dev/null
sleep 1
ev "const b = Main.panel.statusArea['tray-apps-gnome']; return {badgeBeforeSettle: b._badge.visible ? b._badge.text : ''}"
sleep 5
ev "const b = Main.panel.statusArea['tray-apps-gnome']; return {badge: b._badge.visible ? b._badge.text : '', dots: [...b._rows.values()].map(r => [r._label.text, r._dot.visible])}"
shot 02b-badge-in-panel
ev "Main.panel.statusArea['tray-apps-gnome'].menu.open(); return true"
sleep 1
shot 03-menu-with-badge

step "click the Pictures row -> Activate, badge clears"
ev "const b = Main.panel.statusArea['tray-apps-gnome']; const row = [...b._rows.values()].find(r => r._label.text === 'Pictures'); row.activate(null); return true"
sleep 1
grep "fake-pic Activate" "$LOG" && echo "activate OK"
ev "const b = Main.panel.statusArea['tray-apps-gnome']; return {badge: b._badge.visible ? b._badge.text : '', open: b.menu.isOpen}"

step "fake-pic redraws its icon every second (a live icon) -> never a badge"
for icon in pixmap:c03030 pixmap:30c030 pixmap:c0c030 pixmap:30c0c0 pixmap:c030c0 pixmap:808080 pixmap:3060c0; do
    gdbus call --session -d org.jgu.FakeTray -o /org/jgu/FakeTray -m org.jgu.FakeTray.SetIcon fake-pic $icon >/dev/null
    sleep 1
    ev "const b = Main.panel.statusArea['tray-apps-gnome']; return '$icon badge=' + (b._badge.visible ? b._badge.text : '')"
done
sleep 6
ev "const b = Main.panel.statusArea['tray-apps-gnome']; return {badgeAfterLive: b._badge.visible ? b._badge.text : ''}"

step "click the Menu App row -> its own menu under the group icon"
ev "const b = Main.panel.statusArea['tray-apps-gnome']; b.menu.open(); const row = [...b._rows.values()].find(r => r._label.text === 'Menu App'); row.activate(null); return row._label.text"
sleep 1.5
ev "const e = Object.values(Main.panel.statusArea).find(x => x?._indicator?.id === 'fake-menu'); return {open: e.menu.isOpen, items: e.menu._getMenuItems().map(i => i.label?.text ?? '')}"
shot 04-app-menu
ev "const e = Object.values(Main.panel.statusArea).find(x => x?._indicator?.id === 'fake-menu'); e.menu._getMenuItems()[0].activate(Clutter.get_current_event() ?? {get_time: () => global.get_current_time()}); return true"
sleep 1
grep "fake-menu clicked" "$LOG" && echo "app menu item OK"

step "NeedsAttention -> badge"
gdbus call --session -d org.jgu.FakeTray -o /org/jgu/FakeTray -m org.jgu.FakeTray.SetStatus fake-chat NeedsAttention >/dev/null
sleep 1
ev "const b = Main.panel.statusArea['tray-apps-gnome']; return b._badge.visible ? b._badge.text : ''"
gdbus call --session -d org.jgu.FakeTray -o /org/jgu/FakeTray -m org.jgu.FakeTray.SetStatus fake-chat Active >/dev/null

step "ungroup fake-menu -> its icon comes back"
gs set $TAG grouped-ids "['fake-chat']"
sleep 1
ev "return Object.keys(Main.panel.statusArea).filter(k => k.startsWith('appindicator-')).map(k => [Main.panel.statusArea[k]._indicator.id, Main.panel.statusArea[k].container.visible])"

step "extension load order"
ev "return Main.extensionManager._extensionOrder"
step "disable the extension -> every icon back in the panel"
gnome-extensions disable tray-apps-gnome@jgu
sleep 3
ev "return {group: !!Main.panel.statusArea['tray-apps-gnome'], icons: Object.keys(Main.panel.statusArea).filter(k => k.startsWith('appindicator-')).map(k => [Main.panel.statusArea[k]._indicator.id, Main.panel.statusArea[k].container.visible])}"
gnome-extensions enable tray-apps-gnome@jgu
sleep 1
ev "return Object.keys(Main.panel.statusArea).filter(k => k.startsWith('appindicator-')).map(k => [Main.panel.statusArea[k]._indicator.id, Main.panel.statusArea[k].container.visible])"
gs get $TAG known-apps
shot 05-re-enabled

step "settings window"
gnome-extensions prefs tray-apps-gnome@jgu
sleep 4
ev "return global.get_window_actors().map(a => a.meta_window.get_title())"
shot 06-prefs
ev "for (const a of global.get_window_actors()) a.meta_window.delete(global.get_current_time()); return true"
sleep 1

step "bottom of the group menu: Show window and Quit"
ev "const b = Main.panel.statusArea['tray-apps-gnome']; return b.menu._getMenuItems().slice(-2).map(i => i.label?.text ?? '')"
step "Quit -> the extension switches off, every icon back in the panel"
ev "const b = Main.panel.statusArea['tray-apps-gnome']; b.menu.open(); b.menu._getMenuItems().at(-1).activate(Clutter.get_current_event()); return true"
sleep 3
ev "return {state: Main.extensionManager.lookup('tray-apps-gnome@jgu').state, group: !!Main.panel.statusArea['tray-apps-gnome'], icons: Object.keys(Main.panel.statusArea).filter(k => k.startsWith('appindicator-')).map(k => [Main.panel.statusArea[k]._indicator.id, Main.panel.statusArea[k].container.visible])}"
shot 07-after-quit

step "shell errors mentioning tray-apps"
grep -i -E "tray-apps|JS ERROR|TypeError|already disposed|allocate a size" "$OUT/shell.log" | grep -v "^$" | head -20
echo "== done"
