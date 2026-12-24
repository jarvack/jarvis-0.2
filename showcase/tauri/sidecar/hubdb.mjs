// The database behind other screens (a Raspberry Pi on the wall, a spare tablet): which ones are paired, and the latest of
// each thing they may show, numbered, so one that was away asks only for what's newer. SQLite, one file, built into Node.
import { createHash, randomBytes } from 'node:crypto';

const STEPS = [
  `CREATE TABLE screens (id TEXT PRIMARY KEY, name TEXT NOT NULL, key TEXT NOT NULL UNIQUE, added INTEGER NOT NULL, seen INTEGER NOT NULL);
   CREATE TABLE shared (what TEXT PRIMARY KEY, json TEXT NOT NULL, at INTEGER NOT NULL, rev INTEGER NOT NULL);`,
];
const hash = (t) => createHash('sha256').update(String(t)).digest('hex');

export async function openHubDb(file, now = Date.now) {
  const { DatabaseSync } = await import('node:sqlite'), db = new DatabaseSync(file), one = (q, ...a) => db.prepare(q).get(...a), run = (q, ...a) => db.prepare(q).run(...a);
  db.exec('PRAGMA busy_timeout = 2000');
  // Each step is one version; a file from an older app is brought up, one from a newer app is left alone.
  let v = one('PRAGMA user_version').user_version; if (v > STEPS.length) { db.close(); throw new Error('This was made by a newer Jarvis. Update this one first.'); }
  for (; v < STEPS.length; v++) { db.exec(`BEGIN;${STEPS[v]}PRAGMA user_version = ${v + 1};COMMIT`); }
  const rev = () => one('SELECT COALESCE(MAX(rev), 0) AS r FROM shared').r;
  return {
    /** A new screen → its key, given out once. Only the key's fingerprint is kept. */
    addScreen(name) { const key = randomBytes(32).toString('hex'), id = randomBytes(6).toString('hex'); run('INSERT INTO screens VALUES (?, ?, ?, ?, ?)', id, String(name || 'Screen').slice(0, 40), hash(key), now(), now()); return { id, key }; },
    screen(key) { return key ? one('SELECT id, name, seen FROM screens WHERE key = ?', hash(key)) ?? null : null; },
    saw(id) { run('UPDATE screens SET seen = ? WHERE id = ?', now(), id); },
    screens: () => db.prepare('SELECT id, name, added, seen FROM screens ORDER BY added').all().map((r) => ({ ...r })),
    dropScreen(id) { return run('DELETE FROM screens WHERE id = ?', id).changes > 0; },
    /** Saves one thing. → true when it's different from before. null takes it away for good. */
    share(what, value) {
      const old = one('SELECT json FROM shared WHERE what = ?', what), json = JSON.stringify(value ?? null); if (old ? old.json === json : value == null) return false;
      run('INSERT INTO shared VALUES (?, ?, ?, ?) ON CONFLICT(what) DO UPDATE SET json = excluded.json, at = excluded.at, rev = excluded.rev', what, json, now(), rev() + 1); return true;
    },
    since: (r = 0) => ({ rev: rev(), items: Object.fromEntries(db.prepare('SELECT what, json FROM shared WHERE rev > ?').all(r).map((x) => [x.what, JSON.parse(x.json)])) }),
    close: () => db.close(),
  };
}
