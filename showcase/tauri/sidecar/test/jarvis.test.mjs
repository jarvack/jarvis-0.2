// The parts this fork added: instant commands, routines, lists, costs, calendar, mail, weather and the briefing.
import assert from 'node:assert/strict';
import { quickCommand, quickLine } from '../quick.mjs';
import { alike, cleanStep, deleteRoutine, listRoutines, matchRoutine, reloadRoutines, runSteps, saveRoutine } from '../routines.mjs';
import { addItems, allLists, changeItem, clearDone, deleteList, reloadLists } from '../lists.mjs';
import { costOf, dollars, overCap } from '../costs.mjs';
import { createCalendar, icsUrl, readIcs } from '../calendar.mjs';
import { createMail, guess, mailTrouble, parseSort, plainText, readInbox, sortInput } from '../mail.mjs';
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
