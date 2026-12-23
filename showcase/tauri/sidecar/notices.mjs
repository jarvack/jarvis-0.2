// What he brings up by himself: something about to start, work due tonight, a test tomorrow, an email that can't wait. Plain
// rules over what's already here, with no AI, so it costs nothing and never invents anything. Each thing is said once.
const MIN = 60_000, HOUR = 36e5, DAY = 864e5;
const mins = (n) => (n >= 55 && n <= 65 ? 'an hour' : n > 65 ? `${Math.round(n / 30) / 2} hours` : `${n} minutes`);
const key = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
const and = (l) => (l.length < 2 ? l[0] ?? '' : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`);
const TEST = /\b(?:test|quiz|exam|midterm|final|assessment|reassess\w*|frq|presentation|project due)\b/i;
export const LEVELS = ['off', 'little', 'normal', 'lots'];

/** Within his hours? from and to are hours of the day; the night may cross midnight. */
export const awake = (now, from = 7, to = 23) => { const h = new Date(now).getHours() + new Date(now).getMinutes() / 60; return from <= to ? h >= from && h < to : h >= from || h < to; };

/**
 * Everything worth saying right now, most pressing first: [{ id, text, weight }]. events: { id, title, start, allDay, place };
 * due: { id, name, course, due }; mail: { key, from, why, subject, level, unread, at }; rain: (ms) => chance in %.
 */
export function notices({ now = Date.now(), level = 'normal', events = [], due = [], mail = [], rain = () => 0, sir = 'sir' }) {
  if (level === 'off') return [];
  const out = [], put = (id, weight, text) => out.push({ id, weight, text }), some = level !== 'little', lots = level === 'lots', day = key(now), h = new Date(now).getHours();
  for (const e of events) {
    if (e.allDay) continue;
    const left = Math.round((e.start - now) / MIN), where = e.place ? `, ${/^(?:the|at|in|on)\b/i.test(e.place) ? '' : 'at '}${e.place}` : '', wet = rain(e.start) >= 60 ? ' You may want a jacket, it looks wet.' : '';
    // Once with time to get ready, once just before.
    if (left <= 45 && left > 15 && some) put(`soon:${e.title}:${e.start}`, 5, `${e.title} in ${mins(left)}, ${sir}${where}.${wet}`);
    else if (left <= 12 && left > 0) put(`now:${e.title}:${e.start}`, 8, `${e.title} in ${left === 1 ? 'a minute' : `${left} minutes`}, ${sir}${where}.`);
  }
  const open = due.filter((w) => w.due != null && w.due > now), name = (w) => `${w.name}${w.course ? ` for ${w.course}` : ''}`;
  for (const w of open) { const left = Math.round((w.due - now) / MIN); if (left <= 90 && left > 5) put(`due:${w.id}`, 7, `${name(w)} is due in ${mins(left)}, ${sir}, and it isn’t handed in.`); }
  const tonight = open.filter((w) => key(w.due) === day && w.due - now > 90 * MIN);
  if (tonight.length && h >= 15) put(`tonight:${day}`, 6, `${tonight.length === 1 ? `${name(tonight[0])} is due tonight` : `${tonight.length} things are due tonight: ${and(tonight.slice(0, 3).map(name))}`}, ${sir}.`);
  if (h >= 17 && some) {
    const t = new Date(now); t.setDate(t.getDate() + 1); const next = key(t.getTime());
    const tests = [...new Set([...events.filter((e) => key(e.start) === next && TEST.test(e.title)).map((e) => e.title), ...open.filter((w) => key(w.due) === next && TEST.test(w.name)).map(name)])];
    if (tests.length) put(`tomorrow:${next}`, 5, `A word about tomorrow, ${sir}: ${and(tests.slice(0, 3))}.`);
  }
  for (const m of mail) if (m.unread && m.level === 3 && now - m.at < 6 * HOUR && !/scam/i.test(m.why ?? '')) put(`mail:${m.key}`, some ? 4 : 0, `${m.from} wrote${m.why ? `: ${m.why.replace(/\.$/, '')}` : ` about ${m.subject}`}.`);
  if (lots && h >= 19) { const t = open.filter((w) => key(w.due) === key(now + DAY)); if (t.length) put(`ahead:${day}`, 3, `For tomorrow you still have ${and(t.slice(0, 3).map(name))}.`); }
  return out.filter((n) => n.weight > 0).sort((a, b) => b.weight - a.weight);
}
/** Keeps track of what was said, so nothing comes twice, a restart included. */
export function createNotices({ saved, keep, gap = 4 * MIN }) {
  let said = saved() ?? {}, last = 0;
  return {
    /** The next thing to say, or null. */
    next(list, now = Date.now()) { if (now - last < gap) return null; return list.find((n) => !said[n.id]) ?? null; },
    told(n, now = Date.now()) { last = now; said = Object.fromEntries(Object.entries({ ...said, [n.id]: now }).filter(([, at]) => now - at < 3 * DAY)); keep(said); },
  };
}
