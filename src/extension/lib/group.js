// SPDX-License-Identifier: GPL-2.0-or-later
// The group icon in the top bar and the logic that moves chosen tray icons into it.
//
// The Ubuntu AppIndicators extension draws every tray icon as a panel button
// (Main.panel.statusArea['appindicator-…']). We never talk to the tray apps ourselves:
// we hide the containers of the chosen buttons and show a row for each in our menu.
// A row does what a click on the hidden icon would do. When anything looks unfamiliar
// we hide nothing, so the worst case is the panel as it was.

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as BoxPointer from 'resource:///org/gnome/shell/ui/boxpointer.js';

import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

import * as Core from './core.js';

const ROLE = 'tray-apps-gnome';
const PANEL_ICON = 'tray-apps-group1.svg';
const ROW_ICON_SIZE = 18;

function pixmapDigest(pixmap) {
    try {
        if (!pixmap || !pixmap.n_children())
            return '';
        return GLib.compute_checksum_for_bytes(GLib.ChecksumType.MD5, pixmap.get_data_as_bytes()) ?? '';
    } catch {
        return '';
    }
}

/** One row in the group menu */
const AppRow = GObject.registerClass(
class AppRow extends PopupMenu.PopupBaseMenuItem {
    _init(entry, grouper) {
        super._init({style_class: 'tag-row'});
        this._entry = entry;
        this._grouper = grouper;

        this._iconBin = new St.Bin({style_class: 'tag-row-icon', y_align: Clutter.ActorAlign.CENTER});
        this.add_child(this._iconBin);
        this._iconBin.set_child(grouper.makeRowIcon(entry));

        this._label = new St.Label({style_class: 'tag-row-title', y_align: Clutter.ActorAlign.CENTER,
            x_expand: true});
        this.add_child(this._label);
        this.label_actor = this._label;

        this._dot = new St.Widget({style_class: 'tag-row-dot', y_align: Clutter.ActorAlign.CENTER,
            visible: false});
        this.add_child(this._dot);

        // apps with both a menu and a window get a second button to open the window directly
        this._openButton = new St.Button({
            style_class: 'tag-row-open',
            child: new St.Icon({icon_name: 'window-new-symbolic', icon_size: 14}),
            y_align: Clutter.ActorAlign.CENTER,
            can_focus: true,
            accessible_name: _('Open the app'),
        });
        this._openButton.connect('clicked', () => grouper.activateApp(this._entry));
        this.add_child(this._openButton);

        this.update();
    }

    update() {
        const e = this._entry;
        this._label.text = this._grouper.titleOf(e);
        this._dot.visible = e.attention;
        this._openButton.visible = this._grouper.hasMenu(e) && e.indicator.supportsActivation !== false;
    }

    activate(event) {
        // a click on the small "open" button must not also run the row's own action
        let source = null;
        try {
            source = event ? global.stage.get_event_actor(event) : null;
        } catch {
            // older event API: treat as a row click
        }
        if (source && (source === this._openButton || this._openButton.contains(source)))
            return;

        let button = 0;
        try {
            button = event?.get_button?.() ?? 0;
        } catch {
            // key press: no button
        }
        if (button === Clutter.BUTTON_MIDDLE)
            this._grouper.secondaryActivateApp(this._entry, event); // like a middle click on the tray icon
        else
            this._grouper.clickApp(this._entry, event); // like a single click on the tray icon
        super.activate(event);
    }
});

