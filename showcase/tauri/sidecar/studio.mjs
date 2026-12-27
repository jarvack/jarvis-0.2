// The Edit tab's files. What the user opens is copied into Jarvis' own folder and the original is never touched; finished
// ones are saved as new files under Pictures/Jarvis or Videos/Jarvis. The page gets at the picture through a small server
// on this PC only: it answers just the dashboard, and only at an address with a long random key in it.
import { execFile, spawn } from 'node:child_process';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { applyEdit, blank, ffmpegArgs, fx, kept, lasts } from './edits.mjs';

export const KINDS = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', avif: 'image/avif', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', avi: 'video/x-msvideo' };
const FROM = new Set(['http://tauri.localhost', 'https://tauri.localhost', 'tauri://localhost']), MAX = 8e9;
const extOf = (n) => path.extname(String(n)).slice(1).toLowerCase(), base = (n) => path.basename(String(n)).replace(/\.[^.]*$/, '').replace(/[^\p{L}\p{N} ._()-]+/gu, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 80) || 'Untitled';
// The video maker: a fixed build from npm (@ffmpeg-installer, FFmpeg 4.1, GPLv3), fetched the first time one is exported.
const FF = { id: 'ffmpeg-4.1.0', url: 'https://registry.npmjs.org/@ffmpeg-installer/win32-x64/-/win32-x64-4.1.0.tgz', size: 22202240, sha256: '2aa313be3585994d710197bc4196f5fcbb6a1469be1013b24d200e45d773592f' };

