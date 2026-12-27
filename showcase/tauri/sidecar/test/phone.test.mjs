import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { allowed, createPhone, createTailscale, lighter, qr, readTailscale, wav } from '../phone.mjs';

const TS = { host: 'desk.tail1.ts.net', 'tailscale-user-login': 'me@example.com' };
test('only Tailscale, saying who it is, or this PC gets in', () => {
  assert.ok(allowed(TS)); assert.ok(allowed({ host: '127.0.0.1:8718' }));
  assert.ok(!allowed({ host: 'desk.tail1.ts.net' }), 'Funnel, the public door, names nobody');
  for (const host of ['evil.example', 'desk.tail1.ts.net.evil.example', '192.168.1.4:8718', '', undefined]) assert.ok(!allowed({ ...TS, host }), String(host));
});
test('a recording and a voice come out the right shape', () => {
  const w = wav(Buffer.alloc(3200)); assert.equal(w.length, 3244); assert.equal(w.toString('latin1', 0, 4), 'RIFF'); assert.equal(w.readUInt32LE(24), 16000); assert.equal(w.readUInt32LE(40), 3200);
  const b = Buffer.alloc(8); [100, 200, -100, -300].forEach((v, i) => b.writeInt16LE(v, i * 2)); const l = lighter(b.toString('base64'), 44100), o = Buffer.from(l.d, 'base64'); assert.equal(l.rate, 22050); assert.deepEqual([o.readInt16LE(0), o.readInt16LE(2)], [150, -200]);
  assert.equal(lighter('AAAA', 24000).rate, 24000); const q = qr('https://desk.tail1.ts.net'); assert.ok(q.size > 28 && /^M\d/.test(q.d));
});
const STATUS = { BackendState: 'Running', Self: { DNSName: 'Desk.tail1.ts.net.' } }, web = (proxy) => ({ Web: { 'desk.tail1.ts.net:443': { Handlers: { '/': { Proxy: proxy } } } } });
test('where Tailscale stands', () => {
  assert.deepEqual(readTailscale(STATUS, web('http://127.0.0.1:8718')), { installed: true, on: true, name: 'desk.tail1.ts.net', serving: true, open: false });
  assert.equal(readTailscale(STATUS, web('http://127.0.0.1:3000')).serving, false); assert.equal(readTailscale({ BackendState: 'NeedsLogin' }, null).on, false); assert.equal(readTailscale(null, null).name, null);
  assert.equal(readTailscale(STATUS, { ...web('http://127.0.0.1:8718'), AllowFunnel: { 'desk.tail1.ts.net:443': true } }).open, true);
});
test('turning the address on: a yes on the website, an administrator, or straight away', async () => {
  let on = false, says = '', fail = false; const opened = [], raised = [];
  const exec = (_e, args, _o, done) => { if (args[0] === 'status') done(null, JSON.stringify(STATUS), ''); else if (args[1] === 'status') done(null, on ? JSON.stringify(web('http://127.0.0.1:8718')) : '{}', ''); else { if (!says && !fail) on = true; done(fail ? new Error('x') : null, '', says); } };
  const t = createTailscale({ exe: 'ts', exists: () => true, exec, openUrl: (u) => opened.push(u), elevate: async (_x, a) => { raised.push(a); on = true; } });
  says = 'Serve is not enabled.\nTo enable, visit:\n https://login.tailscale.com/f/serve?node=abc\n'; await assert.rejects(t.serve(), /Say yes there/); assert.deepEqual(opened, ['https://login.tailscale.com/f/serve?node=abc']);
  says = 'error: Access denied'; fail = true; assert.equal((await t.serve()).serving, true); assert.deepEqual(raised, [['serve', '--bg', '8718']]);
  on = false; says = ''; fail = false; assert.equal((await t.serve()).serving, true); assert.equal((await createTailscale({ exists: () => false }).look()).installed, false);
});

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phone-')); let at = Date.now(); const got = { said: [], heard: [], answers: [], stops: 0, checks: [] }; let words = 'what is next', failing = null;
const phone = createPhone({ file: path.join(dir, 'p.db'), dir, port: 0, now: () => at, said: (t) => got.said.push(t), hear: async (f) => { got.heard.push(fs.readFileSync(f).length); if (failing) throw failing; return words; }, answer: (id, t) => got.answers.push([id, t]), stop: () => { got.stops++; }, check: async (m) => { if (!m.day) throw new Error('Which day?'); got.checks.push(m); }, today: () => ({ calendar: [], lists: [], weather: null }) });
const call = (method, p, { body, cookie, headers = {} } = {}) => new Promise((ok, no) => { const r = http.request({ host: '127.0.0.1', port: phone.port(), method, path: p, headers: { ...TS, ...(cookie ? { cookie } : {}), ...headers } }, (res) => { const l = []; res.on('data', (b) => l.push(b)); res.on('end', () => { const text = Buffer.concat(l).toString(); let json = null; try { json = JSON.parse(text); } catch { /* a page */ } ok({ status: res.statusCode, headers: res.headers, text, json }); }); }); r.on('error', no); r.end(body); });
test('the phone, from pairing to talking', async (t) => {
  await phone.start(); t.after(() => { phone.stop(); fs.rmSync(dir, { recursive: true, force: true }); }); let cookie;
  await t.test('the page opens, but nothing else does without a pairing', async () => {
    const r = await call('GET', '/'); assert.equal(r.status, 200); assert.ok(r.text.includes('<svg') && !r.text.includes('%mark%')); assert.match(r.headers['content-security-policy'], /default-src 'none'/);
    for (const f of ['/app.js', '/app.css', '/rec.js', '/sw.js', '/icon-180.png', '/app.webmanifest', '/saira-400.woff2', '/michroma.woff2']) assert.equal((await call('GET', f)).status, 200, f);
    for (const [m, p] of [['GET', '/today'], ['GET', '/live'], ['POST', '/ask'], ['POST', '/hear'], ['POST', '/answer'], ['POST', '/stop'], ['POST', '/check']]) assert.equal((await call(m, p, { body: m === 'POST' ? '{"text":"x"}' : undefined })).status, 401, p);
    assert.equal((await call('GET', '/', { headers: { host: 'evil.example' } })).status, 403); assert.equal((await call('GET', '/../sidekick.mjs')).status, 401); assert.equal(got.said.length, 0);
  });
  await t.test('a code: five tries, ten minutes, once', async () => {
    const pair = (code) => call('POST', '/pair', { body: JSON.stringify({ code }) }); assert.match((await pair('123456')).json.why, /Pair my phone/);
    phone.newCode(); let d = phone.state().code.digits; const wrong = d === '000000' ? '111111' : '000000'; for (let i = 0; i < 5; i++) assert.equal((await pair(wrong)).status, 403); assert.equal((await pair(d)).status, 403);
    phone.newCode(); d = phone.state().code.digits; at += 11 * 60_000; assert.equal((await pair(d)).status, 403);
    phone.newCode(); d = phone.state().code.digits; const r = await pair(`${d.slice(0, 3)} ${d.slice(3)}`); assert.equal(r.status, 200); const c = r.headers['set-cookie'][0]; assert.match(c, /HttpOnly; SameSite=Strict/); assert.match(c, /Secure/); cookie = c.split(';')[0]; assert.equal((await pair(d)).status, 403); assert.equal(phone.state().phones.length, 1);
  });
  await t.test('typing, talking, answering, stopping', async () => {
    assert.equal((await call('POST', '/ask', { cookie, body: '{"text":" hello "}' })).status, 200); assert.deepEqual(got.said, ['hello']); assert.equal((await call('POST', '/ask', { cookie, body: '{"text":"x"}', headers: { origin: 'https://evil.example' } })).status, 403);
    const r = await call('POST', '/hear', { cookie, body: Buffer.alloc(32_000) }); assert.equal(r.json.text, 'what is next'); assert.deepEqual(got.heard, [32_044]); assert.equal(got.said.at(-1), 'what is next');
    words = ''; const n = got.said.length; assert.equal((await call('POST', '/hear', { cookie, body: Buffer.alloc(32_000) })).json.text, ''); failing = new Error('Speech isn’t set up'); const f = await call('POST', '/hear', { cookie, body: Buffer.alloc(32_000) }); assert.equal(f.status, 503); assert.match(f.json.why, /set up/); assert.equal(got.said.length, n);
    assert.deepEqual(fs.readdirSync(dir).filter((x) => x.endsWith('.wav')), [], 'no recording is kept');
    assert.ok((await call('POST', '/check', { cookie, body: '{"id":"w1","day":"2026-12-16","state":"done"}' })).json.lists); assert.deepEqual(got.checks, [{ id: 'w1', day: '2026-12-16', step: null, state: 'done' }]); assert.equal((await call('POST', '/check', { cookie, body: '{}' })).status, 400);
    await call('POST', '/answer', { cookie, body: '{"id":"a1","text":"Yes"}' }); await call('POST', '/stop', { cookie, body: '{}' }); await call('POST', '/sound', { cookie, body: '{"on":false}' }); assert.deepEqual(got.answers, [['a1', 'Yes']]); assert.equal(got.stops, 1); assert.equal(phone.sound, false);
  });
  await t.test('what he says arrives, again after a drop, and a removed phone is out', async () => {
    const listen = (after) => new Promise((ok) => { const l = []; http.get({ host: '127.0.0.1', port: phone.port(), path: `/live${after ? `?after=${after}` : ''}`, headers: { ...TS, cookie } }, (res) => { res.on('data', (b) => { for (const x of b.toString().split('\n')) if (x.startsWith('data: ')) l.push(JSON.parse(x.slice(6))); }); ok({ l, res }); }); }), wait = () => new Promise((r) => setTimeout(r, 60));
    const a = await listen(); await wait(); assert.ok(phone.there()); phone.send({ t: 'start' }); phone.send({ t: 'text', text: 'Hi' }); phone.send({ t: 'pcm', d: 'AAAA', rate: 22050 }); phone.send({ t: 'done' }); await wait(); assert.deepEqual(a.l.map((m) => m.t), ['hi', 'start', 'text', 'pcm', 'done']); a.res.destroy(); await wait(); assert.ok(!phone.there());
    const b = await listen(a.l[1].n); await wait(); assert.deepEqual(b.l.map((m) => m.t), ['hi', 'text', 'done']); phone.drop(phone.state().phones[0].id); await wait(); assert.ok(!phone.there()); assert.equal((await call('GET', '/today', { cookie })).status, 401);
  });
});
