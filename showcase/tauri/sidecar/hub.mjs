// Other screens in the house. This PC stays the brain; a Raspberry Pi (or any browser on the home network) shows a page from
// here and is told what changes. Off until it's switched on. Rules it keeps: only addresses on the home network, only
// screens paired with a code read off this PC, only what the user picked, and nothing can be changed from a screen.
import { randomInt, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openHubDb } from './hubdb.mjs';
import { homeAddress } from './kasa.mjs';
import { markSVG, wordSVG } from '../../dashboard/logo.js';

export const PORT = 8717;
/** What a screen may show, and whether it does before anyone picks. Grades and mail start off: a wall is seen by everyone. */
export const SHOWS = { calendar: ['Schedule', true], lists: ['To-dos', true], weather: ['Weather', true], lights: ['Which lights are on', true], school: ['Grades', false], mail: ['New email count', false] };
export const cleanShows = (v) => Object.fromEntries(Object.entries(SHOWS).map(([k, [, d]]) => [k, typeof v?.[k] === 'boolean' ? v[k] : d]));
const CODE_MS = 5 * 60_000, TRIES = 5, MOST = 8;
const from = (req) => String(req.socket.remoteAddress ?? '').replace(/^::ffff:/, '');
/** Asked for by address or by this PC's own name; anything else is a web page trying to reach in through a name of its own. */
export function hostOk(host, name = os.hostname()) { const h = String(host ?? '').toLowerCase().replace(/:\d+$/, ''), n = name.toLowerCase(); return homeAddress(h) || h === '127.0.0.1' || h === n || h === `${n}.local`; }
const cookie = (req) => /(?:^|;\s*)jarvis=([0-9a-f]{64})(?:;|$)/.exec(req.headers.cookie ?? '')?.[1] ?? null;

