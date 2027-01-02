// The Watch tab's shelves: what lookups send, covers, the log that keeps first thoughts, picks, and what's said out loud.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { cover, createFilms, createLookup, mazeShows, parsePicks, pickInput, sayFilm, score, wikiFilms } from '../films.mjs';
import { quickCommand } from '../quick.mjs';

const W = { query: { pages: [
  { index: 2, title: 'Dune (1984 film)', description: '1984 film by David Lynch', thumbnail: { source: 'https://upload.wikimedia.org/a.jpg' } },
  { index: 1, title: 'Dune (2021 film)', description: '2021 film by Denis Villeneuve', thumbnail: { source: 'https://upload.wikimedia.org/b.jpg' } },
  { index: 3, title: 'Dune (franchise)', description: 'American science fiction media franchise' }, { index: 4, title: 'Denis Villeneuve', description: 'Canadian film director (born 1967)' },
  { index: 5, title: 'Dune (soundtrack)', description: '2021 film score by Hans Zimmer' }, { index: 6, title: 'List of 2021 films', description: 'Wikimedia list article' },
  { index: 7, title: 'Dune <img src=x onerror=1> Drifter', description: '2024 film', thumbnail: { source: 'https://evil.example/x.png' } },
] } };
const M = [{ score: 1, show: { name: 'The Bear', premiered: '2022-06-23', image: { original: 'http://static.tvmaze.com/u/1.jpg' }, summary: '<p>A <b>chef</b> comes home &amp; cooks.</p>' } }, { show: { name: 'Dune: Prophecy', premiered: '2024-11-17', image: null } }];
const w = wikiFilms(W); assert.deepEqual(w.map((f) => [f.title, f.year, !!f.poster]), [['Dune', 2021, true], ['Dune', 1984, true], ['Dune Drifter', 2024, false]]);
const two = wikiFilms({ query: { pages: [{ title: 'Dune: Part Two', description: 'Film by Denis Villeneuve', extract: 'Dune: Part Two is a 2024 American epic film.' }] } })[0]; assert.deepEqual([two.year, two.about], [2024, 'Dune: Part Two is a 2024 American epic film.']);
const s = mazeShows(M); assert.deepEqual([s[0].title, s[0].year, s[0].kind, s[0].poster, s[0].about], ['The Bear', 2022, 'show', 'https://static.tvmaze.com/u/1.jpg', 'A chef comes home & cooks.']);
for (const bad of ['javascript:alert(1)', 'https://upload.wikimedia.org.evil.com/a.jpg', 'https://u:p@upload.wikimedia.org/a', 'data:image/png;base64,AA', null]) assert.equal(cover(bad), null);
assert.deepEqual([score(7.4), score('10'), score(0), score(11), score(''), score('x')], [7.5, 10, null, null, null, null]);

// Looking up: both places, the closest name first; one being down is fine, both isn't.
const reply = (j, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => j }); let down = '';
const find = createLookup({ get: async (u) => { const h = new URL(u).hostname; if (h === down || down === 'all') throw new Error('down'); return reply(h === 'en.wikipedia.org' ? W : M); } });
assert.deepEqual((await find('dune')).slice(0, 3).map((f) => `${f.title} ${f.year}`), ['Dune 2021', 'Dune 1984', 'Dune: Prophecy 2024']);
assert.equal((await find('the bear'))[0].title, 'The Bear'); assert.ok((await find('dune', { kind: 'film' })).every((f) => f.kind === 'film')); assert.deepEqual(await find('  '), []); assert.ok((await find('duen')).length, 'a misspelling still shows what came back');
down = 'en.wikipedia.org'; assert.equal((await find('bear'))[0].title, 'The Bear'); down = 'all'; await assert.rejects(find('dune'), /couldn’t reach/); down = '';

