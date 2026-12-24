import assert from 'node:assert/strict';
import fs from 'node:fs'; import http from 'node:http'; import os from 'node:os'; import path from 'node:path';
import { cleanShows, createHub, hostOk } from '../hub.mjs';
import { openHubDb } from '../hubdb.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-')), file = path.join(dir, 'screens.db');
// The database
let clock = 1000; let db = await openHubDb(path.join(dir, 'a.db'), () => clock); const s = db.addScreen('Kitchen');
assert.equal(db.screen(s.key).name, 'Kitchen'); assert.equal(db.screen('nope'), null); assert.equal(db.screen(null), null);
assert.ok(!fs.readFileSync(path.join(dir, 'a.db')).includes(s.key), 'the key itself is never kept');
assert.equal(db.share('weather', { temp: 40 }), true); assert.equal(db.share('weather', { temp: 40 }), false); assert.equal(db.share('mail', null), false); const r1 = db.since(0).rev; db.share('lists', []); assert.deepEqual(db.since(r1).items, { lists: [] }); db.share('weather', null); assert.equal(db.since(0).items.weather, null);
db.close(); db = await openHubDb(path.join(dir, 'a.db')); assert.equal(db.screens().length, 1, 'still paired after a restart'); assert.equal(db.dropScreen(s.id), true); assert.equal(db.screen(s.key), null); db.close();

assert.deepEqual([cleanShows(null).calendar, cleanShows(null).school, cleanShows({ school: true, evil: true }).evil], [true, false, undefined]);
for (const h of ['192.168.1.5:8717', '10.0.0.2', 'mypc:8717', 'mypc.local:8717', '127.0.0.1:1']) assert.ok(hostOk(h, 'MYPC'), h); for (const h of ['evil.com', 'evil.com:8717', '8.8.8.8:8717', '', 'mypc.evil.com']) assert.ok(!hostOk(h, 'MYPC'), h);

// The server
let show = cleanShows(null), secret = { now: { mode: null }, calendar: [{ title: '<img src=x>' }], school: [{ name: 'Gov', grade: 'B' }], mail: 3, lists: [] };
const hub = createHub({ file, gather: () => secret, shows: () => show, port: 0, every: 40 }); assert.throws(() => hub.newCode()); await hub.start(); const port = hub.state().port; assert.equal(hub.state().on, true);
const ask = (p, { method = 'GET', body, headers = {} } = {}) => new Promise((ok, no) => { const q = http.request({ host: '127.0.0.1', port, path: p, method, headers }, (res) => { let t = ''; res.on('data', (b) => { t += b; }); res.on('end', () => ok({ status: res.statusCode, headers: res.headers, text: t })); }); q.on('error', no); q.end(body); });
const page = await ask('/'); assert.equal(page.status, 200); assert.doesNotMatch(page.text, /%\w+%/); const nonce = /script-src 'nonce-([^']+)'/.exec(page.headers['content-security-policy'])[1]; assert.ok(page.text.includes(`<script nonce="${nonce}">`)); assert.doesNotMatch(page.text, /innerHTML/);
assert.equal((await ask('/live')).status, 401, 'nothing without pairing'); assert.equal((await ask('/', { headers: { host: 'evil.com' } })).status, 403); assert.equal((await ask('/../sidekick.mjs')).status, 404);
const pair = (code, more = {}) => ask('/pair', { method: 'POST', body: JSON.stringify({ code, name: 'Desk <b>' }), ...more });
assert.equal((await pair('000000')).status, 403, 'no code yet'); hub.newCode(); let code = hub.state().code.digits; const wrong = code === '111111' ? '222222' : '111111';
assert.equal((await pair(code, { headers: { origin: 'http://evil.com' } })).status, 403); for (let i = 0; i < 5; i++) assert.equal((await pair(wrong)).status, 403); assert.equal((await pair(code)).status, 403, 'five wrong ones end it');
hub.newCode(); code = hub.state().code.digits; const ok = await pair(`${code.slice(0, 3)} ${code.slice(3)}`); assert.equal(ok.status, 200); assert.match(ok.headers['set-cookie'][0], /HttpOnly; SameSite=Strict/); assert.equal((await pair(code)).status, 403, 'a code works once'); assert.equal(hub.state().screens[0].name, 'Desk b');
const cookie = ok.headers['set-cookie'][0].split(';')[0], got = []; const live = http.get({ host: '127.0.0.1', port, path: '/live', headers: { cookie } }, (res) => res.on('data', (b) => { for (const x of String(b).split('\n\n')) if (x.startsWith('data: ')) got.push(JSON.parse(x.slice(6))); })); live.on('error', () => {});
const nap = (ms) => new Promise((r) => setTimeout(r, ms)); await nap(150); assert.equal(got[0].items.calendar[0].title, '<img src=x>'); assert.equal(got[0].items.school ?? null, null, 'grades stay off until picked'); assert.equal(got[0].items.mail ?? null, null); assert.equal(hub.state().screens[0].live, true);
const n = got.length; await nap(150); assert.equal(got.length, n, 'nothing new, nothing sent'); secret = { ...secret, lists: [{ text: 'Essay' }] }; await nap(150); assert.deepEqual(Object.keys(got.at(-1).items), ['lists']);
show = { ...show, school: true }; hub.spread(); await nap(60); assert.equal(got.at(-1).items.school[0].grade, 'B'); show = { ...show, school: false }; hub.spread(); await nap(60); assert.equal(got.at(-1).items.school, null, 'and gone when it’s switched off');
hub.drop(hub.state().screens[0].id); await nap(60); assert.equal((await ask('/live', { headers: { cookie } })).status, 401, 'removed means out'); hub.stop(); assert.equal(hub.state().on, false); await assert.rejects(ask('/'));
await hub.start(); hub.stop(); fs.rmSync(dir, { recursive: true, force: true }); console.log('screens: ok');
