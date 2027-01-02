// Do the film and show lookups still answer, with covers? A warning on the run, never a stop: they're other people's sites.
import { createFilms, createLookup } from '../../showcase/tauri/sidecar/films.mjs';
const find = createLookup(), out = [], ok = async (u) => { const r = await fetch(u, { headers: { 'user-agent': 'Jarvis/0.17 (https://github.com/jarvack/jarvis-0.2)' } }); await r.arrayBuffer(); return `${r.status} ${r.headers.get('content-type')}`; };
let bad = false;
for (const [q, title] of [['interstellar', 'Interstellar'], ['dune part two', 'Dune: Part Two'], ['the bear', 'The Bear'], ['spider man into the spider verse', 'Spider-Man: Into the Spider-Verse'], ['the godfather', 'The Godfather']]) {
  try { const l = await find(q), f = l[0]; const c = f?.poster ? await ok(f.poster) : 'no cover'; if (f?.title !== title || !c.startsWith('200 image/')) bad = true; out.push(`${q}: ${l.slice(0, 4).map((x) => `${x.title} ${x.year} ${x.kind}${x.poster ? '' : ' (no cover)'}`).join('; ')} [${c}]`); } catch (e) { bad = true; out.push(`${q}: ${e.message}`); }
}
// A whole series' covers, the way it asks for them: many at once.
const SW = [['Star Wars: Episode IV – A New Hope', 1977], ['The Empire Strikes Back', 1980], ['Return of the Jedi', 1983], ['Star Wars: Episode I – The Phantom Menace', 1999], ['Star Wars: Episode II – Attack of the Clones', 2002], ['Star Wars: Episode III – Revenge of the Sith', 2005], ['Star Wars: The Clone Wars', 2008], ['Star Wars: The Force Awakens', 2015], ['Rogue One', 2016], ['Star Wars: The Last Jedi', 2017], ['Solo: A Star Wars Story', 2018], ['Star Wars: The Rise of Skywalker', 2019]];
{ const t = Date.now(), none = (await createFilms({ file: '/nonexistent/x.json', find }).covers(SW.map(([title, year]) => ({ title, year, kind: 'film' })))).filter((f) => !f.poster).map((f) => f.title); if (none.length) bad = true; out.push(`series: ${SW.length - none.length} of ${SW.length} covers in ${Date.now() - t} ms${none.length ? `, none for ${none.join(', ')}` : ''}`); }
console.log(`::${bad ? 'warning' : 'notice'} title=Film lookup::${out.join(' | ')}`);
