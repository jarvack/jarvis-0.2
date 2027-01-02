// Do the film and show lookups still answer, with covers? A warning on the run, never a stop: they're other people's sites.
import { createLookup } from '../../showcase/tauri/sidecar/films.mjs';
const find = createLookup(), out = [], ok = async (u) => { const r = await fetch(u, { headers: { 'user-agent': 'Jarvis/0.17 (https://github.com/jarvack/jarvis-0.2)' } }); await r.arrayBuffer(); return `${r.status} ${r.headers.get('content-type')}`; };
let bad = false;
for (const [q, title] of [['interstellar', 'Interstellar'], ['dune part two', 'Dune: Part Two'], ['the bear', 'The Bear'], ['spider man into the spider verse', 'Spider-Man: Into the Spider-Verse'], ['the godfather', 'The Godfather']]) {
  try { const l = await find(q), f = l[0]; const c = f?.poster ? await ok(f.poster) : 'no cover'; if (f?.title !== title || !c.startsWith('200 image/')) bad = true; out.push(`${q}: ${l.slice(0, 4).map((x) => `${x.title} ${x.year} ${x.kind}${x.poster ? '' : ' (no cover)'}`).join('; ')} [${c}]`); } catch (e) { bad = true; out.push(`${q}: ${e.message}`); }
}
console.log(`::${bad ? 'warning' : 'notice'} title=Film lookup::${out.join(' | ')}`);
