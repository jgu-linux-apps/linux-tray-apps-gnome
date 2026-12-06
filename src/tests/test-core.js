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

const base = {status: 'Active', iconName: 'app-tray', signature: s1, baseline: s1, badgeOnIconChange: true};
eq(Core.hasAttention(base), false, 'same icon, no news');
eq(Core.hasAttention({...base, signature: s2}), true, 'icon changed');
eq(Core.hasAttention({...base, signature: s2, badgeOnIconChange: false}), false, 'icon change ignored when off');
eq(Core.hasAttention({...base, status: 'NeedsAttention'}), true, 'NeedsAttention');
eq(Core.hasAttention({...base, iconName: 'lgc-tray2-dark-unread', badgeOnIconChange: false}), true, 'unread name');
eq(Core.hasAttention({...base, baseline: null, signature: s2}), false, 'no baseline yet');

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
