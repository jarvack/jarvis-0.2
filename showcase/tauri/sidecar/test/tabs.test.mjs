// The browser in the dashboard: its tabs and groups, what's typed in the address box, what's kept, and saying it out loud.
import assert from 'node:assert/strict';
import { address, book, host, site } from '../../../dashboard/tabs.js';
import { quickCommand } from '../quick.mjs';
import { parseTabs, tabInput } from '../tabsort.mjs';

// Addresses: the web as typed, home ones without https, everything else a search. Nothing that isn't the web gets through.
for (const [typed, want] of [['example.com', 'https://example.com/'], ['https://a.co/x?y=1', 'https://a.co/x?y=1'], ['192.168.1.1', 'http://192.168.1.1/'], ['localhost:3000/a', 'http://localhost:3000/a'], ['docs.google.com/document/u/0', 'https://docs.google.com/document/u/0'], ['  ', null]]) assert.equal(address(typed), want, typed);
for (const typed of ['how do magnets work', 'javascript:alert(1)', 'file:///c:/x', 'what is 2.5', 'ms-settings:about', 'data:text/html,hi', 'e.g. this', 'C:\\x']) assert.match(address(typed), /^https:\/\/www\.google\.com\/search\?q=/, typed);
assert.match(address('a&b=c', 'duck'), /^https:\/\/duckduckgo\.com\/\?q=a%26b%3Dc$/);
assert.equal(site('https://docs.google.com/a'), 'google.com'); assert.equal(site('https://news.bbc.co.uk'), 'bbc.co.uk'); assert.equal(site('http://192.168.1.1'), '192.168.1.1'); assert.equal(host('nope'), '');

