import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { checkCommand, createChecks, dayDate, meant, sayDay, whichDay } from '../checks.mjs';

const WED = new Date(2026, 11, 16, 9).getTime(), DAYS = ['Rest', 'Arms & Back', 'Legs & Core', 'Chest', 'Legs & Core', 'Arms', '']; let at = WED;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'checks-')), file = path.join(dir, 'c.json'), c = createChecks({ file, now: () => at }); test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const on = (key, k = c) => k.view(4)[0].weeks.flat().find((d) => d.key === key);

test('which day is meant', () => {
  for (const [w, k] of [['today', '2026-12-16'], ['Tuesday', '2026-12-15'], ['on friday', '2026-12-18'], ['sunday', '2026-12-13'], ['tomorrow', '2026-12-17'], ['2026-12-01', '2026-12-01'], [undefined, '2026-12-16']]) assert.equal(whichDay(w, WED), k); assert.throws(() => whichDay('someday', WED)); assert.equal(dayDate('2026-02-31'), null); assert.equal(dayDate('x'), null);
});
test('a week planned once, ticked, missed and noted', async () => {
  assert.equal(c.brief(), ''); await assert.rejects(c.save({ name: 'Gym', days: [] }), /at least one/); const g = await c.save({ name: 'Gym', days: DAYS }); assert.equal(c.view()[0].weeks.length, 8); assert.equal(c.view()[0].weeks[0][0].key, '2026-12-13');
  assert.equal(c.today()[0].text, 'Chest'); assert.match(c.brief(), /Gym, Chest/); await c.mark('gym', '2026-12-16', { state: 'done' }); assert.equal(c.brief(), '');
  await c.mark(g.id, '2026-12-15', { state: 'unable' }); await c.mark(g.id, '2026-12-15', { note: 'away' }); assert.deepEqual([on('2026-12-15').state, on('2026-12-15').note], ['unable', 'away']); assert.equal(on('2026-12-17').state, null, 'nothing moves');
  await c.mark(g.id, '2026-12-16', { state: null }); assert.equal(on('2026-12-16').state, null); assert.match(c.text(), /Tuesday 2026-12-15: Legs & Core \[unable\] \(note: away\)/); await assert.rejects(c.mark('nope', '2026-12-16', {}), /called "nope"/);
});
test('exercises: shared by days with the same words, fresh each day', async () => {
  await c.setSteps('Gym', 'legs & core', ['Squats, 4 × 8', 'Calf raises']); assert.equal(on('2026-12-15').steps.length, 2); assert.equal(on('2026-12-17').steps.length, 2); await assert.rejects(c.setSteps('Gym', 'Yoga', ['x']), /no "Yoga" day/);
  await c.step('Gym', '2026-12-17', 'squats'); assert.equal(on('2026-12-17').state, null); await c.step('Gym', '2026-12-17', on('2026-12-17').steps[1].id); assert.equal(on('2026-12-17').state, 'done'); assert.ok(!on('2026-12-15').steps[0].done);
  await c.step('Gym', '2026-12-17', 'squats'); assert.equal(on('2026-12-17').state, null); assert.equal(sayDay(on('2026-12-17'), 'tomorrow'), 'Tomorrow is legs and core. Squats, 4 sets of 8.');
  await c.setSteps('Gym', 'Legs & Core', ['Calf raises', 'Lunges']); assert.deepEqual(on('2026-12-17').steps.map((s) => s.done), [true, false], 'what stays keeps its tick');
});
test('a new plan leaves the past as it was, and it all survives a restart', async () => {
  const days = [...DAYS]; days[2] = 'Swim'; days[4] = 'Legs'; await c.save({ id: c.view()[0].id, name: 'Gym', days }); assert.equal(on('2026-12-15').text, 'Legs & Core'); assert.equal(on('2026-12-08').text, 'Swim'); at += 7 * 864e5; assert.equal(on('2026-12-24').text, 'Legs'); assert.equal(on('2026-12-24').steps.length, 2);
  const again = createChecks({ file, now: () => at }); assert.equal(on('2026-12-15', again).note, 'away'); await assert.rejects(again.save({ id: 'w0', name: 'X', days }), /called "w0"/);
});
test('said out loud', async () => {
  assert.deepEqual(checkCommand("what's my workout today"), { do: 'checks', act: 'ask', what: 'workout', day: 'today' }); assert.equal(checkCommand('what do i have to do at the gym tomorrow').day, 'tomorrow'); assert.deepEqual(checkCommand('check off the gym'), { do: 'checks', act: 'mark', what: 'gym', day: 'today' }); assert.equal(checkCommand('mark gym as done for yesterday').day, 'yesterday'); assert.equal(checkCommand('tick my reading off').what, 'reading');
  for (const t of ['check my workout', 'check my email', 'mark my words', 'check this', "what's my grade"]) assert.equal(checkCommand(t), null, t);
  assert.equal(meant(c, 'workout').name, 'Gym'); assert.equal(meant(c, 'milk'), null); await c.drop('gym'); assert.equal(meant(c, 'gym'), null); assert.equal(c.any(), false);
});
