// Run: gjs -m src/tests/test-core.js
import * as Core from '../extension/lib/core.js';

let failed = 0, passed = 0;
function eq(actual, expected, name) {
    const a = JSON.stringify(actual), e = JSON.stringify(expected);
    if (a === e) {
        passed++;
    } else {
        failed++;
        print(`FAIL ${name}: got ${a}, expected ${e}`);
    }
}

const fakeButton = {_indicator: {open() {}, connect() {}}, container: {}};
eq(Core.isAppIndicatorButton('appindicator-:1.42@/org/ayatana/NotificationItem/x', fakeButton), true, 'appindicator button');
eq(Core.isAppIndicatorButton('dateMenu', fakeButton), false, 'other panel item');
eq(Core.isAppIndicatorButton('appindicator-x', {_indicator: {}}), false, 'unknown internals hide nothing');
eq(Core.isAppIndicatorButton('appindicator-x', null), false, 'null button');

const s1 = Core.iconSignature({name: 'app-tray', theme: '/t', status: 'Active'});
const s2 = Core.iconSignature({name: 'app-tray-unread', theme: '/t', status: 'Active'});
eq(s1 === s2, false, 'signature changes with icon');
eq(Core.iconSignature({}), '|||', 'empty signature');

// pictures (no meaningful name) count any change; named icons count only names that say so
const base = {status: 'Active', iconName: '', signature: s1, baseline: s1, badgeOnIconChange: true};
const named = {...base, iconName: 'linux-icloud-mail-tray-light', signature: s2};
eq(Core.hasAttention(named), false, 'named icon: read again after unread is no news');
eq(Core.hasAttention({...named, iconName: 'linux-icloud-mail-tray-dark'}), false, 'named icon: theme flip is no news');
eq(Core.hasAttention({...named, iconName: 'linux-icloud-mail-tray-dark-unread'}), true, 'named icon: unread');
eq(Core.hasAttention({...named, iconName: 'lica-tray-missed'}), true, 'missed call');
eq(Core.hasAttention({...named, iconName: 'lica-tray-offline'}), false, 'offline is no news');
eq(Core.hasAttention({...base, iconName: 'status_icon_3', signature: s2}), true, 'Electron temp icon counts as a picture');
eq(Core.hasMeaningfulName(''), false, 'empty name');
eq(Core.hasMeaningfulName('status_icon_0'), false, 'Electron temp name');
eq(Core.hasMeaningfulName('lgc-tray2-light'), true, 'real name');
eq(Core.hasAttention(base), false, 'same icon, no news');
eq(Core.hasAttention({...base, signature: s2}), true, 'icon changed');
eq(Core.hasAttention({...base, signature: s2, badgeOnIconChange: false}), false, 'icon change ignored when off');
eq(Core.hasAttention({...base, status: 'NeedsAttention'}), true, 'NeedsAttention');
eq(Core.hasAttention({...base, iconName: 'lgc-tray2-dark-unread', badgeOnIconChange: false}), true, 'unread name');
eq(Core.hasAttention({...base, baseline: null, signature: s2}), false, 'no baseline yet');

eq(Core.hasAttention({...base, signature: s2, settled: false}), false, 'icon change not settled yet');
eq(Core.hasAttention({...base, signature: s2, live: true}), false, 'live icon change is no news');
eq(Core.hasAttention({...base, status: 'NeedsAttention', live: true}), true, 'live app can still ask for attention');

// a messenger flipping between two icons never becomes live
let st = null;
for (let i = 0; i < 20; i++)
    st = Core.noteIconChange(st, i % 2 ? 'unread' : 'read', i * 4);
eq(Core.isLive(st, 80), false, 'two icons are not live');
// a CPU graph redrawn every 3 s becomes live after a few ticks
st = null;
for (let i = 0; i < 5; i++)
    st = Core.noteIconChange(st, `cpu${i}`, 100 + i * 3);
