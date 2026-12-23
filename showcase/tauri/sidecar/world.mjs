// The World tab: God's Eye View (github.com/bilawalsidhu/gods-eye-view, MIT), downloaded once from this app's own releases
// and run on this PC. The pack is made by our build from a fixed version of the project (../../world/pack.mjs), and only
// the exact file that build made is accepted. It runs while the dashboard is open and stops with it.
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

const PORT = 41733;
// Windows 10 and 11 come with tar. By its full path: Git's own, often first on PATH, reads "C:" as another computer.
export const TAR = process.platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
export const LAYERS = { flights: 'f', planes: 'f', aircraft: 'f', satellites: 's', earthquakes: 'e', quakes: 'e', ships: 'a', boats: 'a', vessels: 'a', cameras: 'c', 'traffic cameras': 'c', traffic: 't', trains: '02', transit: 'j', buses: 'j', radar: 'v', rain: 'v', weather: 'v.o', clouds: 'o', lightning: 'l', wind: 'k', hurricanes: 'y', cyclones: 'y', storms: 'y.l', launches: 'x', rockets: 'x', 'rocket launches': 'x', fires: 'w.2', wildfires: 'w.2', news: '00', military: 'm', 'military aircraft': 'm', 'submarine cables': 'u', 'air quality': '4', shipwrecks: '01', wildlife: '9' };
/** Where to look and what to switch on → the link part the app reads. null: leave it as it is. */
export function worldHash({ lat, lon, alt = null, layers = null } = {}) {
  const p = [];
  if (Number.isFinite(lat) && Number.isFinite(lon)) p.push(`lat=${lat.toFixed(4)}`, `lon=${lon.toFixed(4)}`, `alt=${Math.round(alt ?? 9000)}`, 'heading=0', `pitch=${(alt ?? 9000) > 200_000 ? -90 : -50}`);
  if (layers?.length) p.push(`l=${[...new Set(layers.flatMap((l) => (LAYERS[l] ?? '').split('.')).filter(Boolean))].join('.')}`);
  return p.length ? `#v=2&${p.join('&')}` : null;
}
const LAYER_WORDS = Object.keys(LAYERS).sort((a, b) => b.length - a.length).join('|');
/** "show me flights over Tokyo", "fly to Paris", "zoom in on the Grand Canyon" → { do: 'world', place, layers }, or null. */
export function worldCommand(t) {
  let m = new RegExp(`^(?:show me|show|find|track|pull up|bring up|put up) (?:the |all (?:the )?|live |nearby )*(${LAYER_WORDS})(?: and (?:the )?(${LAYER_WORDS}))?(?: (?:near|over|around|in|by|above) (.{2,60}))?(?: (?:on the globe|on the map|right now|live))?$`).exec(t);
  // "show me the weather", "show me the news" on their own are questions, not a map.
  if (m && (m[3] || !/^(?:weather|news|rain|traffic|wind)$/.test(m[1]))) return { do: 'world', layers: [m[1], m[2]].filter(Boolean), place: /^(?:me|here|us|home)$/.test(m[3] ?? '') ? 'home' : m[3] ?? null };
  m = /^(?:fly|take me|zoom(?: in)?|fly me) (?:to|on|over to|into) (?:the )?(.{2,60}?)(?: on the (?:globe|map))?$/.exec(t);
  if (m && !/^(?:it|this|that|page|window|text|bed|school)$/.test(m[1])) return { do: 'world', layers: null, place: /^(?:my (?:house|home|town)|home)$/.test(m[1]) ? 'home' : m[1] };
  return null;
}

