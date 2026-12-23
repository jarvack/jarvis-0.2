// The Watch tab: one search, sent to the services they have. Every button opens that service's own site in the browser,
// where they're signed in; nothing plays in here and nothing is looked up from here.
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

export function watchView({ h, fill, press, tell, toast, getState }) {
  const q = h('input', { type: 'text', placeholder: 'A film or show', maxLength: 120, 'aria-label': 'A film or show' }), mine = h('div.shelf'), rest = h('div.shelf'), more = h('section'), top = h('section'); let edit = false, key = '';
  const go = (url) => tell('link', { url }), term = () => q.value.trim();
  const where = () => { if (!term()) return q.focus(); go(`https://www.justwatch.com/us/search?q=${enc(term())}`); };
  const have = () => getState()?.watch ?? null;
  const open = (s) => { const t = term(); if (t && s.find) return go(s.find(t)); go(s.open()); if (t) toast(`${s.name} only opens at its front page. Search “${t}” there.`); };
  function tile(s, on) { return edit ? h('button.service', { 'aria-pressed': String(on), onclick: () => { const now = new Set(have() ?? []); if (on) now.delete(s.id); else now.add(s.id); tell('watch_set', { list: [...now] }); } }, h('b', s.name), h('small', on ? 'I have it' : s.cost)) : h('button.service', { onclick: () => open(s) }, h('b', s.name), h('small', term() && s.find ? 'Search it' : s.cost)); }
  function draw() {
    const l = have(), set = new Set(l ?? []), k = JSON.stringify([l, edit, !!term()]); if (k === key) return; key = k;
    const yours = SERVICES.filter((s) => (l ? set.has(s.id) : s.cost !== PAID)), other = SERVICES.filter((s) => !yours.includes(s));
    fill(top, h('div.head', h('h2', l ? 'Yours' : 'Free to watch'), press(edit ? 'Done' : 'Choose yours', () => { edit = !edit; draw(); }, 'quiet')), mine); fill(mine, yours.map((s) => tile(s, set.has(s.id)))); if (!yours.length) fill(mine, h('p.empty', 'None picked yet.'));
    fill(more, h('div.head', h('h2', l ? 'Everything else' : 'With a subscription')), rest); fill(rest, other.map((s) => tile(s, set.has(s.id)))); more.hidden = !other.length;
  }
  q.addEventListener('input', draw);
  return { root: h('div.view.pages', h('div.narrow.watch', h('form.row', { onsubmit: (e) => { e.preventDefault(); where(); } }, h('div.grow', q), h('button.btn.solid', { type: 'submit' }, 'Who has it?')), h('p.hint', 'Shows every service it’s on right now, free ones too (through JustWatch). Or press a service to look there.'), top, more, h('div.row.wrap', press('Pick something for tonight', () => tell('ask', { text: `Suggest three films or shows for tonight${term() ? ` like ${term()}` : ''}, one line each on why, and which service each is on.` }), 'solid'), press('Quiet mode', () => tell('mode', { mode: 'quiet' }), 'quiet')))), update: draw, enter() { q.focus(); } };
}
