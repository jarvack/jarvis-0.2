// Jarvis on the user's phone, wherever they are. The page and its server live on this PC and listen on this PC only;
// Tailscale (the user's own private network, encrypted end to end) is the one way in, and it says who is asking. On top of
// that a phone is paired once with a code read off this PC. Speech is read by the voice helper here, not by a service.
import { execFile } from 'node:child_process';
import { randomBytes, randomInt } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import qrcode from 'qrcode-generator';
import { openHubDb } from './hubdb.mjs';
import { markSVG, wordSVG } from '../../dashboard/logo.js';

export const PORT = 8718;
const CODE_MS = 10 * 60_000, TRIES = 5, MOST = 5, MAX_SOUND = 16_000 * 2 * 62;
/** Reached through Tailscale (its name for this PC, and who's asking), or from this PC itself. */
export function allowed(headers) {
  const host = String(headers.host ?? '').toLowerCase().replace(/:\d+$/, '');
  if (host === '127.0.0.1' || host === 'localhost') return !headers['tailscale-user-login'];
  // Without a login it came through Funnel, Tailscale's public door. That stays shut.
  return /^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/.test(host) && !!headers['tailscale-user-login'];
}
/** 16 kHz, one channel, 16 bits: what the voice helper reads. */
export function wav(pcm) {
  const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(16_000, 24); h.writeUInt32LE(32_000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40); return Buffer.concat([h, pcm]);
}
/** Half the samples of a voice: half the data on the move, and still clear on a phone. */
export function lighter(b64, rate) {
  if (rate < 32_000) return { d: b64, rate }; const b = Buffer.from(b64, 'base64'), n = Math.floor(b.length / 4), out = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) out.writeInt16LE((b.readInt16LE(i * 4) + b.readInt16LE(i * 4 + 2)) >> 1, i * 2); return { d: out.toString('base64'), rate: rate / 2 };
}
export function qr(text) {
  const q = qrcode(0, 'M'); q.addData(text); q.make(); const n = q.getModuleCount(); let d = ''; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
  return { size: n + 8, d };
}

// ---------- Tailscale ----------
export const TAILSCALE = 'C:\\Program Files\\Tailscale\\tailscale.exe';
/** What `tailscale status --json` and `serve status --json` say → where the setup stands. */
export function readTailscale(status, serve, port = PORT) {
  const name = String(status?.Self?.DNSName ?? '').replace(/\.$/, '').toLowerCase(), on = status?.BackendState === 'Running';
  const mine = Object.entries(serve?.Web ?? {}).find(([host, w]) => host.toLowerCase() === `${name}:443` && Object.values(w?.Handlers ?? {}).some((x) => new RegExp(`^http://(?:127\\.0\\.0\\.1|localhost):${port}/?$`).test(String(x?.Proxy ?? ''))));
  return { installed: true, on, name: on && /\.ts\.net$/.test(name) ? name : null, serving: on && !!name && !!mine, open: Object.values(serve?.AllowFunnel ?? {}).some(Boolean) };
}
export function createTailscale({ exe = TAILSCALE, exists = fs.existsSync, elevate, openUrl, port = PORT, exec = execFile }) {
  const call = (args, timeout = 12_000) => new Promise((ok) => { exec(exe, args, { windowsHide: true, timeout, maxBuffer: 8e6 }, (e, out, err) => ok({ ok: !e, text: `${out ?? ''}\n${err ?? ''}` })); }), json = (r) => { try { return JSON.parse(r.text.slice(r.text.indexOf('{'), r.text.lastIndexOf('}') + 1)); } catch { return null; } };
  async function look() { if (!exists(exe)) return { installed: false, on: false, name: null, serving: false, open: false }; const s = json(await call(['status', '--json'])), v = json(await call(['serve', 'status', '--json'])); return readTailscale(s, v, port); }
  return {
    look,
    /** Points the private address at the phone page. The first time, Tailscale may want a yes on its website, or Windows one from an administrator. */
    async serve() {
      const args = ['serve', '--bg', String(port)], r = await call(args, 15_000), link = /https:\/\/login\.tailscale\.com\/\S+/.exec(r.text)?.[0];
      if (link) { openUrl(link); throw new Error('Tailscale opened a page asking to turn this on. Say yes there, then press the button again.'); }
      if (!r.ok && /access|denied|admin|permission|elevat/i.test(r.text)) await elevate(exe, args);
      const s = await look(); if (!s.serving) throw new Error(r.ok ? 'Tailscale didn’t take it. Check that it’s signed in, then try again.' : `Tailscale said: ${r.text.trim().split('\n')[0].slice(0, 160)}`); return s;
    },
    async unserve() { await call(['serve', '--https=443', 'off']); },
  };
}

