// Weekly checks: a week planned once (Monday: arms, Tuesday: legs…) and ticked off day by day, every week. Like the paper
// chart: each day can be done or "unable", with a note. A missed day stays missed; nothing moves. Kept in Data/checks.json.
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { DIR, readJson, writeJson } from './store.mjs';

export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MAX = 12, KEEP = 7300; // twenty years of days
const tidy = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const low = (t) => tidy(t, 200).toLowerCase().replace(/^(?:my|the) /, '');
const id = (p) => p + randomBytes(4).toString('hex');
const two = (n) => String(n).padStart(2, '0');
export const dayKey = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
/** 'YYYY-MM-DD' → that day at noon (so a clock change never moves it), or null. */
export function dayDate(key) { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(String(key ?? '')); if (!m) return null; const d = new Date(+m[1], m[2] - 1, +m[3], 12); return dayKey(d) === key ? d : null; }
const shift = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12);
/** "today", "Tuesday" (this week's, weeks start on Sunday), "yesterday" or a date → its key. */
export function whichDay(word, now = Date.now()) {
  const t = low(word || 'today'), d = new Date(now); if (dayDate(t)) return t;
  const near = { today: 0, tonight: 0, yesterday: -1, tomorrow: 1 }[t]; if (near != null) return dayKey(shift(d, near));
  const i = DAYS.findIndex((x) => t.length > 2 && x.toLowerCase().startsWith(t.replace(/^(?:this|on) /, ''))); if (i < 0) throw new Error(`Which day is "${tidy(word, 40)}"?`);
  return dayKey(shift(d, i - d.getDay()));
}

