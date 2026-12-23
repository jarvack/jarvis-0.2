// Editing: every change checked, what's said understood, and a real video made when FFmpeg is here to make one.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyEdit, blank, editCommand, editText, ffmpegArgs, fx, kept, lasts } from '../edits.mjs';

const photo = { kind: 'image', w: 4000, h: 3000 }, video = { kind: 'video', w: 1920, h: 1080, length: 20 }, run = (info, ...ops) => ops.reduce((s, o) => applyEdit(s, o, info), blank());
{ // Shapes
  const sq = run(photo, { do: 'crop', ratio: 'square' }).crop; assert.ok(Math.abs(sq.w * 4000 - sq.h * 3000) < 8); assert.deepEqual([sq.x, sq.h], [0.125, 1]);
  const tall = run(photo, { do: 'turn', by: 90 }, { do: 'crop', ratio: '16:9' }).crop; assert.ok(Math.abs((tall.w * 3000) / (tall.h * 4000) - 16 / 9) < 0.01, 'after a turn, by its new shape');
  assert.equal(run(photo, { do: 'crop', ratio: '16:9' }, { do: 'crop', ratio: 'none' }).crop, null); assert.throws(() => run(photo, { do: 'crop', ratio: 'potato' }), /Which shape/);
  assert.deepEqual(run(photo, { do: 'crop', box: { x: -1, y: 0.5, w: 9, h: 9 } }).crop, { x: 0, y: 0.5, w: 1, h: 0.5 }, 'kept inside the picture'); assert.throws(() => run(photo, { do: 'crop', box: { x: 'a', y: 0, w: 1, h: 1 } }));
  const box = { do: 'crop', box: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } }; assert.deepEqual(run(photo, box, { do: 'turn' }, { do: 'turn' }, { do: 'turn' }, { do: 'turn' }).crop, run(photo, box).crop, 'four turns and it’s back'); assert.deepEqual(run(photo, box, { do: 'flip' }).crop, { x: 0.6, y: 0.2, w: 0.3, h: 0.4 });
}
{ // Time
  const s = run(video, { do: 'trim', start: 2, end: 18 }, { do: 'cut', from: 5, to: 7 }, { do: 'cut', from: 6, to: 9 }, { do: 'speed', to: 2 }); assert.deepEqual(kept(s, 20), [[2, 5], [9, 18]]); assert.equal(lasts(s, 20), 6);
  assert.deepEqual(kept(applyEdit(s, { do: 'trim_by', from: 'start', seconds: 4 }, video), 20), [[10, 18]], 'the first 4 seconds of what’s left'); assert.deepEqual(kept(run(video, { do: 'trim_by', from: 'end', seconds: 5 }), 20), [[0, 15]]);
  for (const o of [{ do: 'trim', start: 9, end: 3 }, { do: 'cut', from: 0, to: 20 }, { do: 'trim_by', from: 'end', seconds: 30 }]) assert.throws(() => run(video, o), /leave nothing/); assert.throws(() => run(photo, { do: 'speed', to: 2 }), /for videos/);
}
assert.equal(run(photo, { do: 'set', key: 'light', value: 900 }).light, 100); assert.equal(run(photo, { do: 'change', key: 'blur', by: -50 }).blur, 0); assert.throws(() => run(photo, { do: 'set', key: '__proto__', value: 1 })); assert.throws(() => run(photo, { do: 'set', key: 'light', value: 'x' })); assert.throws(() => run(photo, { do: 'delete_everything' }));
assert.deepEqual(fx(blank()), { r: 1, g: 1, b: 1, contrast: 1, saturate: 1, blur: 0, sharpen: 0, vignette: 0 }); assert.equal(fx(run(photo, { do: 'look', name: 'bw' })).saturate, 0);

