// The Watch tab: what he wants to see, what he's seen with what he thought of it, something picked for him, and the
// services he has. Shelves, lookups and picks come from the app core (sidecar/films.mjs); text from there goes in as text.
// A service's button opens its own site in the browser, where he's signed in; nothing plays in here.
const enc = encodeURIComponent, home = (u) => () => u;
const FREE = 'free', PAID = 'subscription';
// name, what it costs, its address for a search (some only have a front page to open)
export const SERVICES = [
  ['netflix', 'Netflix', PAID, (q) => `https://www.netflix.com/search?q=${enc(q)}`, 'https://www.netflix.com/browse'], ['disney', 'Disney+', PAID, null, 'https://www.disneyplus.com/'],
  ['prime', 'Prime Video', PAID, (q) => `https://www.amazon.com/s?k=${enc(q)}&i=instant-video`, 'https://www.primevideo.com/'], ['hulu', 'Hulu', PAID, (q) => `https://www.hulu.com/search?q=${enc(q)}`, 'https://www.hulu.com/hub/home'],
  ['max', 'HBO Max', PAID, null, 'https://www.hbomax.com/'], ['apple', 'Apple TV', PAID, (q) => `https://tv.apple.com/us/search?term=${enc(q)}`, 'https://tv.apple.com/'], ['paramount', 'Paramount+', PAID, null, 'https://www.paramountplus.com/'], ['peacock', 'Peacock', PAID, null, 'https://www.peacocktv.com/'],
  ['tubi', 'Tubi', FREE, (q) => `https://tubitv.com/search/${enc(q)}`, 'https://tubitv.com/'], ['pluto', 'Pluto TV', FREE, null, 'https://pluto.tv/'], ['youtube', 'YouTube', FREE, (q) => `https://www.youtube.com/results?search_query=${enc(q)}`, 'https://www.youtube.com/'],
  ['kanopy', 'Kanopy', 'free with a library card', null, 'https://www.kanopy.com/'], ['archive', 'Internet Archive', FREE, (q) => `https://archive.org/details/feature_films?query=${enc(q)}`, 'https://archive.org/details/feature_films'],
].map(([id, name, cost, find, open]) => ({ id, name, cost, find, open: home(open) }));

const MOODS = ['Something funny', 'Edge of my seat', 'Makes me think', 'Big action', 'Easy and comforting', 'A good scare', 'A true story'];
const today = () => new Date().toLocaleDateString('en-CA'), day = (k, o = { month: 'short', day: 'numeric', year: 'numeric' }) => (k ? new Date(`${k}T12:00`).toLocaleDateString([], o) : '');
const last = (f) => f.seen.findLast((v) => v.rating != null)?.rating ?? null, when = (f) => f.seen.at(-1)?.at ?? '';

