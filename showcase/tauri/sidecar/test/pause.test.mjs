import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanPause, pauseSeconds, DEFAULT_PAUSE } from '../pause.mjs';

test('typed seconds are accepted in common spellings', () => {
  assert.deepEqual(cleanPause('2'), { ok: true, seconds: 2 });
  assert.deepEqual(cleanPause('1.5 seconds'), { ok: true, seconds: 1.5 });
  assert.deepEqual(cleanPause('2,5'), { ok: true, seconds: 2.5 });
  assert.deepEqual(cleanPause('30s'), { ok: true, seconds: 30 });
  assert.deepEqual(cleanPause('0.3'), { ok: true, seconds: 0.3 });
});

test('out of range or not a number is refused with a reason', () => {
  for (const bad of ['', 'soon', '0.1', '0', '-2', '31', '999']) {
    const r = cleanPause(bad);
    assert.equal(r.ok, false, bad);
    assert.ok(r.why.length > 5);
  }
});

test('a saved value falls back to the default when missing or broken', () => {
  assert.equal(pauseSeconds(undefined), DEFAULT_PAUSE);
  assert.equal(pauseSeconds('abc'), DEFAULT_PAUSE);
  assert.equal(pauseSeconds(2), 2);
  assert.equal(pauseSeconds(0.01), 0.3);
  assert.equal(pauseSeconds(500), 30);
});
