// SPDX-License-Identifier: GPL-2.0-or-later
// Settings window of Tray Apps: choose which tray apps go under the group icon.
// The extension (in GNOME Shell) writes the apps it has seen to "known-apps" and
// the ones with an icon right now to "running-ids"; this window only reads them.

import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences, gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import * as Core from './lib/core.js';

const AURORA_CSS = `
window.tag-aurora.tag-light, window.tag-aurora.tag-light headerbar {
  background-image: linear-gradient(180deg, #fbfaff, #eef4ff);
  color: #1f1a3a;
}
window.tag-aurora.tag-dark, window.tag-aurora.tag-dark headerbar {
  background-image: linear-gradient(180deg, #14172b, #0c0e1a);
  color: #ecebff;
}
window.tag-aurora headerbar { box-shadow: none; }
window.tag-aurora.tag-light .boxed-list { background-color: #ffffff; border: 1px solid #dcd5f7; }
window.tag-aurora.tag-dark .boxed-list { background-color: #171a30; border: 1px solid #2c3150; }
window.tag-aurora.tag-light row:hover { background-color: #f4f1ff; }
window.tag-aurora.tag-dark row:hover { background-color: #1e2340; }
window.tag-aurora switch:checked { background-image: linear-gradient(90deg, #7c5cff, #22b8e6); }
window.tag-aurora.tag-light .dim-label, window.tag-aurora.tag-light row .subtitle { color: #6b6590; }
window.tag-aurora.tag-dark .dim-label, window.tag-aurora.tag-dark row .subtitle { color: #a3a1c8; }
window.tag-aurora viewswitcher button:checked { color: #7c5cff; }
window.tag-aurora.tag-dark viewswitcher button:checked { color: #22d3ee; }
`;

function switchRow(settings, key, title, subtitle = '') {
    const row = new Adw.SwitchRow({title, subtitle});
    settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
    return row;
}

function infoRow(title, value) {
    const row = new Adw.ActionRow({title});
    row.add_suffix(new Gtk.Label({label: value, css_classes: ['dim-label']}));
    return row;
}

