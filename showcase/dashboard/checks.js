// Planner, Weekly checks: the paper chart. One row per week, a tick per day, and what the picked day calls for on the right.
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const GYM = ['Rest', 'Arms, Back & Shoulders', 'Legs, Calves & Core', 'Chest & Back', 'Legs, Calves & Core', 'Chest, Arms & Shoulders', 'Rest'];
export function checksView({ h, fill, press, sure, tell, getState }) {
  const main = h('div.chart-main'), rail = h('div.rail'), root = h('div.view.split.checks', main, rail);
  let which = null, day = null, editing = null, was = '', adding = false;
  const two = (n) => String(n).padStart(2, '0'), today = () => { const d = new Date(); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; }, date = (k) => { const [y, m, d] = k.split('-'); return new Date(+y, m - 1, +d, 12); };
  const charts = () => getState()?.checks ?? [], chart = () => charts().find((c) => c.id === which) ?? charts()[0] ?? null;
  const mark = (c, d, more) => tell('checks_mark', { id: c.id, day: d.key, ...more });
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
  function draw() {
    const l = charts(), c = chart(), key = JSON.stringify([l, which, day, editing, today()]); if (key === was) return;
    // Half-typed words stay put while something else changes.
    const held = document.activeElement, typing = root.contains(held) && held.tagName === 'INPUT' ? { id: held.id, value: held.value, at: held.selectionStart } : null; if (was && typing && (editing || !l.length)) return; was = key;
    if (!l.length || editing) { root.classList.add('solo'); rail.hidden = true; fill(main, form(editing === 'new' || !l.length ? null : c)); return; }
    root.classList.remove('solo'); rail.hidden = false; which = c.id; if (!c.weeks.flat().some((d) => d.key === day)) day = today();
    fill(main, h('div.head', l.length > 1 ? h('div.seg', l.map((x) => h('button', { 'aria-pressed': String(x === c), onclick: () => { which = x.id; again(); } }, x.name))) : h('h2', c.name), h('div.row', press('Change the week', () => { editing = 'this'; again(); }, 'quiet'), press('New', () => { editing = 'new'; again(); }, 'quiet'))),
      h('div.chart', h('div.chart-row.top', h('span'), DAYS.map((d) => h('span', d))), c.weeks.slice(0, Math.max(4, c.weeks.findLastIndex((w) => w.some((d) => d.state || d.note)) + 1)).map((w, i) => h(`div.chart-row${i ? '' : '.this'}`, h('span.wk', i ? 'Week of' : 'This week', h('b', date(w[0].key).toLocaleDateString([], { month: 'numeric', day: 'numeric' }))), w.map((d) => cell(c, d))))));
    fill(rail, detail(c)); if (typing || adding) { const e = document.getElementById(adding ? 'chart-step' : typing.id); if (e) { if (!adding) e.value = typing.value; e.focus(); if (typing && !adding) e.setSelectionRange(typing.at, typing.at); } adding = false; }
  }
  return { root, update: draw, enter() { day = today(); again(); }, saved(id) { which = id; editing = null; again(); } };
}
