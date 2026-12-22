# Linux-Tray-Apps-Gnome (linux-tray-apps-gnome)

**Status: version 0.0.5 (2026-12-22).**

In the GNOME Extensions app it is called **Tray Apps**.

A GNOME Shell extension that puts many tray icons under **one icon** in the top panel. You choose which apps go into the group. Their own icons leave the panel, and a single group icon shows them all in its menu.

Part of the **JGu Linux Apps** series. Created by: JGu · Supported by Claude.

![icon](src/extension/icons/app.svg)

## Why

Most JGu Linux Apps have a tray icon, and the top panel runs out of space. This extension keeps one place for them without losing anything:

- Desktop notifications still work as before. They do not go through the tray.
- When a grouped app shows something new on its icon, the group icon shows it too.

## Features (0.0.1)

- **Group icon** in the top panel, Aurora style, with light and dark versions.
- **Group menu**:
  - One row for each grouped app, with its live icon (including the app's own badges) and its name.
  - Clicking a row does what a single click on the app's own tray icon does: it opens the app's tray menu (under the group icon), or the app's window when the app has no menu.
  - Apps that have both a menu and a window get a small "open" button on their row.
  - A middle click works as on the tray icon.
  - At the bottom, as in the tray menus of the JGu apps: **Show window** opens the extension's settings window, **Quit** switches the extension off (all icons go back to the panel; switch it on again in the Extensions app).
- **Attention badge**:
  - A grouped app reports `NeedsAttention`, its icon name says so (`…-unread`, `…-missed`, `…-alert`), or, for icons drawn as pictures, its picture changes and stays (icons that change all the time, like a live CPU graph, are ignored). The group icon then gets a red dot with the number of apps that have news, and the app's row gets a dot.
  - The dot clears when you open that app from the menu.
- **Preferences** (libadwaita, Aurora):
  - A list of running tray apps, each with an "in group" switch.
  - Grouping is opt-in: nothing is hidden by default. Apps you leave out (for example a weather app) keep their own icon in the panel.
  - The group order.
  - Apps are matched by their StatusNotifierItem `Id`, so the choice survives a restart.
- **Safe fallback**: if the Ubuntu AppIndicators extension is missing or its internals changed, nothing is hidden and all icons stay in the panel.
- **Polish translation**.
- **Debian package** that installs the extension system-wide.

### Later (0.0.2+)

- The app's tray menu as a submenu inside the group menu (in 0.0.1 it opens as its own menu under the group icon).
- Drag-and-drop ordering.
- Add new JGu apps to the group automatically.

## How it works

The [Ubuntu AppIndicators](https://github.com/ubuntu/gnome-shell-extension-appindicator) extension draws every tray icon as a panel button named `appindicator-<id>`. This extension does not replace it. It hides the buttons of the chosen apps and shows them in the group menu. It also watches each icon's `icon` signal to spot new badges. The apps themselves need no changes.

## Requirements

- Ubuntu with GNOME Shell 51.
- The Ubuntu AppIndicators extension (`ubuntu-appindicators@ubuntu.com`, package `gnome-shell-ubuntu-extensions`), enabled. Ubuntu has it by default.

## Install

Download `linux-tray-apps-gnome_0.0.5_all.deb` from [Releases](https://github.com/jgu-linux-apps/linux-tray-apps-gnome/releases), then:

```bash
sudo apt install ./linux-tray-apps-gnome_0.0.5_all.deb
```

Log out and back in (on Wayland GNOME Shell loads new extensions only at login), then:

```bash
gnome-extensions enable tray-apps-gnome@jgu
```

Open the settings from the group icon (**Show window**) or with `gnome-extensions prefs tray-apps-gnome@jgu`, and switch on the apps you want in the group.

To uninstall: `gnome-extensions disable tray-apps-gnome@jgu`, then `sudo apt remove linux-tray-apps-gnome`. All icons come back to the panel.

## Development

- UUID `tray-apps-gnome@jgu`, GJS (ES modules), GSettings, `prefs.js` with libadwaita.
- `src/extension/`: the extension. `lib/core.js` holds the pure logic, `lib/group.js` the panel button, menu and tracking.
- Unit tests: `cd src && gjs -m tests/test-core.js`
- Build the zip and the .deb: `bash src/packaging/build.sh` (output in `src/dist/`).
- UI test in a headless nested GNOME Shell on its own D-Bus session, memory-capped: `bash src/tools/nested/run.sh /tmp/tag-test` (screenshots in `shots/`). Test tray icons never reach the real panel.
- Pushing a `vX.Y.Z` tag builds the .deb on GitHub Actions and publishes it as a GitHub Release.

## Known limits

- Electron apps that do not set their own tray id all report `chrome_status_icon_1`. One switch then covers all of them.

## Version history

- **0.0.5** (2026-12-22): no more wide, hard-edged frame around the group menu when the Aurora Theme extension (or another shell theme with a soft menu shadow) is on. The menu card now has a plain background colour instead of a gradient, which St drew the shadow around as a hard rectangle.
- **0.0.4** (2026-12-06): **Show window** and **Quit** at the bottom of the group menu (Quit switches the extension off). Electron apps show their real name ("Linux WhazzApp" instead of "chrome_status_icon_1"), taken from the tray icon's tooltip.
- **0.0.3** (2026-12-06): apps with named tray icons (all JGu apps) light the badge only when the icon name says so ("…-unread", "…-missed", "…-alert"), so a mail read in the app, or a light/dark switch, no longer leaves a badge. The "picture changed" rule now applies only to icons drawn as pictures (e.g. Electron apps).
- **0.0.2** (2026-12-06): apps whose tray icon changes all the time (a live CPU graph, a weather picture) no longer light the badge; an icon change counts only after it has stayed for 5 seconds.
- **0.0.1** (2026-12-06): first release. Group icon with Aurora menu, opt-in grouping per app, attention badge, settings window, Polish translation.

## License

GPL-2.0-or-later, see [LICENSE](LICENSE).