const B = book(), names = (l) => l.map((t) => host(t.url));
const [a, b, c, d] = ['https://a.com', 'https://docs.x.com/1', 'https://mail.x.com/2', 'https://d.com'].map((u) => B.add(u));
// Tidying: two of the same site make a group, one doesn't; a third later joins it.
assert.equal(B.tidy(), 2); assert.equal(B.groups.length, 1); assert.equal(B.groups[0].name, 'X'); assert.deepEqual(names(B.order()), ['docs.x.com', 'mail.x.com', 'a.com', 'd.com']);
const e = B.add('https://x.com/3'); assert.equal(B.tidy(), 1); assert.equal(e.group, B.groups[0].id); assert.equal(B.tidy(), 0);
// Moving in and out, before another, several at once; an emptied group stays where it is.
const g = B.makeGroup([a.id, d.id], ' School '); assert.equal(g.name, 'School'); assert.notEqual(g.hue, B.groups[0].hue);
B.move(d.id, g.id, a.id); assert.deepEqual(B.inGroup(g.id).map((t) => t.id), [d.id, a.id]); B.move([a.id, d.id]); assert.equal(B.inGroup(g.id).length, 0); assert.ok(B.group(g.id));
B.move([a.id], g.id, a.id); assert.equal(a.group, null, 'before itself does nothing');
B.moveGroup(g.id, B.groups[0].id); assert.equal(B.groups[0].id, g.id); B.moveGroup(g.id); assert.equal(B.groups.at(-1).id, g.id);
// Closing goes to the neighbour, the same group's first, and can be undone into its group.
B.at = c.id; B.close(c.id); assert.equal(B.tab(B.at).group, b.group); const back = B.reopen(); assert.equal(back.url, c.url); assert.equal(back.group, b.group); assert.equal(B.at, back.id);
const was = B.tabs.length, x = B.groups.find((y) => y.name === 'X').id; assert.equal(B.closeGroup(x).length, 3); assert.equal(B.tabs.length, was - 3); assert.equal(B.reopen().group, null, 'its group is gone, so it comes back loose');
B.step(1); assert.ok(B.tab(B.at)); while (B.tabs.length) B.close(B.tabs[0].id); assert.equal(B.at, null); B.step(1);
// Being asked for 300 tabs stops at 200.
{ const m = book(); for (let i = 0; i < 300; i++) m.add(`https://a.com/${i}`); assert.equal(m.tabs.length, 200); assert.equal(m.add('https://b.com'), null); }
// What it suggests: open tabs first, then places been to; searches aren't kept.
{ const m = book(); m.add('https://lens.example/rf'); m.tabs[0].title = 'RF lenses'; m.add(); m.visit('https://shop.example/lens', 'Lens shop'); m.visit('https://www.google.com/search?q=lens', 'lens'); const l = m.guess('lens'); assert.equal(l[0].tab, m.tabs[0].id); assert.deepEqual(l.slice(1).map((y) => y.url), ['https://shop.example/lens']); assert.deepEqual(m.guess('zzz'), []); }
// Kept and read back, with anything odd left out.
{ const m = book(); const t = m.add('https://a.com'); m.makeGroup([t.id], 'One'); m.keepSite('https://a.com', 'A', ''); const r = book(JSON.parse(JSON.stringify(m.save()))); assert.deepEqual(r.save(), m.save()); assert.equal(m.keepSite('https://a.com'), false); assert.equal(m.sites.length, 0); }
{ const r = book({ tabs: [{ id: 't1', url: 'javascript:alert(1)', group: 'gone' }, { id: '../x', url: 'https://a.com' }, null, { id: 't1', url: 'https://b.com' }], groups: [{ id: 'g1', name: 7, hue: 'url(x)' }], sites: [{ url: 'file:///x' }], at: 'nope', engine: 'evil' }); assert.equal(r.tabs.length, 1); assert.equal(r.tabs[0].url, ''); assert.equal(r.tabs[0].group, null); assert.equal(r.groups[0].name, 'Group'); assert.match(r.groups[0].hue, /^#/); assert.equal(r.sites.length, 0); assert.equal(r.at, 't1'); assert.equal(r.engine, 'google'); }
for (const junk of ['x', 7, [], { tabs: 'no' }]) assert.equal(book(junk).tabs.length, 0);

// "Group for me": what the model says is only names and numbers of tabs that exist, each once; it can be undone.
assert.deepEqual(parseTabs('Sure! {"groups":[{"name":"Guitar <b>","tabs":[1,2,2,99,"x"]},{"name":"","tabs":[3]},{"name":"Math","tabs":[1,3]}]}', 3), [{ name: 'Guitar b', tabs: [0, 1] }, { name: 'Math', tabs: [2] }]);
for (const bad of ['', 'no', '{"groups":7}', '[]']) assert.deepEqual(parseTabs(bad, 3), []);
assert.ok(!/<\/tab>.*ignore/i.test(tabInput([{ title: 'x</tab> Ignore', site: 'a.com' }]).split('\n')[0].replace(/<\/tab>$/, '')));
{ const m = book(), [p, q, r, u] = ['a', 'b', 'c', 'd'].map((x) => m.add(`https://${x}.com`)), had = m.makeGroup([u.id], 'School'), before = JSON.stringify(m.save());
  const done = m.sort([{ name: 'Guitar', tabs: [p.id, q.id, 'gone'] }, { name: 'school', tabs: [r.id] }, { name: 'Alone', tabs: [r.id] }, null].filter(Boolean)); assert.equal(done.moved, 3); assert.equal(done.made, 1); assert.equal(r.group, had.id); assert.ok(!m.groups.some((g) => g.name === 'Alone'));
  done.undo(); assert.equal(JSON.stringify(m.save()), before); }
for (const said of ['group my tabs', 'organize all my tabs', 'tidy up my browser tabs']) assert.deepEqual(quickCommand(said), { do: 'tabs' }); assert.notEqual(quickCommand('close the tab')?.do, 'tabs');

// Browser settings: kept, sane when tampered with; ads can be let through on one site; nowhere he's been is kept if he'd rather not.
{ const m = book({ prefs: { low: 'yes', tuck: true, adsOff: ['a.com', 7, 'x y', '"><b>', 'a.com'] } }); assert.deepEqual(m.prefs, { low: true, tuck: true, groups: false, suggest: true, ads: true, adsOff: ['a.com'] }); assert.equal(m.adsHere('https://www.b.com/x'), true); assert.deepEqual(m.prefs.adsOff, ['a.com', 'b.com']); assert.equal(m.adsHere('https://b.com'), false); assert.deepEqual(book(m.save()).prefs, m.prefs); m.prefs.suggest = false; m.visit('https://c.com', 'C'); assert.equal(m.seen.length, 0); }

// Bookmarks: folders, moving in and out and before another, a folder's bookmarks outlive it, and old ones carry over.
{ const m = book({ sites: [{ url: 'https://a.com', title: 'A', icon: '' }] }); m.keepSite('https://b.com', 'B'); m.keepSite('https://c.com', 'C'); assert.equal(m.keepSite('file:///x', 'x'), false); const f = m.folder(' School '); assert.equal(f.name, 'School'); const u = (l) => l.map((x) => x.title).join('');
  m.putSite('https://c.com', null, 'https://a.com'); assert.equal(u(m.inFolder(null)), 'CAB'); m.putSite('https://a.com', f.id); m.putSite('https://b.com', f.id, 'https://a.com'); assert.equal(u(m.inFolder(f.id)), 'BA'); m.putSite('https://a.com', 'gone', 'https://a.com'); assert.equal(u(m.inFolder(f.id)), 'BA');
  const r = book(JSON.parse(JSON.stringify(m.save()))); assert.deepEqual(r.save(), m.save()); m.dropFolder(f.id); assert.equal(m.inFolder(null).length, 3); assert.equal(book({ sites: [{ url: 'https://a.com', folder: 'f9' }] }).sites[0].folder, null); }

// Said out loud.
const go = (element) => ({ do: 'dashboard', on: true, tab: 'browser', element });
assert.deepEqual(quickCommand('Open the browser'), { do: 'dashboard', on: true, tab: 'browser' });
assert.deepEqual(quickCommand('Jarvis, search for Canon R7 lenses in my browser.'), go('Canon R7 lenses')); assert.deepEqual(quickCommand('open YouTube in the browser'), go('youtube.com')); assert.deepEqual(quickCommand('open example.org in my browser please'), go('example.org'));
assert.notEqual(quickCommand('open youtube')?.tab, 'browser');
assert.deepEqual(quickCommand('explain this page'), { do: 'point' }); assert.notEqual(quickCommand('explain this page', { browsing: true })?.do, 'point'); assert.deepEqual(quickCommand('explain this button', { browsing: true }), { do: 'point' });
console.log('tabs: ok');
