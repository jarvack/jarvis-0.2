// Runs God's Eye View for the dashboard's World tab: its built page plus its own data routes, on this PC only.
// pack.mjs copies this into the pack as server/jarvis.js, beside the project's own files, which aren't changed.
//   node server/jarvis.js [port]      → prints {"port":N} once it's up, and stops when its stdin closes.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import connect from 'connect';
import { DEFAULT_ALLOWED_HOSTS, hostCheckPlugin } from '../build/allowedHosts.js';
import { localProviderPlugins } from './providers/local.js';
import { apiNotFoundPlugin } from './standalone/api-not-found.js';
import { googleTokenUnavailablePlugin } from './standalone/google-token-unavailable.js';
import { standaloneVoiceTools } from './standalone/voiceTools.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), DIST = path.join(ROOT, 'dist'), ENV = path.join(ROOT, '.env');
const HOST = '127.0.0.1', CSP = JSON.parse(fs.readFileSync(path.join(ROOT, 'jarvis.json'), 'utf8')).csp;
// Only the dashboard may show it in a frame; any other page is refused, as upstream does.
const FRAMES = 'http://tauri.localhost https://tauri.localhost tauri://localhost';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.geojson': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.webm': 'video/webm' };
const CLIENT_KEYS = { google: 'GOOGLE_MAPS_API_KEY', cesium: 'CESIUM_ION_TOKEN', mapillary: 'MAPILLARY_CLIENT_TOKEN' };

// The dashboard's "Smoother" switch (?calm=1 or 0): lighter graphics, set once when it's switched, so what they pick in
// the app's own Display panel afterwards stays.
const CALM = `(()=>{try{const c=new URLSearchParams(location.search).get('calm'),s=localStorage;if(c===null||s.getItem('jarvis.calm')===c)return;s.setItem('jarvis.calm',c);s.setItem('godsEyeView.qualityPreset',c==='1'?'low':'auto');s.setItem('godsEyeView.frameRate','60')}catch{}})();`;

// Keys are optional. They're typed into the app's own settings, which keep them in .env here.
const applied = new Map();
function loadKeys() {
  for (const [k, v] of applied) if (process.env[k] === v) delete process.env[k];
  applied.clear();
  let env = {}; try { env = parseEnv(fs.readFileSync(ENV, 'utf8')); } catch { /* none yet */ }
  for (const [k, v] of Object.entries(env)) if (process.env[k] === undefined && v) { process.env[k] = v; applied.set(k, v); }
}

function files(req, res, next) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  let p; try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.statusCode = 400; return res.end(); }
  if (p === '/jarvis-keys.js') {
    const keys = Object.fromEntries(Object.entries(CLIENT_KEYS).map(([k, name]) => [k, process.env[name] || undefined]));
    res.setHeader('Content-Type', TYPES['.js']); res.setHeader('Cache-Control', 'no-store');
    return res.end(`globalThis.__JARVIS_WORLD__=${JSON.stringify(keys)};${CALM}`);
  }
  const file = path.join(DIST, p.endsWith('/') ? `${p}index.html` : p);
  if (file !== DIST && !file.startsWith(DIST + path.sep)) { res.statusCode = 403; return res.end(); }
  fs.stat(file, (e, st) => {
    if (e || !st.isFile()) return next();
    const ext = path.extname(file).toLowerCase();
    res.setHeader('Content-Type', TYPES[ext] ?? 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', /[\\/]assets[\\/]/.test(file) ? 'public, max-age=31536000, immutable' : 'no-cache');
    if (ext === '.html') res.setHeader('Content-Security-Policy', `${CSP}; frame-ancestors 'self' ${FRAMES}`);
    // Video asks for parts of a file.
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
    let from = 0, to = st.size - 1;
    if (m && (m[1] || m[2])) { from = m[1] ? Number(m[1]) : Math.max(0, st.size - Number(m[2])); to = m[1] && m[2] ? Math.min(Number(m[2]), to) : to; if (from > to) { res.statusCode = 416; return res.end(); } res.statusCode = 206; res.setHeader('Content-Range', `bytes ${from}-${to}/${st.size}`); }
    res.setHeader('Accept-Ranges', 'bytes'); res.setHeader('Content-Length', st.size ? to - from + 1 : 0);
    if (req.method === 'HEAD' || !st.size) return res.end();
    fs.createReadStream(file, { start: from, end: to }).on('error', () => res.destroy()).pipe(res);
  });
}

let app = null, port = 0;
const server = http.createServer((req, res) => app(req, res));
server.setMaxListeners(0); // each of their feeds listens for it closing
async function mount() {
  loadKeys();
  const next = connect();
  const serve = { host: HOST, port, allowedHosts: [...DEFAULT_ALLOWED_HOSTS] };
  // What their plugins use of Vite's server.
  const shim = { middlewares: next, httpServer: server, config: { root: ROOT, server: serve, preview: serve, logger: console }, restart: mount };
  next.use('/api', (req, res, go) => { res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox"); go(); });
  const tools = standaloneVoiceTools();
  for (const p of [hostCheckPlugin(), ...localProviderPlugins({ realtime: { tools }, gemini: { tools } }), googleTokenUnavailablePlugin(), apiNotFoundPlugin()]) {
    const hook = p?.configurePreviewServer ?? p?.configureServer, fn = typeof hook === 'function' ? hook : hook?.handler;
    if (!fn) continue;
    try { await fn.call({}, shim); } catch (e) { console.error(`[world] ${p.name}:`, e?.message ?? e); }
  }
  next.use(files);
  next.use((req, res) => { res.statusCode = 404; res.end('Not here'); });
  app = next;
}

process.chdir(ROOT); // their caches go to .gev-cache here
// One feed's failure must not take the others down.
process.on('uncaughtException', (e) => console.error('[world]', e?.stack ?? e));
process.on('unhandledRejection', (e) => console.error('[world]', e?.stack ?? e));
const listen = (p) => new Promise((ok, no) => { server.once('error', no); server.listen(p, HOST, () => { server.off('error', no); ok(server.address().port); }); });
// The same port each time keeps what the page remembers; any other when it's taken.
port = Number(process.argv[2]) || 0;
await mount();
port = await listen(port).catch(() => listen(0));
await mount(); // again, now the port is known
console.log(JSON.stringify({ port }));
process.stdin.on('end', () => process.exit(0)).on('error', () => process.exit(0)).resume();