/** The single icon in the top bar */
const GroupButton = GObject.registerClass(
class GroupButton extends PanelMenu.Button {
    _init(grouper) {
        super._init(0.5, _('Tray Apps'));
        this._grouper = grouper;

        const stack = new St.Widget({layout_manager: new Clutter.BinLayout(), y_align: Clutter.ActorAlign.CENTER});
        this._icon = new St.Icon({
            gicon: Gio.FileIcon.new(grouper.dir.get_child('icons').get_child(PANEL_ICON)),
            style_class: 'tag-panel-icon',
        });
        stack.add_child(this._icon);
        // the badge sits on the icon's top-right corner; translation (not margins) moves it
        // out a little without changing the button's size
        this._badge = new St.Label({
            style_class: 'tag-badge',
            x_align: Clutter.ActorAlign.END,
            y_align: Clutter.ActorAlign.START,
            translation_x: 5,
            translation_y: -3,
            visible: false,
        });
        stack.add_child(this._badge);
        this.add_child(stack);

        this.menu.box.add_style_class_name('tag-menu');
        this._section = new PopupMenu.PopupMenuSection();
        this.menu.addMenuItem(this._section);
        this._empty = new PopupMenu.PopupMenuItem(_('No grouped apps are running'), {reactive: false});
        this._empty.add_style_class_name('tag-muted');
        this.menu.addMenuItem(this._empty);
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        // like the tray menus of the JGu apps: the extension's own window, and Quit
        this.menu.addAction(_('Show window'), () => grouper.openPreferences(), 'preferences-system-symbolic');
        this.menu.addAction(_('Quit'), () => grouper.quit(), 'system-shutdown-symbolic');
        this._rows = new Map();
    }

    setBadge(text) {
        this._badge.text = text;
        this._badge.visible = text !== '';
    }

    setTheme(classes) {
        for (const c of ['tag-aurora', 'tag-dark', 'tag-light'])
            this.menu.box.remove_style_class_name(c);
        for (const c of classes)
            this.menu.box.add_style_class_name(c);
    }

    /** Rebuild the rows: `entries` in menu order */
    setEntries(entries) {
        const wanted = new Set(entries.map(e => e.key));
        for (const [key, row] of this._rows) {
            if (!wanted.has(key)) {
                row.destroy();
                this._rows.delete(key);
            }
        }
        entries.forEach((entry, index) => {
            let row = this._rows.get(entry.key);
            if (!row) {
                row = new AppRow(entry, this._grouper);
                this._rows.set(entry.key, row);
                this._section.addMenuItem(row, index);
            } else {
                this._section.moveMenuItem(row, index);
                row.update();
            }
        });
        this._empty.visible = entries.length === 0;
    }

    updateRow(entry) {
        this._rows.get(entry.key)?.update();
    }
});

export class Grouper {
    constructor(extension) {
        this._extension = extension;
        this.dir = extension.dir;
        this._settings = extension.getSettings();
        this._interface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        this._entries = new Map(); // statusArea key → entry
        this._known = Core.parseKnownApps(this._settings.get_string('known-apps'));
        this._grouped = this._settings.get_strv('grouped-ids');
        this._idles = new Set();
    }

    enable() {
        this._button = new GroupButton(this);
        // the shell destroys panel buttons itself on shutdown
        this._button.connect('destroy', () => {
            this._button = null;
        });
        Main.panel.addToStatusArea(ROLE, this._button, 0, 'right');
        this._applyTheme();

        this._settings.connectObject(
            'changed::grouped-ids', () => {
                this._grouped = this._settings.get_strv('grouped-ids');
                this._syncAll();
            },
            'changed::badge-on-icon-change', () => this._syncAll(),
            'changed::show-badge-count', () => this._updateBadge(),
            'changed::hide-when-empty', () => this._rebuildMenu(),
            'changed::theme', () => this._applyTheme(),
            this);
        this._interface.connectObject('changed::color-scheme', () => this._applyTheme(), this);

        // tray icons come and go with their apps: watch the three panel boxes
        for (const box of [Main.panel._leftBox, Main.panel._centerBox, Main.panel._rightBox]) {
            box?.connectObject('child-added', () => this._queueScan(),
                'child-removed', () => this._queueScan(), this);
        }
        this._scan();
    }

    disable() {
        for (const id of this._idles)
            GLib.source_remove(id);
        this._idles.clear();
        if (this._knownTimeout) {
            GLib.source_remove(this._knownTimeout);
            this._knownTimeout = 0;
            this._writeKnown();
        }
        for (const box of [Main.panel._leftBox, Main.panel._centerBox, Main.panel._rightBox])
            box?.disconnectObject(this);
        this._settings.disconnectObject(this);
        this._interface.disconnectObject(this);
        for (const key of [...this._entries.keys()])
            this._untrack(key, true);
        this._button?.destroy();
        this._button = null;
        this._settings = null;
        this._interface = null;
    }

    // ---- tracking the AppIndicators buttons ----

