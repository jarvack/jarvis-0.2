// The 3D printer section: reading models, their measurements, the files kept, filament and the log; and the sarcasm meter.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { deflateRawSync } from 'node:zlib';
import { readModel } from '../../../dashboard/mesh.js';
import { createPrinter, kindOf, weigh } from '../printer.mjs';
import { quickCommand } from '../quick.mjs';
import { checkOpen, SAFE } from '../safety.mjs';
import { cutLine, justWait, liveLine } from '../live.mjs';
import { WIT, witCommand, witLine } from '../wit.mjs';

// A 10 × 20 × 30 mm box, in each format.
const P = [[0, 0, 0], [10, 0, 0], [10, 20, 0], [0, 20, 0], [0, 0, 30], [10, 0, 30], [10, 20, 30], [0, 20, 30]];
const F = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
const ab = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} is not ${b}`);
const box = (m) => { near(m.size[0], 10); near(m.size[1], 20); near(m.size[2], 30); near(m.volume, 6000); near(m.area, 2200); assert.equal(m.tris.length, 108); near(Math.min(...m.tris.filter((_, i) => i % 3 === 2)), 0); };
const bin = Buffer.alloc(84 + F.length * 50); bin.writeUInt32LE(F.length, 80); F.forEach((f, i) => f.forEach((v, j) => P[v].forEach((n, k) => bin.writeFloatLE(n + 5, 84 + i * 50 + 12 + j * 12 + k * 4))));
box(await readModel('stl', ab(bin)));
box(await readModel('stl', ab(Buffer.from(`solid box\n${F.map((f) => `facet normal 0 0 0\nouter loop\n${f.map((v) => `vertex ${P[v].join(' ')}`).join('\n')}\nendloop\nendfacet`).join('\n')}\nendsolid`))));
box(await readModel('obj', ab(Buffer.from(`${P.map((p) => `v ${p.join(' ')}`).join('\n')}\n${F.map((f) => `f ${f.map((v) => `${v + 1}//1`).join(' ')}`).join('\n')}`))));
const zip = (files) => { const a = [], c = []; let at = 0; for (const [name, data] of files) { const n = Buffer.from(name), z = deflateRawSync(data), h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50); h.writeUInt16LE(8, 8); h.writeUInt32LE(z.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(n.length, 26); a.push(h, n, z); const d = Buffer.alloc(46); d.writeUInt32LE(0x02014b50); d.writeUInt16LE(8, 10); d.writeUInt32LE(z.length, 20); d.writeUInt32LE(data.length, 24); d.writeUInt16LE(n.length, 28); d.writeUInt32LE(at, 42); c.push(d, n); at += 30 + n.length + z.length; } const dir = Buffer.concat(c), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(dir.length, 12); e.writeUInt32LE(at, 16); return Buffer.concat([...a, dir, e]); };
// In centimetres, and its mesh in a second file reached through a component, the way Bambu Studio writes them.
const mesh = `<model unit="centimeter"><resources><object id="7" type="model"><mesh><vertices>${P.map((p) => `<vertex x="${p[0] / 10}" y="${p[1] / 10}" z="${p[2] / 10}"/>`).join('')}</vertices><triangles>${F.map((f) => `<triangle v1="${f[0]}" v2="${f[1]}" v3="${f[2]}"/>`).join('')}</triangles></mesh></object></resources></model>`;
const top = '<model unit="centimeter"><resources><object id="1" type="model"><components><component p:path="/3D/Objects/o.model" objectid="7" transform="1 0 0 0 1 0 0 0 1 4 4 4"/></components></object></resources><build><item objectid="1"/></build></model>';
box(await readModel('3mf', ab(zip([['3D/3dmodel.model', Buffer.from(top)], ['3D/Objects/o.model', Buffer.from(mesh)]]))));
for (const [k, b] of [['stl', 'hello'], ['obj', 'v 1 2 3\nf 1 2 9'], ['3mf', 'PK not really a zip, though it is long enough'], ['stl', 'vertex 1 2 nan']]) await assert.rejects(readModel(k, ab(Buffer.from(b))), /damaged/, `${k} refused`);
const loop = '<model><resources><object id="1"><components><component objectid="1"/></components></object></resources><build><item objectid="1"/></build></model>';
await assert.rejects(readModel('3mf', ab(zip([['a.model', Buffer.from(loop)]]))), /damaged/, 'a part made of itself');

// Kept files, measurements, filament.
const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'print-')); let saved = null, told = 0;
const pr = createPrinter({ dir, get: () => saved, put: (v) => { saved = v; }, changed: () => { told++; } }), send = (b, name) => pr.take(Object.assign(Readable.from([b]), { headers: { 'content-length': String(b.length) } }), name);
assert.equal((await send(bin, 'run.exe')).code, 415); assert.equal(kindOf('A.STL'), 'stl');
const got = await send(bin, '../../Phone stand\u0000.stl'); assert.equal(got.code, 200); const m = saved.models[0];
assert.equal(m.name, 'Phone stand'); assert.equal(pr.path(m.id), path.join(dir, 'models', `${m.id}.stl`)); assert.deepEqual(await fs.readFile(pr.path(m.id)), bin);
assert.equal(checkOpen(pr.path(m.id), os.homedir()).level, SAFE, 'a model opens in the slicer');
pr.measured(m.id, { size: [10, 20, 30], volume: 6000, area: 2200 }); assert.deepEqual(saved.models[0].size, [10, 20, 30]); pr.measured(m.id, { size: ['x', 1, 1], volume: 1, area: 1 }); assert.equal(saved.models[0].volume, 6000, 'nonsense is refused');
near(weigh({ volume: 6000, area: 2200 }), 3.9); assert.ok(weigh({ volume: 1000, area: 9e9 }) <= 1.3, 'never more than solid');
pr.spool({ name: 'Black', material: 'PETG', color: '#101010', left: 200 }); pr.spool({ name: 'Odd', material: 'constructor', color: 'red;x', left: '50' });
assert.deepEqual(saved.spools.map((s) => [s.material, s.color, s.left]), [['PETG', '#101010', 200], ['PLA', '#7fd4ff', 50]]); assert.throws(() => pr.spool({ name: 'x', left: '' }), /grams/);
assert.equal(pr.printed({ id: m.id, spool: saved.spools[0].id, grams: 45.4, ok: true }), 155); assert.equal(pr.printed({ id: m.id, spool: saved.spools[0].id, grams: 999, ok: false }), 0, 'never below empty'); assert.deepEqual(saved.log.map((l) => l.ok), [false, true]);
assert.throws(() => pr.path('../../secrets'), /find/); await pr.remove(m.id); assert.equal(saved.models.length, 0); await assert.rejects(fs.stat(path.join(dir, 'models', `${m.id}.stl`))); assert.ok(told > 5); await fs.rm(dir, { recursive: true });