export function createChecks({ file = path.join(DIR, 'checks.json'), now = Date.now } = {}) {
  let data = null;
  const load = () => (data ??= { charts: (readJson(file, { backup: true })?.charts ?? []).filter((c) => c?.id && c.name && Array.isArray(c.days) && c.days.length === 7).map((c) => ({ ...c, past: c.past ?? [], steps: c.steps ?? {}, marks: c.marks ?? {} })) });
  const save = () => writeJson(file, data, { backup: true });
  const get = (name) => { const l = load().charts, k = low(name); return l.find((c) => c.id === name) ?? l.find((c) => low(c.name) === k) ?? (k ? l.find((c) => c.days.some((d) => low(d) === k)) : l.length === 1 ? l[0] : null) ?? null; };
  const need = (name) => { const c = get(name); if (!c) throw new Error(name ? `There are no weekly checks called "${tidy(name, 60)}".` : load().charts.length ? `Which one: ${load().charts.map((x) => x.name).join(', ')}?` : 'No weekly checks are set up yet.'); return c; };
  /** What a day was planned to be: by the plan it had back then, so a new plan never changes the history. */
  const planned = (c, key) => (c.past.find((p) => key <= p.until)?.days ?? c.days)[dayDate(key).getDay()] ?? '';
  /** One day of a chart. What was ticked keeps the words it had, so changing the plan never rewrites the past. */
  function on(c, key) { const m = c.marks[key], text = m?.text ?? planned(c, key); return { key, text, state: m?.state ?? null, note: m?.note ?? '', steps: (c.steps[low(text)] ?? []).map((s) => ({ ...s, done: !!m?.did?.includes(s.id) })) }; }
  async function put(c, key, m) {
    if (m.state || m.note || m.did?.length) c.marks[key] = { text: on(c, key).text, state: m.state ?? null, note: m.note ?? '', did: m.did ?? [] }; else delete c.marks[key];
    const k = Object.keys(c.marks).sort(); for (const old of k.slice(0, Math.max(0, k.length - KEEP))) delete c.marks[old]; await save(); return on(c, key);
  }
  const text = (d) => `${DAYS[dayDate(d.key).getDay()]} ${d.key}: ${d.text || 'nothing planned'}${d.state ? ` [${d.state}]` : ''}${d.note ? ` (note: ${d.note})` : ''}${d.steps.length ? `, ${d.steps.map((s) => `${s.done ? '[done] ' : ''}${s.text}`).join(', ')}` : ''}`;
  const api = {
    get, any: () => load().charts.length > 0,
    /** For the dashboard: each chart with its plan and `weeks` weeks of days, newest first. */
    view(weeks = 8) { const t = new Date(now()), first = shift(t, -t.getDay()); return load().charts.map((c) => ({ id: c.id, name: c.name, days: c.days, weeks: Array.from({ length: weeks }, (_, w) => Array.from({ length: 7 }, (_, i) => on(c, dayKey(shift(first, i - 7 * w))))) })); },
    /** Every week since the first tick, oldest first, and how each kind of day went. Rest days aren't counted. */
    history(name) {
      const c = need(name), t = new Date(now()), today = dayKey(t), first = Object.keys(c.marks).filter((k) => k <= today).sort()[0]; if (!first) return { id: c.id, name: c.name, weeks: [], kinds: [] }; const weeks = [], kinds = new Map(), a = dayDate(first);
      for (let s = shift(a, -a.getDay()); dayKey(s) <= today; s = shift(s, 7)) {
        const w = { key: dayKey(s), done: 0, unable: 0, missed: 0 };
        for (let i = 0; i < 7; i++) {
          // Not yet ticked today isn't missed, and neither are the days before they started.
          const key = dayKey(shift(s, i)), d = on(c, key); if (!d.text || REST.test(d.text) || key > today || (!d.state && (key === today || key < first))) continue; const how = d.state ?? 'missed'; w[how]++;
          const y = `${key.slice(0, 4)} ${low(d.text)}`, k = kinds.get(y) ?? { year: +key.slice(0, 4), text: d.text, done: 0, of: 0 }; k.of++; if (how === 'done') k.done++; kinds.set(y, k);
        }
        if (weeks.length || w.done + w.unable + w.missed) weeks.push(w);
      }
      return { id: c.id, name: c.name, weeks, kinds: [...kinds.values()] };
    },
    /** The history in words: each year, then the last weeks. */
    historyText(name) { const h = api.history(name), y = years(h); return y.length ? `${h.name} history (rest days not counted). ${y.map((x) => `${x.year}: ${x.done} done, ${x.unable} unable, ${x.missed} missed`).join('. ')}. By kind: ${h.kinds.map((k) => `${k.year} ${k.text} ${k.done} of ${k.of}`).join('; ')}. Last weeks: ${h.weeks.slice(-12).map((w) => `${w.key} ${w.done}/${w.done + w.unable + w.missed}`).join(', ')}.` : `Nothing ticked on ${h.name} yet, so there's no history.`; },
    today: () => load().charts.map((c) => ({ id: c.id, name: c.name, ...on(c, dayKey(new Date(now()))) })).filter((d) => d.text),
    async save({ id: which, name, days }) {
      const n = tidy(name, 60), d = Array.from({ length: 7 }, (_, i) => tidy(days?.[i], 80)); if (!n) throw new Error('Give it a name, like Gym.'); if (!d.some(Boolean)) throw new Error('Fill in at least one day.');
      const same = load().charts.find((c) => low(c.name) === low(n)); let c = which ? need(which) : same; if (same && same !== c) throw new Error(`There’s already one called ${same.name}.`);
      if (!c) { if (load().charts.length >= MAX) throw new Error(`There are already ${MAX}.`); c = { id: id('w'), name: n, days: d, past: [], steps: {}, marks: {} }; data.charts.push(c); } else {
        // Renamed days take their exercises along, unless another day still uses the old words.
        c.days.forEach((old, i) => { const a = low(old), b = low(d[i]); if (a && b && a !== b && c.steps[a] && !c.steps[b]) c.steps[b] = structuredClone(c.steps[a]); }); const until = dayKey(shift(new Date(now()), -1)); if (JSON.stringify(c.days) !== JSON.stringify(d) && Object.keys(c.marks).some((k) => k <= until) && c.past.at(-1)?.until !== until) c.past.push({ until, days: c.days }); c.name = n; c.days = d;
      }
      await save(); return c;
    },
    async drop(name) { const c = need(name); data.charts = data.charts.filter((x) => x !== c); await save(); return c; },
    /** state: 'done', 'unable' or null; leave note out to keep it. */
    async mark(name, key, { state, note } = {}) { const c = need(name); if (!dayDate(key)) throw new Error('Which day?'); const m = c.marks[key] ?? {}; return put(c, key, { ...m, state: state === undefined ? m.state : ['done', 'unable'].includes(state) ? state : null, note: note === undefined ? m.note : tidy(note, 200) }); },
    /** Ticks one exercise. The last one ticks the day; taking one back takes the day's tick back. */
    async step(name, key, which, want) {
      const c = need(name); if (!dayDate(key)) throw new Error('Which day?'); const d = on(c, key), s = d.steps.find((x) => x.id === which) ?? d.steps.find((x) => low(x.text) === low(which)) ?? d.steps.find((x) => low(which).length > 2 && low(x.text).includes(low(which))); if (!s) throw new Error(`"${tidy(which, 60)}" isn’t on ${d.text || 'that day'}.`);
      const yes = want ?? !s.done, did = d.steps.filter((x) => (x === s ? yes : x.done)).map((x) => x.id), all = did.length === d.steps.length; return put(c, key, { ...c.marks[key], did, state: all ? 'done' : d.state === 'done' && !yes ? null : d.state });
    },
    /** The exercises behind a day's words. Days with the same words share them. */
    async setSteps(name, plan, list) { const c = need(name), k = low(plan); if (!c.days.some((d) => low(d) === k) && !Object.values(c.marks).some((m) => low(m.text) === k)) throw new Error(`${c.name} has no "${tidy(plan, 60)}" day.`); const had = c.steps[k] ?? [], l = (list ?? []).map((t) => tidy(t, 120)).filter(Boolean).slice(0, 30); if (l.length) c.steps[k] = l.map((t) => had.find((s) => low(s.text) === low(t)) ?? { id: id('s'), text: t }); else delete c.steps[k]; await save(); return c; },
    text(name) { const l = name ? [need(name)] : load().charts; if (!l.length) return 'No weekly checks are set up yet.'; const t = new Date(now()); return l.map((c) => `${c.name}, this week (today is ${DAYS[t.getDay()]}):\n${Array.from({ length: 7 }, (_, i) => text(on(c, dayKey(shift(t, i - t.getDay()))))).join('\n')}`).join('\n\n'); },
    brief: () => { const l = api.today().filter((d) => !d.state); return l.length ? `On their weekly checks today: ${l.map((d) => `${d.name}, ${d.text}`).join('; ')}.` : ''; },
  };
  return api;
}

