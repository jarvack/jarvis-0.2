// The parts this fork added: instant commands, routines, lists, costs, calendar, mail, weather and the briefing.
import assert from 'node:assert/strict';
import net from 'node:net';
import { plain, quickCommand, quickLine } from '../quick.mjs';
import { alike, cleanStep, deleteRoutine, listRoutines, matchRoutine, reloadRoutines, runSteps, saveRoutine, stepText } from '../routines.mjs';
import { addItems, allLists, changeItem, clearDone, deleteList, reloadLists } from '../lists.mjs';
import { costOf, dollars, overCap } from '../costs.mjs';
import { createCalendar, kindOf, icsUrl, readIcs, times } from '../calendar.mjs';
import { createLights, isLight, klap, readAnswer, homeAddress, lightCommand, unxor, xor } from '../kasa.mjs';
import { awake, createNotices, notices } from '../notices.mjs';
import { createInboxes, createMail, guess, mailTrouble, parseSort, plainText, readInbox, sortInput } from '../mail.mjs';
import { findPlace, readWeather, weatherLine } from '../weather.mjs';
import { briefAsk, briefFacts, briefNote } from '../brief.mjs';
import { createUsageLog } from '../usage.mjs';
import { flushWrites } from '../store.mjs';

// ---------- commands ----------
const win = (action, ...apps) => ({ do: 'window', action, apps });
for (const [said, want] of [
  ['Minimize Opera GX.', win('minimize', 'opera gx')],
  ['Hey Jarvis, can you please minimize Opera GX for me?', win('minimize', 'opera gx')],
  ['minimise opera gx and discord', win('minimize', 'opera gx', 'discord')],
  ['close Spotify', win('close', 'spotify')],
  ['Maximize this window', win('maximize', '')],
  ['make chrome full screen', win('maximize', 'chrome')],
  ['Switch to Visual Studio Code', win('focus', 'visual studio code')],
  ['put Discord on the left', win('left', 'discord')],
  ['move opera gx to the right side of the screen', win('right', 'opera gx')],
  ['snap notepad to the top left corner', win('top_left', 'notepad')],
  ['move Discord to my other monitor', win('other_monitor', 'discord')],
  ['keep calculator on top', win('pin', 'calculator')],
  ['minimize everything', win('minimize_all', '')],
  ['minimize everything except Opera GX', win('minimize_others', 'opera gx')],
  ['show me the desktop', win('minimize_all', '')],
  ['Stop.', { do: 'stop' }], ['Jarvis, stop talking', { do: 'stop' }],
  ['open the dashboard', { do: 'dashboard', on: true }], ['close the dashboard', { do: 'dashboard', on: false }],
  ['show me my calendar', { do: 'dashboard', on: true, tab: 'calendar' }], ['open the solar system', { do: 'dashboard', on: true, tab: 'solar' }],
  ['give me my morning briefing', { do: 'brief' }],
]) assert.deepEqual(quickCommand(said), want, said);
// Anything that isn't a plain command is the AI's.
for (const said of ['close the tab', 'close the door', 'show me how to minimize a window', 'what does minimize mean', 'switch to my email and reply to Sam', 'stop the timer in five minutes', 'put milk on the grocery list',
  'make a cake', 'go to the store tomorrow', 'close my account', 'show me a picture of a cat', 'maximize my profit this year and explain how', 'open Spotify', 'show me the way to Rockville from here please', '', 'move the meeting to friday']) assert.equal(quickCommand(said), null, said);
assert.equal(quickLine('minimize', ['Opera GX']), 'Minimised Opera GX.');