// The sarcasm meter.
for (const [t, n] of [['set your sarcasm to 70', 70], ['sarcasm to 200', 100], ['sarcasm level 40 percent', 40], ['sarcasm off', 0], ['turn the sarcasm up', 55], ['be less sarcastic', 15], ['more sarcasm please', 55], ['stop being sarcastic', 0]]) assert.equal(witCommand(t, 35), n, t);
for (const t of ['what is sarcasm', 'was that sarcasm', 'explain sarcasm to me', 'be more specific', 'sarcasm']) assert.equal(witCommand(t, 35), null, t);
assert.deepEqual(quickCommand('Set your sarcasm to 70%.', { sarcasm: 35 }), { do: 'sarcasm', level: 70 }); assert.deepEqual(quickCommand('open the 3D printer'), { do: 'dashboard', on: true, tab: 'printer' });
assert.equal(new Set([0, 20, 40, 70, 100].map((n) => witLine(n))).size, 5); assert.match(witLine(WIT), /upset/); assert.match(witLine(0), /None/);

// Cutting in.
for (const t of ['wait', 'Hold on.', 'Jarvis, wait', 'one second please', 'Jarvis']) assert.ok(justWait(t), t);
for (const t of ['wait what about friday', 'pause the music', 'hold on to my list', 'stop', '']) assert.ok(!justWait(t), t);
assert.equal(liveLine({ on: false, cut: null }), ''); assert.match(liveLine({ on: false, cut: { at: 1 } }), /cut in/); assert.match(liveLine({ on: true, cut: { at: 1 } }), /cut in[\s\S]*Live conversation/); assert.equal(cutLine(null), '');
{ const side = await fs.readFile(new URL('../sidekick.mjs', import.meta.url), 'utf8'); assert.match(side, /m\.type === 'voice_hush'\)[^\n]*onMenu\('stop'\)[^\n]*return/, '“stop” opens no listening'); }
console.log('printer, sarcasm and interrupting tests: passed');