const REST = /^(?:rest(?: day)?|off|day off|nothing)$/i;
/** A week belongs to the year it starts in. */
export function years(h) { const m = new Map(); for (const w of h.weeks) { const y = +w.key.slice(0, 4), x = m.get(y) ?? { year: y, done: 0, unable: 0, missed: 0 }; x.done += w.done; x.unable += w.unable; x.missed += w.missed; m.set(y, x); } return [...m.values()]; }
/** Said while the graph comes up. */
export function sayHistory(h, year = null) { const l = years(h).filter((y) => !year || y.year === year); if (!l.length) return h.weeks.length ? `I have nothing on ${h.name} for ${year}.` : `There’s nothing to graph on ${h.name} yet. Tick off a day first.`; const s = l.reduce((a, y) => ({ done: a.done + y.done, of: a.of + y.done + y.unable + y.missed }), { done: 0, of: 0 }); return `Here’s ${h.name}${year ? ` for ${year}` : ''}: ${s.done} of ${s.of} days done.`; }

const GYM = '(?:gym|workouts?|work out|training|exercises?)';
/** "What's my workout today", "check off the gym" → { ask|mark, what, day }. The caller checks there's a chart for it. */
export function checkCommand(t) {
  const DAY = '(today|tonight|tomorrow|yesterday|(?:on )?(?:sun|mon|tues|wednes|thurs|fri|satur)day)';
  let m = new RegExp(`^(?:what(?:'s| is)|tell me|show me|read(?: me)?) (?:my |the )?(${GYM})(?: plan| for)*(?: ${DAY})?$`).exec(t) ?? new RegExp(`^what(?:'s| is| do i (?:have|need) to do| am i doing| should i do) (?:at|for|in) (?:my |the )?(${GYM})(?: ${DAY})?$`).exec(t);
  if (m) return { do: 'checks', act: 'ask', what: m[1], day: (m[2] ?? 'today').replace(/^on /, '') };
  m = /^(?:(?:show|give|make|get)(?: me)?|open|graph|chart|pull up|bring up|see)(?: me)? (?:the |my |a )?(?:(?:graph|chart|history)(?: of| for) (?:the |my )?(?:all (?:of )?(?:the |my )?)?)?([a-z0-9&' ]{2,40}?)(?: (?:data|weeks))?(?: (?:graph|chart|history|progress))?(?: (?:for|from|in|of) (this year|last year|20\d\d|all time))?$/.exec(t);
  if (m && /\b(?:graph|chart|history|progress)\b/.test(t) && !/^(?:graph|chart|history)$/.test(m[1])) return { do: 'checks', act: 'graph', what: m[1], year: m[2] ?? null };
  // "Check my workout" is a question, so a tick needs its "off" or "done".
  m = new RegExp(`^(?:check|tick|mark|cross) off (?:my |the )?([a-z0-9&' ]{2,40}?)(?: (?:for )?${DAY})?$`).exec(t) ?? new RegExp(`^(?:(?:check|tick|cross) (?:my |the )?([a-z0-9&' ]{2,40}?) off|mark (?:my |the )?([a-z0-9&' ]{2,40}?) (?:as )?done)(?: (?:for )?${DAY})?$`).exec(t);
  if (m?.length === 4) m = [m[0], m[1] ?? m[2], m[3]];
  return m ? { do: 'checks', act: 'mark', what: m[1], day: (m[2] ?? 'today').replace(/^on /, '') } : null;
}
export const isGym = (w) => new RegExp(`^${GYM}$`).test(w);
/** The chart they mean: by its name, or "the gym" when only one could be it. */
export function meant(checks, what) { const c = checks.get(what); if (c) return c; if (!isGym(what)) return null; const l = checks.view(1).filter((x) => /gym|work ?out|training|exercise|lift|fitness/i.test(x.name)); return l.length === 1 ? checks.get(l[0].id) : null; }
/** A day said out loud. */
export function sayDay(d, word = 'today') { const w = dayDate(word) ? 'That day' : word[0].toUpperCase() + word.slice(1); if (!d.text) return `Nothing planned for ${w.toLowerCase()}.`; const left = d.steps.filter((s) => !s.done); return `${w} is ${d.text.replace(/ & /g, ' and ').toLowerCase()}.${d.state === 'done' ? ' Already ticked off.' : d.state === 'unable' ? ' You marked that one unable.' : left.length ? ` ${left.map((s) => s.text.replace(/(\d+) ?[x×] ?(\d+)/gi, '$1 sets of $2')).join('; ')}.` : ''}`; }