eq(Core.isLive(st, 112), true, 'five different icons are live');
eq(Core.isSettled(st, 113), false, 'just changed: not settled');
eq(Core.isSettled(st, 112 + Core.SETTLE_S), true, 'settled after SETTLE_S');
eq(Core.isLive(st, 112 + Core.LIVE_QUIET_S + 1), false, 'live ends after a quiet spell');
eq(Core.isLive(Core.noteIconChange(st, 'cpu9', 130), 130), true, 'stays live while it keeps changing');
// changes spread wider than the window do not add up
st = null;
for (let i = 0; i < 6; i++)
    st = Core.noteIconChange(st, `slow${i}`, i * (Core.LIVE_WINDOW_S / 2));
eq(Core.isLive(st, 5 * Core.LIVE_WINDOW_S / 2), false, 'slow changes are not live');
eq(Core.isSettled(null, 0), true, 'no change yet: settled');

eq(Core.pickTitle({accessibleName: '', tooltipTitle: 'Linux WhazzApp', title: '', id: 'chrome_status_icon_1'}),
    'Linux WhazzApp', 'Electron app: tooltip title');
eq(Core.pickTitle({accessibleName: 'chrome_status_icon_1', tooltipTitle: 'Linux WhazzApp', title: '', id: 'chrome_status_icon_1'}),
    'Linux WhazzApp', 'accessible name equal to the id is skipped');
eq(Core.pickTitle({accessibleName: 'Claude_status_icon_1', tooltipTitle: 'Claude', id: 'Claude_status_icon_1'}),
    'Claude', 'Claude Electron app');
eq(Core.pickTitle({accessibleName: 'linux-icloud-calendar', tooltipTitle: 'Linux iCloud Calendar',
    title: 'linux-icloud-calendar', id: 'linux-icloud-calendar'}), 'Linux iCloud Calendar', 'title equal to id');
eq(Core.pickTitle({accessibleName: 'Linux Google Chat', tooltipTitle: 'Linux Google Chat', id: 'x'}),
    'Linux Google Chat', 'normal app keeps its name');
eq(Core.pickTitle({id: 'chrome_status_icon_1'}), 'chrome_status_icon_1', 'nothing better: the id');

eq(Core.badgeText(0, true), '', 'no badge');
eq(Core.badgeText(3, true), '3', 'count');
eq(Core.badgeText(12, true), '9+', 'big count');
eq(Core.badgeText(2, false), '•', 'dot only');

eq(Core.parseKnownApps('nope'), {}, 'bad json');
eq(Core.parseKnownApps('[1]'), {}, 'array json');
let known = Core.rememberApp({}, 'whazzapp', {title: 'WhazzApp', iconName: 'tray'}, 10);
eq(known.whazzapp, {title: 'WhazzApp', iconName: 'tray', iconThemePath: '', lastSeen: 10}, 'remember');
eq(Core.knownAppsChanged(known, Core.rememberApp(known, 'whazzapp', {title: 'WhazzApp', iconName: 'tray'}, 99)),
    false, 'lastSeen alone is no change');
eq(Core.knownAppsChanged(known, Core.rememberApp(known, 'b', {title: 'B'}, 1)), true, 'new app is a change');
let many = {};
for (let i = 0; i < Core.KNOWN_APPS_LIMIT + 5; i++)
    many = Core.rememberApp(many, `app${i}`, {title: `A${i}`}, i, ['app0']);
eq(Object.keys(many).length, Core.KNOWN_APPS_LIMIT, 'limit');
eq('app0' in many, true, 'grouped app kept');
eq('app1' in many, false, 'oldest dropped');

eq(Core.sortForMenu([{id: 'b', title: 'B'}, {id: 'a', title: 'A'}, {id: 'c', title: 'C'}], ['c', 'a']).map(e => e.id),
    ['c', 'a', 'b'], 'menu order');
eq(Core.moveId(['a', 'b', 'c'], 'c', -1), ['a', 'c', 'b'], 'move up');
eq(Core.moveId(['a', 'b', 'c'], 'a', -1), ['a', 'b', 'c'], 'move past top');
eq(Core.moveId(['a'], 'x', 1), ['a'], 'move missing');
eq(Core.setGrouped(['a'], 'b', true), ['a', 'b'], 'group');
eq(Core.setGrouped(['a', 'b'], 'a', false), ['b'], 'ungroup');
eq(Core.setGrouped(['a'], 'a', true), ['a'], 'group twice');

print(`${passed} passed, ${failed} failed`);
if (failed)
    imports.system.exit(1);