/** gather(): { what: value }, everything shareable now. shows(): what's picked. tell(): something for the settings page changed. */
export function createHub({ file, gather, shows, tell = () => {}, log = () => {}, port = PORT, now = Date.now, every = 4000, page = path.join(path.dirname(fileURLToPath(import.meta.url)), 'screen', 'index.html') }) {
  let server = null, db = null, code = null, timer = null, error = null, at = null; const live = new Set();
  const cards = () => Object.values(os.networkInterfaces()).flat().filter((i) => i && !i.internal && i.family === 'IPv4' && homeAddress(i.address)).map((i) => i.address);
  const say = (res, status, body = null) => { res.statusCode = status; if (body) { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)); } else res.end(); };
  const push = (l, o) => l.res.write(`data: ${JSON.stringify(o)}\n\n`);
  function spread() {
    if (!db) return; const on = shows(), all = gather(); let news = false;
    for (const k of ['now', ...Object.keys(SHOWS)]) if (db.share(k, k === 'now' || on[k] ? all[k] ?? null : null)) news = true;
    if (news) for (const l of live) { const s = db.since(l.rev); l.rev = s.rev; push(l, s); }
  }
  async function pair(req, res) {
    let raw = ''; for await (const b of req) { raw += b; if (raw.length > 500) return say(res, 413); }
    let m = null; try { m = JSON.parse(raw); } catch { return say(res, 400); }
    if (!code || now() > code.until) { code = null; return say(res, 403, { why: 'Press “Pair a screen” on your PC first, then type the code it shows.' }); }
    if (String(m?.code ?? '').replace(/\D/g, '') !== code.digits) { if (++code.tries >= TRIES) { code = null; tell(); return say(res, 403, { why: 'Too many wrong tries. Get a new code on your PC.' }); } return say(res, 403, { why: 'That isn’t the code. Look again?' }); }
    if (db.screens().length >= MOST) return say(res, 403, { why: 'Eight screens are paired already. Remove one on your PC.' });
    code = null; const s = db.addScreen(String(m.name ?? '').replace(/[^\p{L}\p{N} '’-]/gu, '').trim() || 'Screen');
    res.setHeader('Set-Cookie', `jarvis=${s.key}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000`); log('screen', { paired: true }); say(res, 200, { ok: true }); tell();
  }
  async function answer(req, res) {
    for (const [k, v] of [['X-Content-Type-Options', 'nosniff'], ['Cache-Control', 'no-store'], ['Referrer-Policy', 'no-referrer'], ['X-Frame-Options', 'DENY']]) res.setHeader(k, v);
    const ip = from(req); if (!(homeAddress(ip) || ip === '127.0.0.1' || ip === '::1') || !hostOk(req.headers.host)) return say(res, 403);
    const p = new URL(req.url, 'http://x').pathname;
    if (req.method === 'GET' && p === '/') {
      const nonce = randomBytes(16).toString('base64'); res.setHeader('Content-Security-Policy', `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`);
      res.setHeader('Content-Type', 'text/html; charset=utf-8'); return res.end(fs.readFileSync(page, 'utf8').replaceAll('%nonce%', nonce).replaceAll('%mark%', markSVG()).replaceAll('%word%', wordSVG()));
    }
    // A page elsewhere can't press the button: a browser says where a request came from.
    if (req.method === 'POST' && p === '/pair') { const o = req.headers.origin; if (o && o !== `http://${req.headers.host}`) return say(res, 403); return pair(req, res); }
    if (req.method !== 'GET' || p !== '/live') return say(res, 404);
    const s = db.screen(cookie(req)); if (!s) return say(res, 401); if (live.size >= MOST * 2) return say(res, 503);
    res.writeHead(200, { 'Content-Type': 'text/event-stream' }); spread(); const l = { res, id: s.id, rev: 0 }; live.add(l); db.saw(s.id); const all = db.since(0); l.rev = all.rev; push(l, all); tell();
    res.on('close', () => { live.delete(l); try { db?.saw(s.id); } catch { /* closing */ } tell(); });
  }
  return {
    state: () => ({ on: !!server, error, port, at, code: code && now() < code.until ? { digits: code.digits, until: code.until } : null, screens: db ? db.screens().map((s) => ({ ...s, live: [...live].some((l) => l.id === s.id) })) : [] }),
    async start() {
      if (server) return; error = null;
      try {
        db = await openHubDb(file, now); const s = http.createServer((q, r) => answer(q, r).catch(() => { if (!r.headersSent) say(r, 500); else r.end(); })); s.requestTimeout = 10_000;
        await new Promise((ok, no) => { s.once('error', no); s.listen(port, '0.0.0.0', ok); }); server = s; port = s.address().port; at = cards()[0] ?? null;
        let beat = 0; timer = setInterval(() => { try { spread(); if (++beat % 6 === 0) { for (const l of live) l.res.write(': \n\n'); const a = cards()[0] ?? null; if (a !== at) { at = a; tell(); } } } catch (e) { log('screen_error', { why: String(e?.message).slice(0, 120) }); } }, every); timer.unref?.(); spread();
      } catch (e) { db?.close(); db = null; error = e?.code === 'EADDRINUSE' ? 'Something else on this PC is using that spot. Restart the PC and try again.' : String(e?.message ?? e).slice(0, 200); }
      tell();
    },
    stop() { clearInterval(timer); for (const l of live) l.res.end(); live.clear(); server?.close(); server?.closeAllConnections?.(); server = null; code = null; const d = db; db = null; d?.close(); tell(); },
    newCode() { if (!server) throw new Error('Switch it on first.'); code = { digits: String(randomInt(0, 1e6)).padStart(6, '0'), until: now() + CODE_MS, tries: 0 }; setTimeout(tell, CODE_MS + 500).unref?.(); tell(); },
    drop(id) { db?.dropScreen(id); for (const l of [...live]) if (l.id === id) l.res.end(); tell(); }, spread,
  };
}