// The shelves.
const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'films-')), file = path.join(dir, 'films.json'), day = new Date(2027, 0, 2, 12).getTime(); let said = '', answer = '';
const films = createFilms({ file, find, now: () => day, ask: async (sys, t) => { said = t; return answer; } });
const dune = await films.want(w[0]); assert.equal(dune.had, false); assert.equal((await films.want({ title: 'dune', year: 2021, kind: 'film' })).had, true); assert.equal(films.state().items.length, 1);
await films.want(w[1]); assert.equal(films.state().items.length, 2, 'a remake is another film');
await films.saw({ id: dune.id }, { rating: 9, note: 'The sound.\nHuge.' }); assert.equal(films.state().items[0].want, null);
await films.saw({ id: dune.id }, { rating: 7, note: 'Slower than I remembered', at: '2027-06-01' });
let d = films.named('Dune'); assert.deepEqual(d.seen.map((v) => [v.at, v.rating, v.note]), [['2027-01-02', 9, 'The sound.\nHuge.'], ['2027-06-01', 7, 'Slower than I remembered']], 'the first time stays as it was');
assert.match(sayFilm(d), /January 2, 2027 you gave it 9 out of 10 and wrote: The sound\.\nHuge\. Last time, you gave it 7/);
await films.edit(dune.id, 0, { rating: 9.5 }); assert.equal(films.named('dune').seen[0].note, 'The sound.\nHuge.');
await assert.rejects(films.saw({ id: 'nope' }), /any more/); await assert.rejects(films.want({ title: ' ' }), /Which/);

