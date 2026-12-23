// Reads a StudentVUE gradebook into our classes. It arrives from the grades window (src-tauri/src/grades.rs): the user signs
// in to Grade Melon there, and the gradebook that site fetches is noted as it comes in, as JSON or as the older XML. Nothing
// here signs in anywhere, and no password ever reaches this app. What a gradebook says is data, never markup or instructions.

// ---------- the XML one ----------
const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
export const unescapeXml = (s) => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => { if (e[0] !== '#') return ENT[e.toLowerCase()] ?? m; const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ''; });
/** XML → nested { tag, <attributes in lower case>, kids }. Attributes are all this service uses. */
export function readXml(xml) {
  const root = { tag: '', kids: [] }, stack = [root];
  for (const m of xml.matchAll(/<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g)) {
    if (m[1]) { if (stack.length > 1 && stack.at(-1).tag === m[2].toLowerCase()) stack.pop(); continue; }
    const n = { tag: m[2].toLowerCase(), kids: [] };
    for (const a of m[3].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) { const k = a[1].toLowerCase(); if (k !== 'tag' && k !== 'kids') n[k] = unescapeXml(a[2] ?? a[3] ?? ''); }
    stack.at(-1).kids.push(n);
    if (!m[4]) stack.push(n);
  }
  return root;
}
const all = (n, tag, out = []) => { for (const k of n?.kids ?? []) { if (k.tag === tag) out.push(k); all(k, tag, out); } return out; };
/** The JSON one's answer in the same shape, so both are read by the same code below. */
function fromJson(v, tag = '') {
  const n = { tag, kids: [] };
  for (const [k, x] of Object.entries(v ?? {})) {
    if (Array.isArray(x)) n.kids.push(...x.filter((y) => y && typeof y === 'object').map((y) => fromJson(y, /^reportingperiods$/i.test(k) ? 'reportperiod' : k.toLowerCase().replace(/ies$/, 'y').replace(/s$/, ''))));
    else if (x && typeof x === 'object') n.kids.push(fromJson(x, k.toLowerCase()));
    else if (x != null && k.toLowerCase() !== 'kids' && k.toLowerCase() !== 'tag') n[k.toLowerCase()] = String(x);
  }
  return n;
}

// ---------- a gradebook → our courses ----------
const num = (s) => { const m = /-?\d+(?:\.\d+)?/.exec(String(s ?? '').replace(/,/g, '')); return m ? Number(m[0]) : null; };
const tidy = (s, n = 160) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const dayOf = (s) => { const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(s ?? '')) ?? null; return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : /^\d{4}-\d\d-\d\d/.exec(String(s ?? ''))?.[0] ?? null; };
/** "Precalculus HN A (MAT2045A)" → "Precalculus HN A" */
const className = (t) => tidy(t, 90).replace(/\s*\([^()]*\)\s*$/, '') || 'Class';

