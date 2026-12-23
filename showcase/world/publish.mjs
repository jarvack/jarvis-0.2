// Makes sure this version of the World tab's pack is on a release of its own, and writes world.json: where it is and
// exactly what it must be. node publish.mjs <work folder>   (needs gh, signed in)
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)), work = path.resolve(process.argv[2]), REPO = process.env.GITHUB_REPOSITORY;
const up = JSON.parse(fs.readFileSync(path.join(HERE, 'upstream.json'), 'utf8'));
// A change to how it's packed is a new pack too.
const how = createHash('sha256').update(fs.readFileSync(path.join(HERE, 'pack.mjs'))).update(fs.readFileSync(path.join(HERE, 'server.mjs'))).digest('hex').slice(0, 8);
const id = `${up.commit.slice(0, 10)}-${how}`, tag = `world-${id}`, name = `gods-eye-view-${id}.tar.gz`, file = path.join(work, name);
const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit' });
fs.mkdirSync(work, { recursive: true });
let there = false;
try { execFileSync('gh', ['release', 'download', tag, '--repo', REPO, '--pattern', name, '--dir', work], { stdio: 'ignore' }); there = fs.existsSync(file); } catch { /* not made yet */ }
if (!there) {
  run(process.execPath, [path.join(HERE, 'pack.mjs'), path.join(work, 'src'), path.join(work, 'pack')]);
  // It has to come up and answer before anyone gets it.
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { spawn } from 'node:child_process';
    const p = spawn(process.execPath, ['server/jarvis.js'], { cwd: ${JSON.stringify(path.join(work, 'pack'))}, stdio: ['pipe', 'pipe', 'inherit'] });
    const late = setTimeout(() => { p.kill(); process.exit(1); }, 60000);
    p.stdout.once('data', async (b) => { const { port } = JSON.parse(String(b).split('\\n')[0]); const [a, s] = await Promise.all(['/', '/api/setup/status'].map((u) => fetch('http://127.0.0.1:' + port + u))); console.log(a.status, s.status, (await a.text()).includes('jarvis-keys.js')); clearTimeout(late); p.stdin.end(); p.kill(); });
  `], { encoding: 'utf8' }).trim();
  if (out !== '200 200 true') throw new Error(`The pack doesn't run: ${out}`);
  fs.rmSync(path.join(work, 'pack/.gev-cache'), { recursive: true, force: true });
  run('tar', ['-czf', file, '-C', path.join(work, 'pack'), '.']);
  run('gh', ['release', 'create', tag, file, '--repo', REPO, '--prerelease', '--title', `World view: ${up.name} ${up.version}`, '--notes', `Used by Jarvis' World tab, which downloads it by itself. Built unmodified from ${up.repo}/tree/${up.commit} (${up.license} license, by Bilawal Sidhu). You don't need to download this.`]);
}
const bytes = fs.readFileSync(file);
fs.writeFileSync(path.join(work, 'world.json'), JSON.stringify({ id, url: `https://github.com/${REPO}/releases/download/${tag}/${name}`, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }, null, 2));
console.log(fs.readFileSync(path.join(work, 'world.json'), 'utf8'));
