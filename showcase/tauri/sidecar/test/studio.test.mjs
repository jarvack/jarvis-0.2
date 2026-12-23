// The studio: only the dashboard gets in, originals stay as they are, and finished files are new ones.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createStudio } from '../studio.mjs';

const home = mkdtempSync(path.join(os.tmpdir(), 'studio-')), photo = path.join(home, 'My pic!.png'); writeFileSync(photo, 'not really a picture');
const s = createStudio({ dir: path.join(home, 'data'), home }); await s.start(); const at = s.state().at, page = { origin: 'http://tauri.localhost' };
const ask = (url, { method = 'GET', headers = {}, body } = {}) => new Promise((ok, no) => { const r = http.request(url, { method, headers }, (x) => { let t = ''; x.on('data', (b) => { t += b; }).on('end', () => ok({ status: x.statusCode, text: t, headers: x.headers })); }); r.on('error', no).end(body); });
assert.equal((await ask(`${at}/in?name=a.png`, { method: 'PUT', headers: { origin: 'https://evil.example' }, body: 'x' })).status, 403); assert.equal((await ask(`${at}/in?name=a.png`, { method: 'PUT', body: 'x' })).status, 404); assert.equal((await ask(`${at.replace(/\/\w+$/, '/nope')}/media/x`, { headers: page })).status, 404); assert.equal((await ask(`${at}/media/x`, { headers: { host: 'evil.example' } })).status, 403);
assert.equal((await ask(`${at}/in?name=run.exe`, { method: 'PUT', headers: page, body: 'x' })).status, 415);
assert.equal((await ask(`${at}/in?name=${encodeURIComponent('../../Holiday <1>.png')}`, { method: 'PUT', headers: page, body: 'hello there' })).status, 204); assert.equal(s.state().doc.name, 'Holiday 1'); const id = s.state().doc.id;
assert.throws(() => s.edit([{ do: 'turn' }]), /still opening/); s.info({ id, w: 100, h: 50 }); s.edit([{ do: 'turn' }, { do: 'crop', ratio: 'square' }]); assert.equal(s.state().doc.state.turn, 90); assert.throws(() => s.edit([{ do: 'turn' }, { do: 'nope' }])); assert.equal(s.state().doc.state.turn, 90, 'all or nothing'); s.undo(); assert.equal(s.state().doc.state.turn, 0); s.redo(); assert.equal(s.state().doc.state.turn, 90);
assert.equal((await ask(`${at}/media/${id}`, { headers: { ...page, range: 'bytes=6-' } })).text, 'there');
for (const n of [1, 2]) assert.equal((await ask(`${at}/out?name=x.jpg`, { method: 'PUT', headers: page, body: `photo ${n}` })).status, 204); assert.deepEqual(readdirSync(path.join(home, 'Pictures/Jarvis')).sort(), ['Holiday 1 edited 2.jpg', 'Holiday 1 edited.jpg']);
await s.open(photo); assert.equal(readFileSync(photo, 'utf8'), 'not really a picture'); await assert.rejects(s.open(path.join(home, 'x.docx')), /photos/); await assert.rejects(s.open(path.join(home, 'gone.png')), /can’t find/);
if (spawnSync('ffmpeg', ['-version']).status === 0) {
  const clip = path.join(home, 'Clip.mp4'); execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=20:duration=3', '-f', 'lavfi', '-i', 'sine=duration=3', '-pix_fmt', 'yuv420p', clip]); const before = readFileSync(clip), x = createStudio({ dir: path.join(home, 'd2'), home, ff: 'ffmpeg' });
  await x.open(clip); x.info({ id: x.state().doc.id, w: 320, h: 240, length: 3 }); x.edit([{ do: 'turn' }, { do: 'flip' }, { do: 'tilt', to: 3 }, { do: 'crop', ratio: 'square' }, { do: 'look', name: 'moody' }, { do: 'set', key: 'blur', value: 4 }, { do: 'set', key: 'sharpen', value: 20 }, { do: 'text', text: 'Hi: there 100%' }, { do: 'trim', start: 0.5 }, { do: 'cut', from: 1, to: 2 }, { do: 'speed', to: 3 }]); const out = await x.export(); assert.equal(path.basename(out), 'Clip edited.mp4'); assert.ok(readFileSync(out).length > 1000); assert.ok(before.equals(readFileSync(clip))); assert.equal(x.state().job, null); x.end();
}
s.end(); console.log('studio tests: passed');
