// Reads 3D models: STL (both kinds), OBJ and 3MF, into plain triangles in millimetres, and measures them. The files come
// from anywhere, so every count and offset is checked before it's used.
const MOST = 6e6; // triangles
const bad = (why = 'That file looks damaged.') => new Error(why);
const text = (b) => new TextDecoder().decode(b);

function stl(buf) {
  const v = new DataView(buf), n = buf.byteLength >= 84 ? v.getUint32(80, true) : 0;
  if (n && 84 + n * 50 <= buf.byteLength) {
    if (n > MOST) throw bad('That model is too detailed for me to show.');
    const out = new Float32Array(n * 9); for (let i = 0; i < n; i++) for (let j = 0; j < 9; j++) out[i * 9 + j] = v.getFloat32(84 + i * 50 + 12 + j * 4, true); return out;
  }
  const out = []; for (const m of text(buf).matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)) out.push(+m[1], +m[2], +m[3]);
  if (!out.length || out.length % 9) throw bad(); return Float32Array.from(out);
}
function obj(buf) {
  const p = [], out = [];
  for (const line of text(buf).split('\n')) {
    const w = line.trim().split(/\s+/);
    if (w[0] === 'v') p.push([+w[1], +w[2], +w[3]]);
    else if (w[0] === 'f') { const f = w.slice(1).map((x) => { const i = parseInt(x, 10); return p[i < 0 ? p.length + i : i - 1]; }); if (f.length < 3 || f.some((x) => !x)) throw bad(); for (let i = 1; i + 1 < f.length; i++) out.push(...f[0], ...f[i], ...f[i + 1]); if (out.length > MOST * 9) throw bad('That model is too detailed for me to show.'); }
  }
  if (!out.length) throw bad(); return Float32Array.from(out);
}
/** The files in a zip that end in .model, unpacked (a 3MF is a zip of XML). */
async function models(buf) {
  const v = new DataView(buf), out = new Map(); let end = buf.byteLength - 22; while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--; if (end < 0) throw bad();
  let at = v.getUint32(end + 16, true), room = 400e6; const count = v.getUint16(end + 10, true);
  for (let i = 0; i < count; i++) {
    if (at + 46 > buf.byteLength || v.getUint32(at, true) !== 0x02014b50) throw bad();
    const how = v.getUint16(at + 10, true), size = v.getUint32(at + 20, true), nl = v.getUint16(at + 28, true), more = v.getUint16(at + 30, true) + v.getUint16(at + 32, true), from = v.getUint32(at + 42, true), name = text(new Uint8Array(buf, at + 46, nl)); at += 46 + nl + more;
    if (!/\.model$/i.test(name)) continue; if (from + 30 > buf.byteLength) throw bad();
    const start = from + 30 + v.getUint16(from + 26, true) + v.getUint16(from + 28, true); if (start + size > buf.byteLength) throw bad(); const raw = new Uint8Array(buf, start, size);
    if (how === 0) { out.set(name, text(raw)); continue; } if (how !== 8) throw bad();
    const r = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), parts = []; for (;;) { const { done, value } = await r.read(); if (done) break; if ((room -= value.length) < 0) { r.cancel(); throw bad('That model is too big for me to open.'); } parts.push(value); }
    out.set(name, await new Blob(parts).text());
  }
  return out;
}
const UNIT = { micron: 0.001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 }, SAME = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
const attr = (s, k) => new RegExp(`(?:^|\\s)(?:\\w+:)?${k}="([^"]*)"`).exec(s)?.[1];
const matrix = (s) => { const m = String(s ?? '').trim().split(/\s+/).map(Number); return m.length === 12 && m.every(Number.isFinite) ? m : SAME; };
const times = (a, b) => { const o = []; for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) o.push(a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c] + (r === 3 ? b[9 + c] : 0)); return o; };
async function threeMF(buf) {
  const files = await models(buf), norm = (p) => p.replace(/^\//, '').toLowerCase(), all = new Map(); let build = [], unit = 1;
  for (const [name, x] of files) {
    const main = /<build[\s>]/.test(x) && /<item\s/.test(x);
    for (const o of x.matchAll(/<object\s([^>]*)>([\s\S]*?)<\/object>/g)) {
      const vs = [], ts = [], parts = []; for (const m of o[2].matchAll(/<(vertex|triangle|component)\s([^>]*?)\/?>/g)) { const a = m[2]; if (m[1] === 'vertex') vs.push(+attr(a, 'x'), +attr(a, 'y'), +attr(a, 'z')); else if (m[1] === 'triangle') ts.push(+attr(a, 'v1'), +attr(a, 'v2'), +attr(a, 'v3')); else parts.push({ id: attr(a, 'objectid'), path: norm(attr(a, 'path') ?? name), m: matrix(attr(a, 'transform')) }); }
      all.set(`${norm(name)}#${attr(o[1], 'id')}`, { vs, ts, parts });
    }
    if (main && !build.length) { unit = UNIT[attr(/<model\s([^>]*)>/.exec(x)?.[1] ?? '', 'unit')] ?? 1; build = [...x.matchAll(/<item\s([^>]*?)\/?>/g)].map((m) => ({ id: attr(m[1], 'objectid'), path: norm(attr(m[1], 'path') ?? name), m: matrix(attr(m[1], 'transform')) })); }
  }
  const out = []; let steps = 0;
  const add = (p, m, deep) => { if (deep > 8 || ++steps > 5000) throw bad(); const o = all.get(`${p.path}#${p.id}`); if (!o) return; const t = times(p.m, m);
    for (const i of o.ts) { const a = i * 3; if (!(a >= 0 && a + 2 < o.vs.length)) throw bad(); const x = o.vs[a], y = o.vs[a + 1], z = o.vs[a + 2]; for (let c = 0; c < 3; c++) out.push((x * t[c] + y * t[3 + c] + z * t[6 + c] + t[9 + c]) * unit); } if (out.length > MOST * 9) throw bad('That model is too detailed for me to show.');
    for (const q of o.parts) add(q, t, deep + 1); };
  for (const b of build) add(b, SAME, 0); if (!out.length) throw bad(); return Float32Array.from(out);
}
/** kind: stl, obj or 3mf → { tris, size, volume, area }, moved so it stands on the plate in its middle. */
export async function readModel(kind, buf) {
  const t = kind === 'stl' ? stl(buf) : kind === 'obj' ? obj(buf) : await threeMF(buf), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < t.length; i++) { const v = t[i]; if (!Number.isFinite(v)) throw bad(); if (v < lo[i % 3]) lo[i % 3] = v; if (v > hi[i % 3]) hi[i % 3] = v; }
  const off = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]]; for (let i = 0; i < t.length; i++) t[i] -= off[i % 3];
  let volume = 0, area = 0;
  for (let i = 0; i < t.length; i += 9) {
    const ax = t[i], ay = t[i + 1], az = t[i + 2], bx = t[i + 3], by = t[i + 4], bz = t[i + 5], cx = t[i + 6], cy = t[i + 7], cz = t[i + 8]; volume += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az; area += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
  }
  return { tris: t, size: hi.map((v, i) => v - lo[i]), volume: Math.abs(volume), area };
}
