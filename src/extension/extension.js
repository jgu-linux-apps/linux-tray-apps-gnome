// SPDX-License-Identifier: GPL-2.0-or-later
// Tray Apps (tray-apps-gnome@jgu): puts the tray icons you choose under one icon in the top bar.
// Part of the JGu Linux Apps series. Created by: JGu. Supported by Claude.

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {Grouper} from './lib/group.js';

export default class TrayAppsExtension extends Extension {
    enable() {
        this._grouper = new Grouper(this);
        this._grouper.enable();
    }

    disable() {
        // gives every hidden tray icon back to the panel
        this._grouper?.disable();
        this._grouper = null;
    }
}