export function createStudio({ dir, home = os.homedir(), tar, changed = () => {}, log = () => {}, win = process.platform === 'win32', get = fetch, ff = null, models = null }) {
  const work = path.join(dir, 'studio'), key = randomBytes(24).toString('hex'); let server = null, port = null, starting = null, doc = null, job = null;
  const set = (more) => { Object.assign(doc, more); changed(); };
  const clear = () => fs.rm(work, { recursive: true, force: true }).catch(() => {});
  const same = (a) => { const x = Buffer.from(String(a)), y = Buffer.from(key); return x.length === y.length && timingSafeEqual(x, y); };

  async function load(name, file) { const ext = extOf(name); doc = { id: randomBytes(6).toString('hex'), name: base(name), ext, kind: KINDS[ext].split('/')[0], file, show: file, w: 0, h: 0, length: 0, state: blank(), undo: [], redo: [], n: 0, out: null }; log('studio', { opened: doc.kind }); changed(); return doc; }
  async function answer(req, res) {
    const from = req.headers.origin, [, k, what, id] = new URL(req.url, 'http://x').pathname.split('/'), host = String(req.headers.host ?? '');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin'); res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Cache-Control', 'no-store');
    if (from && FROM.has(from)) { res.setHeader('Access-Control-Allow-Origin', from); res.setHeader('Vary', 'Origin'); }
    const no = (c) => { res.statusCode = c; res.end(); };
    if (host !== `127.0.0.1:${port}` || (from && !FROM.has(from))) return no(403);
    if (req.method === 'OPTIONS') { res.setHeader('Access-Control-Allow-Methods', 'GET, PUT'); res.setHeader('Access-Control-Allow-Headers', 'content-type'); res.setHeader('Access-Control-Allow-Private-Network', 'true'); return no(204); }
    if (!same(k)) return no(404);
    const q = new URL(req.url, 'http://x').searchParams.get('name') ?? '';
    // The 3D printer section's models go in and out the same way (printer.mjs).
    if (what === 'model' && models) {
      if (req.method === 'PUT' && from) { const r = await models.take(req, q); res.statusCode = r.code; if (r.code !== 200) return res.end(); res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({ id: r.id })); }
      return req.method === 'GET' && (await models.read(String(id), res)) ? undefined : no(404);
    }
    if (req.method === 'PUT' && from) {
      if (Number(req.headers['content-length'] ?? 0) > MAX) return no(413);
      const ext = extOf(q); if (!KINDS[ext]) return no(415);
      const take = async (file) => { let n = 0; req.on('data', (b) => { n += b.length; if (n > MAX) req.destroy(new Error('Too big.')); }); await pipeline(req, createWriteStream(file, { flags: 'wx' })); };
      if (what === 'in') { const file = path.join(work, `${randomBytes(8).toString('hex')}.${ext}`); await fs.mkdir(work, { recursive: true }); await take(file); const old = doc; stop(); await load(q, file); if (old) for (const f of new Set([old.file, old.show])) fs.rm(f, { force: true }).catch(() => {}); return no(204); }
      if (what === 'out' && doc?.kind === 'image' && ['png', 'jpg'].includes(ext)) { const file = await free('Pictures', `${doc.name} edited`, ext); await take(file); set({ out: file }); log('studio', { saved: 'image' }); return no(204); }
      return no(404);
    }
    if ((req.method !== 'GET' && req.method !== 'HEAD') || what !== 'media' || !doc || !String(id).startsWith(doc.id)) return no(404);
    const st = await fs.stat(doc.show), m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? ''); let a = 0, b = st.size - 1;
    if (m && (m[1] || m[2])) { a = m[1] ? Number(m[1]) : Math.max(0, st.size - Number(m[2])); b = m[1] && m[2] ? Math.min(Number(m[2]), b) : b; if (a > b) return no(416); res.statusCode = 206; res.setHeader('Content-Range', `bytes ${a}-${b}/${st.size}`); }
    res.setHeader('Content-Type', KINDS[extOf(doc.show)]); res.setHeader('Accept-Ranges', 'bytes'); res.setHeader('Content-Length', st.size ? b - a + 1 : 0);
    if (req.method === 'HEAD' || !st.size) return res.end(); createReadStream(doc.show, { start: a, end: b }).on('error', () => res.destroy()).pipe(res);
  }
  /** A name nothing has yet, in Pictures/Jarvis or Videos/Jarvis. */
  async function free(where, name, ext) {
    // OneDrive often keeps Pictures.
    const one = process.env.OneDrive && path.join(process.env.OneDrive, where), at = path.join(!existsSync(path.join(home, where)) && one && existsSync(one) ? one : path.join(home, where), 'Jarvis'); await fs.mkdir(at, { recursive: true });
    for (let i = 1; ; i++) { const f = path.join(at, `${name}${i > 1 ? ` ${i}` : ''}.${ext}`); if (!existsSync(f)) return f; }
  }
  // ---------- FFmpeg ----------
  async function maker(tick) {
    if (ff) return ff; if (!win) return 'ffmpeg';
    const at = path.join(dir, 'tools', FF.id), exe = path.join(at, 'ffmpeg.exe'); if (existsSync(path.join(at, 'ok'))) return exe;
    await fs.rm(at, { recursive: true, force: true }); await fs.mkdir(at, { recursive: true }); const file = path.join(at, 'x.tgz'), sum = createHash('sha256');
    const r = await get(FF.url, { signal: AbortSignal.timeout(15 * 60_000) }); if (!r.ok || !r.body) throw new Error('Couldn’t download the video maker. Check the internet and try again.');
    let n = 0; const out = createWriteStream(file); for await (const b of r.body) { n += b.length; if (n > FF.size) throw new Error('That download was wrong. Try again.'); sum.update(b); if (!out.write(b)) await new Promise((ok) => out.once('drain', ok)); tick(n / FF.size); } await new Promise((ok, no) => out.end((e) => (e ? no(e) : ok())));
    if (sum.digest('hex') !== FF.sha256) throw new Error('That download was damaged. Try again.');
    await new Promise((ok, no) => execFile(tar, ['-xzf', file, '-C', at, '--strip-components=1'], { windowsHide: true }, (e) => (e ? no(new Error('Couldn’t unpack the video maker.')) : ok()))); await fs.rm(file, { force: true }); if (!existsSync(exe)) throw new Error('The video maker didn’t unpack.'); await fs.writeFile(path.join(at, 'ok'), ''); return exe;
  }
  const hears = (exe, file) => new Promise((ok) => execFile(exe, ['-hide_banner', '-i', file], { windowsHide: true, timeout: 30_000 }, (_e, _o, err) => ok(/Stream #.*Audio:/.test(String(err)))));
  function make(exe, args, secs, tick) {
    return new Promise((ok, no) => {
      const c = spawn(exe, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); let err = ''; job = { ...job, child: c };
      c.stdout.on('data', (b) => { const m = [...String(b).matchAll(/out_time_ms=(\d+)/g)].at(-1); if (m && secs) tick(clamp01(Number(m[1]) / 1e6 / secs)); }); c.stderr.on('data', (b) => { err = (err + b).slice(-3000); });
      c.on('error', no).on('exit', (code) => (code === 0 ? ok() : no(new Error(job?.stopped ? 'Stopped.' : 'The video couldn’t be made. The file may be damaged or in a format I can’t read.', { cause: err }))));
    });
  }
  const clamp01 = (n) => Math.min(1, Math.max(0, n));
  function stop() { if (job) { job.stopped = true; job.child?.kill(); } }
  async function working(what, run) {
    if (job) throw new Error('One at a time: I’m still on the last one.'); const mine = doc; job = { what, pct: 0 }; let last = 0;
    const tick = (say) => (x) => { if (job) { job.say = say; const p = Math.floor(x * 100); if (p !== job.pct && Date.now() - last > 250) { last = Date.now(); job.pct = p; changed(); } } }; changed();
    try { return await run(mine, tick); } catch (e) { if (e.cause) log('studio', { error: String(e.cause).slice(-400) }); throw e; } finally { job = null; changed(); }
  }
  const FONT = win ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'Fonts', 'segoeuib.ttf') : null, must = () => { if (!doc) throw new Error('Open a photo or video first: the Edit tab has the button, or drop one on it.'); return doc; };

  const api = {
    async start() {
      if (port) return; await (starting ??= (async () => { await clear(); server = http.createServer((q, s) => answer(q, s).catch(() => { if (!s.headersSent) s.statusCode = 500; s.end(); })); server.requestTimeout = 0; await new Promise((ok, no) => server.once('error', no).listen(0, '127.0.0.1', ok)); port = server.address().port; server.unref?.(); })().finally(() => { starting = null; })); changed();
    },
    /** A file by its path (they told Jarvis which). The caller has checked it may be read. */
    async open(p) { const ext = extOf(p); if (!KINDS[ext]) throw new Error('I can edit photos (JPG, PNG, WebP) and videos (MP4, MOV, WebM, MKV).'); const st = await fs.stat(p).catch(() => null); if (!st?.isFile()) throw new Error('I can’t find that file.'); if (st.size > MAX) throw new Error('That one’s too big.'); await api.start(); await fs.mkdir(work, { recursive: true }); const file = path.join(work, `${randomBytes(8).toString('hex')}.${ext}`); await fs.copyFile(p, file); stop(); return load(path.basename(p), file); },
    /** What the page saw once it loaded: its size and length. */
    info({ id, w, h, length }) { if (!doc || doc.id !== id) return; const n = (v, m) => { const x = Number(v); return Number.isFinite(x) && x > 0 && x < m ? x : 0; }; set({ w: n(w, 2e5), h: n(h, 2e5), length: doc.kind === 'video' ? n(length, 1e6) : 0 }); },
    /** Several at once are one step to undo. */
    edit(ops) { must(); if (!doc.w) throw new Error('One moment, it’s still opening.'); if (!Array.isArray(ops) || !ops.length || ops.length > 40) throw new Error('What should I change?'); let s = doc.state; for (const o of ops) s = applyEdit(s, o, doc); doc.undo = [...doc.undo, doc.state].slice(-100); doc.redo = []; set({ state: s, n: doc.n + 1 }); return s; },
    undo() { must(); if (!doc.undo.length) return false; doc.redo.push(doc.state); set({ state: doc.undo.pop(), n: doc.n + 1 }); return true; }, redo() { must(); if (!doc.redo.length) return false; doc.undo.push(doc.state); set({ state: doc.redo.pop(), n: doc.n + 1 }); return true; },
    /** A format this window can't play: a copy it can, just to look at. The finished one is made from the original. */
    proxy: () => working('preview', async (d, tick) => { if (d.kind !== 'video' || d.show !== d.file) throw new Error('That file can’t be opened.'); const exe = await maker(tick('Getting the video maker')), out = path.join(work, `${randomBytes(8).toString('hex')}.mp4`); job.say = 'Making a copy to look at'; job.pct = null; changed(); await make(exe, ['-hide_banner', '-nostdin', '-y', '-i', d.file, '-vf', "scale=-2:'min(720,trunc(ih/2)*2)'", '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', out], 0, () => {}); if (doc === d) set({ show: out, id: randomBytes(6).toString('hex') }); }),
    export: () => working('export', async (d, tick) => {
      if (must().kind !== 'video') throw new Error('Photos are saved from the page.'); if (!d.length) throw new Error('One moment, it’s still opening.');
      const exe = await maker(tick('Getting the video maker (once, 22 MB)')), s = structuredClone(d.state), out = await free('Videos', `${d.name} edited`, 'mp4'), part = path.join(work, `${randomBytes(8).toString('hex')}.mp4`), texts = s.texts.map(() => path.join(work, `${randomBytes(8).toString('hex')}.txt`));
      try { await Promise.all(s.texts.map((t, i) => fs.writeFile(texts[i], t.text))); await make(exe, ffmpegArgs(s, d, { input: d.file, output: part, audio: await hears(exe, d.file), font: FONT, textFile: (i) => texts[i] }), lasts(s, d.length), tick('Making your video')); await fs.copyFile(part, out); } finally { for (const f of [part, ...texts]) fs.rm(f, { force: true }).catch(() => {}); }
      if (doc === d) set({ out }); log('studio', { saved: 'video' }); return out;
    }),
    stop, get out() { return doc?.out ?? null; }, get doc() { return doc; },
    close() { stop(); doc = null; clear(); changed(); }, end() { stop(); server?.close(); port = null; server = null; clear(); },
    state: () => ({ at: port ? `http://127.0.0.1:${port}/${key}` : null, job: job && { what: job.what, pct: job.pct, say: job.say ?? '' }, doc: doc && { id: doc.id, name: doc.name, kind: doc.kind, w: doc.w, h: doc.h, length: doc.length, n: doc.n, state: doc.state, fx: fx(doc.state), kept: doc.length ? kept(doc.state, doc.length) : [], lasts: doc.length ? lasts(doc.state, doc.length) : 0, canUndo: doc.undo.length > 0, canRedo: doc.redo.length > 0, out: doc.out ? path.basename(doc.out) : null } }),
  };
  return api;
}
