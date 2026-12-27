// The School tab: classes on the left, the chosen one worked through on the right. Every sum comes from the app core
// (sidecar/grades.mjs); this only draws and asks. Text from the gradebook and Canvas goes in as text, never as markup.
import { markSVG } from './logo.js';

export function schoolView({ h, fill, press, sure, field, toggle, tell, toast, ago, getState }) {
  const LETTERS = ['A', 'B', 'C', 'D'], tone = (l) => ({ A: 'good', B: 'fine', C: 'warn', D: 'low', E: 'low', F: 'low' })[l?.[0]] ?? 'none';
  const left = h('div.school-main'), rail = h('div.rail'), root = h('div.view.split.school', left, rail);
  let page = 'grades', picked = null, draft = null, answers = {}, railKey = '';
  const seg = h('div.seg', [['grades', 'Grades'], ['advice', 'Recommendations'], ['work', 'Homework'], ['setup', 'Set up']].map(([k, t]) => h('button', { 'data-k': k, onclick: () => { page = k; draft = null; update(getState()); } }, t)));
  const meta = h('span.num'), body = h('div');
  left.append(h('div.head', seg, h('div.row', meta, press('Check now', () => { tell('refresh'); toast('Checking…'); }, 'quiet'))), body);

  /** Its percentage over time, on a fixed scale so two classes compare fairly. */
  function spark(hist) {
    if (hist.length < 2) return h('span.spark');
    const v = hist.map((x) => x[1]), lo = Math.min(60, ...v), hi = Math.max(100, ...v), W = 240, H = 40, x = (i) => (i / (v.length - 1)) * (W - 6) + 3, y = (n) => H - 3 - ((n - lo) / (hi - lo)) * (H - 6);
    const s = h('span.spark', { title: `${hist[0][0]}: ${v[0]}%, now ${v.at(-1)}%` });
    s.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="From ${Number(v[0])} to ${Number(v.at(-1))} percent"><polyline points="${v.map((n, i) => `${x(i).toFixed(1)},${y(n).toFixed(1)}`).join(' ')}" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="${x(v.length - 1).toFixed(1)}" cy="${y(v.at(-1)).toFixed(1)}" r="3" fill="currentColor"/></svg>`;
    return s;
  }
  const classRow = (c) => h(`button.class.${tone(c.letter)}`, { 'aria-pressed': String(c.id === picked), onclick: () => { picked = c.id; update(getState()); } },
    h('span.grade', c.letter ?? '–'), h('span.what', h('b', c.name), h('small', [c.teacher, c.next && c.pct != null ? `${c.next.gap} from ${/^[AEF]/.test(c.next.letter) ? 'an' : 'a'} ${c.next.letter}` : c.pct == null ? 'Nothing graded yet' : '', c.missing.length ? `${c.missing.length} missing` : ''].filter(Boolean).join(', '))), spark(c.history), h('span.pct', c.pct == null ? '' : `${c.pct}%`));

  function grades(s) {
    const sc = s.school;
    if (!sc.courses.length) return [h('div.hello', h('div.crest', { innerHTML: markSVG() }), h('h2', 'Your classes, watched over'), h('p', 'Sign in to Grade Melon and your grades show up here. I’ll tell you when something is posted, work out what you need on the next test, and pick what’s most worth redoing.'), sc.error ? h('p.err', sc.error) : null, h('div.row', press('Set it up', () => { page = 'setup'; update(getState()); }, 'solid'), press('Type a class in', () => { page = 'setup'; edit(null); }, 'quiet')))];
    return [sc.error ? h('p.err', sc.error) : null, h('div.classes', sc.courses.map(classRow)), soon(sc),
      h('div.row.wrap', press('Where should I put my effort?', () => tell('ask', { text: 'Look at all my grades and what is due, then tell me the two or three things most worth doing this week and why.' }), 'solid'), press('Add a class', () => { page = 'setup'; edit(null); }, 'quiet'))];
  }
  /** Under the classes: what's late and what's due next, so the first page answers "what do I do now". */
  function soon(sc) {
    if (!sc.canvas) return null; const now = Date.now(), l = sc.work.filter((w) => !w.done && (w.missing || w.due >= now || w.due != null)).sort((a, b) => Number(!!b.missing) - Number(!!a.missing) || (a.due ?? 9e15) - (b.due ?? 9e15)).slice(0, 6);
    return h('section.due-next', h('div.head', h('h2', 'Due next'), press('All homework', () => { page = 'work'; update(getState()); }, 'quiet')), l.length ? h('div.due-grid', l.map((w) => { const late = w.missing || w.due < now, days = w.due ? Math.round((new Date(w.due).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5) : null; return h(`div.due${late ? '.late' : ''}`, h('button.tick', { 'aria-label': `Clear ${w.name}`, title: 'Clear it from here', onclick: () => clear(w) }), h('div.what', h('b', w.name), h('small', w.course)), h('span.t', late ? 'Late' : days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : days < 7 ? new Date(w.due).toLocaleDateString([], { weekday: 'long' }) : new Date(w.due).toLocaleDateString([], { month: 'short', day: 'numeric' }))); })) : h('p.empty', 'Nothing due.'));
  }
  let showCleared = false; const clear = (w) => { tell('work_hide', { id: w.id }); toast(`Cleared ${w.name}. It’s under Cleared if you want it back.`); };
  function work(s) {
    const sc = s.school, now = Date.now(), open = sc.work.filter((w) => !w.done);
    if (!sc.canvas) return [h('p.empty', 'Link Canvas and everything due shows up here, sorted by day. ', press('Link it', () => { page = 'setup'; update(getState()); }, 'quiet'))];
    const day = (ms) => { const d = Math.round((new Date(ms).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5); return d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : new Date(ms).toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' }); };
    const groups = new Map(); const put = (k, w) => groups.set(k, [...(groups.get(k) ?? []), w]);
    for (const w of open.filter((x) => x.missing || (x.due != null && x.due < now))) put('Late or missing', w);
    for (const w of open.filter((x) => !x.missing && x.due >= now)) put(day(w.due), w);
    const row = (w) => h('div.item.gone-row', h('button.tick', { 'aria-label': `Clear ${w.name}`, title: 'Clear it from here', onclick: () => clear(w) }), h('span.t', w.due ? new Date(w.due).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ''), h('span.what', w.name, h('small', [w.course, w.points != null ? `${w.points} points` : ''].filter(Boolean).join(', '))), h('span.row', w.url ? press('Open', () => tell('link', { url: w.url }), 'quiet') : null, press('Remind me', () => { const d = new Date(Math.max(now + 36e5, (w.due ?? now) - 4 * 36e5)), p = (n) => String(n).padStart(2, '0'); tell('remind', { text: `${w.name}${w.course ? ` (${w.course})` : ''}`, due: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}` }); toast('I’ll remind you.'); }, 'quiet')));
    return [sc.workError ? h('p.err', sc.workError) : null, h('p.hint', { style: { margin: '0 0 14px' } }, 'Ticking one clears it from here only. Nothing changes in Canvas.'), groups.size ? [...groups].map(([k, l]) => h(`section.day-group${k === 'Late or missing' ? '.late' : ''}`, h('h3', k), l.map(row))) : h('p.empty', 'Nothing due in the next three weeks.'), sc.cleared.length ? h('details.cleared', { open: showCleared, ontoggle: (e) => { showCleared = e.target.open; } }, h('summary', `Cleared (${sc.cleared.length})`), sc.cleared.map((w) => h('div.item.two-col', h('span.what', w.name, h('small', w.course)), press('Bring back', () => tell('work_hide', { id: w.id, on: false }), 'quiet')))) : null];
  }

  // ---------- recommendations ----------
  function advice(s) {
    const l = s.school.courses.filter((c) => c.tips.length);
    if (!l.length) return [h('p.empty', 'Nothing to suggest yet. Once there are graded assignments, I’ll work out what’s most worth doing.')];
    return [h('p.lead', 'What I’d do, class by class, worked out from your own numbers. Press “Play it out” to try one and change the scores yourself.'), l.map((c) => h('section.advice', h('h3', c.name, h(`span.num.${tone(c.letter)}`, `${c.letter ?? ''} ${c.pct ?? ''}%`)), c.tips.map((t) => h('div.tip', h('div.what', h('b', t.title), h('p', t.text)), h(`div.move${t.up ? '.up' : ''}`, `${t.from}%`, h('span', '→'), h('b', `${t.to}% ${t.letter}`)), press('Play it out', () => play(c, t), t.up ? 'solid' : ''))))),
      h('div.row.wrap', press('Talk me through the whole plan', () => tell('ask', { text: 'Look at all my grades and what’s due, then walk me through the plan you’d follow this week, most valuable first, and why.' })))];
  }
  // Trying scores out: nothing here is saved or sent to school.
  let box = null; const boxRail = h('div.panel.sandbox'), boxPct = h('div.big-grade'), boxCats = h('div'), boxRows = h('div.worklist.tall'); let boxN = 0;
  const same = (c) => ({ scores: {}, adds: [], id: c.id });
  const ran = () => { if (box) tell('simulate', { id: box.id, n: ++boxN, play: { scores: box.scores, adds: box.adds } }); };
  function play(c, t = null) { picked = c.id; box = { ...same(c), ...structuredClone(t?.play ?? {}) }; box.scores ??= {}; box.adds ??= []; railKey = ''; drawBox(c); update(getState()); rail.scrollTo?.(0, 0); }
  function drawBox(c) {
    const n = (v, fn, label) => h('input', { type: 'number', min: 0, max: 1000, step: 'any', value: v ?? '', placeholder: '–', 'aria-label': label, oninput: (e) => { fn(e.target.value === '' ? null : Number(e.target.value)); ran(); } });
    const cats = c.weighted ? c.groups.map((g) => g.name) : [];
    fill(boxRows, box.adds.map((a, i) => h('div.try.new', h('span.what', a.name, cats.length ? h('select', { 'aria-label': 'Category', onchange: (e) => { a.cat = e.target.value; ran(); } }, cats.map((k) => h('option', { value: k, selected: k === a.cat }, k))) : null), n(a.got, (v) => { a.got = v ?? 0; }, 'Score'), h('span', '/'), n(a.of, (v) => { a.of = v ?? 0; }, 'Out of'), h('button.btn.quiet', { 'aria-label': 'Take it out', onclick: () => { box.adds.splice(i, 1); drawBox(c); } }, '×'))),
      c.items.filter((i) => i.of > 0).sort((a, b) => Number(Object.hasOwn(box.scores, b.id)) - Number(Object.hasOwn(box.scores, a.id))).map((i) => { const row = h(`div.try${Object.hasOwn(box.scores, i.id) ? '.new' : ''}`, h('span.what', i.name, h('small', [i.cat, i.missing ? 'missing' : ''].filter(Boolean).join(', '))), n(Object.hasOwn(box.scores, i.id) ? box.scores[i.id] : i.got, (v) => { if (v == null || v === i.got) delete box.scores[i.id]; else box.scores[i.id] = v; row.classList.toggle('new', Object.hasOwn(box.scores, i.id)); }, `Score on ${i.name}`), h('span', '/'), h('span.num', i.of), h('span')); return row; }));
    fill(boxRail, h('div.head', h('h2', `Playing out ${c.name}`), press('Close', () => { box = null; railKey = ''; update(getState()); }, 'quiet')), h('p.hint', `It’s ${c.pct ?? '–'}% now. Change any score and see what happens. Nothing is saved.`), boxPct, boxCats, h('div.row.wrap', press('Add an assignment', () => { box.adds.push({ name: `New one ${box.adds.length + 1}`, cat: cats[0] ?? null, got: 45, of: 50 }); drawBox(c); }), press('Start over', () => { box = same(c); drawBox(c); }, 'quiet')), boxRows);
    ran();
  }

  // ---------- one class ----------
  const pts = h('input', { type: 'number', min: 1, max: 1000, value: 50, 'aria-label': 'Points it’s worth' }), kind = h('select', { 'aria-label': 'Category' }), aim = h('select', { 'aria-label': 'Grade to reach' }, LETTERS.map((l) => h('option', { value: l }, l))), got = h('input', { type: 'number', min: 0, max: 1000, placeholder: '43', 'aria-label': 'Score' }), needOut = h('p.answer', { role: 'status' }), ifOut = h('p.answer', { role: 'status' });
  const askNeed = () => { if (picked && Number(pts.value) > 0) tell('need', { id: picked, points: Number(pts.value), category: kind.value, target: aim.value }); }, askIf = () => { if (picked && got.value !== '' && Number(pts.value) > 0) tell('what_if', { id: picked, score: Number(got.value), points: Number(pts.value), category: kind.value }); else ifOut.textContent = ''; };
  for (const e of [pts, kind, aim, got]) e.addEventListener('input', () => { askNeed(); askIf(); });
  const calc = h('div.panel', h('div.head', h('h2', 'What do I need?')), h('div.calc', field('Points it’s worth', pts), field('Counts as', kind), field('To reach', aim)), needOut, h('div.calc.two', field('What if I get', got), ifOut));
  function detail(s) {
    const c = s.school.courses.find((x) => x.id === picked);
    if (!c) return fill(rail, h('p.empty', 'Pick a class.'));
    if (box) { if (box.id === c.id) { if (rail.firstChild !== boxRail) fill(rail, boxRail); return; } box = null; }
    const k = JSON.stringify(c); if (k === railKey && calc.isConnected) return; const first = !railKey.startsWith(`{"id":${JSON.stringify(c.id)}`); railKey = k;
    const cats = c.weighted ? c.groups.map((g) => g.name) : ['']; if (first || kind.options.length !== cats.length) { fill(kind, cats.map((n) => h('option', { value: n }, n || 'All work'))); aim.value = LETTERS.includes(c.target) ? c.target : c.next?.letter && LETTERS.includes(c.next.letter) ? c.next.letter : 'A'; got.value = ''; needOut.textContent = ifOut.textContent = ''; }
    fill(rail, h('div.panel', h('div.head', h('h2', c.name), h('span.num', [s.school.period, c.period ? `period ${c.period}` : ''].filter(Boolean).join(', '))), h(`div.big-grade.${tone(c.letter)}`, h('b', c.letter ?? '–'), h('span', c.pct == null ? 'Nothing graded' : `${c.pct}%`)),
      c.groups.map((g) => h('div.cat', h('div.row', h('span.grow', g.name, c.weighted ? h('small', `${g.weight}%`) : null), h('span.num', g.pct == null ? 'nothing yet' : `${g.pct}%`)), h('div.track', h('i', { style: { width: `${Math.max(0, Math.min(100, g.pct ?? 0))}%` } })))),
      c.off ? h('p.hint', `My sums make it ${c.est}%, so your school counts something I can’t see. Take the answers below as close, not exact.`) : null,
      h('div.row', press('Play with my scores', () => play(c))), c.manual ? h('div.row', press('Edit', () => { page = 'setup'; edit(c); }, 'quiet'), sure('Remove', () => { picked = null; tell('course_remove', { id: c.id }); })) : null),
    calc,
    h('div.panel', h('div.head', h('h2', 'Worth redoing'), h('span.num', 'if redone to 90%')), c.redo.length ? c.redo.map((r) => h('div.item.two-col', h('span.what', r.name, h('small', `${r.got} of ${r.of}${r.redo ? ', open to a redo' : ''}`)), h('span.t', `+${r.gain}%`))) : h('p.empty', c.pct == null ? 'Nothing graded yet.' : 'Nothing would move it much.'), c.items.length ? press('Make me a plan', () => tell('ask', { text: `Look at my grades in ${c.name} and make me a short plan to bring it up: what to redo first, what to ask the teacher, and what score I need next.` })) : null),
    c.items.length ? h('div.panel', h('div.head', h('h2', 'Work')), h('div.worklist', c.items.map((i) => h('div.item.two-col', h('span.what', i.name, h('small', [i.cat, i.missing ? 'missing' : '', i.counts === false ? 'doesn’t count' : ''].filter(Boolean).join(', '))), h(`span.t${i.missing ? '.late' : ''}`, i.got == null ? `–/${i.of ?? '–'}` : `${i.got}/${i.of}`))))) : null);
    askNeed();
  }

  // ---------- set up ----------
  const site = h('input', { type: 'text', value: 'https://www.grademelon.org/login', autocomplete: 'off' }), chost = h('input', { type: 'text', placeholder: 'yourschool.instructure.com', autocomplete: 'off' }), token = h('input', { type: 'password', autocomplete: 'off' }), rules = h('textarea', { rows: 4, maxLength: 1200, placeholder: 'Two reassessments each quarter, only on work marked R…', 'aria-label': 'Your school’s rules' });
  const svForm = h('form.stack', { onsubmit: (e) => { e.preventDefault(); tell('grades_link', { url: site.value }); } }, h('p.hint', 'Opens Grade Melon in its own window. Sign in there the way you normally do; your grades land here as they load, and you can close it.'), field('Address', site), h('div.row', h('button.btn.solid', { type: 'submit' }, 'Open Grade Melon')), h('p.hint', 'I never see that password. Grade Melon’s own server does, as it does whenever you use it. If you host your own copy, put its address here.'));
  const cvForm = h('form.stack', { onsubmit: (e) => { e.preventDefault(); tell('canvas_link', { host: chost.value, token: token.value }); token.value = ''; } }, field('Canvas address', chost), field('Access token', token), h('div.row', h('button.btn.solid', { type: 'submit' }, 'Link Canvas')), h('p.hint', 'In Canvas: Account, Settings, then “New Access Token”. Some schools hide that button. If yours does, link the Canvas calendar feed under Settings instead.'));
  const svBox = h('div'), cvBox = h('div'), alerts = h('div'), roundRow = h('div'), editor = h('div');
  const setupRoot = h('div.set', h('div.panel', h('div.head', h('h2', 'Grades')), svBox), h('div.panel', h('div.head', h('h2', 'Homework')), cvBox), h('div.panel', h('div.head', h('h2', 'How it works')), alerts, roundRow),
    h('div.panel', h('div.head', h('h2', 'Your school’s rules')), h('p.hint', { style: { 'margin-bottom': '10px' } }, 'Anything I should know before giving advice, like how many redos you get.'), rules, h('div.row', { style: { 'margin-top': '10px' } }, press('Save', () => { tell('school_rules', { text: rules.value }); toast('Noted.'); }))),
    h('div.panel', h('div.head', h('h2', 'Can’t sign in there?')), h('p.hint', 'If Grade Melon won’t take your sign-in, type your classes in, or open your grades in the browser and ask me to read them in.'), h('div.row.wrap', { style: { 'margin-top': '12px' } }, press('Type a class in', () => edit(null)), press('Read my open page', () => tell('ask', { text: 'My grades page is open in my browser. Read it and save each class with its categories, weights and assignments on the School tab.' }), 'quiet'))));
  function setup(s) {
    const sc = s.school;
    if (sc.melon?.ok) fill(svBox, h('div.item.two-col', h('span.what', sc.melon.host, h('small', sc.at ? `Checked ${ago(sc.at)}` : 'Waiting for your grades…')), sure('Forget it', () => tell('grades_unlink'))), sc.error ? h('p.err', sc.error) : null, h('div.row', press(sc.error ? 'Sign in again' : 'Open it', () => tell('grades_link', { url: sc.melon.url }), sc.error ? 'solid' : 'quiet'))); else if (svBox.firstChild !== svForm) fill(svBox, svForm);
    if (sc.canvas) fill(cvBox, h('div.item.two-col', h('span.what', sc.canvas.host, h('small', sc.workError ?? (sc.workAt ? `Checked ${ago(sc.workAt)}` : 'Checking…'))), sure('Unlink', () => tell('canvas_unlink')))); else if (cvBox.firstChild !== cvForm) fill(cvBox, cvForm);
    fill(alerts, h('div.opt', h('span', 'Tell me about new grades', h('small', 'Checked every few hours. Said once, when you’re not busy.')), toggle('Tell me about new grades', s.settings.gradeAlerts, (v) => tell('set', { key: 'gradeAlerts', value: v }))));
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
    const solo = !(page === 'grades' || (page === 'advice' && box)) || !sc.courses.length; root.classList.toggle('solo', solo); rail.hidden = solo;
    if (page === 'setup') { const [a, b] = setup(s); if (body.firstChild !== a || body.lastChild !== b) fill(body, a, b); } else fill(body, page === 'work' ? work(s) : page === 'advice' ? advice(s) : grades(s));
    if (!solo) detail(s);
  }
  return { root, update, enter() { railKey = ''; if (getState()) update(getState()); },
    hear(m) { if (m.kind === 'simulate') { if (!box || m.id !== box.id || m.n !== boxN || !m.r) return; boxPct.className = `big-grade ${tone(m.r.letter)}`; fill(boxPct, h('b', m.r.letter ?? '–'), h('span', m.r.pct == null ? 'nothing graded' : `${m.r.pct}%`)); fill(boxCats, m.r.groups.map((g) => h('div.cat', h('div.row', h('span.grow', g.name), h('span.num', g.pct == null ? 'nothing yet' : `${Math.round(g.pct * 10) / 10}%`)), h('div.track', h('i', { style: { width: `${Math.max(0, Math.min(100, g.pct ?? 0))}%` } }))))); return; }
      if (m.id !== picked) return; const out = m.kind === 'need' ? needOut : ifOut; out.classList.toggle('err', !!m.bad); out.classList.toggle('no', m.r?.state === 'out'); out.textContent = m.text ?? (m.r ? `${m.r.then}%, ${/^[AEF]/.test(m.r.letter) ? 'an' : 'a'} ${m.r.letter}` : ''); } };
}
