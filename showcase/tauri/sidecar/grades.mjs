// The sums behind the School tab: what a class stands at, what an assignment would do to it, what's needed for a grade,
// and which work is most worth redoing. Plain arithmetic, no AI, so an answer is never made up.
// A course: { id, name, period, teacher, letter, pct, cats: [{ name, weight }], items: [{ id, name, cat, date, due, got, of,
// counts, missing, redo }] }. weight is a percentage; no weights means every point counts the same.
export const CUTS = [['A', 90], ['B', 80], ['C', 70], ['D', 60], ['E', 0]];
const sum = (l, f) => l.reduce((s, x) => s + f(x), 0), tenth = (n) => Math.round(n * 10) / 10, hund = (n) => Math.round(n * 100) / 100;
const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
const scored = (i) => i.counts !== false && Number.isFinite(i.got) && Number.isFinite(i.of) && i.of >= 0;

export const letterOf = (pct, { round = false, cuts = CUTS } = {}) => (pct == null ? null : cuts.find(([, c]) => pct >= c - (round && c ? 0.5 : 0) - 1e-9)?.[0] ?? cuts.at(-1)[0]);

/** Each category's points, and the class percentage from them. pct null: nothing graded yet. */
export function standing(course, items = course.items) {
  const cats = (course.cats ?? []).filter((c) => c.weight > 0), weighted = cats.length > 0;
  const groups = (weighted ? cats : [{ name: 'All work', weight: 100 }]).map((c) => {
    const mine = items.filter((i) => scored(i) && (!weighted || same(i.cat, c.name))), of = sum(mine, (i) => i.of), got = sum(mine, (i) => i.got);
    return { name: c.name, weight: c.weight, got, of, pct: of > 0 ? (got / of) * 100 : null, n: mine.length };
  });
  // A category with nothing graded doesn't count yet: the others share its weight, as gradebooks do.
  const live = groups.filter((g) => g.pct != null), w = sum(live, (g) => g.weight);
  return { groups, weighted, pct: w > 0 ? sum(live, (g) => g.weight * g.pct) / w : null };
}
/** The category meant by what someone said ("all task", "practice"): the closest name, else null. */
export function findCat(course, said) {
  const names = (course.cats ?? []).filter((c) => c.weight > 0).map((c) => c.name);
  if (!names.length) return { name: null };
  const key = (t) => String(t ?? '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/s\b/g, '').trim(), k = key(said);
  if (!k) return names.length === 1 ? { name: names[0] } : null;
  const hit = names.find((n) => key(n) === k) ?? names.find((n) => key(n).includes(k) || k.includes(key(n))) ?? names.find((n) => key(n).split(' ').some((w) => w.length > 3 && k.split(' ').includes(w)));
  return hit ? { name: hit } : null;
}
const plus = (course, extra) => [...course.items, ...extra.map((e, i) => ({ id: `new${i}`, name: 'New', counts: true, ...e }))];

/** What the class becomes with these scores added: [{ got, of, cat }]. */
export function whatIf(course, extra, opts) {
  const now = standing(course).pct, then = standing(course, plus(course, extra)).pct;
  return { now: now == null ? null : hund(now), then: then == null ? null : hund(then), letter: letterOf(then, opts) };
}
/**
 * The score needed on `of` points in category `cat` to stand at `target` percent.
 * → { need, needPct, state: 'safe' (even a zero keeps it) | 'possible' | 'out' (even full marks don't), zero, full, now }
 */
export function needed(course, { of, cat = null, target, round = false }) {
  if (!(of > 0)) throw new Error('How many points is it worth?');
  const goal = target - (round && target % 1 === 0 ? 0.5 : 0), at = (got) => standing(course, plus(course, [{ got, of, cat }])).pct;
  const zero = at(0), full = at(of), now = standing(course).pct;
  if (zero == null || full == null) throw new Error("That category isn't in this class.");
  const base = { goal: target, zero: hund(zero), full: hund(full), now: now == null ? null : hund(now) };
  if (zero >= goal - 1e-9) return { ...base, state: 'safe', need: 0, needPct: 0 };
  // The class percentage rises in a straight line with the points earned.
  const raw = full > zero ? ((goal - zero) / (full - zero)) * of : Infinity;
  if (raw > of + 1e-9) return { ...base, state: 'out', need: Number.isFinite(raw) ? Math.ceil(raw * 10) / 10 : null, needPct: Number.isFinite(raw) ? tenth((raw / of) * 100) : null };
  const need = Math.min(of, Math.ceil(raw * 10 - 1e-6) / 10);
  return { ...base, state: 'possible', need, needPct: tenth((need / of) * 100) };
}
/** What each graded piece would give the class if it were redone to `to` percent (or its own score, if that's higher), best
 *  first. Pieces marked as open to a redo come before the rest. */
export function worthRedoing(course, { to = 90, limit = 5 } = {}) {
  const now = standing(course).pct;
  if (now == null) return [];
  return course.items.filter((i) => scored(i) && i.of > 0 && (i.got / i.of) * 100 < to - 0.5).map((i) => {
    const then = standing(course, course.items.map((x) => (x === i ? { ...x, got: (x.of * to) / 100 } : x))).pct;
    return { id: i.id, name: i.name, cat: i.cat, got: i.got, of: i.of, pct: tenth((i.got / i.of) * 100), redo: !!i.redo, missing: !!i.missing, gain: hund(then - now) };
  }).filter((x) => x.gain >= 0.05).sort((a, b) => Number(b.redo) - Number(a.redo) || b.gain - a.gain).slice(0, limit);
}
/** The class with scores changed (item id → points) and work added: what playing something out shows. */
export function simulate(course, { scores = {}, adds = [] } = {}, opts) {
  const items = plus({ items: course.items.map((i) => (Object.hasOwn(scores, i.id) ? { ...i, got: scores[i.id], counts: true, missing: false } : i)) }, adds);
  const s = standing(course, items);
  return { pct: s.pct == null ? null : hund(s.pct), letter: letterOf(s.pct, opts), groups: s.groups };
}
/**
 * What's most worth doing in a class, worked out from its own numbers. Each one can be played out: its scores and added
 * work are what simulate() takes. → [{ kind, title, text, from, to, letter, play }], best first.
 */
export function advise(course, { round = false, goal = null } = {}) {
  const now = standing(course).pct, opts = { round }, out = [];
  if (now == null) return out;
  const was = letterOf(now, opts), put = (kind, title, text, play) => { const r = simulate(course, play, opts); if (r.pct != null) out.push({ kind, title, text, from: tenth(now), to: tenth(r.pct), letter: r.letter, up: r.letter !== was && r.pct > now, play }); };
  for (const i of course.items.filter((x) => x.missing && x.of > 0 && x.counts !== false).slice(0, 4)) put('missing', `Turn in ${i.name}`, `It's marked missing${i.got === 0 ? ' and counting as a zero' : ''}. Even 80% on it helps.`, { scores: { [i.id]: tenth(i.of * 0.8) } });
  for (const r of worthRedoing({ ...course, items: course.items.filter((i) => !i.missing) }, { to: 90, limit: 3 })) if (r.gain >= 0.3) put('redo', `Redo ${r.name}`, `You got ${r.got} of ${r.of}. ${r.redo ? 'It’s marked as open to a redo' : 'Ask if it can be redone'}; this is what 90% on it does.`, { scores: { [r.id]: tenth(r.of * 0.9) } });
  const top = [...(course.cats ?? [])].filter((c) => c.weight > 0).sort((a, b) => b.weight - a.weight)[0]?.name ?? null, big = course.items.filter((i) => scored(i) && i.of >= 10 && (!top || same(i.cat, top))).map((i) => i.of).sort((a, b) => a - b), of = big[big.length >> 1] ?? 50;
  const next = nextUp(now, opts), at = goal && goal > now ? goal : next?.at;
  if (at) { const n = needed(course, { of, cat: top, target: at, round }); if (n.state === 'possible') put('need', `Aim for ${n.need} of ${of} on the next one`, `That's ${n.needPct}% on the next ${of}-point ${top ?? 'assignment'}, and it gets you to ${goal && goal > now ? `${at}%` : `a${/^[AEF]/.test(next.letter) ? 'n' : ''} ${next.letter}`}.`, { adds: [{ name: 'The next one', cat: top, got: n.need, of }] }); }
  const floor = CUTS.find(([l]) => l === was)?.[1] ?? 0;
  if (floor && now - floor < 2.5) { const n = needed(course, { of, cat: top, target: floor, round }); if (n.state === 'possible' && n.need > 0) put('hold', `Don't go under ${n.need} of ${of}`, `You're ${tenth(now - floor + (round ? 0.5 : 0))} above the line. Less than ${n.needPct}% on the next ${of}-point one drops you a letter.`, { adds: [{ name: 'The next one', cat: top, got: n.need, of }] }); }
  const rank = { missing: 3, redo: 2, need: 1, hold: 2.5 };
  return out.sort((a, b) => Number(b.up) - Number(a.up) || rank[b.kind] - rank[a.kind] || b.to - a.to).slice(0, 6);
}
/** The next letter up: how far off it is, or null at the top. */
export function nextUp(pct, { round = false, cuts = CUTS } = {}) {
  if (pct == null) return null;
  const up = [...cuts].reverse().find(([, c]) => pct < c - (round && c ? 0.5 : 0) - 1e-9);
  return up ? { letter: up[0], at: up[1], gap: hund(up[1] - (round ? 0.5 : 0) - pct) } : null;
}
/** What changed between two looks at the same classes. */
export function changes(before, after) {
  const out = [];
  for (const c of after) {
    const old = before.find((x) => x.id === c.id);
    if (!old) continue;
    const seen = new Map(old.items.map((i) => [i.id, i]));
    const graded = c.items.filter((i) => scored(i) && i.of > 0 && (!seen.has(i.id) || !scored(seen.get(i.id)) || seen.get(i.id).got !== i.got));
    const missing = c.items.filter((i) => i.missing && !seen.get(i.id)?.missing);
    if (graded.length || missing.length || (old.pct != null && c.pct != null && Math.abs(old.pct - c.pct) >= 0.05)) out.push({ course: c.name, id: c.id, from: old.pct, to: c.pct, graded: graded.map(({ name, got, of }) => ({ name, got, of })), missing: missing.map((i) => i.name) });
  }
  return out;
}
/** One change in a sentence. */
export function changeText(c) {
  const g = c.graded[0], bits = [];
  if (g) bits.push(`${g.name}: ${g.got} out of ${g.of}${c.graded.length > 1 ? `, and ${c.graded.length - 1} more` : ''}`);
  if (c.missing.length) bits.push(`${c.missing[0]} is marked missing${c.missing.length > 1 ? `, with ${c.missing.length - 1} more` : ''}`);
  const move = c.from != null && c.to != null && Math.abs(c.from - c.to) >= 0.05 ? `${c.to > c.from ? 'up' : 'down'} from ${tenth(c.from)}% to ${tenth(c.to)}%` : '';
  return `${c.course}${move ? ` went ${move}` : ''}${bits.length ? `${move ? ' ' : ': '}${move ? '(' : ''}${bits.join('; ')}${move ? ')' : ''}` : ''}.`;
}
