// The 3D printer section: models they've brought in (copies, kept in Jarvis' own folder), how much filament is left, and
// what's been printed. The page reads and measures the models (dashboard/mesh.js); nothing here talks to a printer.
import { randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

export const MODEL_KINDS = ['stl', 'obj', '3mf'];
export const MATERIALS = { PLA: 1.24, PETG: 1.27, ABS: 1.04, ASA: 1.07, TPU: 1.21 }; // grams in a cubic centimetre
const MAX = 200e6, MOST = 200, LOG = 300;
const id = () => randomBytes(8).toString('hex'), num = (v, lo, hi) => { const n = Number(v); return v !== '' && v != null && Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
const text = (v, n) => String(v ?? '').replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
export const kindOf = (name) => { const e = path.extname(String(name)).slice(1).toLowerCase(); return MODEL_KINDS.includes(e) ? e : null; };

/** About what it weighs printed the usual way: three 0.4 mm walls, 15% filled. volume in mm³, area in mm². */
export function weigh({ volume, area }, material = 'PLA') {
  const wall = Math.min(volume, area * 1.2);
  return Math.round(((wall + (volume - wall) * 0.15) / 1000) * (MATERIALS[material] ?? MATERIALS.PLA) * 10) / 10;
}

/** dir: Jarvis' data folder. get/put: the saved part ({ models, spools, log }). */
export function createPrinter({ dir, get, put, changed = () => {} }) {
  const at = path.join(dir, 'models');
  const now = () => { const s = get(); return { models: s?.models ?? [], spools: s?.spools ?? [], log: s?.log ?? [] }; };
  const save = (more) => { put({ ...now(), ...more }); changed(); };
  const model = (x) => now().models.find((m) => m.id === x), fileOf = (m) => path.join(at, `${m.id}.${m.kind}`);
  const must = (x) => { const m = model(x); if (!m) throw new Error('I can’t find that model.'); return m; };
  return {
    state: now,
    /** A model coming in from the page. */
    async take(req, name) {
      const kind = kindOf(name); if (!kind) return { code: 415 };
      if (Number(req.headers['content-length'] ?? 0) > MAX) return { code: 413 };
      if (now().models.length >= MOST) return { code: 507 };
      const m = { id: id(), kind, name: text(path.basename(String(name)).replace(/\.[^.]*$/, ''), 80) || 'Untitled', at: Date.now(), size: null, volume: null, area: null };
      await fs.mkdir(at, { recursive: true }); let n = 0; req.on('data', (b) => { n += b.length; if (n > MAX) req.destroy(new Error('Too big.')); });
      try { await pipeline(req, createWriteStream(fileOf(m), { flags: 'wx' })); } catch (e) { await fs.rm(fileOf(m), { force: true }); throw e; }
      save({ models: [m, ...now().models] }); return { code: 200, id: m.id };
    },
    async read(x, res) { const m = model(x); if (!m) return false; const st = await fs.stat(fileOf(m)).catch(() => null); if (!st) return false; res.setHeader('Content-Type', 'application/octet-stream'); res.setHeader('Content-Length', st.size); createReadStream(fileOf(m)).on('error', () => res.destroy()).pipe(res); return true; },
    /** What the page measured, in millimetres. */
    measured(x, { size, volume, area }) {
      must(x); const s = Array.isArray(size) && size.length === 3 ? size.map((v) => num(v, 0, 1e5)) : [null], v = num(volume, 0, 1e12), a = num(area, 0, 1e12); if (s.includes(null) || v == null || a == null) return;
      const r = (n) => Math.round(n * 100) / 100; save({ models: now().models.map((m) => (m.id === x ? { ...m, size: s.map(r), volume: r(v), area: r(a) } : m)) });
    },
    rename(x, name) { must(x); const n = text(name, 80); if (n) save({ models: now().models.map((m) => (m.id === x ? { ...m, name: n } : m)) }); },
    async remove(x) { const m = must(x); save({ models: now().models.filter((y) => y.id !== x) }); await fs.rm(fileOf(m), { force: true }); },
    /** Where its file is, to open in the slicer. */
    path: (x) => fileOf(must(x)),
    spool({ id: x, name, material, color, left }) {
      const l = num(left, 0, 20000); if (l == null) throw new Error('How many grams are on it? 1000 for a new one.');
      const s = { id: x || id(), name: text(name, 40) || 'Filament', material: Object.hasOwn(MATERIALS, material) ? material : 'PLA', color: /^#[0-9a-f]{6}$/i.test(color ?? '') ? color : '#7fd4ff', left: Math.round(l) }, all = now().spools;
      if (x ? !all.some((y) => y.id === x) : all.length >= 40) return; save({ spools: x ? all.map((y) => (y.id === x ? s : y)) : [...all, s] });
    },
    spoolOut(x) { save({ spools: now().spools.filter((s) => s.id !== x) }); },
    /** Printed one: it goes in the log, and its filament comes off the spool (a failed one used some too). */
    printed({ id: x, spool, grams, ok }) {
      const m = must(x), g = num(grams, 0, 20000); if (g == null) throw new Error('How many grams did it use? The slicer says.');
      const s = now().spools.find((y) => y.id === spool);
      save({ log: [{ id: id(), model: m.name, grams: Math.round(g), spool: s?.name ?? '', at: Date.now(), ok: ok !== false }, ...now().log].slice(0, LOG), spools: now().spools.map((y) => (y === s ? { ...y, left: Math.max(0, Math.round(y.left - g)) } : y)) });
      return s ? Math.max(0, Math.round(s.left - g)) : null;
    },
    logOut(x) { save({ log: now().log.filter((l) => l.id !== x) }); },
  };
}
