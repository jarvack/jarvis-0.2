import assert from 'node:assert/strict';
import { SCRIPTS, createProtection, otherAntivirus, protectCommand, readStatus, readThreats } from '../protect.mjs';
const good = { AMServiceEnabled: true, AntivirusEnabled: true, RealTimeProtectionEnabled: true, AntivirusSignatureAge: 0, quick: 1_700_000_000_000 };
assert.deepEqual([readStatus({ mp: good }).ok, readStatus({ mp: good }).scanned], [true, 1_700_000_000_000]);
assert.match(readStatus({ mp: { ...good, RealTimeProtectionEnabled: false } }).line, /Real-time protection is off/);
assert.match(readStatus({ mp: { ...good, AntivirusSignatureAge: 12 } }).line, /12 days old/);
assert.equal(readStatus({ mp: { ...good, AntivirusSignatureAge: 4294967295, AntivirusEnabled: false } }).canScan, false);
assert.equal(readStatus({}).ok, false); assert.equal(readStatus(null).unknown, true);
assert.equal(otherAntivirus([{ name: 'Windows Defender', state: 397568 }, { name: 'Norton', state: 266240 }]), 'Norton');
assert.equal(otherAntivirus({ name: 'McAfee', state: 262144 }), null, 'installed but off');
assert.deepEqual(readThreats({ id: 'a', name: 'EICAR', at: 5, ok: true, status: 3, where: 'file:_C:\\x.txt' }), [{ id: 'a', name: 'EICAR', at: 5, state: 'gone', where: 'C:\\x.txt' }]);
assert.equal(readThreats([{ id: 'a', status: 1 }])[0].state, 'there');
for (const s of Object.values(SCRIPTS)) assert.doesNotMatch(s, /undefined|\$\{/, 'fixed commands');

let threats = [], out = 'ok', said = [], env = null;
const p = createProtection({ run: async (s, e) => { if (s === SCRIPTS.status) return JSON.stringify({ mp: good }); if (s === SCRIPTS.threats) return JSON.stringify(threats); env = e; await 0; threats = out === 'ok' ? threats.concat(next) : threats; return `${out}\r\n`; }, say: (l) => said.push(l) });
let next = []; await p.quick(); assert.match(said.at(-1), /came back clean/);
next = [{ id: 'z', name: 'EICAR', at: 9, ok: true, status: 3 }]; await p.file('C:\\a b\\$(x).exe', 'That file'); assert.match(said.at(-1), /one thing, EICAR.*dealt with/); assert.equal(env.JARVIS_SCAN, 'C:\\a b\\$(x).exe', 'a path goes in the environment');
next = [{ id: 'y', name: 'Bad', at: 10, ok: false, status: 1 }]; await p.quick(); assert.match(said.at(-1), /still needs you/);
out = 'failed: 0x800106ba'; await assert.rejects(p.quick(), /Windows Security/); assert.equal(p.state().scan, null);
out = 'ok'; next = []; const a = p.quick(); await assert.rejects(p.quick(), /already running/); await a;
for (const [t, w] of [['scan for viruses', 'quick'], ['run a virus scan', 'quick'], ['scan my computer', 'quick'], ['scan my downloads', 'downloads'], ['do i have a virus', 'status'], ['am i protected', 'status']]) assert.equal(protectCommand(t)?.what, w, t);
for (const t of ['scan this page', 'scan', 'what is a virus']) assert.equal(protectCommand(t), null, t);
if (process.platform === 'win32') {
  const { execFileSync } = await import('node:child_process'); const ps = (x) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', x], { encoding: 'utf8', timeout: 120_000 });
  const r = JSON.parse(ps(SCRIPTS.status)); assert.ok('mp' in r && 'av' in r); console.log('this PC:', JSON.stringify(readStatus(r))); const f = ps(SCRIPTS.threats).trim(); assert.ok(Array.isArray(readThreats(f ? JSON.parse(f) : null)));
}
console.log('protection: ok');
