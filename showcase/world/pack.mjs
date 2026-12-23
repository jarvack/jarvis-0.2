// Builds the God's Eye View pack the World tab downloads: the project at the commit in upstream.json, built, with only the
// files its server needs. Run by .github/workflows/build.yml; by hand: node pack.mjs <work folder> <out folder>
// Nothing of theirs is edited: their page is built with our own small Vite config, and server.mjs is added beside it.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)), [work, out] = process.argv.slice(2).map((p) => path.resolve(p ?? ''));
const up = JSON.parse(fs.readFileSync(path.join(HERE, 'upstream.json'), 'utf8'));
const WIN = process.platform === 'win32', sh = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: 'inherit', shell: WIN && cmd !== 'git', env: { ...process.env, PUPPETEER_SKIP_DOWNLOAD: '1' } });

if (!fs.existsSync(path.join(work, 'package.json'))) {
  fs.mkdirSync(work, { recursive: true });
  sh('git', ['init', '-q'], work);
  sh('git', ['fetch', '-q', '--depth', '1', up.repo, up.commit], work);
  sh('git', ['checkout', '-q', 'FETCH_HEAD'], work);
}
const got = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: work, encoding: 'utf8' }).trim();
if (got !== up.commit) throw new Error(`Expected ${up.commit}, got ${got}`);
if (!fs.existsSync(path.join(work, 'node_modules/vite'))) sh('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], work);
if (!fs.existsSync(path.join(work, 'node_modules/connect'))) sh('npm', ['install', '--no-save', '--ignore-scripts', '--no-audit', '--no-fund', 'connect@3.7.0', 'esbuild@0.28.2'], work);

// The page. Its three browser-side keys are read when it opens (from server.mjs), instead of being built in.
fs.writeFileSync(path.join(work, 'jarvis.vite.config.mjs'), `
import { createBrowserViteConfig } from './build/vite.js';
const c = createBrowserViteConfig({ command: 'build' }), K = 'globalThis.__JARVIS_WORLD__';
Object.assign(c.define, { 'import.meta.env.GOOGLE_MAPS_API_KEY': K + '.google', 'import.meta.env.CESIUM_ION_TOKEN': K + '.cesium', 'import.meta.env.MAPILLARY_CLIENT_TOKEN': K + '.mapillary' });
c.plugins.push({ name: 'jarvis-keys', transformIndexHtml: () => [{ tag: 'script', attrs: { src: '/jarvis-keys.js' }, injectTo: 'head-prepend' }] });
export default c;
`);
sh('npx', ['vite', 'build', '--config', 'jarvis.vite.config.mjs'], work);

// The server: every file it imports, found by following the imports, plus the data files it reads.
fs.copyFileSync(path.join(HERE, 'server.mjs'), path.join(work, 'server/jarvis.js'));
const need = createRequire(path.join(work, 'package.json')), esbuild = need('esbuild');
const PACKAGES = ['connect', 'ws', 'pbf', '@meri-imperiumi/eccodes-wasm'];
const { metafile } = await esbuild.build({ entryPoints: ['server/jarvis.js', 'server/providers/wind/decode-worker.js'], absWorkingDir: work, bundle: true, write: false, outdir: 'x', platform: 'node', format: 'esm', metafile: true, packages: 'external', logLevel: 'error', loader: { '.json': 'json' } });
const outside = new Set(Object.values(metafile.inputs).flatMap((f) => f.imports).filter((i) => i.external && !i.path.startsWith('node:') && !need('node:module').isBuiltin(i.path)).map((i) => i.path.split('/').slice(0, i.path[0] === '@' ? 2 : 1).join('/')));
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
const copy = (rel) => { fs.mkdirSync(path.dirname(path.join(out, rel)), { recursive: true }); fs.cpSync(path.join(work, rel), path.join(out, rel), { recursive: true, dereference: true }); };
for (const f of Object.keys(metafile.inputs)) copy(f);
for (const f of ['dist', 'config', 'public/quebec-cameras.json', 'LICENSE', 'THIRD_PARTY_NOTICES.md', 'DATA_SOURCES.md', 'package.json', 'src/data/local_data/cctv_ground_heights/cctv_ground_heights.json', 'src/data/local_data/natural_earth/countries.json', 'src/data/local_data/natural_earth/disputed_areas.json']) copy(f);
const done = new Set();
(function packages(names, from) {
  for (const n of names) {
    let dir = from, src;
    for (;;) { src = path.join(dir, 'node_modules', n); if (fs.existsSync(src) || dir === work) break; dir = path.dirname(dir); }
    if (!fs.existsSync(src)) { if (PACKAGES.includes(n)) throw new Error(`${n} isn't installed`); continue; }
    if (done.has(src)) continue; done.add(src);
    copy(path.relative(work, src));
    packages(Object.keys(JSON.parse(fs.readFileSync(path.join(src, 'package.json'), 'utf8')).dependencies ?? {}), src);
  }
})(new Set([...PACKAGES, ...outside].filter((n) => !['vite', '@vitejs/plugin-vue', 'vite-plugin-cesium'].includes(n))), work);
const { BROWSER_CSP } = await import(pathToFileURL(path.join(work, 'build/vite.js')));
fs.writeFileSync(path.join(out, 'jarvis.json'), JSON.stringify({ ...up, csp: BROWSER_CSP.split('; ').filter((d) => !d.startsWith('frame-ancestors')).join('; ') }, null, 2));
console.log(`Packed ${up.name} ${up.version} (${Object.keys(metafile.inputs).length} server files, packages: ${[...outside].join(', ')})`);