// ---------- the phone's side ----------
const cookie = (req) => /(?:^|;\s*)jarvis_phone=([0-9a-f]{64})(?:;|$)/.exec(req.headers.cookie ?? '')?.[1] ?? null;
const FILES = { '/rec.js': ['rec.js', 'text/javascript'], '/sw.js': ['sw.js', 'text/javascript'], '/app.js': ['app.js', 'text/javascript'], '/app.css': ['app.css', 'text/css'], '/saira-400.woff2': ['saira-400.woff2', 'font/woff2'], '/saira-600.woff2': ['saira-600.woff2', 'font/woff2'], '/michroma.woff2': ['michroma.woff2', 'font/woff2'], '/icon-180.png': ['icon-180.png', 'image/png'], '/icon-512.png': ['icon-512.png', 'image/png'], '/app.webmanifest': ['app.webmanifest', 'application/manifest+json'] };
/** said(text): run it. hear(wavFile) → words. answer(id, text): a question's answer. stop(). today(): what the Today page shows. */
export function createPhone({ file, dir, said, hear, answer, stop, today, check = async () => {}, tell = () => {}, log = () => {}, port = PORT, now = Date.now, page = path.join(path.dirname(fileURLToPath(import.meta.url)), 'phone') }) {
  let server = null, db = null, code = null, error = null, beat = null, seq = 0, past = [], hearing = false; const live = new Set();
  const say = (res, status, body = null) => { res.statusCode = status; if (body) { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)); } else res.end(); };
  const push = (l, m) => l.res.write(`id: ${m.n}\ndata: ${JSON.stringify(m)}\n\n`);
  async function body(req, most) { const l = []; let n = 0; for await (const b of req) { n += b.length; if (n > most) { req.destroy(); throw new Error('Too long.'); } l.push(b); } return Buffer.concat(l); }
  /** To the phone. The last exchange is kept, without its sound, for a phone that dropped off for a moment. */
  function send(m) { const o = { n: ++seq, ...m }; if (m.t === 'start') past = []; if (m.t !== 'pcm') { past.push(o); if (past.length > 400) past.shift(); } for (const l of live) push(l, o); }
  async function pair(req, res) {
    let m; try { m = JSON.parse(await body(req, 500)); } catch { return say(res, 400); }
    if (!code || now() > code.until) { code = null; return say(res, 403, { why: 'On your PC, open Settings, Phone, and press “Pair my phone”. Then type the code it shows.' }); }
    if (String(m?.code ?? '').replace(/\D/g, '') !== code.digits) { if (++code.tries >= TRIES) { code = null; tell(); return say(res, 403, { why: 'Too many wrong tries. Get a new code on your PC.' }); } return say(res, 403, { why: 'That isn’t the code. Look again?' }); }
    if (db.screens().length >= MOST) return say(res, 403, { why: 'Five phones are paired already. Remove one on your PC.' });
    code = null; const s = db.addScreen('iPhone'); res.setHeader('Set-Cookie', `jarvis_phone=${s.key}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000${/\.ts\.net/.test(req.headers.host) ? '; Secure' : ''}`); log('phone', { paired: true }); say(res, 200, { ok: true }); tell();
  }
  async function reply(req, res) {
    for (const [k, v] of [['X-Content-Type-Options', 'nosniff'], ['Cache-Control', 'no-store'], ['Referrer-Policy', 'no-referrer'], ['X-Frame-Options', 'DENY'], ['Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"], ['Permissions-Policy', 'microphone=(self), camera=(), geolocation=()']]) res.setHeader(k, v);
    if (!allowed(req.headers)) return say(res, 403); const p = new URL(req.url, 'http://x').pathname;
    if (req.method === 'GET') {
      if (p === '/') { res.setHeader('Content-Type', 'text/html; charset=utf-8'); return res.end(fs.readFileSync(path.join(page, 'index.html'), 'utf8').replaceAll('%mark%', markSVG()).replaceAll('%word%', wordSVG())); }
      if (Object.hasOwn(FILES, p)) { res.setHeader('Content-Type', FILES[p][1]); return res.end(fs.readFileSync(path.join(page, FILES[p][0]))); }
    } else if (req.method === 'POST') {
      // A page on another site can't ask for the user: a browser says where a request came from.
      const o = req.headers.origin; if (o && o.replace(/^https?:\/\//, '') !== req.headers.host) return say(res, 403); if (p === '/pair') return pair(req, res);
    } else return say(res, 404);
    const who = db.screen(cookie(req)); if (!who) return say(res, 401); db.saw(who.id);
    if (req.method === 'GET' && p === '/today') return say(res, 200, today());
    if (req.method === 'GET' && p === '/live') {
      if (live.size >= 12) return say(res, 503); res.writeHead(200, { 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' }); const l = { res, id: who.id }; live.add(l); const after = Number(req.headers['last-event-id'] ?? new URL(req.url, 'http://x').searchParams.get('after')) || 0;
      res.write(`data: ${JSON.stringify({ t: 'hi', n: seq })}\n\n`); if (after && after <= seq) for (const m of past) if (m.n > after) push(l, m); tell(); res.on('close', () => { live.delete(l); tell(); }); return;
    }
    if (req.method !== 'POST') return say(res, 404);
    if (p === '/hear') {
      if (hearing) return say(res, 409, { why: 'One at a time: I’m still listening to the last one.' }); hearing = true; const at = path.join(dir, `phone-${randomBytes(6).toString('hex')}.wav`);
      try {
        const pcm = await body(req, MAX_SOUND); if (pcm.length < 8000) return say(res, 200, { text: '' }); fs.writeFileSync(at, wav(pcm.subarray(0, pcm.length & ~1))); const t = now(), text = String(await hear(at) ?? '').trim(); log('phone', { heard: text.length, ms: now() - t });
        say(res, 200, { text }); if (text) said(text.slice(0, 2000)); return;
      } catch (e) { return say(res, 503, { why: String(e?.message ?? e).slice(0, 200) }); } finally { hearing = false; fs.rmSync(at, { force: true }); }
    }
    let m; try { m = JSON.parse((await body(req, 10_000)).toString('utf8') || '{}'); } catch { return say(res, 400); }
    if (p === '/ask') { const t = String(m.text ?? '').trim().slice(0, 2000); if (!t) return say(res, 400); say(res, 200, { ok: true }); said(t); return; }
    if (p === '/answer') { answer(String(m.id ?? ''), m.text == null ? null : String(m.text).slice(0, 2000)); return say(res, 200, { ok: true }); }
    if (p === '/check') { try { await check({ id: String(m.id ?? ''), day: String(m.day ?? ''), step: m.step ? String(m.step) : null, state: m.state ?? null }); return say(res, 200, today()); } catch (e) { return say(res, 400, { why: String(e?.message ?? e).slice(0, 200) }); } }
    if (p === '/stop') { stop(); return say(res, 200, { ok: true }); }
    if (p === '/sound') { sound = m.on !== false; return say(res, 200, { ok: true }); }
    return say(res, 404);
  }
  let sound = true;
  return {
    send, get sound() { return sound; }, there: () => live.size > 0,
    state: () => ({ on: !!server, error, code: code && now() < code.until ? { digits: code.digits } : null, phones: db ? db.screens().map((s) => ({ ...s, live: [...live].some((l) => l.id === s.id) })) : [] }),
    async start() {
      if (server) return; error = null;
      try {
        db = await openHubDb(file, now); for (const f of fs.readdirSync(dir)) if (/^phone-[0-9a-f]{12}\.wav$/.test(f)) fs.rmSync(path.join(dir, f), { force: true });
        const s = http.createServer((q, r) => reply(q, r).catch(() => { if (!r.headersSent) say(r, 500); else r.end(); })); s.requestTimeout = 90_000;
        await new Promise((ok, no) => { s.once('error', no); s.listen(port, '127.0.0.1', ok); }); server = s; port = s.address().port; beat = setInterval(() => { for (const l of live) l.res.write(': \n\n'); }, 20_000); beat.unref?.();
      } catch (e) { db?.close(); db = null; error = e?.code === 'EADDRINUSE' ? 'Something else on this PC is using that spot. Restart the PC and try again.' : String(e?.message ?? e).slice(0, 200); }
      tell();
    },
    stop() { clearInterval(beat); for (const l of live) l.res.end(); live.clear(); server?.close(); server?.closeAllConnections?.(); server = null; code = null; past = []; const d = db; db = null; d?.close(); tell(); },
    port: () => port,
    newCode() { if (!server) throw new Error('Switch it on first.'); code = { digits: String(randomInt(0, 1e6)).padStart(6, '0'), until: now() + CODE_MS, tries: 0 }; setTimeout(tell, CODE_MS + 500).unref?.(); tell(); },
    drop(id) { db?.dropScreen(id); for (const l of [...live]) if (l.id === id) l.res.end(); tell(); },
  };
}
