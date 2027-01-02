// Updates from a private page: the key's shape, where it's sent, and what's said when it's no good.
import assert from 'node:assert/strict';
import { createSource, keyTrouble, REPO } from '../source.mjs';
import { redact } from '../diagnostics.mjs';

const K = `github_pat_${'A1b2C3d4E5'.repeat(5)}`; let key = K, code = 200, priv = true, sent = [];
assert.equal(keyTrouble(K), null); assert.match(keyTrouble(`ghp_${'a'.repeat(36)}`), /older kind/); for (const bad of ['', 'hello', `${K} x`, `${K}\r\nX: y`]) assert.match(keyTrouble(bad), /doesn’t look/);
assert.ok(!redact(`failed with ${K}`).includes(K), 'never in a report');
const rel = { assets: [{ id: 1, name: 'latest.json' }, { id: 2, name: 'Jarvis_0.19.27_x64-setup.exe' }, { id: 3, name: 'Jarvis_0.19.27_x64-setup.exe.sig' }] };
const get = async (url, o = {}) => { sent.push([String(url), o.headers?.authorization ?? null]); return { ok: code === 200, status: code, headers: new Headers({ 'github-authentication-token-expiration': '2028-01-02 08:00:00 UTC' }), json: async () => (/releases\/latest$/.test(url) ? rel : /tags\/world-x$/.test(url) ? { assets: [{ id: 9, name: 'pack.tar.gz' }] } : { private: priv }) }; };
const s = createSource({ key: () => key, get });
assert.deepEqual(await s.look(), { private: true, until: Date.UTC(2028, 0, 2, 8) });
assert.deepEqual(await s.latest(), { feed: `https://api.github.com/repos/${REPO}/releases/assets/1`, file: `https://api.github.com/repos/${REPO}/releases/assets/2` });
await s.fetch(`https://github.com/${REPO}/releases/download/world-x/pack.tar.gz`); assert.equal(sent.at(-1)[0], `https://api.github.com/repos/${REPO}/releases/assets/9`);
assert.ok(sent.every(([u, a]) => u.startsWith(`https://api.github.com/repos/${REPO}`) && a === `Bearer ${K}`));
// Anything else never gets the key, and nor does our own page without one.
for (const u of ['https://example.com/x', `https://github.com.evil.com/${REPO}/releases/download/a/b`, 'https://github.com/other/one/releases/download/a/b']) { await s.fetch(u); assert.deepEqual(sent.at(-1), [u, null]); }
key = null; await s.fetch(`https://github.com/${REPO}/releases/download/world-x/pack.tar.gz`); assert.equal(sent.at(-1)[1], null); key = K;
for (const [c, say] of [[401, /run out/], [404, /can’t see/], [403, /turned/], [500, /500/]]) { code = c; await assert.rejects(s.latest(), say); } code = 200;
rel.assets.pop(); rel.assets.pop(); await assert.rejects(s.latest(), /isn’t finished/);
console.log('source: passed');
