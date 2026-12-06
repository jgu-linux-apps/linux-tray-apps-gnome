// SPDX-License-Identifier: GPL-2.0-or-later
// Pure helpers without GNOME Shell imports, so tests can run them under plain gjs.

/** Panel buttons of the Ubuntu AppIndicators extension live in Main.panel.statusArea under this prefix. */
export const APPINDICATOR_PREFIX = 'appindicator-';

/** Icon names that mean "something new" by convention (the JGu apps use "-unread", "-missed"…). */
const ATTENTION_NAME = /(unread|attention|notif|badge|alert|missed|ringing)/i;

/** Electron/Chromium writes its tray pictures to temp files named like this: a picture, not a name */
const GENERATED_NAME = /^status_icon_\d+$/;

/**
 * true when the icon name says what the icon means (e.g. "app-tray-unread"), so the name alone
 * decides whether there is news. Other changes of a named icon (light/dark, idle/offline,
 * unread back to read) are not news. Pictures without a meaningful name fall back to
 * "the picture changed".
 */
export function hasMeaningfulName(iconName) {
    return !!iconName && !GENERATED_NAME.test(iconName);
}

/** How many apps the "known apps" list keeps (the most recently seen ones). */
export const KNOWN_APPS_LIMIT = 60;

/** true when a statusArea entry looks like an app tray icon we know how to handle */
export function isAppIndicatorButton(key, button) {
    if (typeof key !== 'string' || !key.startsWith(APPINDICATOR_PREFIX) || !button)
        return false;
    const indicator = button._indicator;
    return !!indicator && typeof indicator.open === 'function' &&
        typeof indicator.connect === 'function' && !!button.container;
}

/**
 * A short text that changes whenever the picture of a tray icon changes.
 * `pixmapDigest` is a checksum of the pixel data ('' when the app uses a named icon).
 */
export function iconSignature({name = '', theme = '', status = '', pixmapDigest = ''} = {}) {
    return [name ?? '', theme ?? '', status ?? '', pixmapDigest ?? ''].join('|');
}

/**
 * Does a grouped app have something new?
 *  - the app asks for attention (SNI Status NeedsAttention),
 *  - its icon name says so ("…-unread"),
 *  - or (optional) its icon is a picture without a meaningful name and differs from the one
 *    the user last saw.
 */
export function hasAttention({status, iconName, signature, baseline, badgeOnIconChange,
    settled = true, live = false}) {
    if (status === 'NeedsAttention')
        return true;
    if (iconName && ATTENTION_NAME.test(iconName))
        return true;
    if (badgeOnIconChange && !hasMeaningfulName(iconName) && settled && !live &&
        baseline !== null && baseline !== undefined && signature !== baseline)
        return true;
    return false;
}

/*
 * "Live" icons: some apps redraw their tray icon all the time (a CPU graph, a temperature,
 * a weather picture). Such changes are not news. An app counts as live when it shows
 * LIVE_DISTINCT different icons within LIVE_WINDOW_S seconds, and stays live until its icon
 * has not changed for LIVE_QUIET_S seconds. A messenger that flips between "read" and
 * "unread" shows two or three icons, so it never counts as live.
 * An icon change only counts once the icon has stayed the same for SETTLE_S seconds,
 * so a live icon never flashes the badge before it is recognised.
 */
export const LIVE_WINDOW_S = 300;
export const LIVE_DISTINCT = 5;
export const LIVE_QUIET_S = 600;
export const SETTLE_S = 5;

/** Record that an app's icon changed to `signature` at `now` (seconds); returns the new state */
export function noteIconChange(state, signature, now) {
    const wasLive = isLive(state, now);
    const changes = [...(state?.changes ?? []), {t: now, signature}]
        .filter(c => now - c.t <= LIVE_WINDOW_S);
    const distinct = new Set(changes.map(c => c.signature)).size;
    return {changes, lastChange: now, live: wasLive || distinct >= LIVE_DISTINCT};
}

/** Is the app's icon live at `now`? */
export function isLive(state, now) {
    return !!state?.live && now - (state.lastChange ?? 0) <= LIVE_QUIET_S;
}

