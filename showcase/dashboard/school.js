// The School tab: classes on the left, the chosen one worked through on the right. Every sum comes from the app core
// (sidecar/grades.mjs); this only draws and asks. Text from the gradebook and Canvas goes in as text, never as markup.
import { markSVG } from './logo.js';

export function schoolView({ h, fill, press, sure, field, toggle, tell, toast, ago, getState }) {
  const LETTERS = ['A', 'B', 'C', 'D'], tone = (l) => ({ A: 'good', B: 'fine', C: 'warn', D: 'low', E: 'low', F: 'low' })[l?.[0]] ?? 'none';
  const left = h('div.school-main'), rail = h('div.rail'), root = h('div.view.split.school', left, rail);
  let page = 'grades', picked = null, draft = null, answers = {}, railKey = '';
  const seg = h('div.seg', [['grades', 'Grades'], ['work', 'Homework'], ['setup', 'Set up']].map(([k, t]) => h('button', { 'data-k': k, onclick: () => { page = k; draft = null; update(getState()); } }, t)));
  const meta = h('span.num'), body = h('div');
  left.append(h('div.head', seg, h('div.row', meta, press('Check now', () => { tell('refresh'); toast('Checking…'); }, 'quiet'))), body);

  /** Its percentage over time, on a fixed scale so two classes compare fairly. */
  function spark(hist) {
    if (hist.length < 2) return h('span.spark');
    const v = hist.map((x) => x[1]), lo = Math.min(60, ...v), hi = Math.max(100, ...v), W = 120, H = 30, x = (i) => (i / (v.length - 1)) * (W - 6) + 3, y = (n) => H - 3 - ((n - lo) / (hi - lo)) * (H - 6);
    const s = h('span.spark', { title: `${hist[0][0]}: ${v[0]}%, now ${v.at(-1)}%` });
    s.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="From ${Number(v[0])} to ${Number(v.at(-1))} percent"><polyline points="${v.map((n, i) => `${x(i).toFixed(1)},${y(n).toFixed(1)}`).join(' ')}" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="${x(v.length - 1).toFixed(1)}" cy="${y(v.at(-1)).toFixed(1)}" r="3" fill="currentColor"/></svg>`;
    return s;
  }
  const classRow = (c) => h(`button.class.${tone(c.letter)}`, { 'aria-pressed': String(c.id === picked), onclick: () => { picked = c.id; update(getState()); } },
    h('span.grade', c.letter ?? '–'), h('span.what', h('b', c.name), h('small', [c.teacher, c.next && c.pct != null ? `${c.next.gap} from ${/^[AEF]/.test(c.next.letter) ? 'an' : 'a'} ${c.next.letter}` : c.pct == null ? 'Nothing graded yet' : '', c.missing.length ? `${c.missing.length} missing` : ''].filter(Boolean).join(', '))), spark(c.history), h('span.pct', c.pct == null ? '' : `${c.pct}%`));

  function grades(s) {
    const sc = s.school;
    if (!sc.courses.length) return [h('div.hello', h('div.crest', { innerHTML: markSVG() }), h('h2', 'Your classes, watched over'), h('p', 'Sign in to StudentVUE and your grades show up here. I’ll tell you when something is posted, work out what you need on the next test, and pick what’s most worth redoing.'), sc.error ? h('p.err', sc.error) : null, h('div.row', press('Set it up', () => { page = 'setup'; update(getState()); }, 'solid'), press('Type a class in', () => { page = 'setup'; edit(null); }, 'quiet')))];
    return [sc.error ? h('p.err', sc.error) : null, h('div.classes', sc.courses.map(classRow)),
      h('div.row.wrap', press('Where should I put my effort?', () => tell('ask', { text: 'Look at all my grades and what is due, then tell me the two or three things most worth doing this week and why.' }), 'solid'), press('Add a class', () => { page = 'setup'; edit(null); }, 'quiet'))];
  }
  function work(s) {
    const sc = s.school, now = Date.now(), open = sc.work.filter((w) => !w.done);
    if (!sc.canvas) return [h('p.empty', 'Link Canvas and everything due shows up here, sorted by day. ', press('Link it', () => { page = 'setup'; update(getState()); }, 'quiet'))];
    const day = (ms) => { const d = Math.round((new Date(ms).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5); return d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : new Date(ms).toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' }); };
    const groups = new Map(); const put = (k, w) => groups.set(k, [...(groups.get(k) ?? []), w]);
    for (const w of open.filter((x) => x.missing || (x.due != null && x.due < now))) put('Late or missing', w);
    for (const w of open.filter((x) => !x.missing && x.due >= now)) put(day(w.due), w);
    const row = (w) => h('div.item', h('span.t', w.due ? new Date(w.due).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ''), h('span.what', w.name, h('small', [w.course, w.points != null ? `${w.points} points` : ''].filter(Boolean).join(', '))), h('span.row', w.url ? press('Open', () => tell('link', { url: w.url }), 'quiet') : null, press('Remind me', () => { const d = new Date(Math.max(now + 36e5, (w.due ?? now) - 4 * 36e5)), p = (n) => String(n).padStart(2, '0'); tell('remind', { text: `${w.name}${w.course ? ` (${w.course})` : ''}`, due: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}` }); toast('I’ll remind you.'); }, 'quiet')));
    return [sc.workError ? h('p.err', sc.workError) : null, groups.size ? [...groups].map(([k, l]) => h(`section.day-group${k === 'Late or missing' ? '.late' : ''}`, h('h3', k), l.map(row))) : h('p.empty', 'Nothing due in the next three weeks.')];
  }

  // ---------- one class ----------
  const pts = h('input', { type: 'number', min: 1, max: 1000, value: 50, 'aria-label': 'Points it’s worth' }), kind = h('select', { 'aria-label': 'Category' }), aim = h('select', { 'aria-label': 'Grade to reach' }, LETTERS.map((l) => h('option', { value: l }, l))), got = h('input', { type: 'number', min: 0, max: 1000, placeholder: '43', 'aria-label': 'Score' }), needOut = h('p.answer', { role: 'status' }), ifOut = h('p.answer', { role: 'status' });
  const askNeed = () => { if (picked && Number(pts.value) > 0) tell('need', { id: picked, points: Number(pts.value), category: kind.value, target: aim.value }); }, askIf = () => { if (picked && got.value !== '' && Number(pts.value) > 0) tell('what_if', { id: picked, score: Number(got.value), points: Number(pts.value), category: kind.value }); else ifOut.textContent = ''; };
  for (const e of [pts, kind, aim, got]) e.addEventListener('input', () => { askNeed(); askIf(); });
  const calc = h('div.panel', h('div.head', h('h2', 'What do I need?')), h('div.calc', field('Points it’s worth', pts), field('Counts as', kind), field('To reach', aim)), needOut, h('div.calc.two', field('What if I get', got), ifOut));
  function detail(s) {
    const c = s.school.courses.find((x) => x.id === picked);
    if (!c) return fill(rail, h('p.empty', 'Pick a class.'));
    const k = JSON.stringify(c); if (k === railKey && calc.isConnected) return; const first = !railKey.startsWith(`{"id":${JSON.stringify(c.id)}`); railKey = k;
    const cats = c.weighted ? c.groups.map((g) => g.name) : ['']; if (first || kind.options.length !== cats.length) { fill(kind, cats.map((n) => h('option', { value: n }, n || 'All work'))); aim.value = LETTERS.includes(c.target) ? c.target : c.next?.letter && LETTERS.includes(c.next.letter) ? c.next.letter : 'A'; got.value = ''; needOut.textContent = ifOut.textContent = ''; }
    fill(rail, h('div.panel', h('div.head', h('h2', c.name), h('span.num', [s.school.period, c.period ? `period ${c.period}` : ''].filter(Boolean).join(', '))), h(`div.big-grade.${tone(c.letter)}`, h('b', c.letter ?? '–'), h('span', c.pct == null ? 'Nothing graded' : `${c.pct}%`)),
      c.groups.map((g) => h('div.cat', h('div.row', h('span.grow', g.name, c.weighted ? h('small', `${g.weight}%`) : null), h('span.num', g.pct == null ? 'nothing yet' : `${g.pct}%`)), h('div.track', h('i', { style: { width: `${Math.max(0, Math.min(100, g.pct ?? 0))}%` } })))),
      c.off ? h('p.hint', `My sums make it ${c.est}%, so your school counts something I can’t see. Take the answers below as close, not exact.`) : null,
      c.manual ? h('div.row', press('Edit', () => { page = 'setup'; edit(c); }, 'quiet'), sure('Remove', () => { picked = null; tell('course_remove', { id: c.id }); })) : null),
    calc,
    h('div.panel', h('div.head', h('h2', 'Worth redoing'), h('span.num', 'if redone to 90%')), c.redo.length ? c.redo.map((r) => h('div.item.two-col', h('span.what', r.name, h('small', `${r.got} of ${r.of}${r.redo ? ', open to a redo' : ''}`)), h('span.t', `+${r.gain}%`))) : h('p.empty', c.pct == null ? 'Nothing graded yet.' : 'Nothing would move it much.'), c.items.length ? press('Make me a plan', () => tell('ask', { text: `Look at my grades in ${c.name} and make me a short plan to bring it up: what to redo first, what to ask the teacher, and what score I need next.` })) : null),
    c.items.length ? h('div.panel', h('div.head', h('h2', 'Work')), h('div.worklist', c.items.map((i) => h('div.item.two-col', h('span.what', i.name, h('small', [i.cat, i.missing ? 'missing' : '', i.counts === false ? 'doesn’t count' : ''].filter(Boolean).join(', '))), h(`span.t${i.missing ? '.late' : ''}`, i.got == null ? `–/${i.of ?? '–'}` : `${i.got}/${i.of}`))))) : null);
    askNeed();
  }

  // ---------- set up ----------
  const host = h('input', { type: 'text', placeholder: 'the address of its sign-in page', autocomplete: 'off' }), user = h('input', { type: 'text', placeholder: 'the username you use there', autocomplete: 'off' }), pass = h('input', { type: 'password', autocomplete: 'off' }), chost = h('input', { type: 'text', placeholder: 'yourschool.instructure.com', autocomplete: 'off' }), token = h('input', { type: 'password', autocomplete: 'off' }), rules = h('textarea', { rows: 4, maxLength: 1200, placeholder: 'Two reassessments each quarter, only on work marked R…', 'aria-label': 'Your school’s rules' });
  const svForm = h('form.stack', { onsubmit: (e) => { e.preventDefault(); tell('grades_link', { host: host.value, user: user.value, pass: pass.value }); pass.value = ''; } }, field('StudentVUE address', host), field('Username', user), field('Password', pass), h('div.row', h('button.btn.solid', { type: 'submit' }, 'Sign in')), h('p.hint', 'Your password goes only to that address, and is kept in Windows’ encrypted store. I can only look: nothing there can be changed from here.'));
  const cvForm = h('form.stack', { onsubmit: (e) => { e.preventDefault(); tell('canvas_link', { host: chost.value, token: token.value }); token.value = ''; } }, field('Canvas address', chost), field('Access token', token), h('div.row', h('button.btn.solid', { type: 'submit' }, 'Link Canvas')), h('p.hint', 'In Canvas: Account, Settings, then “New Access Token”. Some schools hide that button. If yours does, link the Canvas calendar feed under Settings instead.'));
  const svBox = h('div'), cvBox = h('div'), alerts = h('div'), roundRow = h('div'), editor = h('div');
  const setupRoot = h('div.set', h('div.panel', h('div.head', h('h2', 'Grades')), svBox), h('div.panel', h('div.head', h('h2', 'Homework')), cvBox), h('div.panel', h('div.head', h('h2', 'How it works')), alerts, roundRow),
    h('div.panel', h('div.head', h('h2', 'Your school’s rules')), h('p.hint', { style: { 'margin-bottom': '10px' } }, 'Anything I should know before giving advice, like how many redos you get.'), rules, h('div.row', { style: { 'margin-top': '10px' } }, press('Save', () => { tell('school_rules', { text: rules.value }); toast('Noted.'); }))),
    h('div.panel', h('div.head', h('h2', 'No StudentVUE sign-in?')), h('p.hint', 'Some schools only allow “Sign in with Google” there, which I can’t use. Type your classes in, or open your grades in the browser and ask me to read them in.'), h('div.row.wrap', { style: { 'margin-top': '12px' } }, press('Type a class in', () => edit(null)), press('Read my open page', () => tell('ask', { text: 'My grades page is open in my browser. Read it and save each class with its categories, weights and assignments on the School tab.' }), 'quiet'))));
  function setup(s) {
    const sc = s.school;
    if (sc.sv) fill(svBox, h('div.item.two-col', h('span.what', sc.sv.user, h('small', sc.error ?? `${sc.sv.host}, ${sc.at ? `checked ${ago(sc.at)}` : 'checking…'}`)), sure('Sign out', () => tell('grades_unlink'))), sc.error ? svForm : null); else if (svBox.firstChild !== svForm) fill(svBox, svForm);
    if (sc.canvas) fill(cvBox, h('div.item.two-col', h('span.what', sc.canvas.host, h('small', sc.workError ?? (sc.workAt ? `Checked ${ago(sc.workAt)}` : 'Checking…'))), sure('Unlink', () => tell('canvas_unlink')))); else if (cvBox.firstChild !== cvForm) fill(cvBox, cvForm);
    fill(alerts, h('div.opt', h('span', 'Tell me about new grades', h('small', 'Checked every hour. Said once, when you’re not busy.')), toggle('Tell me about new grades', s.settings.gradeAlerts, (v) => tell('set', { key: 'gradeAlerts', value: v }))));
    fill(roundRow, h('div.opt', h('span', 'My school rounds up', h('small', 'Counts 89.5 as an A.')), toggle('My school rounds up', s.settings.roundUp, (v) => tell('set', { key: 'roundUp', value: v }))));
    if (document.activeElement !== rules) rules.value = sc.rules;
    return [editor, setupRoot];
  }
  function edit(c) {
    draft = c ? { id: c.id, name: c.name, pct: c.items.length ? '' : c.pct ?? '', cats: c.weighted ? c.groups.map((g) => ({ name: g.name, weight: g.weight })) : [], items: c.items.map((i) => ({ id: i.id, name: i.name, cat: i.cat, got: i.got ?? '', of: i.of })) } : { name: '', pct: '', cats: [{ name: '', weight: 90 }, { name: '', weight: 10 }], items: [] };
    const cats = h('div.steps'), items = h('div.steps'), inp = (o, k, ph, type = 'text') => h('input', { type, value: o[k] ?? '', placeholder: ph, 'aria-label': ph, oninput: (e) => { o[k] = e.target.value; } });
    const drawCats = () => fill(cats, draft.cats.map((x, i) => h('div.trio', inp(x, 'name', 'Category, like All Tasks'), inp(x, 'weight', '%', 'number'), press('Remove', () => { draft.cats.splice(i, 1); drawCats(); drawItems(); }, 'quiet'))));
    const drawItems = () => fill(items, draft.items.map((x, i) => h('div.trio.wide', inp(x, 'name', 'Assignment'), h('select', { 'aria-label': 'Category', onchange: (e) => { x.cat = e.target.value; } }, draft.cats.filter((k) => k.name).map((k) => h('option', { value: k.name, selected: k.name === x.cat }, k.name))), inp(x, 'got', 'Score', 'number'), inp(x, 'of', 'Out of', 'number'), press('Remove', () => { draft.items.splice(i, 1); drawItems(); }, 'quiet'))));
    drawCats(); drawItems(); update(getState());
    fill(editor, h('div.panel', { style: { 'margin-bottom': '18px' } }, h('div.head', h('h2', c ? `Edit ${c.name}` : 'A class')), h('div.row.wrap', h('div.grow', field('Name', inp(draft, 'name', 'AP Government'))), h('div', { style: { width: '150px' } }, field('Now, in %', inp(draft, 'pct', '88.4', 'number')))), h('h3', { style: { margin: '16px 0 0' } }, 'Categories and what each counts for'), cats, press('Add a category', () => { draft.cats.push({ name: '', weight: 0 }); drawCats(); }, 'quiet'),
      h('h3', { style: { margin: '16px 0 0' } }, 'Assignments (with these, the percentage is worked out)'), items, press('Add an assignment', () => { draft.items.push({ name: '', cat: draft.cats.find((k) => k.name)?.name ?? '', got: '', of: '' }); drawItems(); }, 'quiet'),
      h('div.row', { style: { 'margin-top': '14px' } }, h('span.grow'), press('Cancel', () => { draft = null; fill(editor); page = 'grades'; update(getState()); }, 'quiet'), press('Save class', () => { if (!draft.name.trim()) return toast('Give the class a name.', true); for (const i of draft.items) i.cat ||= draft.cats.find((k) => k.name)?.name ?? ''; tell('course_save', { ...draft, cats: draft.cats.filter((k) => k.name) }); draft = null; fill(editor); page = 'grades'; update(getState()); }, 'solid'))));
    left.scrollTo?.(0, 0);
  }
  function update(s) {
    if (!s) return; const sc = s.school;
    for (const b of seg.children) b.setAttribute('aria-pressed', String(b.dataset.k === page));
    meta.textContent = sc.busy ? 'Checking…' : sc.at ? `${sc.period ? `${sc.period}, ` : ''}checked ${ago(sc.at)}` : '';
    if (!sc.courses.some((c) => c.id === picked)) picked = sc.courses[0]?.id ?? null;
    const solo = page !== 'grades' || !sc.courses.length; root.classList.toggle('solo', solo); rail.hidden = solo;
    if (page === 'setup') { const [a, b] = setup(s); if (body.firstChild !== a || body.lastChild !== b) fill(body, a, b); } else fill(body, page === 'work' ? work(s) : grades(s));
    if (!solo) detail(s);
  }
  return { root, update, enter() { railKey = ''; if (getState()) update(getState()); },
    hear(m) { if (m.id !== picked) return; const out = m.kind === 'need' ? needOut : ifOut; out.classList.toggle('err', !!m.bad); out.classList.toggle('no', m.r?.state === 'out'); out.textContent = m.text ?? (m.r ? `${m.r.then}%, ${/^[AEF]/.test(m.r.letter) ? 'an' : 'a'} ${m.r.letter}` : ''); } };
}