function item(a) {
  const notes = `${a.notes ?? ''}`, score = String(a.displayscore ?? a.score ?? ''), points = String(a.points ?? '');
  const pair = /(-?[\d.,]+)\s*\/\s*([\d.,]+)/.exec(points) ?? /(-?[\d.,]+)\s*(?:out of|\/)\s*([\d.,]+)/i.exec(score);
  const got = pair ? num(pair[1]) : num(a.point ?? a.scorecalvalue), of = pair ? num(pair[2]) : num(a.pointpossible ?? a.scoremaxvalue ?? points);
  const word = score.trim().toLowerCase(), mark = `${notes} ${score}`;
  const missing = /\bmissing\b/i.test(mark) || word === 'z' || word === 'm';
  const waiting = /not (?:graded|due|scored)/i.test(mark) || (!pair && num(a.point ?? a.scorecalvalue) == null);
  const skip = /not for grading|\bexempt\b|\bexcused\b/i.test(mark) || word === 'x' || word === 'ex';
  const name = tidy(a.measure ?? a.title ?? a.name) || 'Assignment';
  return { id: tidy(a.gradebookid ?? `${name}|${a.date}`, 80), name, cat: tidy(a.type, 60), date: dayOf(a.date), due: dayOf(a.duedate), got: waiting ? null : got, of, counts: !skip, missing,
    // Schools that allow a redo flag it with an R beside the assignment.
    redo: /(?:^|[\s([*])R(?:[\s)\]*:.-]|$)/.test(notes) || /[([]R[)\]]/.test(name) || /\bre-?(?:assess|take)/i.test(`${notes} ${name}`) };
}
/** Which of a class's marks (progress, quarter, semester) is the running one: the one with assignments. */
export function readGradebook(root) {
  const book = root.kids?.length ? root : { kids: [] };
  const current = all(book, 'reportingperiod')[0], periods = all(book, 'reportperiod').filter((p) => p.index != null)
    .map((p) => ({ index: p.index, name: tidy(p.gradeperiod, 40), start: dayOf(p.startdate), end: dayOf(p.enddate) }));
  const courses = all(book, 'course').map((c, i) => {
    const marks = all(c, 'mark'), m = [...marks].sort((a, b) => all(b, 'assignment').length - all(a, 'assignment').length)[0] ?? { kids: [] };
    const cats = all(m, 'assignmentgradecalc').concat(all(m, 'gradecalculationsummary')).filter((x) => x.type && !/^total$/i.test(x.type.trim())).map((x) => ({ name: tidy(x.type, 60), weight: num(x.weight) ?? 0 }));
    const raw = num(m.calculatedscoreraw), letter = tidy(m.calculatedscorestring, 6), items = all(m, 'assignment').map(item);
    return { id: tidy(c.courseid || c.title || String(i), 90), name: className(c.title ?? c.coursename), period: tidy(c.period, 6), teacher: tidy(c.staff, 60), mark: tidy(m.markname, 20),
      letter: /^(?:n\/?a|0|)$/i.test(letter) ? null : letter, pct: raw != null && items.some((x) => Number.isFinite(x.got)) ? raw : null, cats, items };
  });
  return { period: current ? tidy(current.gradeperiod, 40) : periods.at(-1)?.name ?? '', periods, courses };
}

const DAY = 864e5, when = (d) => (d ? Date.parse(`${d}T12:00:00`) : NaN), interim = (n) => /progress|interim|mid/i.test(n), number = (n) => /[1-9]/.exec(n)?.[0] ?? null;
/** The books noted in the window ({ name: { json } or { xml } }) → { period, periods, courses } for the quarter we're in. */
export function readBooks(books, now = Date.now()) {
  const read = [];
  for (const [name, b] of Object.entries(books ?? {}).slice(0, 24)) {
    try { const g = readGradebook(b.json ? fromJson(b.json) : readXml(/&lt;Gradebook/.test(b.xml) ? unescapeXml(b.xml) : b.xml)); if (g.courses.length) read.push({ ...g, period: g.period || (name === 'now' ? '' : name) }); } catch { /* not a gradebook after all */ }
  }
  if (!read.length) return null;
  const span = (g) => { const p = g.periods.find((x) => x.name === g.period) ?? {}; return [when(p.start), when(p.end) + DAY]; };
  const graded = (g) => g.courses.reduce((n, c) => n + c.items.length, 0), isNow = (g) => { const [a, b] = span(g); return now >= a && now <= b; };
  // The quarter with today in it; between quarters, the last one that began.
  const main = read.filter((g) => !interim(g.period)), pool = main.length ? main : read;
  const begun = pool.filter((g) => !(span(g)[0] > now)), pick = pool.find(isNow) ?? begun.sort((a, b) => (span(b)[0] || 0) - (span(a)[0] || 0) || graded(b) - graded(a))[0] ?? pool[0];
  // A quarter's page can leave out work that only its interim page lists.
  for (const g of read.filter((x) => x !== pick && interim(x.period) && number(x.period) && number(x.period) === number(pick.period))) for (const c of g.courses) {
    const mine = pick.courses.find((x) => x.id === c.id); if (!mine) continue;
    const have = new Set(mine.items.map((i) => i.id)); mine.items.push(...c.items.filter((i) => !have.has(i.id)));
  }
  return { ...pick, others: main.filter((g) => g !== pick).map((g) => ({ period: g.period, courses: g.courses.map(({ id, name, pct, letter }) => ({ id, name, pct, letter })) })) };
}