const say = (t) => { const c = editCommand(t); return c?.act ?? c?.ops?.[0] ?? null; };
for (const [t, want] of [['Hey Jarvis, can you crop this image to a square?', { do: 'crop', ratio: 'square' }], ['crop it to 16 by 9', { do: 'crop', ratio: '16:9' }], ['Make this vertical', { do: 'crop', ratio: '9:16' }], ['make it brighter', { do: 'change', key: 'light', by: 18 }], ['make it a little warmer', { do: 'change', key: 'warmth', by: 8 }], ['much darker', { do: 'change', key: 'light', by: -35 }], ['turn down the contrast', { do: 'change', key: 'contrast', by: -18 }], ['set saturation to 40', { do: 'set', key: 'color', value: 40 }],
  ['make it black and white', { do: 'look', name: 'bw' }], ['rotate it left', { do: 'turn', by: -90 }], ['flip it', { do: 'flip', way: 'horizontal' }], ['zoom in a lot', { do: 'zoom', by: 1.6 }], ['Add the text "Game Day" at the top', { do: 'text', text: 'Game Day', y: 0.12 }], ['trim the first 5 seconds', { do: 'trim_by', from: 'start', seconds: 5 }], ['cut off the last three seconds', { do: 'trim_by', from: 'end', seconds: 3 }], ['cut from 0:10 to 0:15', { do: 'cut', from: 10, to: 15 }], ['keep 5 to 12', { do: 'trim', start: 5, end: 12 }],
  ['slow it down', { do: 'speed', to: 0.5 }], ['speed it up 2x', { do: 'speed', to: 2 }], ['mute it', { do: 'volume', to: 0 }], ['undo that', 'undo'], ['export it', 'export'], ['show me the original', 'compare'], ['start over', { do: 'reset' }], ['crop out the guy on the left', null], ['what should I do to this?', null], ['turn off the lights', null], ['delete my essay', null]]) assert.deepEqual(say(t), want, t);
for (const o of [{ do: 'crop', ratio: 'square' }, { do: 'cut', from: 65, to: 70 }, { do: 'look', name: 'film' }, { do: 'volume', to: 0 }]) assert.ok(editText(o, run(video, o.do === 'cut' ? { do: 'reset' } : o)).endsWith('.'));

// ---------- for real ----------
{
  const all = run(video, { do: 'turn', by: 90 }, { do: 'flip' }, { do: 'tilt', to: 4 }, { do: 'crop', ratio: '4:5' }, { do: 'look', name: 'moody' }, { do: 'set', key: 'sharpen', value: 30 }, { do: 'set', key: 'blur', value: 5 }, { do: 'text', text: "it's 100% : fine; [x]" }, { do: 'trim', start: 0.5, end: 3.5 }, { do: 'cut', from: 1, to: 2 }, { do: 'speed', to: 4 }, { do: 'volume', to: 50 });
  const args = ffmpegArgs(all, video, { input: 'in.mp4', output: 'out.mp4', textFile: () => 't.txt' }); assert.ok(!args.join(' ').includes('fine'), 'typed words never reach the command'); assert.ok(!ffmpegArgs(run(video, { do: 'volume', to: 0 }), video, { input: 'a', output: 'b' }).join(' ').includes('[0:a]'));
  if (spawnSync('ffmpeg', ['-version']).status === 0) {
    const d = mkdtempSync(path.join(os.tmpdir(), "edit it's ")), f = (n) => path.join(d, n), quiet = { stdio: ['ignore', 'pipe', 'pipe'] };
    execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=24:duration=6', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=6', '-pix_fmt', 'yuv420p', '-shortest', f('in.mp4')], quiet); writeFileSync(f('t.txt'), "it's 100% : fine; [x]");
    const info = { kind: 'video', w: 640, h: 360, length: 6 }, probe = (n) => execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,width,height:format=duration', '-of', 'json', f(n)], quiet).toString();
    execFileSync('ffmpeg', ffmpegArgs(all, info, { input: f('in.mp4'), output: f('out.mp4'), textFile: () => f('t.txt'), fast: true }), quiet); const j = JSON.parse(probe('out.mp4')), v = j.streams.find((x) => x.codec_type === 'video'); assert.ok(Math.abs(v.width / v.height - 0.8) < 0.02, `${v.width}x${v.height}`); assert.ok(Math.abs(Number(j.format.duration) - 0.5) < 0.15, j.format.duration); assert.equal(j.streams.length, 2);
    execFileSync('ffmpeg', ffmpegArgs(blank(), info, { input: f('in.mp4'), output: f('same.mp4'), fast: true }), quiet); assert.ok(Math.abs(Number(JSON.parse(probe('same.mp4')).format.duration) - 6) < 0.15);
  } else console.log('edits: no FFmpeg here, the real one skipped');
}
console.log('edits tests: passed');