// Picks: never one he's seen or turned down, and with their covers.
answer = 'Sure! {"picks":[{"title":"Dune","year":2021,"kind":"film","why":"x"},{"title":"The Bear","year":2022,"kind":"show","why":"Like <b>Dune</b>"},{"title":"Dune","year":1984,"kind":"film","why":"On your list"}]}';
let p = await films.pick({ mood: 'tense', count: 3 }); assert.deepEqual(p.map((x) => [x.title, x.year, x.wanted, !!x.poster]), [['The Bear', 2022, false, true], ['Dune', 1984, true, true]]); assert.equal(p[0].why, 'Like Dune');
assert.match(said, /Dune \(2021\): 7\/10\. "Slower/); assert.match(said, /In the mood for: tense/); assert.match(said, /Want list:\n- Dune \(1984\)/);
await films.no(p[0]); p = await films.pick({ count: 3 }); assert.ok(!p.some((x) => x.title === 'The Bear')); assert.match(said, /Turned down: The Bear/);
answer = 'no idea'; await assert.rejects(films.pick(), /settle/); assert.deepEqual(parsePicks('{"picks":[{"title":""},3,null]}'), []); assert.match(pickInput({ items: [], count: 1 }), /rated nothing yet/);

// Kept, and read back; taking the last viewing away takes it off.
const again = createFilms({ file, find }); assert.equal(again.named('dune').seen[0].rating, 9.5); await again.unsee(dune.id, 0); assert.equal(again.named('dune').seen.length, 1); await again.unsee(dune.id, 0); assert.ok(!again.state().items.some((x) => x.id === dune.id));
for (const x of again.state().items) await again.unwant(x.id); assert.equal(again.state().items.length, 0);

// A whole series: in order, some left out, and the ones he's seen kept in it.
const SW = JSON.stringify({ name: 'Moon Saga', list: [{ title: 'Moon Two', year: 1980, kind: 'film', story: 3 }, { title: 'Moon One', year: 1977, kind: 'film', story: 2 }, { title: 'Moon Zero', year: 1999, kind: 'film', story: 1 }, { title: 'Moon Zero', year: 1999, kind: 'film' }, { title: 'Moon Show', year: 2019, kind: 'show', story: 4 }, { title: 'Moon Nine', year: 2031, kind: 'film' }] });
let sortSaid = ''; const f2 = createFilms({ file: path.join(dir, 'two.json'), now: () => day, ask: async (sys, t) => { if (/sort someone/.test(sys)) { sortSaid = t; return '{"groups":[{"name":"Laughs","tabs":[1,2]},{"name":"Alone","tabs":[3]}]}'; } return /nothing/.test(t) ? '{"name":"","list":[]}' : SW; }, find: async (q) => [{ title: q === 'Moon Two' ? 'Moon Two: The Return' : q, year: q === 'Moon One' ? 1977 : 1980, kind: 'film', poster: 'https://upload.wikimedia.org/m.jpg', about: 'x' }] });
await f2.saw({ title: 'Moon One', year: 1977, kind: 'film' }, { rating: 9 });
const ser = await f2.series('moon'); assert.deepEqual(ser.list.map((x) => `${x.title} ${x.year}`), ['Moon One 1977', 'Moon Two 1980', 'Moon Zero 1999', 'Moon Show 2019'], 'by release, once each, nothing unreleased'); assert.equal(ser.list[0].had, 'seen');
await assert.rejects(f2.series('nothing'), /don’t know/); const cov = await f2.covers(ser.list); assert.deepEqual(cov.map((x) => !!x.poster), [true, true, false, false], 'a cover only from the right year');
const g = await f2.addSeries({ name: 'Moon Saga', films: ser.list.filter((x) => x.kind === 'film'), by: 'release' }), titles = () => f2.state().groups.find((x) => x.id === g.id).order.map((i) => f2.state().items.find((x) => x.id === i).title);
assert.deepEqual(titles(), ['Moon One', 'Moon Two', 'Moon Zero']); assert.equal(f2.named('moon one').want, null); assert.ok(!f2.named('Moon Show'), 'left out stays out');
await f2.orderBy(g.id, 'story'); assert.deepEqual(titles(), ['Moon Zero', 'Moon One', 'Moon Two']); await f2.unwant(f2.named('moon zero').id); assert.deepEqual(titles(), ['Moon One', 'Moon Two']); await f2.orderBy(g.id, 'release'); assert.deepEqual(titles(), ['Moon One', 'Moon Two']);
for (const t of ['Ha', 'Hee', 'Boo']) await f2.want({ title: t, year: 2001 });
assert.equal(await f2.sort(), 2); assert.ok(!/Moon/.test(sortSaid)); let gs = f2.state().groups; assert.deepEqual(gs.map((x) => x.name), ['Laughs', 'Moon Saga']);
await f2.move(f2.named('boo').id, gs[0].id, gs[0].order[0]); assert.equal(f2.state().groups[0].order[0], f2.named('boo').id); await f2.move(f2.named('boo').id, g.id); assert.ok(!f2.state().groups[0].order.includes(f2.named('boo').id), 'in one category at most');
await f2.moveGroup(g.id, gs[0].id); assert.equal(f2.state().groups[0].id, g.id); await f2.ungroup(gs[0].id); assert.ok(f2.named('ha').want); await f2.ungroup(g.id, { titles: true }); assert.ok(!f2.named('moon two')); assert.equal(f2.named('moon one').seen.length, 1, 'the log stays');
assert.deepEqual(createFilms({ file: path.join(dir, 'two.json'), find }).state().groups, []);

// Said out loud.
const q = (t) => { const r = quickCommand(t); return r?.do === 'films' ? [r.act, r.title ?? r.kind, r.rating].filter((x) => x !== undefined) : r?.do ?? null; };
assert.deepEqual(q('Jarvis, add Dune Part Two to my watch list'), ['want', 'dune part two']); assert.deepEqual(q('put The Bear on my watchlist please'), ['want', 'the bear']);
assert.deepEqual(q('I just watched Interstellar and I give it a 9 out of 10'), ['saw', 'interstellar', 9]); assert.deepEqual(q('I watched Arrival, eight and a half out of ten.'), ['saw', 'arrival', 8.5]); assert.deepEqual(q('rate Se7en a 7.5 out of 10'), ['saw', 'se7en', 7.5]);
assert.deepEqual(q('What did I think of Interstellar?'), ['recall', 'interstellar']); assert.deepEqual(q('pick a movie for me'), ['pick', 'film']); assert.deepEqual(q('what should I watch tonight'), ['pick', '']);
assert.deepEqual(q('add the whole Star Wars series to my watch list'), ['series', 'star wars']); assert.deepEqual(q('add all the Harry Potter movies'), ['series', 'harry potter']); assert.deepEqual(q('put the entire Lord of the Rings trilogy on my watchlist'), ['series', 'lord of the rings trilogy']);
for (const t of ['add all the eggs to my grocery list', 'add milk to my grocery list', 'I watched the game last night', 'pick a topic for my essay', 'give me 7 out of 10 reasons to run']) assert.ok(quickCommand(t)?.do !== 'films', t);
console.log('films: passed');