export default class TrayAppsPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window._settings = settings;
        window.set_default_size(620, 720);
        window.set_search_enabled(false);

        this._setupAurora(window, settings);

        // ---- Apps ----
        const appsPage = new Adw.PreferencesPage({
            name: 'apps',
            title: _('Apps'),
            icon_name: 'view-app-grid-symbolic',
        });
        window.add(appsPage);

        const apps = new Adw.PreferencesGroup({
            title: _('Tray apps'),
            description: _('Switch on the apps you want under the group icon. ' +
                'The others keep their own icon in the top bar. Nothing is grouped until you choose.'),
        });
        appsPage.add(apps);

        const empty = new Adw.ActionRow({
            title: _('No tray apps seen yet'),
            subtitle: _('Start an app that has a tray icon and it appears here.'),
            activatable: false,
        });

        const forget = new Adw.PreferencesGroup();
        const forgetRow = new Adw.ButtonRow({title: _('Forget apps that are not running')});
        forgetRow.connect('activated', () => {
            const running = settings.get_strv('running-ids');
            const grouped = settings.get_strv('grouped-ids');
            const known = Core.parseKnownApps(settings.get_string('known-apps'));
            for (const id of Object.keys(known)) {
                if (!running.includes(id) && !grouped.includes(id))
                    delete known[id];
            }
            settings.set_string('known-apps', JSON.stringify(known));
        });
        forget.add(forgetRow);
        appsPage.add(forget);

        let rows = [];
        const rebuild = () => {
            for (const row of rows)
                apps.remove(row);
            rows = [];

            const known = Core.parseKnownApps(settings.get_string('known-apps'));
            const running = settings.get_strv('running-ids');
            const grouped = settings.get_strv('grouped-ids');
            // grouped apps first, in their menu order; then running ones; then the rest, by name
            const ids = [...new Set([...grouped, ...running, ...Object.keys(known)])];
            const title = id => known[id]?.title || id;
            ids.sort((a, b) => {
                const ga = grouped.indexOf(a), gb = grouped.indexOf(b);
                if (ga >= 0 || gb >= 0)
                    return (ga < 0 ? 1e9 : ga) - (gb < 0 ? 1e9 : gb);
                const ra = running.includes(a) ? 0 : 1, rb = running.includes(b) ? 0 : 1;
                return ra - rb || title(a).localeCompare(title(b));
            });

            if (ids.length === 0) {
                apps.add(empty);
                rows.push(empty);
                return;
            }
            for (const id of ids)
                rows.push(this._appRow(apps, settings, id, known[id], running.includes(id), grouped));
        };
        rebuild();
        // rebuild after the current signal handler returns: a switch must not destroy its own row
        let pending = 0;
        const queueRebuild = () => {
            if (pending)
                return;
            pending = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
                pending = 0;
                rebuild();
                return GLib.SOURCE_REMOVE;
            });
        };
        for (const key of ['known-apps', 'running-ids', 'grouped-ids'])
            settings.connect(`changed::${key}`, queueRebuild);
        window.connect('close-request', () => {
            if (pending)
                GLib.source_remove(pending);
            pending = 0;
            return false;
        });

        // ---- Settings ----
        const page = new Adw.PreferencesPage({
            name: 'settings',
            title: _('Settings'),
            icon_name: 'emblem-system-symbolic',
        });
        window.add(page);

        const badge = new Adw.PreferencesGroup({
            title: _('Badge'),
            description: _('A red badge on the group icon shows how many grouped apps have something new. ' +
                'It clears when you open the app from the group menu, or when the app clears it.'),
        });
        badge.add(switchRow(settings, 'badge-on-icon-change', _('A changed picture counts as news'),
            _('For apps whose tray icon is a picture (e.g. Electron apps). Apps with named icons ' +
              'count only when the name says so, like "…-unread". Icons that change all the time ' +
              'are ignored.')));
        badge.add(switchRow(settings, 'show-badge-count', _('Show the number on the badge'),
            _('When off, the badge is a plain dot')));
        page.add(badge);

        const panel = new Adw.PreferencesGroup({title: _('Top bar')});
        panel.add(switchRow(settings, 'hide-when-empty', _('Hide the group icon when no grouped app is running')));
        page.add(panel);

        const look = new Adw.PreferencesGroup({title: _('Appearance')});
        const choices = [['aurora', _('Aurora (light / dark)')], ['system', _('System')]];
        const style = new Adw.ComboRow({
            title: _('Menu and window style'),
            model: Gtk.StringList.new(choices.map(([, label]) => label)),
        });
        const syncStyle = () => {
            style.selected = Math.max(0, choices.findIndex(([v]) => v === settings.get_string('theme')));
        };
        syncStyle();
        style.connect('notify::selected', () => settings.set_string('theme', choices[style.selected][0]));
        settings.connect('changed::theme', syncStyle);
        look.add(style);
        page.add(look);

        // ---- About ----
        const aboutPage = new Adw.PreferencesPage({name: 'about', title: _('About'), icon_name: 'help-about-symbolic'});
        window.add(aboutPage);
        const header = new Adw.PreferencesGroup();
        const headerBox = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 8, margin_top: 12});
        const logo = new Gtk.Image({pixel_size: 96});
        const syncLogo = () => {
            const dark = Adw.StyleManager.get_default().dark;
            logo.set_from_file(this.dir.get_child('icons').get_child(dark ? 'app-dark.svg' : 'app.svg').get_path());
        };
        syncLogo();
        Adw.StyleManager.get_default().connect('notify::dark', syncLogo);
        headerBox.append(logo);
        headerBox.append(new Gtk.Label({label: this.metadata.name, css_classes: ['title-1']}));
        headerBox.append(new Gtk.Label({
            label: _('Version %s').format(this.metadata['version-name'] ?? '?'),
            css_classes: ['dim-label'],
        }));
        header.add(headerBox);
        aboutPage.add(header);

        const credits = new Adw.PreferencesGroup();
        credits.add(infoRow(_('Part of'), 'JGu Linux Apps'));
        credits.add(infoRow(_('Created by:'), 'JGu'));
        credits.add(infoRow(_('Supported by'), 'Claude'));
        const link = new Adw.ActionRow({title: _('Source code and issues'), activatable: true});
        link.add_suffix(new Gtk.Image({icon_name: 'adw-external-link-symbolic'}));
        link.connect('activated', () => new Gtk.UriLauncher({uri: this.metadata.url}).launch(window, null, null));
        credits.add(link);
        aboutPage.add(credits);

        const note = new Adw.PreferencesGroup({
            description: _('Tray Apps works on top of the Ubuntu AppIndicators extension. ' +
                'When that extension is off or changed in a way Tray Apps does not understand, ' +
                'nothing is hidden and every icon stays in the top bar. Desktop notifications are never touched.'),
        });
        aboutPage.add(note);
    }

    _appRow(group, settings, id, info, running, grouped) {
        const isGrouped = grouped.includes(id);
        const row = new Adw.ActionRow({
            title: GLib.markup_escape_text(info?.title || id, -1),
            subtitle: GLib.markup_escape_text(running ? _('Running') : _('Not running now'), -1),
        });
        row.add_prefix(this._appIcon(info));

        if (isGrouped) {
            const index = grouped.indexOf(id);
            const up = new Gtk.Button({
                icon_name: 'go-up-symbolic', valign: Gtk.Align.CENTER, css_classes: ['flat'],
                tooltip_text: _('Move up'), sensitive: index > 0,
            });
            up.connect('clicked', () => settings.set_strv('grouped-ids', Core.moveId(grouped, id, -1)));
            const down = new Gtk.Button({
                icon_name: 'go-down-symbolic', valign: Gtk.Align.CENTER, css_classes: ['flat'],
                tooltip_text: _('Move down'), sensitive: index < grouped.length - 1,
            });
            down.connect('clicked', () => settings.set_strv('grouped-ids', Core.moveId(grouped, id, 1)));
            row.add_suffix(up);
            row.add_suffix(down);
        }

        const toggle = new Gtk.Switch({active: isGrouped, valign: Gtk.Align.CENTER,
            tooltip_text: _('In the group')});
        toggle.connect('notify::active', () => {
            const now = settings.get_strv('grouped-ids');
            settings.set_strv('grouped-ids', Core.setGrouped(now, id, toggle.active));
        });
        row.add_suffix(toggle);
        row.activatable_widget = toggle;

        group.add(row);
        return row;
    }

    _appIcon(info) {
        const image = new Gtk.Image({pixel_size: 24, icon_name: 'application-x-executable-symbolic'});
        const name = info?.iconName;
        if (!name)
            return image;
        try {
            if (name.startsWith('/')) {
                image.set_from_file(name);
                return image;
            }
            const theme = Gtk.IconTheme.get_for_display(Gdk.Display.get_default());
            const path = info.iconThemePath;
            if (path && !theme.get_search_path().includes(path))
                theme.add_search_path(path);
            if (theme.has_icon(name))
                image.icon_name = name;
        } catch {
            // keep the generic icon
        }
        return image;
    }

    _setupAurora(window, settings) {
        const provider = new Gtk.CssProvider();
        provider.load_from_string(AURORA_CSS);
        Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), provider,
            Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);

        const styleManager = Adw.StyleManager.get_default();
        const apply = () => {
            for (const c of ['tag-aurora', 'tag-light', 'tag-dark'])
                window.remove_css_class(c);
            if (settings.get_string('theme') !== 'aurora')
                return;
            window.add_css_class('tag-aurora');
            window.add_css_class(styleManager.dark ? 'tag-dark' : 'tag-light');
        };
        apply();
        settings.connect('changed::theme', apply);
        styleManager.connect('notify::dark', apply);
    }
}