export function createWorld({ dir, here, changed = () => {}, log = () => {}, get = fetch, node = process.execPath }) {
  // Written by the build beside this file; a copy built by hand has none, and says so.
  let want = null; try { want = JSON.parse(readFileSync(path.join(here, 'world.json'), 'utf8')); } catch { /* none */ }
  const home = path.join(dir, 'world'), at = () => path.join(home, want.id);
  let status = !want ? 'absent' : existsSync(path.join(at(), 'jarvis.json')) ? 'ready' : 'none', pct = 0, error = null, child = null, port = null, busy = null, view = null, quiet = 0;
  const set = (s, e = null) => { status = s; error = e; changed(); };

  async function download() {
    set('downloading'); pct = 0;
    await fs.mkdir(home, { recursive: true });
    const file = path.join(home, `${want.id}.part`), sum = createHash('sha256');
    try {
      const r = await get(want.url, { signal: AbortSignal.timeout(30 * 60_000) });
      if (!r.ok || !r.body) throw new Error(`The download answered ${r.status}. Try again in a minute.`);
      const out = createWriteStream(file); let n = 0;
      for await (const b of r.body) {
        n += b.length; if (n > want.bytes) throw new Error('The download was bigger than it should be.');
        sum.update(b); if (!out.write(b)) await new Promise((ok) => out.once('drain', ok));
        const now = Math.floor((n / want.bytes) * 100); if (now !== pct) { pct = now; if (Date.now() - quiet > 400) { quiet = Date.now(); changed(); } }
      }
      await new Promise((ok, no) => out.end((e) => (e ? no(e) : ok())));
      if (sum.digest('hex') !== want.sha256) throw new Error('The download was damaged. Try again.');
      set('unpacking');
      const temp = `${at()}.new`; await fs.rm(temp, { recursive: true, force: true }); await fs.mkdir(temp, { recursive: true });
      await new Promise((ok, no) => execFile(TAR, ['-xzf', file, '-C', temp], { windowsHide: true, timeout: 10 * 60_000 }, (e, _o, err) => (e ? no(new Error(`Couldn't unpack it: ${String(err || e.message).trim().slice(0, 160)}`)) : ok())));
      // Keys typed into the older version move over.
      for (const old of await fs.readdir(home).catch(() => [])) if (old !== path.basename(temp) && existsSync(path.join(home, old, '.env'))) await fs.copyFile(path.join(home, old, '.env'), path.join(temp, '.env')).catch(() => {});
      await fs.rm(at(), { recursive: true, force: true }); await fs.rename(temp, at());
      for (const old of await fs.readdir(home)) if (old !== want.id) await fs.rm(path.join(home, old), { recursive: true, force: true }).catch(() => {});
    } finally { await fs.rm(file, { force: true }).catch(() => {}); }
  }
  async function run() {
    if (child) return;
    set('starting');
    // Only what it needs from our environment: none of Jarvis' own settings or keys.
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(?:PATH|SYSTEMROOT|WINDIR|TEMP|TMP|HOME|USERPROFILE|APPDATA|LOCALAPPDATA|HTTPS?_PROXY|NO_PROXY|NODE_EXTRA_CA_CERTS)$/i.test(k)));
    const c = child = spawn(node, [path.join(at(), 'server', 'jarvis.js'), String(PORT)], { cwd: at(), env, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    let out = '';
    await new Promise((ok, no) => {
      const late = setTimeout(() => no(new Error('It took too long to start.')), 60_000);
      c.stdout.on('data', (b) => { if (port) return; out += b; const m = /\{"port":(\d+)\}/.exec(out); if (m) { clearTimeout(late); port = Number(m[1]); ok(); } });
      c.on('error', (e) => { clearTimeout(late); no(e); });
      c.on('exit', (code) => { clearTimeout(late); if (child === c) { child = null; port = null; if (status === 'on') set('ready'); } no(new Error(`It stopped while starting (${code}).`)); });
      c.stdin.on('error', () => {});
    });
    set('on');
  }
  const api = {
    state: () => ({ status, pct, error, port, mb: want ? Math.round(want.bytes / 1e6) : 0, view }),
    /** Downloads it if it isn't here yet (only when asked to: install), then starts it. */
    open({ install = false } = {}) {
      if (!want || busy || status === 'on' || (!install && !existsSync(path.join(at(), 'jarvis.json')))) return busy;
      return busy = (async () => { try { if (!existsSync(path.join(at(), 'jarvis.json'))) await download(); await run(); } catch (e) { api.stop(); const m = /fetch failed|terminated/i.test(String(e?.message)) ? 'Couldn’t download it. Check the internet and try again.' : String(e?.message ?? e).slice(0, 200); log('world', { error: m }); set('error', m); } finally { busy = null; } })();
    },
    look(hash) { if (hash) { view = { hash, n: (view?.n ?? 0) + 1 }; changed(); } },
    stop() { const c = child; child = null; port = null; if (c) { c.stdin?.end(); c.kill(); } if (status === 'on') status = 'ready'; },
    async remove() { api.stop(); await fs.rm(home, { recursive: true, force: true }); set(want ? 'none' : 'absent'); },
  };
  return api;
}
