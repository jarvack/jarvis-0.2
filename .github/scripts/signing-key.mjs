// The update-signing key from the repository secret, in the form the Tauri CLI can open. A key made with a blank password
// is written unlocked but marked as locked, so the CLI refuses it ("Wrong password for that key"). This locks it with the
// password given here (the same key, the same public half). A key with a real password goes through as it is.
//   TAURI_SIGNING_PRIVATE_KEY=… node signing-key.mjs <password>   → the key, on stdout (only ever captured, never logged)
import { scryptSync } from 'node:crypto';

const given = (process.env.TAURI_SIGNING_PRIVATE_KEY ?? '').trim(), password = process.argv[2];
const lines = Buffer.from(given, 'base64').toString('utf8').split(/\r?\n/);
const key = Buffer.from(lines[1] ?? '', 'base64');
if (key.length !== 158 || key.subarray(0, 2).toString() !== 'Ed') { console.error('::error::TAURI_SIGNING_PRIVATE_KEY isn\'t a signing key. Paste everything in the key file, with nothing added.'); process.exit(1); }
// Layout: algorithm 2, kdf 2, checksum 2, salt 32, ops 8, mem 8, then id 8 + secret 64 + checksum 32, locked by XOR.
// The secret's last 32 bytes are the public key; Node can say whether they belong together, so whether it's unlocked.
const body = key.subarray(54), seed = body.subarray(8, 40), pub = body.subarray(40, 72);
const { createPrivateKey, createPublicKey } = await import('node:crypto');
const made = createPublicKey(createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]), format: 'der', type: 'pkcs8' })).export({ format: 'der', type: 'spki' }).subarray(-32);
if (made.equals(pub)) {
  if (key.readBigUInt64LE(38) !== 1048576n || key.readBigUInt64LE(46) !== 33554432n) { console.error('::error::The signing key has unexpected settings.'); process.exit(1); }
  const pad = scryptSync(password, key.subarray(6, 38), 104, { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });
  for (let i = 0; i < 104; i++) body[i] ^= pad[i];
  lines[1] = key.toString('base64');
}
process.stdout.write(Buffer.from(lines.join('\n')).toString('base64'));