export function watchView({ h, fill, press, sure, tell, toast, getState }) {
  let all = [], page = 'want', order = 'new', open = null, draft = null, found = null, asked = 0, edit = false, wait = null;
  const pick = { n: 0, busy: false, list: [], why: '', mood: '', only: '', shown: [] };
  const go = (url) => tell('link', { url }), where = (t) => go(`https://www.justwatch.com/us/search?q=${enc(t)}`);
  const main = h('div.films-main'), side = h('aside.film-side.panel', { hidden: true });
  const find = h('input', { type: 'text', placeholder: 'Find a film or show', maxLength: 100, 'aria-label': 'Find a film or show' });
  const seg = h('div.seg'), root = h('div.view.films', h('div.films-col', h('div.head.films-head', seg, h('form', { role: 'search', onsubmit: (e) => { e.preventDefault(); look(0); } }, find)), main), side);

  // ---------- covers ----------
  const card = (f) => h('span.cover.blank', h('b', f.title), f.year ? h('span', f.year) : null);
  function art(f) { if (!f.poster) return card(f); const im = h('img', { alt: '', loading: 'lazy', decoding: 'async', referrerPolicy: 'no-referrer', src: f.poster }); im.draggable = false; const box = h('span.cover', im); im.addEventListener('error', () => box.replaceWith(card(f))); return box; }
  const about = (f) => [f.year, f.kind === 'show' ? 'show' : 'film'].filter(Boolean).join(', ');
  const mine = (f) => all.find((x) => x.kind === f.kind && x.title.toLowerCase() === f.title.toLowerCase() && (!x.year || !f.year || Math.abs(x.year - f.year) < 2));
  const show = (id, now = null) => { open = id; draft = now; drawSide(); };
  function shelf(list, extra) { return h('div.covers', list.map((f) => h('button.cov', { 'aria-pressed': String(open === f.id), onclick: () => show(open === f.id ? null : f.id) }, art(f), h('b', f.title), extra(f)))); }

  // ---------- finding one ----------
  function look(ms = 450) { clearTimeout(wait); const q = find.value.trim(); if (open && !draft) { open = null; side.hidden = true; root.classList.remove('has-side'); } if (q.length < 2) { found = null; return draw(); } wait = setTimeout(() => { found = { n: ++asked, q, busy: true, list: found?.list ?? [], why: '' }; tell('film_find', { q, n: asked }); draw(); }, ms); }
  find.addEventListener('input', () => look()); find.addEventListener('keydown', (e) => { if (e.key === 'Escape') { find.value = ''; look(0); } });
  const keep = (f) => { tell('film_want', { film: f }); toast(`${f.title} is on your list.`); };
  const acts = (f) => { const m = mine(f); return h('span.row', m?.want ? h('span.on-list', 'On your list') : m?.seen.length ? null : press('Want to watch', () => keep(f), 'small'), m?.seen.length ? press(last(m) == null ? 'Seen it' : `You gave it ${last(m)}`, () => show(m.id), 'small.quiet') : press('Seen it', () => { open = null; draft = { film: f, rating: null, note: '', at: today() }; drawSide(); }, 'small.quiet')); };
  const results = () => [found.why ? h('p.err', found.why) : null, found.list.length ? h('div.covers', found.list.map((f) => h('div.cov', art(f), h('b', f.title), h('small', about(f)), acts(f)))) : h('p.empty', found.busy ? 'Looking…' : found.why ? '' : `Nothing called “${found.q}”. Check the spelling, or try fewer words.`)];

  // ---------- picking one ----------
  const mood = h('input', { type: 'text', placeholder: 'What are you in the mood for?', maxLength: 200, 'aria-label': 'What are you in the mood for?' });
  function choose(m) { pick.mood = m; pick.busy = true; pick.why = ''; pick.list = []; tell('film_pick', { n: ++pick.n, mood: m, only: pick.only, count: m ? 3 : 1, besides: pick.shown.slice(-40) }); draw(); }
  const only = () => h('div.seg.small', [['', 'Either'], ['film', 'Films'], ['show', 'Shows']].map(([k, t]) => h('button', { 'aria-pressed': String(pick.only === k), onclick: () => { pick.only = k; draw(); } }, t)));
  function picker() {
    const rated = all.filter((f) => last(f) != null).length;
    const top = h('div.pick-ask', h('form', { onsubmit: (e) => { e.preventDefault(); const t = mood.value.trim(); if (t) choose(t); else mood.focus(); } }, mood, h('button.btn.solid', { type: 'submit', disabled: pick.busy }, 'Find me some')), h('span.or', 'or'), h('button.btn', { disabled: pick.busy, onclick: () => { mood.value = ''; choose(''); } }, 'Just pick one for me'), only());
    const chips = h('div.moods', MOODS.map((m) => h('button', { disabled: pick.busy, 'aria-pressed': String(pick.mood === m), onclick: () => { mood.value = m; choose(m); } }, m)));
    const got = pick.list.filter((f) => !f.gone);
    return h('section.pick', top, pick.busy ? h('p.pick-note', pick.mood ? 'Thinking about your mood and your ratings…' : 'Going by your ratings…') : pick.why ? h('p.err', pick.why) : got.length ? [h(`div.picks${got.length === 1 ? '.one' : ''}`, got.map((f) => h('article.picked', art(f), h('div', h('h3', f.title), h('small', about(f)), h('p', f.why), h('div.row.wrap', acts(f), press('Who has it?', () => where(f.title), 'small.quiet'), press('Not for me', () => { f.gone = true; tell('film_no', { film: f }); draw(); }, 'small.quiet')))))), h('div.row', press(pick.mood ? 'Some others' : 'Another one', () => choose(pick.mood), 'quiet'), press('Done', () => { pick.list = []; pick.mood = ''; mood.value = ''; draw(); }, 'quiet'))] : [chips, rated < 3 ? h('p.pick-note', rated ? 'The more you rate, the better these get.' : 'Rate a few things you’ve seen and these will be about you.') : null]);
  }

  // ---------- one title ----------
  const marks = (v, put) => h('div.marks10', { role: 'group', 'aria-label': 'Your rating out of 10' }, Array.from({ length: 10 }, (_, i) => h('button', { 'aria-pressed': String(v != null && i + 1 <= Math.floor(v)), 'aria-label': `${i + 1} out of 10`, onclick: () => put(v === i + 1 ? null : i + 1) }, i + 1)));
  const shut = () => h('button.btn.quiet.shut', { 'aria-label': 'Close', onclick: () => show(null) }, '×');
  function form(d, name, done, off) {
    const t = h('textarea', { rows: 5, maxLength: 4000, placeholder: 'What did you think?', 'aria-label': 'What you thought', value: d.note, oninput: (e) => { d.note = e.target.value; } });
    return h('div.film-form', h('div.rate', h('b.rate-n', d.rating ?? '–'), marks(d.rating, (v) => { d.rating = v; drawSide(); })), t, h('label.field', 'Watched on', h('input', { type: 'date', value: d.at ?? '', max: today(), onchange: (e) => { d.at = e.target.value || null; } })), h('div.row', press(name, done, 'solid'), press('Cancel', off, 'quiet')));
  }
  function drawSide() {
    const f = open ? all.find((x) => x.id === open) : null; if (!f && !draft) { open = null; side.hidden = true; root.classList.remove('has-side'); return draw(); }
    const x = f ?? draft.film, d = draft; side.hidden = false; root.classList.add('has-side');
    const save = () => { const v = { rating: d.rating, note: d.note, at: d.at ?? undefined }; draft = null; if (d.i != null) tell('film_edit', { id: f.id, i: d.i, ...v, at: d.at }); else tell('film_saw', f ? { id: f.id, ...v } : { film: x, ...v }); toast('Saved.'); if (d.i == null) page = 'seen'; drawSide(); };
    const off = () => { draft = null; if (!f) open = null; drawSide(); }, start = (o) => { draft = { rating: null, note: '', at: today(), ...o }; drawSide(); };
    const one = (v, i) => (d?.i === i ? form(d, 'Save', save, off) : h('section.viewing', h('div.view-top', h('b.rate-n', v.rating ?? '–'), h('div', h('b', i === 0 ? (f.seen.length > 1 ? 'The first time' : 'What you thought') : i === f.seen.length - 1 ? 'The last time' : 'Again'), h('small', v.at ? day(v.at, { month: 'long', day: 'numeric', year: 'numeric' }) : 'No date')), press('Edit', () => start({ i, ...v }), 'quiet.small')), v.note ? h('p.thoughts', v.note) : h('p.empty', 'No thoughts written down.')));
    fill(side, shut(), h('div.film-top', art(x), h('div', h('h2', x.title), h('small', about(x)), x.about ? h('p', x.about.length > 200 ? `${x.about.slice(0, 200).replace(/\s\S*$/, '')}…` : x.about) : null)),
      d && d.i == null ? null : f?.seen.map(one), d && d.i == null ? form(d, 'Save it', save, off) : null,
      d ? null : [h('div.row.wrap', press(f.seen.length ? 'Watched it again' : 'I watched it', () => start({}), f.seen.length ? '' : 'solid'), press('Who has it?', () => where(f.title), 'quiet')), h('div.row.wrap.film-out', f.seen.length ? [f.want ? null : press('Want to see it again', () => keep(f), 'quiet'), sure(f.seen.length > 1 ? 'Delete the last time' : 'Delete from the log', () => tell('film_unsee', { id: f.id, i: f.seen.length - 1 }))] : press('Take off the list', () => tell('film_unwant', { id: f.id }), 'quiet'))]);
    draw();
  }

  // ---------- the three parts ----------
  function want() { const l = all.filter((f) => f.want).sort((a, b) => b.want - a.want); return [picker(), l.length ? shelf(l, (f) => h('small', about(f))) : h('p.empty.big-empty', 'Nothing on the list yet. Find a film or show up top, and it lands here with its cover.')]; }
  function seen() {
    const l = all.filter((f) => f.seen.length), r = l.filter((f) => last(f) != null); if (!l.length) return [h('p.empty.big-empty', 'Nothing here yet. Find something you’ve seen up top, press “Seen it”, and put down your rating and what you thought.')];
    l.sort(order === 'top' ? (a, b) => (last(b) ?? 0) - (last(a) ?? 0) : order === 'old' ? (a, b) => when(a).localeCompare(when(b)) : (a, b) => when(b).localeCompare(when(a)));
    return [h('div.head.seen-head', h('p.lead', `${l.length} watched`, r.length ? `, ${(r.reduce((n, f) => n + last(f), 0) / r.length).toFixed(1)} on average` : ''), h('div.seg.small', [['new', 'Newest'], ['top', 'Highest rated'], ['old', 'Oldest']].map(([k, t]) => h('button', { 'aria-pressed': String(order === k), onclick: () => { order = k; draw(); } }, t)))),
      shelf(l, (f) => [h('span.score', last(f) ?? '–'), h('small', f.seen[0].note ? `“${f.seen[0].note.slice(0, 90)}”` : day(when(f)))])];
  }
  const have = () => getState()?.watch ?? null;
  const tile = (s, on) => { const t = find.value.trim(); return edit ? h('button.service', { 'aria-pressed': String(on), onclick: () => { const now = new Set(have() ?? []); if (on) now.delete(s.id); else now.add(s.id); tell('watch_set', { list: [...now] }); } }, h('b', s.name), h('small', on ? 'I have it' : s.cost)) : h('button.service', { onclick: () => go(t && s.find ? s.find(t) : s.open()) }, h('b', s.name), h('small', s.cost)); };
  function places() {
    const l = have(), set = new Set(l ?? []), yours = SERVICES.filter((s) => (l ? set.has(s.id) : s.cost !== PAID)), other = SERVICES.filter((s) => !yours.includes(s));
    return h('div.watch.wide', h('section', h('div.head', h('h2', l ? 'Yours' : 'Free to watch'), h('div.row', press(edit ? 'Done' : 'Choose yours', () => { edit = !edit; draw(); }, 'quiet'), press('Quiet mode', () => tell('mode', { mode: 'quiet' }), 'quiet'))), yours.length ? h('div.shelf', yours.map((s) => tile(s, set.has(s.id)))) : h('p.empty', 'None picked yet.')), other.length ? h('section', h('div.head', h('h2', l ? 'Everything else' : 'With a subscription')), h('div.shelf', other.map((s) => tile(s, set.has(s.id))))) : null);
  }
  function draw() {
    const n = (k) => all.filter((f) => (k === 'want' ? f.want : f.seen.length)).length, held = document.activeElement === mood;
    fill(seg, [['want', 'Want to watch'], ['seen', 'Watched'], ['where', 'Where to watch']].map(([k, t]) => h('button', { 'aria-pressed': String(page === k && !found), onclick: () => { page = k; found = null; find.value = ''; show(null); } }, t, k !== 'where' && n(k) ? h('span.num', n(k)) : null)));
    fill(main, found ? results() : page === 'want' ? want() : page === 'seen' ? seen() : places()); if (held) mood.focus();
  }
  let services = '';
  return {
    root, enter() { tell('films_on'); draw(); },
    update(s) { const k = JSON.stringify(s?.watch); if (k !== services) { services = k; draw(); } },
    hear(m) {
      if (m.kind === 'films') { all = m.films.items; if (open || draft) drawSide(); else draw(); } else if (m.kind === 'films_open') show(m.id);
      else if (m.kind === 'films_found') { if (found?.n === m.n) { found = { ...found, busy: false, list: m.found, why: m.why }; draw(); } }
      else if (m.kind === 'films_ask') { found = null; find.value = ''; page = 'want'; pick.only = m.only ?? ''; pick.list = []; show(null); mood.focus(); }
      else if (m.kind === 'films_picked' && m.n === pick.n) { pick.busy = false; pick.list = m.picks; pick.why = m.why; pick.shown.push(...m.picks.map(({ title, year, kind }) => ({ title, year, kind }))); draw(); }
    },
  };
}