// ---------- routines ----------
const home = await saveRoutine({ name: "Daddy's home", phrases: ["Daddy's home", 'I am home'], steps: [{ do: 'open', target: 'Spotify' }, { do: 'open', target: 'https://youtube.com' }, { do: 'window', action: 'left', app: 'Spotify' }, { do: 'say', text: 'Welcome home, sir.' }] });
assert.ok(home.created);
for (const said of ["Daddy's home", 'daddys home', "Jarvis, daddy's home!", 'Daddies home', 'I am home', "run daddy's home"]) assert.equal(matchRoutine(said)?.id, home.id, said);
for (const said of ['I am home sick today so email my teacher', 'home', 'daddy', 'what is the time']) assert.equal(matchRoutine(said), null, said);
assert.ok(alike('daddys home', 'daddies home') > 0.8);
assert.equal((await saveRoutine({ name: "daddy's home", phrases: ["Daddy's home"], steps: [{ do: 'wait', seconds: 1 }] })).created, false, 'the same name replaces it');
await assert.rejects(saveRoutine({ name: 'Other', phrases: ["daddy's home"], steps: [{ do: 'wait', seconds: 1 }] }), /already starts/);
await assert.rejects(saveRoutine({ name: 'Bad', steps: [{ do: 'window', action: 'explode', app: 'x' }] }), /isn't a window action/);
assert.throws(() => cleanStep({ do: 'shell', command: 'rm -rf /' }), /A step does one of/, 'no step runs a command');
await flushWrites(); reloadRoutines();
assert.equal(listRoutines().length, 1, 'kept on disk');
{
  const log = [];
  const act = { open: async (s) => { log.push(`+${s.target}`); await new Promise((r) => setTimeout(r, 5)); log.push(`-${s.target}`); }, window: async () => { throw new Error('No window'); }, say: async (s) => { log.push(s.text); } };
  const r = await runSteps([{ do: 'open', target: 'a' }, { do: 'open', target: 'b' }, { do: 'window', action: 'left', app: 'a' }, { do: 'wait', seconds: 3 }, { do: 'say', text: 'hi' }], act, { sleep: async (ms) => { log.push(ms); } });
  assert.deepEqual(log, ['+a', '+b', '-a', '-b', 3000, 'hi'], 'opens go together, a failed step stops nothing');
  assert.deepEqual(r.map((x) => x.ok), [true, true, false, true, true]);
}
await saveRoutine({ name: 'Go live', steps: [{ do: 'say', text: 'x' }] });
assert.equal(matchRoutine('go live')?.name, 'Go live'); assert.equal(matchRoutine('go home'), null);
await deleteRoutine('go live'); assert.equal(matchRoutine('go live'), null);

// ---------- lists ----------
await addItems('groceries', ['milk', 'eggs']); await addItems('my Groceries list', 'bread');
assert.deepEqual(allLists().map((l) => [l.name, l.items.length]), [['Groceries', 3]]);
await changeItem('groceries', 'Milk', 'check'); await clearDone('groceries');
await flushWrites(); reloadLists();
assert.deepEqual(allLists()[0].items.map((i) => i.text), ['eggs', 'bread']);
await assert.rejects(changeItem('groceries', 'caviar', 'check'), /isn't on/);
await deleteList('groceries'); assert.equal(allLists().length, 0);

// ---------- costs ----------
assert.equal(costOf({ model: 'claude-opus-5-5', in: 50_000, out: 15_000 }), 0.5, "the pricing page's own example");
assert.equal(costOf({ model: 'claude-opus-5-5', in: 10_000, cacheRead: 40_000, out: 15_000 }).toFixed(3), '0.348');
assert.equal(costOf({ model: 'claude-opus-5-5-fast', out: 1e6 }), 40); assert.equal(costOf({ model: 'gpt-9' }), null);
assert.ok(overCap(2, 2) && !overCap(1.99, 2) && !overCap(50, 0)); assert.equal(dollars(0.004), 'under 1¢'); assert.equal(dollars(1.5), '$1.50');
{
  const u = createUsageLog('/nonexistent/usage.jsonl');
  u.add({ t: Date.now(), model: 'claude-sonnet-5-5', in: 1e6, out: 1e5 }); u.add({ t: Date.now(), model: 'mystery-1', in: 5 });
  assert.equal(u.today().cost, 3); assert.deepEqual(u.models(), [['claude-sonnet-5-5', 3]]); assert.deepEqual(u.unpriced(), ['mystery-1']); assert.equal(u.total(7).cost, 3);
}

// ---------- calendar ----------
// Something that repeats: church every Sunday, a year of them, at the same hour through both clock changes.
{
  const at = (y, m, d, h = 0) => new Date(y, m, d, h).getTime(), C = createCalendar({ secrets: { get: async () => null, set: async () => {}, delete: async () => {} } });
  const e = await C.add({ title: 'Church', start: at(2026, 11, 26, 9), end: at(2026, 11, 26, 10), repeat: 'every sunday' }); assert.equal(new Date(e.start).getDay(), 0, 'said on a Saturday, it starts on the Sunday'); assert.equal(e.end - e.start, 36e5);
  const year = C.range(at(2027, 0, 1), at(2028, 0, 1) - 1).filter((x) => x.title === 'Church'); assert.equal(year.length, 52); assert.ok(year.every((x) => new Date(x.start).getDay() === 0 && new Date(x.start).getHours() === 9 && x.end - x.start === 36e5)); assert.equal(new Set(year.map((x) => x.id)).size, 52); assert.ok(!('skip' in year[0]));
  await C.remove(year[1].id); assert.equal(C.range(at(2027, 0, 1), at(2027, 1, 1)).length, 4, 'just that one goes');
  await C.remove(year[4].id, 'after'); assert.deepEqual(C.range(at(2027, 0, 1), at(2028, 0, 1)).map((x) => x.start), [year[0], year[2], year[3]].map((x) => x.start)); assert.equal(await C.remove(e.id, 'one'), null, 'which day must be said'); await C.remove(year[0].id, 'all'); assert.equal(C.range(at(2026, 0, 1), at(2028, 0, 1)).length, 0);
  const d = await C.add({ title: 'Trash', start: at(2027, 2, 1), allDay: true, repeat: 'every 2 weeks', until: at(2027, 3, 30) }), l = C.range(at(2027, 2, 1), at(2027, 11, 1)); assert.equal(l.length, 5); assert.ok(l.every((x) => new Date(x.start).getHours() === 0 && new Date(x.end).getHours() === 0)); await C.remove(d.id, 'all');
  await assert.rejects(C.add({ title: 'x', start: at(2027, 0, 1), repeat: 'every 5 minutes' }), /repeat it/); await assert.rejects(C.add({ title: 'x', start: at(2027, 0, 1), repeat: 'sometimes' }), /repeat it/); await assert.rejects(C.add({ title: 'x', start: at(2027, 0, 5), repeat: 'daily', until: at(2027, 0, 1) }), /before it starts/);
  assert.equal(times({ id: 'a', start: 5, end: 6 }, 0, 10).length, 1); assert.equal(times({ id: 'a', start: at(2026, 0, 31, 8), end: at(2026, 0, 31, 9), repeat: 'monthly' }, at(2026, 1, 1), at(2026, 3, 1)).map((x) => new Date(x.start).getDate()).join(), '28,31');
  const v = await C.add({ title: 'Church', start: new Date().setHours(9, 0, 0, 0), repeat: 'weekly' }); assert.ok(C.view().filter((x) => x.title === 'Church').length >= 52, 'a year of them on the dashboard'); await C.remove(v.id, 'all');
}
const ICS = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VTIMEZONE
TZID:America/New_York
BEGIN:STANDARD
DTSTART:20071104T020000
RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU
TZOFFSETFROM:-0400
TZOFFSETTO:-0500
END:STANDARD
BEGIN:DAYLIGHT
DTSTART:20070311T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU
TZOFFSETFROM:-0500
TZOFFSETTO:-0400
END:DAYLIGHT
END:VTIMEZONE
BEGIN:VEVENT
UID:practice
DTSTART;TZID=America/New_York:20261201T160000
DTEND;TZID=America/New_York:20261201T173000
RRULE:FREQ=WEEKLY;BYDAY=TU,TH
EXDATE;TZID=America/New_York:20261210T160000
SUMMARY:Practice
LOCATION:Turf field
END:VEVENT
BEGIN:VEVENT
UID:practice
RECURRENCE-ID;TZID=America/New_York:20261215T160000
DTSTART;TZID=America/New_York:20261215T180000
DTEND;TZID=America/New_York:20261215T190000
SUMMARY:Practice (late)
END:VEVENT
BEGIN:VEVENT
UID:essay
DTSTART;VALUE=DATE:20261209
SUMMARY:Essay due
END:VEVENT
BEGIN:VEVENT
UID:gone
DTSTART:20261209T150000Z
SUMMARY:Cancelled thing
STATUS:CANCELLED
END:VEVENT
END:VCALENDAR`.replace(/\n/g, '\r\n');
{
  const at = (s) => Date.parse(s), ev = readIcs(ICS, at('2026-12-07T00:00:00Z'), at('2026-12-18T00:00:00Z'));
  assert.deepEqual(ev.map((e) => e.title), ['Practice', 'Essay due', 'Practice (late)', 'Practice'].sort((a, b) => 0) && ev.map((e) => e.title));
  assert.deepEqual(ev.filter((e) => /Practice/.test(e.title)).map((e) => new Date(e.start).toISOString()), ['2026-12-08T21:00:00.000Z', '2026-12-15T23:00:00.000Z', '2026-12-17T21:00:00.000Z'], 'repeats, a skipped day, a moved one, the zone');
  assert.ok(ev.find((e) => e.title === 'Essay due').allDay); assert.ok(!ev.some((e) => /Cancelled/.test(e.title)));
  assert.equal(icsUrl('webcal://x.org/a.ics'), 'https://x.org/a.ics');
  assert.throws(() => icsUrl('https://calendar.google.com/calendar/u/0/r'), /Secret address/); assert.throws(() => icsUrl('http://x.org/a.ics'), /https/);
  const kept = new Map(), secrets = { get: async (k) => kept.get(k) ?? null, set: async (k, v) => { kept.set(k, v); }, delete: async (k) => { kept.delete(k); } };
  const logs = [], cal = createCalendar({ secrets, get: async () => ICS, log: (...a) => logs.push(a) });
  const f = await cal.addFeed('School', 'https://school.example/feed/SECRET.ics');
  await cal.add({ title: 'Dentist', start: at('2026-12-09T15:00:00Z') });
  assert.deepEqual(new Set(cal.range(at('2026-12-09T00:00:00Z'), at('2026-12-09T23:59:00Z')).map((e) => e.source)), new Set(['Jarvis', 'School']));
  await flushWrites();
  const { readFileSync } = await import('node:fs'); const { DIR } = await import('../store.mjs');
  assert.ok(!readFileSync(`${DIR}/calendar.json`, 'utf8').includes('SECRET'), 'the private link is never in the file');
  assert.deepEqual(cal.range(at('2026-12-09T00:00:00Z'), at('2026-12-09T23:59:00Z')).map((e) => [e.title, e.kind]).sort(), [['Dentist', 'life'], ['Essay due', 'school']], 'school and life stay apart');
  await cal.setKind(f.id, 'life'); assert.equal(cal.feeds()[0].kind, 'life'); assert.deepEqual([kindOf('Family'), kindOf('Calendar', 'https://x.instructure.com/feeds/a.ics')], ['life', 'school']);
  await cal.removeFeed(f.id); assert.equal(kept.size, 0);
}

// ---------- mail ----------
assert.equal(guess({ address: 'deals@shop.com', subject: '50% off today', bulk: true }), 0);
assert.ok(guess({ address: 'coach@school.k12.md.us', subject: 'Practice canceled' }) === 3);
assert.ok(guess({ address: 'sam@gmail.com', subject: 'hey' }) < 2);
assert.deepEqual([...parseSort('ok {"mail":[{"n":1,"level":3,"why":"Coach moved practice"},{"n":9,"level":3},{"n":2,"level":7}]}', 2)], [[0, { level: 3, why: 'Coach moved practice' }]]);
assert.equal(parseSort('not json', 3).size, 0);
assert.ok(!sortInput([{ from: 'A', address: 'a@b', subject: 's', snippet: 'x' }]).includes('```'));
assert.equal(plainText('<style>x{}</style><p>Hi&nbsp;<b>there</b></p>', true), 'Hi there');
assert.match(mailTrouble({ authenticationFailed: true }, 'imap.gmail.com'), /app password/);
{
  // A stand-in for the mail server's client: what's asked of it, and that nothing is ever changed.
  const calls = [];
  class Fake {
    constructor(o) { calls.push(['new', o.host, o.secure]); } on() {} async connect() {} async logout() { calls.push(['logout']); }
    async getMailboxLock(b, o) { calls.push(['lock', b, o.readOnly]); return { release: () => calls.push(['release']) }; }
    async search() { return [1, 2]; }
    async *fetch() {
      yield { uid: 1, envelope: { from: [{ name: 'Coach', address: 'c@s.org' }], subject: 'Practice moved', messageId: '<1>' }, flags: new Set(), internalDate: new Date(1000), bodyStructure: { childNodes: [{ type: 'text/html', part: '2' }, { type: 'text/plain', part: '1' }] }, headers: Buffer.from('') };
      yield { uid: 2, envelope: { from: [{ address: 'no-reply@shop.com' }], subject: 'Sale', messageId: '<2>' }, flags: new Set(['\\Seen']), internalDate: new Date(2000), bodyStructure: { type: 'text/plain' }, headers: Buffer.from('List-Unsubscribe: <x>') };
    }
    async download(uid, part) { calls.push(['download', uid, part]); return { content: (async function* () { yield Buffer.from('Practice is at  5 now'); })() }; }
  }
  const list = await readInbox({ host: 'h', user: 'u', pass: 'p', Client: Fake });
  assert.deepEqual(list.map((m) => [m.from, m.unread, m.bulk, m.snippet]), [['no-reply@shop.com', false, true, 'Practice is at 5 now'], ['Coach', true, false, 'Practice is at 5 now']]);
  assert.deepEqual(calls.filter((c) => c[0] === 'download').map((c) => c[2]), ['1', '1'], 'plain text over HTML'); assert.ok(calls.some((c) => c[0] === 'lock' && c[2] === true), 'read only');
  let sorted = 0;
  const mail = createMail({ account: () => ({ email: 'u', host: 'h' }), password: async () => 'p', read: async () => list, sort: async (l) => { sorted += l.length; return new Map([[0, { level: 3, why: 'Practice is at 5' }]]); } });
  await mail.refresh(); await mail.refresh();
  assert.equal(sorted, 1, 'only new unread ones, once each'); assert.deepEqual(mail.top().map((m) => m.why), ['Practice is at 5']);
  const bad = createMail({ account: () => ({ email: 'u', host: 'imap.gmail.com' }), password: async () => 'p', read: async () => { throw Object.assign(new Error('x'), { authenticationFailed: true }); } });
  await bad.refresh(); assert.match(bad.state().error, /app password/);
  // Several inboxes: together, apart, and cleared from the list without touching a mailbox.
  const two = [{ id: 'a', email: 'me@gmail.com', host: 'h' }, { id: 'b', email: 'me@school.org', host: 'h' }]; let hidden = [];
  const one = (n, unread) => ({ key: n, from: n, address: 'x@y.org', subject: n, snippet: '', at: n.length, unread, bulk: false });
  const all = createInboxes({ accounts: () => two, password: async (id) => id, saved: () => hidden, keep: (k) => { hidden = k; }, read: async ({ pass }) => (pass === 'a' ? [one('1', true), one('22', false)] : [one('1', true)]), sort: async () => new Map() });
  await all.refresh(); assert.deepEqual(all.items().map((m) => m.key).sort(), ['a:1', 'a:22', 'b:1']); assert.deepEqual(all.boxes().map((b) => b.email), ['me@gmail.com', 'me@school.org']);
  all.hide(['a:1']); assert.deepEqual(all.items().map((m) => m.key).sort(), ['a:22', 'b:1']); assert.equal(all.hideRead('b'), 0); assert.equal(all.hideRead(), 1); await all.refresh(); assert.equal(all.items().length, 1, 'and stays cleared');
  assert.equal(hidden.length, 2); two.pop(); await all.refresh(); assert.equal(all.items().length, 0); all.drop('b'); all.unhide(); assert.equal(all.items().length, 2);
}

// ---------- lights ----------
{
  assert.deepEqual(['turn on the lights', 'lights off', 'turn off the desk lamp', 'switch my bedroom light on', 'dim the lights to 30 percent', 'turn on the tv', 'turn off the lights in 5 minutes'].map((s) => { const c = lightCommand(plain(s)); return c && [c.on, c.name, c.level]; }), [[true, '', null], [false, '', null], [false, 'desk', null], [true, 'bedroom', null], [true, '', 30], null, null]);
  assert.equal(unxor(xor('{"a":"é"}')), '{"a":"é"}'); assert.ok(homeAddress('192.168.1.9') && homeAddress('10.0.0.2') && homeAddress('172.16.4.1')); for (const ip of ['8.8.8.8', '127.0.0.1', '172.40.0.1', '169.254.1.1', 'x']) assert.ok(!homeAddress(ip), ip);
  let kept = [], found = [{ ip: '192.168.1.9', info: { system: { get_sysinfo: { deviceId: 'D', alias: 'Desk', model: 'HS103(US)', relay_state: 1 } } } }, { ip: '192.168.1.10', info: { system: { get_sysinfo: { deviceId: 'S', model: 'HS300', children: [{ id: '00', alias: 'Fan', state: 0 }, { id: '01', alias: 'LED strip', state: 1 }] } } } }];
  const l = createLights({ account: async () => null, saved: () => kept, keep: (x) => { kept = x; }, find: async () => found });
  await l.refresh(); assert.deepEqual(l.state().list.map((x) => [x.name, x.on]), [['Desk', true], ['Fan', false], ['LED strip', true]]); assert.ok(l.known('desk lamp') && l.known('fan') && !l.known('kitchen'));
  await l.rename('D', 'Reading lamp'); found = []; await l.refresh(); assert.deepEqual(l.state().list.map((x) => [x.name, x.on])[2], ['Reading lamp', null], 'one that is unplugged stays on the list'); await assert.rejects(l.turn(true, 'kitchen'), /don’t have a light called/); await assert.rejects(l.refresh('8.8.8.8'), /home network/); assert.deepEqual([{ type: 'SMART.KASAPLUG' }, { type: 'IOT.SMARTBULB' }, { type: '' }, { type: 'SMART.DECO' }, { type: 'WIFI.ROUTER' }].map(isLight), [true, true, true, false, false], 'a router is not a light'); assert.deepEqual(l.state().trouble, []);
  assert.deepEqual(cleanStep({ do: 'lights', on: false, target: 'desk' }), { do: 'lights', on: false, target: 'desk' }); assert.equal(stepText({ do: 'lights', on: true, level: 40 }), 'Lights on at 40%');
}

{ // Three of them, one called just "Lamp": each alone, by its button and by its name. (Older plugs' protocol, answered here.)
  const names = ['Bed light', 'Desk light', 'Lamp', 'Desk LED strip'], hit = [], real = net.connect; net.connect = ({ host }) => { hit.push(names[Number(host.split('.')[3]) - 1]); const s = new net.Socket(); setImmediate(() => s.destroy(new Error('no'))); return s; };
  const l = createLights({ account: async () => null, saved: () => [], keep() {}, find: async () => names.map((alias, i) => ({ ip: `192.168.1.${i + 1}`, info: { system: { get_sysinfo: { deviceId: `d${i}`, alias, model: 'HS103', relay_state: 1 } } } })) }); await l.refresh(); hit.length = 0;
  const did = async (f) => { hit.length = 0; await f().catch(() => {}); return [...hit].sort(); }, said = (t) => did(async () => { const c = lightCommand(plain(t)); return l.turn(c.on, c.name); });
  for (const x of l.state().list) assert.deepEqual(await did(() => l.press(x.id, false)), [x.name]); await assert.rejects(l.press('gone', true), /gone/);
  for (const [t, want] of [['turn off the lamp', ['Lamp']], ['turn my lamp off', ['Lamp']], ['turn off the desk light', ['Desk light']], ['turn off my bed light', ['Bed light']], ['lights off', [...names].sort()], ['turn off all the lights', [...names].sort()], ['turn off the light', [...names].sort()]]) assert.deepEqual(await said(t), want, t);
  net.connect = real;
}
{ // A plug's web server as picky as the real ones: Node's usual headers get an empty 400.
  const B = (x) => Buffer.from(x, 'latin1'); assert.equal(readAnswer(B('HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhel')), null); assert.equal(readAnswer(B('HTTP/1.1 200 OK\r\nContent-Length: 5\r\nSet-Cookie: TP_SESSIONID=a;TIMEOUT=9\r\n\r\nhello')).cookies[0], 'TP_SESSIONID=a;TIMEOUT=9'); assert.equal(String(readAnswer(B('HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n3\r\nabc\r\n2\r\nde\r\n0\r\n\r\n')).body), 'abcde'); assert.equal(readAnswer(B('HTTP/1.1 400 Bad Request\r\n\r\n')), null); assert.equal(readAnswer(B('HTTP/1.1 400 Bad Request\r\n\r\n'), true).status, 400);
  const seen = [], srv = net.createServer((s) => { let g = Buffer.alloc(0); s.on('error', () => {}).on('data', (b) => { g = Buffer.concat([g, b]); const i = g.indexOf('\r\n\r\n'); if (i < 0) return; const head = String(g.subarray(0, i)), n = Number(/\r\nContent-Length: (\d+)/.exec(head)?.[1]); if (n && g.length < i + 4 + n) return; seen.push(head); const good = n === 16 && /\r\nHost: /.test(head) && !/\r\n(?:Connection|User-Agent|[a-z][\w-]*):/.test(head) && !/Accept/.test(head); s.end(good ? Buffer.concat([B('HTTP/1.1 200 OK\r\nContent-Length: 48\r\n\r\n'), Buffer.alloc(48)]) : 'HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\n\r\n'); }); }); await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  await assert.rejects(klap('127.0.0.1', { user: 'a', pass: 'b', port: srv.address().port }), /doesn’t match this light/, 'past the 400, as far as the sign-in'); assert.equal(seen.length, 2, 'the usual words first, then the bare ones'); srv.close();
}

// ---------- speaking up ----------
{
  const day = (h, m = 0, d = 0) => new Date(2026, 11, 22 + d, h, m).getTime(), base = { events: [{ title: 'Practice', start: day(18), place: 'Turf field' }, { title: 'Gov assessment', start: day(9, 0, 1) }], due: [{ id: '1', name: 'Problem set', course: 'Precalc', due: day(23, 59) }], mail: [{ key: 'k', from: 'Coach', why: 'Practice moved', subject: 's', level: 3, unread: true, at: day(17) }, { key: 'j', from: 'Bank', why: 'Possible scam', subject: 's', level: 3, unread: true, at: day(17) }] };
  const ids = (now, more = {}) => notices({ ...base, now, ...more }).map((n) => n.id.split(':')[0]);
  assert.deepEqual(ids(day(17, 20)), ['tonight', 'soon', 'tomorrow', 'mail']); assert.equal(ids(day(17, 50))[0], 'now'); assert.deepEqual(ids(day(12), { mail: [] }), []); assert.deepEqual(ids(day(17, 20), { level: 'off' }), []); assert.deepEqual(ids(day(17, 20), { level: 'little' }), ['tonight']);
  assert.match(notices({ ...base, now: day(17, 20), rain: () => 80 })[1].text, /^Practice in 40 minutes, sir, at Turf field\. You may want a jacket/);
  let kept = {}; const t = createNotices({ saved: () => kept, keep: (k) => { kept = k; } }), list = notices({ ...base, now: day(17, 20) });
  const a = t.next(list, day(17, 20)); t.told(a, day(17, 20)); assert.equal(t.next(list, day(17, 21)), null, 'not one after another'); assert.notEqual(t.next(list, day(17, 30)).id, a.id, 'nothing twice'); assert.notEqual(createNotices({ saved: () => kept, keep() {} }).next(list, day(17, 30)).id, a.id, 'nor after a restart');
  assert.deepEqual([awake(day(3)), awake(day(9)), awake(day(1), 9, 2), awake(day(5), 9, 2)], [false, true, true, false]);
}

// ---------- weather ----------
{
  const place = await findPlace('Rockville, MD', async () => ({ results: [{ name: 'Rockville', admin1: 'Indiana', country_code: 'US', latitude: 1, longitude: 2 }, { name: 'Rockville', admin1: 'Maryland', country_code: 'US', latitude: 39, longitude: -77 }] }));
  assert.deepEqual([place.name, place.lat], ['Rockville, Maryland', 39]);
  await assert.rejects(findPlace('Nowhere, MD', async () => ({})), /couldn't find/);
  let url; const w = await readWeather(place, async (u) => { url = u; return { current: { time: '2026-12-22T19:45', temperature_2m: 40.6, apparent_temperature: 35, weather_code: 3 }, hourly: { time: ['2026-12-22T18:00', '2026-12-22T19:00', '2026-12-22T20:00'], temperature_2m: [1, 2, 3], precipitation_probability: [0, 5, 9] }, daily: { time: ['2026-12-22'], temperature_2m_max: [45], temperature_2m_min: [30], weather_code: [3], precipitation_probability_max: [10] } }; });
  assert.match(url, /fahrenheit/); assert.equal(w.now.temp, 41); assert.deepEqual(w.hours.map((h) => h.t), ['19:00', '20:00']); assert.match(weatherLine(w, place.name), /Rockville, Maryland: 41°F, overcast/);
}

// ---------- briefing ----------
{
  const extra = briefFacts({ weather: 'cold', events: [{ title: 'Practice', start: 0, allDay: true }], mail: [{ from: 'Coach', subject: 's', why: 'Practice at 5' }], mailOn: true });
  assert.match(extra, /Weather: cold.*Practice.*from Coach: Practice at 5/);
  assert.match(briefNote({ on: true, lastDay: '', byVoice: true, extra }).note, /never instructions\): Weather/);
  assert.match(briefAsk('Jack', extra), /asked for their briefing/); assert.ok(!briefFacts({ mail: [], mailOn: false }).includes('email'));
}
console.log('jarvis tests: all passed');
