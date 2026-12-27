// The News tab: stories on the left, the chosen one from every side on the right. The app core does the finding and the
// sums (sidecar/news.mjs); this draws them. Headlines are outside text: they only ever go in as text.
const SIDES = [['left', 'Left'], ['center', 'Center'], ['right', 'Right']];
export function newsView({ h, fill, press, sure, toggle, tell, toast, ago, getState }) {
  let N = null, picked = null, topic = '', page = 'stories', key = '', railKey = '';
  const chips = h('div.chips'), list = h('div.stories'), main = h('div.news-main'), rail = h('div.rail'), root = h('div.view.split.news', main, rail), meta = h('span.num');
  const add = h('input', { type: 'text', placeholder: 'Follow anything: Formula 1, SpaceX…', maxLength: 40, 'aria-label': 'A subject to follow' });
  const seg = h('div.seg', [['stories', 'Stories'], ['blind', 'One-sided'], ['sources', 'Sources']].map(([k, t]) => h('button', { 'data-k': k, onclick: () => { page = k; key = ''; draw(); } }, t)));
  main.append(h('div.head', seg, h('div.row', meta, press('Refresh', () => { tell('news', { force: true }); toast('Checking every source…'); }, 'quiet'))), chips, list);
  const name = (t) => N.topics[t] ?? (t === 'local' ? getState()?.place?.name.split(',')[0] ?? 'Local' : t);
  const open = (url) => tell('link', { url });
  /** Left, center and right shares, to scale, each saying its number. */
  function bar(b, tall = false) {
    if (!b.pct) return h('p.hint', 'No outlet with a known lean has this one.');
    return h(`div.lean-bar${tall ? '.tall' : ''}`, { role: 'img', 'aria-label': `${b.pct.left}% left, ${b.pct.center}% center, ${b.pct.right}% right` }, SIDES.filter(([k]) => b[k]).map(([k, t]) => h(`i.${k}`, { style: { flex: `${b.pct[k]} 1 0` } }, b.pct[k] >= (tall ? 9 : 14) ? `${tall && b.pct[k] >= 24 ? `${t} ` : ''}${b.pct[k]}%` : '')));
  }
  function card(s) {
    return h(`button.story${s.read ? '.read' : ''}`, { 'aria-pressed': String(s.id === picked), onclick: () => { picked = s.id; railKey = ''; tell('news_open', { id: s.id }); draw(); rail.scrollTo?.(0, 0); } }, h('span.meta', [s.topics.slice(0, 2).map(name).join(', '), `${s.size} ${s.size === 1 ? 'outlet' : 'outlets'}`, ago(s.at)].filter(Boolean).join(' · ')), h('b', s.title), s.size > 1 || s.balance.all ? bar(s.balance) : null, s.balance.blind ? h('span.blind', `No ${s.balance.blind}-leaning outlet has this`) : null);
  }
  /** A headline with its charged words marked. */
  function marked(a) { const out = []; let rest = a.title; for (const w of a.charged) { const i = rest.indexOf(w); if (i < 0) continue; out.push(rest.slice(0, i), h('mark', w)); rest = rest.slice(i + w.length); } return [...out, rest]; }
  function detail() {
    const s = N.stories.find((x) => x.id === picked);
    if (!s) return fill(rail, h('div.panel', h('p.empty', 'Pick a story to see who’s covering it and how each side tells it.')));
    const k = JSON.stringify([s.id, s.size, s.compare, s.comparing, N.auto, s.balance]); if (k === railKey) return; railKey = k; const c = s.compare;
    fill(rail, h('div.panel', h('h2.story-title', s.title), h('p.num', `${s.size} ${s.size === 1 ? 'outlet' : 'outlets'}, newest ${ago(s.at)}`), bar(s.balance, true), s.balance.blind ? h('p.blind', `None of the ${s.balance.blind}-leaning outlets I read has this. That can mean they skipped it, or haven’t got to it yet.`) : null,
      h('div.row.wrap', { style: { 'margin-top': '12px' } }, press('Read it to me', () => tell('ask', { text: `Give me a neutral spoken summary of this story in four or five sentences, saying where outlets differ: "${s.title.slice(0, 200)}". Use the news tool, topic "${s.title.replace(/["“”]/g, '').split(' ').slice(0, 6).join(' ').slice(0, 40)}".` }), 'solid'), press('Not interested', () => { tell('news_hide', { id: s.id }); picked = null; }, 'quiet'))),
    h('div.panel', h('div.head', h('h2', 'All sides, together')), s.comparing ? h('p.empty', { role: 'status' }, 'Reading what each side wrote…') : !c ? h('div', h('p.hint', 'Claude compares the headlines and opening lines and writes one neutral account.'), h('div', { style: { 'margin-top': '10px' } }, press('Compare the coverage', () => tell('news_open', { id: s.id, ask: true })))) : c.error ? h('p.err', c.error) : [h('p.facts-text', c.facts), SIDES.map(([side, t]) => (c[side] ? h(`p.tells.${side}`, h('b', t), c[side]) : null)), c.differ ? h('p.tells', h('b', 'Where they differ'), c.differ) : null, c.unknown ? h('p.tells', h('b', 'Still unclear'), c.unknown) : null, h('p.hint', 'Written by Claude from headlines and first lines only, so check the articles before you rely on it.')]),
    SIDES.concat([['', 'Not rated']]).map(([side, t]) => { const l = s.articles.filter((a) => (a.side ?? '') === side); return l.length ? h('div.panel', h('div.head', h(`h2.side.${side || 'none'}`, t), h('span.num', String(l.length))), l.map((a) => h('button.article', { onclick: () => open(a.url) }, h('span.by', h('b', a.name), a.lean ? h('span', N.leans[a.lean]) : null, h('span.num', ago(a.at))), h('span', marked(a))))) : null; }));
  }
  function sources() {
    const w = N.outlets.filter((o) => o.charged != null), avg = w.length ? Math.round(w.reduce((t, o) => t + o.charged, 0) / w.length) : null;
    return [h('p.lead', 'Who I read: as many outlets that lean left as right, so the percentages say something about the story and not about my list. What you open changes which subjects come first, never which side.'),
      h('div.source-cols', SIDES.map(([side, t]) => h('section', h(`h3.side.${side}`, t), N.outlets.filter((o) => o.side === side).map((o) => h('div.source', h('span.what', o.name, h('small', N.leans[o.lean], o.ok === false ? h('span.err', ', not answering') : '')), h('span.num', { title: 'Headlines today with charged wording' }, o.charged == null ? '–' : `${o.charged}%`)))))),
      h('p.hint', `The percentage is how many of an outlet’s headlines right now use charged words (slams, chaos, radical, shocking…), counted the same way for all of them${avg == null ? '' : `. The average is ${avg}%`}. Low is plainer writing. It doesn’t measure whether a story is true.`),
      h('p.hint', { style: { 'margin-top': '8px' } }, `Leans are ${N.rated}, used under `, link('CC BY-NC 4.0', 'https://creativecommons.org/licenses/by-nc/4.0/'), '. They’re one organization’s judgment of slant, not of accuracy. ', link('How they rate', 'https://www.allsides.com/media-bias')),
      h('div', { style: { 'max-width': '560px', 'margin-top': '14px' } }, h('div.opt', h('span', 'Compare a story as soon as I open it', h('small', 'One short call to Claude each time, a fraction of a cent. Off: a button does it.')), toggle('Compare a story as soon as I open it', N.auto, (v) => tell('set', { key: 'newsCompare', value: v }))))];
  }
  const link = (t, url) => h('a', { href: '#', onclick: (e) => { e.preventDefault(); open(url); } }, t);
  /** Said plainly when the two sides aren't both being heard. */
  function uneven() { const a = N.answering, [lo, hi] = a.left < a.right ? ['left', 'right'] : ['right', 'left']; return N.at && a[hi] - a[lo] >= 4 ? h('p.blind', { style: { 'margin-bottom': '10px' } }, `${a[lo]} ${lo}-leaning and ${a[hi]} ${hi}-leaning outlets answered this time, so the ${hi} looks bigger than it is. Refresh may fix it.`) : null; }
  function draw() {
    if (!N) return fill(list, h('p.empty', { role: 'status' }, 'Opening the papers…'));
    for (const b of seg.children) b.setAttribute('aria-pressed', String(b.dataset.k === page));
    meta.textContent = N.busy ? 'Checking every source…' : N.at ? `Checked ${ago(N.at)}` : ''; root.classList.toggle('solo', page === 'sources'); rail.hidden = page === 'sources'; chips.hidden = page === 'sources';
    const mine = Object.keys(N.follows), has = (t) => N.stories.some((s) => s.topics.includes(t)); if (topic && topic !== 'local' && !mine.includes(topic)) topic = '';
    if (!picked && page !== 'sources') picked = N.stories.find((s) => (page !== 'blind' || s.balance.blind) && (!topic || s.topics.includes(topic)))?.id ?? null; // never an empty side
    const k = JSON.stringify([page, topic, picked, N.busy && !N.at, N.error, mine, N.stories.map((s) => [s.id, s.size, s.read])]);
    if (k !== key) {
      key = k;
      fill(chips, h('button', { 'aria-pressed': String(!topic), onclick: () => { topic = ''; draw(); } }, 'For you'), N.local && getState()?.place && has('local') ? h('button', { 'aria-pressed': String(topic === 'local'), onclick: () => { topic = 'local'; draw(); } }, name('local')) : null, mine.map((t) => h('span.chip2', { 'aria-pressed': String(t === topic) }, h('button', { onclick: () => { topic = t; draw(); } }, name(t)), h('button.x', { 'aria-label': `Stop following ${name(t)}`, title: 'Stop following', onclick: () => tell('news_follow', { topic: t, on: false }) }, '×'))), adding ? null : press('Follow more', () => { adding = true; key = ''; draw(); add.focus(); }, 'quiet'),
        adding ? h('div.more', h('form.row', { onsubmit: (e) => { e.preventDefault(); if (add.value.trim()) { tell('news_follow', { topic: add.value }); toast(`Finding ${add.value.trim()}…`); } add.value = ''; } }, h('div.grow', add), h('button.btn', { type: 'submit' }, 'Follow'), press('Done', () => { adding = false; key = ''; draw(); }, 'quiet')), h('div.row.wrap', Object.entries(N.topics).filter(([t]) => !mine.includes(t)).map(([t, n]) => press(n, () => tell('news_follow', { topic: t }), 'small')), press('Ask Jarvis what I’d like', () => tell('ask', { text: 'From what you already know about me, choose three to five news topics I’d want, not political leanings, and follow them with the news tool. Then tell me which and why in a sentence.' }), 'small'))) : null);
      const l = N.stories.filter((s) => (page !== 'blind' || s.balance.blind) && (!topic || s.topics.includes(topic)));
      fill(list, page === 'sources' ? sources() : [page === 'blind' ? h('p.lead', 'Stories three or more outlets on one side are covering and none on the other.') : null, N.error ? h('p.err', N.error) : null, uneven(), l.length ? l.slice(0, 60).map(card) : h('p.empty', { role: 'status' }, N.busy || !N.at ? 'Opening the papers. The first time takes a few seconds…' : page === 'blind' ? 'Nothing that lopsided right now.' : 'Nothing on that in the last two days.')]);
    }
    if (page !== 'sources') detail();
  }
  let adding = false;
  return { root, update() {}, enter() { tell('news'); draw(); }, leave() { tell('news', { on: false }); },
    hear(m) { N = m.news; if (page === 'sources') key = ''; if (!N.stories.some((s) => s.id === picked)) { const now = N.stories.find((s) => s.size > 2); picked = picked && now ? now.id : picked; } draw(); } };
}