    _queueScan() {
        if (this._scanQueued)
            return;
        this._scanQueued = true;
        const id = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._idles.delete(id);
            this._scanQueued = false;
            this._scan();
            return GLib.SOURCE_REMOVE;
        });
        this._idles.add(id);
    }

    _scan() {
        const seen = new Set();
        for (const [key, button] of Object.entries(Main.panel.statusArea)) {
            if (!Core.isAppIndicatorButton(key, button))
                continue;
            seen.add(key);
            const entry = this._entries.get(key);
            if (entry && entry.button !== button)
                this._untrack(key, false);
            if (!this._entries.has(key))
                this._track(key, button);
        }
        for (const key of [...this._entries.keys()]) {
            if (!seen.has(key))
                this._untrack(key, false);
        }
        this._publishRunning();
        this._rebuildMenu();
    }

    _track(key, button) {
        const indicator = button._indicator;
        const entry = {
            key, button, indicator,
            id: null,
            title: '',
            hidden: false,
            baseline: null,
            signature: null,
            attention: false,
            tooltipTitle: null, // from the app's ToolTip, for apps without a Title
            tooltipAsked: false,
            iconState: null, // Core.noteIconChange history: spots "live" icons
            settleId: 0,
            signalIds: [],
        };
        this._entries.set(key, entry);

        const on = (signal, fn) => entry.signalIds.push(indicator.connect(signal, fn));
        on('ready', () => this._refresh(entry));
        on('reset', () => this._refresh(entry));
        on('status', () => this._refresh(entry));
        on('accessible-name', () => this._refresh(entry));
        on('icon', () => this._onIcon(entry));
        on('destroy', () => this._queueScan());

        button.connectObject('destroy', () => this._untrack(key, false), this);
        // the panel shows the container again when it re-adds the icon (e.g. tray position change)
        button.container.connectObject('notify::visible', () => {
            if (entry.hidden && button.container.visible)
                button.container.hide();
        }, this);

        this._refresh(entry);
    }

    _untrack(key, restore) {
        const entry = this._entries.get(key);
        if (!entry)
            return;
        this._entries.delete(key);
        this._clearSettle(entry);
        try {
            for (const id of entry.signalIds)
                entry.indicator.disconnect(id);
        } catch {
            // the indicator may already be destroyed
        }
        try {
            entry.button.disconnectObject(this);
            entry.button.container?.disconnectObject(this);
            if (restore && entry.hidden)
                entry.button.container?.show();
        } catch {
            // the button may already be destroyed
        }
        entry.hidden = false;
        this._rebuildMenu();
    }

    /** Re-read one indicator: id, title, hidden or not, attention */
    _refresh(entry) {
        const ind = entry.indicator;
        const ready = !!ind.isReady && !!ind.id;
        entry.id = ready ? ind.id : null;
        entry.title = ready ? this.titleOf(entry) : '';

        if (ready) {
            this._fetchTooltipTitle(entry);
            this._remember(entry);
            this._setSignature(entry, this._signatureOf(entry));
            this._updateAttention(entry);
        }

        const shouldHide = ready && this._grouped.includes(entry.id);
        const container = entry.button.container;
        if (shouldHide && !entry.hidden) {
            entry.hidden = true;
            container.hide();
        } else if (!shouldHide && entry.hidden) {
            entry.hidden = false;
            container.show();
        }
        this._publishRunning();
        this._rebuildMenu();
    }

    _syncAll() {
        for (const entry of this._entries.values())
            this._refresh(entry);
        this._rebuildMenu();
    }

    _onIcon(entry) {
        if (!entry.id)
            return;
        this._setSignature(entry, this._signatureOf(entry));
        this._remember(entry);
        this._updateAttention(entry);
        this._button?.updateRow(entry);
        this._updateBadge();
    }

    /** Take a new icon signature; note real changes so live icons (graphs, weather) are spotted */
    _setSignature(entry, sig) {
        if (entry.baseline === null) {
            entry.baseline = sig;
            entry.signature = sig;
            return;
        }
        if (sig === entry.signature)
            return;
        entry.signature = sig;
        const now = this._now();
        entry.iconState = Core.noteIconChange(entry.iconState, sig, now);
        // a live icon is never news: what it shows now counts as seen
        if (Core.isLive(entry.iconState, now))
            entry.baseline = sig;
        // look again once the icon has had time to settle
        this._clearSettle(entry);
        entry.settleId = GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, Core.SETTLE_S * 1000 + 100, () => {
            this._idles.delete(entry.settleId);
            entry.settleId = 0;
            this._updateAttention(entry);
            this._button?.updateRow(entry);
            this._updateBadge();
            return GLib.SOURCE_REMOVE;
        });
        this._idles.add(entry.settleId);
    }

    _clearSettle(entry) {
        if (entry.settleId) {
            GLib.source_remove(entry.settleId);
            this._idles.delete(entry.settleId);
            entry.settleId = 0;
        }
    }

    _now() {
        return GLib.get_monotonic_time() / 1e6;
    }

    _signatureOf(entry) {
        const ind = entry.indicator;
        try {
            const icon = ind.status === 'NeedsAttention' ? ind.attentionIcon : ind.icon;
            return Core.iconSignature({
                name: icon.name, theme: icon.theme, status: ind.status,
                pixmapDigest: pixmapDigest(icon.pixmap),
            });
        } catch {
            return '';
        }
    }

    _updateAttention(entry) {
        let iconName = '';
        try {
            iconName = entry.indicator.icon.name ?? '';
        } catch {
            // keep ''
        }
        const now = this._now();
        entry.attention = Core.hasAttention({
            status: entry.indicator.status,
            iconName,
            signature: entry.signature,
            baseline: entry.baseline,
            badgeOnIconChange: this._settings.get_boolean('badge-on-icon-change'),
            settled: Core.isSettled(entry.iconState, now),
            live: Core.isLive(entry.iconState, now),
        });
    }

    /** the user looked at the app: the current icon becomes the "seen" one */
    _markSeen(entry) {
        entry.baseline = entry.signature;
        this._updateAttention(entry);
        this._button?.updateRow(entry);
        this._updateBadge();
    }

    // ---- the menu ----

    _visibleGrouped() {
        const list = [...this._entries.values()].filter(e => e.hidden && e.indicator.status !== 'Passive');
        return Core.sortForMenu(list, this._grouped);
    }

    _rebuildMenu() {
        if (!this._button)
            return;
        const entries = this._visibleGrouped();
        this._button.setEntries(entries);
        this._button.visible = !(this._settings.get_boolean('hide-when-empty') && entries.length === 0);
        this._updateBadge();
    }

    _updateBadge() {
        if (!this._button)
            return;
        const count = this._visibleGrouped().filter(e => e.attention).length;
        this._button.setBadge(Core.badgeText(count, this._settings.get_boolean('show-badge-count')));
    }

    _applyTheme() {
        if (!this._button)
            return;
        if (this._settings.get_string('theme') !== 'aurora') {
            this._button.setTheme([]);
            return;
        }
        const dark = this._interface.get_string('color-scheme') === 'prefer-dark';
        this._button.setTheme(['tag-aurora', dark ? 'tag-dark' : 'tag-light']);
    }

    titleOf(entry) {
        const ind = entry.indicator;
        try {
            const tooltipTitle = entry.tooltipTitle ?? this._cachedTooltipTitle(entry);
            return Core.pickTitle({accessibleName: ind.accessibleName ?? '', tooltipTitle,
                title: ind.title ?? '', id: ind.id ?? ''}) || _('Unknown app');
        } catch {
            return ind.id || _('Unknown app');
        }
    }

    hasMenu(entry) {
        return (entry.button.menu?.numMenuItems ?? 0) > 0;
    }

    /** An icon for a row: the AppIndicators icon class itself, so it follows every icon change */
    makeRowIcon(entry) {
        try {
            const IconActor = entry.button._icon?.constructor;
            if (IconActor)
                return new IconActor(entry.indicator, ROW_ICON_SIZE);
        } catch (e) {
            console.debug(`tray-apps-gnome: no live icon for ${entry.id}: ${e}`);
        }
        return new St.Icon({icon_name: 'application-x-executable-symbolic', icon_size: ROW_ICON_SIZE});
    }

    /** Same as a single click on the hidden tray icon: its menu if it has one, else its window */
    clickApp(entry, event) {
        this._markSeen(entry);
        if (this.hasMenu(entry)) {
            // let our menu finish closing first, then open the app's own menu under the group icon
            this._later(() => this._openAppMenu(entry));
        } else {
            this.activateApp(entry, event);
        }
    }

    activateApp(entry, event = null) {
        this._markSeen(entry);
        this._button?.menu.close(BoxPointer.PopupAnimation.NONE);
        const [x, y] = this._pointer();
        const time = event?.get_time?.() ?? global.get_current_time();
        entry.indicator.open(x, y, time).catch?.(e => console.warn(`tray-apps-gnome: ${e}`));
    }

    secondaryActivateApp(entry, event) {
        this._markSeen(entry);
        this._button?.menu.close(BoxPointer.PopupAnimation.NONE);
        const [x, y] = this._pointer();
        const time = event?.get_time?.() ?? global.get_current_time();
        entry.indicator.secondaryActivate(time, x, y).catch?.(e => console.warn(`tray-apps-gnome: ${e}`));
    }

    _openAppMenu(entry) {
        const menu = entry.button.menu;
        if (!menu || !this._button || !this._entries.has(entry.key))
            return;
        // PopupMenu.open() places the menu next to sourceActor; the real one is hidden,
        // so point it at the group icon just for the placement.
        const source = menu.sourceActor;
        menu.sourceActor = this._button;
        try {
            menu.open(BoxPointer.PopupAnimation.FULL);
        } finally {
            menu.sourceActor = source;
        }
    }

    _pointer() {
        const [x, y] = global.get_pointer();
        return [x, y];
    }

    _later(fn) {
        const id = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._idles.delete(id);
            fn();
            return GLib.SOURCE_REMOVE;
        });
        this._idles.add(id);
    }

    /** The ToolTip title, when the AppIndicators proxy has it cached; '' otherwise */
    _cachedTooltipTitle(entry) {
        try {
            // ToolTip = (icon name, icon pixmaps, title, description)
            return entry.indicator._proxy?.get_cached_property('ToolTip')?.deep_unpack()?.[2] ?? '';
        } catch {
            return '';
        }
    }

    /**
     * Electron apps leave Title empty and name themselves only in the ToolTip, which the
     * AppIndicators proxy does not always cache: ask the app once, then refresh the name.
     */
    _fetchTooltipTitle(entry) {
        if (entry.tooltipAsked)
            return;
        entry.tooltipAsked = true;
        const proxy = entry.indicator._proxy;
        if (!proxy?.gConnection || !proxy.gNameOwner)
            return;
        proxy.gConnection.call(proxy.gNameOwner, proxy.gObjectPath, 'org.freedesktop.DBus.Properties', 'Get',
            new GLib.Variant('(ss)', [proxy.gInterfaceName, 'ToolTip']), null, Gio.DBusCallFlags.NONE, 2000,
            null, (conn, res) => {
                try {
                    const [value] = conn.call_finish(res).deep_unpack();
                    const title = value.deep_unpack()?.[2] ?? '';
                    if (!title || !this._entries.has(entry.key))
                        return;
                    entry.tooltipTitle = title;
                    this._refresh(entry);
                    this._button?.updateRow(entry);
                } catch {
                    // no tooltip: keep the name we have
                }
            });
    }

    /** Quit = switch the extension off, like its switch in the Extensions app; all icons go back to the panel */
    quit() {
        const uuid = this._extension.uuid;
        this._button?.menu.close(BoxPointer.PopupAnimation.NONE);
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            Main.extensionManager.disableExtension(uuid);
            return GLib.SOURCE_REMOVE;
        });
    }

    openPreferences() {
        try {
            this._extension.openPreferences();
        } catch (e) {
            console.warn(`tray-apps-gnome: cannot open preferences: ${e}`);
        }
    }

    // ---- what Settings shows ----

    _remember(entry) {
        let icon = {};
        try {
            icon = entry.indicator.icon;
        } catch {
            // keep {}
        }
        const next = Core.rememberApp(this._known, entry.id, {
            title: this.titleOf(entry),
            iconName: icon.name ?? '',
            iconThemePath: icon.theme ?? '',
        }, Math.floor(Date.now() / 1000), this._grouped);
        const changed = Core.knownAppsChanged(this._known, next);
        this._known = next;
        if (changed)
            this._scheduleKnownWrite(1);
    }

    _scheduleKnownWrite(seconds) {
        if (this._knownTimeout)
            return;
        this._knownTimeout = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT_IDLE, seconds, () => {
            this._knownTimeout = 0;
            this._writeKnown();
            return GLib.SOURCE_REMOVE;
        });
    }

    _writeKnown() {
        this._settings?.set_string('known-apps', JSON.stringify(this._known));
    }

    _publishRunning() {
        const ids = [...new Set([...this._entries.values()].map(e => e.id).filter(Boolean))].sort();
        if (ids.join('\n') !== this._settings.get_strv('running-ids').join('\n'))
            this._settings.set_strv('running-ids', ids);
    }
}
