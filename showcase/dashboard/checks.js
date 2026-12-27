// Planner, Weekly checks: the paper chart. One row per week, a tick per day, and what the picked day calls for on the right.
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const GYM = ['Rest', 'Arms, Back & Shoulders', 'Legs, Calves & Core', 'Chest & Back', 'Legs, Calves & Core', 'Chest, Arms & Shoulders', 'Rest'];
export function checksView({ h, fill, press, sure, tell, getState }) {
  const main = h('div.chart-main'), rail = h('div.rail'), root = h('div.view.split.checks', main, rail);
  let which = null, day = null, editing = null, was = '', adding = false, past = null, range = 'all';
  const two = (n) => String(n).padStart(2, '0'), today = () => { const d = new Date(); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; }, date = (k) => { const [y, m, d] = k.split('-'); return new Date(+y, m - 1, +d, 12); };
  const charts = () => getState()?.checks ?? [], chart = () => charts().find((c) => c.id === which) ?? charts()[0] ?? null;
  const mark = (c, d, more) => tell('checks_mark', { id: c.id, day: d.key, ...more });
  /** Opens the history; the app core sends the weeks (checks_history), again whenever something is ticked. */
  const look = (id) => { past = { id: null, of: null, weeks: [], kinds: [] }; which = id; };
  const again = () => { was = ''; draw(); };
  /** Setting up a week: a name and seven days. */
  function form(c) {
    const first = !c && !charts().length, name = h('input', { type: 'text', id: 'chart-name', maxLength: 60, value: c?.name ?? (first ? 'Gym' : ''), placeholder: 'Gym', 'aria-label': 'Name' }), days = DAYS.map((d, i) => h('input', { type: 'text', id: `chart-day-${i}`, maxLength: 80, value: c?.days[i] ?? (first ? GYM[i] : ''), placeholder: 'Nothing', 'aria-label': d }));
    return h('form.panel.chart-form', { onsubmit: (e) => { e.preventDefault(); tell('checks_save', { id: c?.id ?? null, name: name.value, days: days.map((x) => x.value) }); } }, h('h2', c ? `Change ${c.name}` : first ? 'Plan your week' : 'New weekly checks'), h('p.hint', first ? 'Filled in from a gym week. Change anything, then save.' : 'Leave a day empty if there’s nothing to tick.'), h('label', h('span', 'Name'), name), DAYS.map((d, i) => h('label', h('span', d), days[i])), h('div.row', h('button.btn.solid', { type: 'submit' }, 'Save'), c || charts().length ? press('Cancel', () => { editing = null; again(); }, 'quiet') : null, h('span.grow'), c ? sure('Delete', () => { editing = null; which = null; tell('checks_drop', { id: c.id }); }) : null));
  }
  function cell(c, d) {
    if (!d.text) return h('div.cell.free'); const done = d.state === 'done';
    return h(`div.cell${done ? '.done' : ''}${d.state === 'unable' ? '.unable' : ''}${d.key === today() ? '.now' : ''}${d.key > today() ? '.ahead' : ''}${d.key === day ? '.picked' : ''}`, h(`button.tick${done ? '.on' : ''}`, { 'aria-label': `${date(d.key).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}, ${d.text}`, 'aria-pressed': String(done), onclick: () => { day = d.key; mark(c, d, { state: done ? null : 'done' }); } }), h('button.cell-text', { onclick: () => { day = d.key; adding = false; again(); } }, h('span', d.text), d.state === 'unable' ? h('em', 'Unable') : null, d.note ? h('small', d.note) : null));
  }
  function detail(c) {
    const d = c.weeks.flat().find((x) => x.key === day); if (!d) return null; const note = h('input', { type: 'text', id: 'chart-note', maxLength: 200, value: d.note, placeholder: 'Fewer exercises, more sets…', 'aria-label': 'Note', onchange: () => mark(c, d, { note: note.value }) }), more = h('input', { type: 'text', id: 'chart-step', maxLength: 120, placeholder: 'Calf raises, 4 × 15', 'aria-label': 'Add an exercise' }), steps = (l) => tell('checks_steps', { id: c.id, plan: d.text, steps: l }), days = c.days.filter((x) => x.toLowerCase() === d.text.toLowerCase()).length;
    return h('div.panel.chart-day', h('p.hint', date(d.key).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })), h('h2', d.text || 'Nothing planned'), !d.text ? null : [
      d.steps.length ? h('div', d.steps.map((s) => h(`div.item${s.done ? '.done' : ''}`, h(`button.tick${s.done ? '.on' : ''}`, { 'aria-label': s.text, 'aria-pressed': String(s.done), onclick: () => tell('checks_step', { id: c.id, day: d.key, step: s.id }) }), h('span.what', s.text), h('button.btn.quiet.bad', { 'aria-label': `Remove ${s.text}`, onclick: () => steps(d.steps.filter((x) => x !== s).map((x) => x.text)) }, 'Remove')))) : h('p.empty', 'No exercises listed yet. Add them and I’ll read them out when you ask.'),
      h('form.add', { onsubmit: (e) => { e.preventDefault(); if (more.value.trim()) { adding = true; steps([...d.steps.map((x) => x.text), more.value]); more.value = ''; } } }, more, h('button.btn', { type: 'submit' }, 'Add')), days > 1 ? h('p.hint', `Shared by every ${d.text} day.`) : null,
      h('label.field', 'Note', note), h('div.row', press(d.state === 'done' ? 'Not done' : 'Done', () => mark(c, d, { state: d.state === 'done' ? null : 'done', note: note.value }), d.state === 'done' ? '' : 'solid'), press(d.state === 'unable' ? 'Clear unable' : 'Unable', () => mark(c, d, { state: d.state === 'unable' ? null : 'unable', note: note.value })))]);
  }
  // ---------- history ----------
  const WORDS = [['done', 'Done'], ['unable', 'Unable'], ['missed', 'Missed']], total = (w) => w.done + w.unable + w.missed, short = (k, o = { month: 'short', day: 'numeric' }) => date(k).toLocaleDateString([], o);
  /** Up to two years, a bar is a week. Past that it's a month, counted by the week's first day. */
  function bars(weeks) { if (weeks.length <= 106) return weeks.map((w) => ({ ...w, name: `Week of ${short(w.key, { month: 'long', day: 'numeric', year: 'numeric' })}` })); const m = new Map(); for (const w of weeks) { const k = w.key.slice(0, 7), x = m.get(k) ?? { key: `${k}-01`, done: 0, unable: 0, missed: 0, name: short(w.key, { month: 'long', year: 'numeric' }) }; for (const [s] of WORDS) x[s] += w[s]; m.set(k, x); } return [...m.values()]; }
  function graph(weeks) {
    const l = bars(weeks), top = Math.max(1, ...l.map(total)), tip = h('div.g-tip', { hidden: true, role: 'status' }), plot = h('div.g-plot'), step = top > 10 ? Math.ceil(top / 5) : top > 5 ? 2 : 1; let month = '';
    const marks = []; for (let n = 0; n <= top; n += step) marks.push(h('span.g-line', { style: { bottom: `${(100 * n) / top}%` } }, h('i', n)));
    const every = Math.ceil(new Set(l.map((w) => w.key.slice(0, 7))).size / 14); let seen = 0;
    const cols = l.map((w) => {
      const m = w.key.slice(0, 7), fresh = m !== month && seen++ % every === 0; month = m; const show = (e) => { tip.hidden = false; fill(tip, h('b', w.name), WORDS.map(([s, t]) => h('span', h(`i.g-${s}`), `${w[s]} ${t.toLowerCase()}`))); const b = e.currentTarget, x = b.offsetLeft + b.offsetWidth / 2; tip.style.setProperty('left', `${Math.min(Math.max(x, 100), plot.clientWidth - 100)}px`); };
      return h('button.g-col', { 'aria-label': `${w.name}: ${WORDS.map(([s, t]) => `${w[s]} ${t.toLowerCase()}`).join(', ')}`, onmouseenter: show, onfocus: show, onmouseleave: () => { tip.hidden = true; }, onblur: () => { tip.hidden = true; } }, h('span.g-stack', ['missed', 'unable', 'done'].filter((s) => w[s]).map((s) => h(`i.g-${s}`, { style: { height: `${(100 * w[s]) / top}%` } }))), fresh ? h('span.g-month', short(w.key, l.length > 60 && m.endsWith('-01') ? { year: 'numeric' } : { month: 'short' })) : null);
    });
    return h('div.graph', { role: 'group', 'aria-label': 'Days per week, done, unable and missed' }, fill(plot, marks, h('div.g-cols', { style: { '--n': l.length } }, cols), tip));
  }
  function history(c) {
    if (!past || past.id !== c.id) return h('p.empty', 'One moment'); if (!past.weeks.length) return h('p.empty', 'Nothing here yet. Tick off a day and its week goes in by itself.');
    const years = [...new Set(past.weeks.map((w) => w.key.slice(0, 4)))].reverse(); if (range !== 'all' && !years.includes(range)) range = 'all'; const weeks = past.weeks.filter((w) => range === 'all' || w.key.startsWith(range)), sum = (s) => weeks.reduce((n, w) => n + w[s], 0), of = sum('done') + sum('unable') + sum('missed'), kinds = new Map();
    for (const k of past.kinds) if (range === 'all' || String(k.year) === range) { const n = k.text.toLowerCase(), x = kinds.get(n) ?? { text: k.text, done: 0, of: 0 }; x.done += k.done; x.of += k.of; kinds.set(n, x); }
    return [h('div.head', h('div.seg', [['all', 'All time'], ...years.map((y) => [y, y])].map(([k, t]) => h('button', { 'aria-pressed': String(k === range), onclick: () => { range = k; again(); } }, t))), h('div.g-key', WORDS.map(([s, t]) => h('span', h(`i.g-${s}`), `${t} ${sum(s)}`)))),
      h('p.g-say', h('b', `${sum('done')} of ${of}`), ` days done${of ? `, ${Math.round((100 * sum('done')) / of)}%` : ''}`), graph(weeks), h('p.hint', `${weeks.length > 106 ? 'Each bar is a month.' : 'Each bar is a week.'} Rest days aren’t counted.`),
      h('div.g-two', h('section', h('h3', 'By day type'), [...kinds.values()].map((k) => h('div.g-kind', h('span', k.text), h('span.num', `${k.done} of ${k.of}`), h('i', h('b', { style: { width: `${k.of ? (100 * k.done) / k.of : 0}%` } }))))), h('section', h('h3', 'Every week'), h('div.g-table', h('table', h('thead', h('tr', ['Week of', 'Done', 'Unable', 'Missed'].map((t) => h('th', t)))), h('tbody', [...weeks].reverse().map((w) => h('tr', h('td', short(w.key, { month: 'short', day: 'numeric', year: 'numeric' })), WORDS.map(([s]) => h('td', w[s]))))))))) ];
  }
  function draw() {
    const l = charts(), c = chart(), key = JSON.stringify([l, which, day, editing, today(), past, range]); if (key === was) return;
    // Half-typed words stay put while something else changes.
    const held = document.activeElement, typing = root.contains(held) && held.tagName === 'INPUT' ? { id: held.id, value: held.value, at: held.selectionStart } : null; if (was && typing && (editing || !l.length)) return; was = key;
    if (!l.length || editing) { root.classList.add('solo'); rail.hidden = true; fill(main, form(editing === 'new' || !l.length ? null : c)); return; }
    which = c.id; const pick = h('div.row', l.length > 1 ? h('div.seg', l.map((x) => h('button', { 'aria-pressed': String(x === c), onclick: () => { which = x.id; if (past) look(x.id); again(); } }, x.name))) : h('h2', c.name), h('div.seg', [['Weeks', false], ['History', true]].map(([t, on]) => h('button', { 'aria-pressed': String(!!past === on), onclick: () => { if (on) look(c.id); else past = null; again(); } }, t))));
    if (past) { if (past.of !== JSON.stringify(c)) { past.of = JSON.stringify(c); tell('checks_history', { id: c.id }); } root.classList.add('solo'); rail.hidden = true; fill(main, h('div.head', pick), history(c)); return; }
    root.classList.remove('solo'); rail.hidden = false; if (!c.weeks.flat().some((d) => d.key === day)) day = today();
    const wk = c.weeks[0].filter((d) => d.text && !/^rest$/i.test(d.text)), did = wk.filter((d) => d.state === 'done').length;
    fill(main, h('div.head', pick, h('div.row', press('Change the week', () => { editing = 'this'; again(); }, 'quiet'), press('New', () => { editing = 'new'; again(); }, 'quiet'))),
      h('div.week-sum', h('b', `${did} of ${wk.length}`), h('span', did >= wk.length && wk.length ? 'done this week. All of it.' : 'done this week'), h('div.pips', { 'aria-hidden': 'true' }, wk.map((d) => h(`i${d.state ? `.${d.state}` : d.key === today() ? '.now' : ''}`)))),
      h('div.chart', h('div.chart-row.top', h('span'), DAYS.map((d) => h('span', d))), c.weeks.slice(0, Math.max(6, c.weeks.findLastIndex((w) => w.some((d) => d.state || d.note)) + 1)).map((w, i) => h(`div.chart-row${i ? '' : '.this'}`, h('span.wk', i ? 'Week of' : 'This week', h('b', date(w[0].key).toLocaleDateString([], { month: 'numeric', day: 'numeric' }))), w.map((d) => cell(c, d))))));
    fill(rail, detail(c)); if (typing || adding) { const e = document.getElementById(adding ? 'chart-step' : typing.id); if (e) { if (!adding) e.value = typing.value; e.focus(); if (typing && !adding) e.setSelectionRange(typing.at, typing.at); } adding = false; }
  }
  return { root, update: draw, enter(arg) { day = today(); if (arg?.history) { which = arg.history; editing = null; range = arg.year ? String(arg.year) : 'all'; look(which); } else if (arg !== null) past = null; again(); }, history(x) { if (past && x.id === which) { past = { ...x, of: past.of }; again(); } }, saved(id) { which = id; editing = null; again(); } };
}