/** Has the icon stayed the same long enough to count as a change? */
export function isSettled(state, now) {
    return !state || now - (state.lastChange ?? 0) >= SETTLE_S;
}

/** Ids and titles that say nothing to the user: Electron's "chrome_status_icon_1" and the like */
const GENERIC_TITLE = /^(chrome|[\w.-]+)_status_icon_\d+$/i;

/**
 * The name to show for a tray app: the first of the candidates that is not empty, not just
 * the SNI Id and not a generic Electron name. Electron apps leave Title empty and put their
 * real name in the ToolTip title ("Linux WhazzApp").
 */
export function pickTitle({accessibleName = '', tooltipTitle = '', title = '', id = ''} = {}) {
    const good = t => typeof t === 'string' && t.trim() !== '' && t !== id && !GENERIC_TITLE.test(t);
    for (const t of [accessibleName, tooltipTitle, title]) {
        if (good(t))
            return t.trim();
    }
    return accessibleName || title || id || '';
}

/** Badge text for the group icon: '' hides it, '•' when counts are off */
export function badgeText(count, showCount) {
    if (!count || count < 1)
        return '';
    if (!showCount)
        return '•';
    return count > 9 ? '9+' : String(count);
}

/** Parse the known-apps JSON from settings; never throws */
export function parseKnownApps(text) {
    try {
        const value = JSON.parse(text);
        if (value && typeof value === 'object' && !Array.isArray(value))
            return value;
    } catch {
        // fall through
    }
    return {};
}

/**
 * Add or refresh one app in the known-apps map. Returns a new map, trimmed to the
 * most recently seen KNOWN_APPS_LIMIT entries. `keep` ids are never trimmed.
 */
export function rememberApp(known, id, info, now, keep = []) {
    if (!id)
        return known;
    const next = {...known};
    const old = next[id] ?? {};
    next[id] = {
        title: info.title || old.title || id,
        iconName: info.iconName ?? old.iconName ?? '',
        iconThemePath: info.iconThemePath ?? old.iconThemePath ?? '',
        lastSeen: now,
    };
    const ids = Object.keys(next);
    if (ids.length > KNOWN_APPS_LIMIT) {
        const removable = ids.filter(i => !keep.includes(i))
            .sort((a, b) => (next[a].lastSeen ?? 0) - (next[b].lastSeen ?? 0));
        for (const i of removable.slice(0, ids.length - KNOWN_APPS_LIMIT))
            delete next[i];
    }
    return next;
}

/** true when two known-apps maps differ in anything except lastSeen */
export function knownAppsChanged(a, b) {
    const ka = Object.keys(a).sort();
    const kb = Object.keys(b).sort();
    if (ka.join('\n') !== kb.join('\n'))
        return true;
    return ka.some(k => a[k].title !== b[k].title || a[k].iconName !== b[k].iconName ||
        a[k].iconThemePath !== b[k].iconThemePath);
}

/**
 * Order the grouped entries for the menu: by their place in grouped-ids, then by title.
 * `entries` are objects with `id` and `title`.
 */
export function sortForMenu(entries, groupedIds) {
    const rank = id => {
        const i = groupedIds.indexOf(id);
        return i < 0 ? Number.MAX_SAFE_INTEGER : i;
    };
    return [...entries].sort((a, b) => rank(a.id) - rank(b.id) ||
        String(a.title).localeCompare(String(b.title)));
}

/** Move `id` by `delta` places inside the list; returns a new list */
export function moveId(list, id, delta) {
    const from = list.indexOf(id);
    if (from < 0)
        return [...list];
    const to = Math.max(0, Math.min(list.length - 1, from + delta));
    const next = [...list];
    next.splice(from, 1);
    next.splice(to, 0, id);
    return next;
}

/** Add or remove an id from the grouped list, keeping the order of the others */
export function setGrouped(list, id, grouped) {
    const has = list.includes(id);
    if (grouped && !has)
        return [...list, id];
    if (!grouped && has)
        return list.filter(i => i !== id);
    return [...list];
}
