// The calendar: events added in Jarvis, and calendars followed by their private .ics link (Google Calendar's "secret
// address in iCal format", Apple's or Outlook's published link, a school's Canvas feed). Read only: nothing is ever
// written back to those. A link is as good as a password, so it's kept in the secret store, never in the file or logs.
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import ICAL from 'ical.js';
import { BLOCK, checkFetch } from './safety.mjs';
import { DIR, nextOccurrence, parseRepeat, readJson, startOfDay, writeJson } from './store.mjs';

const FILE = path.join(DIR, 'calendar.json');
export const MAX_FEEDS = 12, MAX_ICS = 12_000_000, REFRESH_MS = 20 * 60_000;
const DAY = 864e5;
const tidy = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
/** School's or their own: by the name they gave it, or where the link leads. */
export const kindOf = (name, url = '') => (/school|canvas|class|homework|assignment/i.test(name) || /instructure\.com|canvas|schoology|classroom/i.test(url) ? 'school' : 'life');
const hex = (n) => randomBytes(n).toString('hex');

/** Every time something happens between two moments, from .ics text: repeats worked out, time zones applied. */
export function readIcs(text, from, to, { limit = 1500 } = {}) {
  const root = new ICAL.Component(ICAL.parse(text));
  // Zones the file describes itself (Google's and Outlook's do).
  for (const z of root.getAllSubcomponents('vtimezone')) { try { ICAL.TimezoneService.register(z); } catch { /* a zone it can't read: the event's own time is used */ } }
  const out = [], moved = new Map();
  const all = root.getAllSubcomponents('vevent').map((c) => new ICAL.Event(c));
  for (const e of all) if (e.isRecurrenceException()) { const l = moved.get(e.uid) ?? []; l.push(e); moved.set(e.uid, l); }
  const add = (e, start, end) => {
    const allDay = start.isDate, s = start.toJSDate().getTime(), f = end ? end.toJSDate().getTime() : s + (allDay ? DAY : 0);
    if (f < from || s > to || (f === from && s < from)) return;
    if (String(e.component.getFirstPropertyValue('status') ?? '').toUpperCase() === 'CANCELLED') return;
    out.push({ title: tidy(e.summary, 200) || 'Untitled', start: s, end: f, allDay, place: tidy(e.location, 160) });
  };
  for (const e of all) {
    if (out.length >= limit) break;
    if (e.isRecurrenceException() || !e.startDate) continue;
    try {
      if (!e.isRecurring()) { add(e, e.startDate, e.endDate); continue; }
      for (const x of moved.get(e.uid) ?? []) e.relateException(x);
      const it = e.iterator();
      for (let n = 0, t; n < 6000 && (t = it.next()); n++) {
        if (t.toJSDate().getTime() > to) break;
        if (t.toJSDate().getTime() < from - 40 * DAY) continue;
        const d = e.getOccurrenceDetails(t);
        add(d.item, d.startDate, d.endDate);
        if (out.length >= limit) break;
      }
    } catch { /* one broken event never costs the rest */ }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** One of his own events, every time it happens between two moments. A repeat is kept as store.mjs' short rule ("sun",
 *  "every 2 weeks"), worked out from the first time so 9:00 stays 9:00 when the clocks change. skip: days taken out.
 *  Each time has an id of its own (event@start), so one can be removed without the rest. */
export function times(e, from, to, max = 800) {
  const rule = e.repeat ? parseRepeat(e.repeat)?.rule : null; if (!rule || rule.ms) return e.end >= from && e.start <= to ? [e] : [];
  const long = e.end - e.start, skip = new Set(e.skip ?? []), out = []; let t = e.start >= from - long ? e.start : nextOccurrence(rule, e.start, from - long - 1);
  for (let n = 0; n < max && t != null && t <= to && (e.until == null || t <= e.until); n++, t = nextOccurrence(rule, e.start, t)) if (!skip.has(startOfDay(t))) out.push({ ...e, id: `${e.id}@${t}`, start: t, end: t + long });
  // An all-day one ends at midnight, also on the days the clocks change.
  return e.allDay ? out.map((x) => { const d = new Date(x.start); return { ...x, end: new Date(d.getFullYear(), d.getMonth(), d.getDate() + Math.max(1, Math.round(long / DAY))).getTime() }; }) : out;
}

/** What someone pasted → an https .ics address, or an error to show. */
export function icsUrl(raw) {
  let s = tidy(raw, 2000).replace(/^webcals?:\/\//i, 'https://');
  let u;
  try { u = new URL(s); } catch { throw new Error("That isn't a link. Copy the whole address, starting with https:// or webcal://."); }
  if (u.protocol !== 'https:') throw new Error('Use the https:// (or webcal://) address.');
  if (/calendar\.google\.com$/i.test(u.hostname) && !/\.ics$/i.test(u.pathname)) throw new Error("That's the calendar's web page. In Google Calendar: Settings → your calendar → Integrate calendar → copy “Secret address in iCal format”.");
  return u.href;
}

async function download(url) {
  let at = url;
  for (let hop = 0; hop < 5; hop++) {
    const v = await checkFetch(at);
    if (v.level === BLOCK) throw new Error('That address can\'t be used.');
    const res = await fetch(at, { redirect: 'manual', signal: AbortSignal.timeout(25_000), headers: { accept: 'text/calendar, text/plain, */*' } });
    const to = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && to) { at = new URL(to, at).href; continue; }
    if (res.status === 404 || res.status === 403 || res.status === 401) throw new Error('That calendar link was refused. It may have been reset: copy it again.');
    if (!res.ok) throw new Error(`The calendar's site answered ${res.status}.`);
    const text = await res.text();
    if (text.length > MAX_ICS) throw new Error('That calendar is too big.');
    if (!/BEGIN:VCALENDAR/i.test(text.slice(0, 2000))) throw new Error("That link isn't a calendar file. Look for the iCal or .ics link.");
    return text;
  }
  throw new Error('Too many redirects.');
}

export function createCalendar({ secrets, get = download, changed = () => {}, log = () => {} }) {
  const d = readJson(FILE, { backup: true }) ?? {};
  const events = (d.events ?? []).filter((e) => e?.id && Number.isFinite(e.start));
  const feeds = (d.feeds ?? []).filter((f) => f?.id && f.name).map((f) => ({ id: f.id, name: f.name, kind: f.kind === 'school' || f.kind === 'life' ? f.kind : kindOf(f.name) }));
  const texts = new Map(), state = new Map(); // feed id → its last .ics text; { at, error }
  const save = () => writeJson(FILE, { events, feeds }, { backup: true });
  const secret = (id) => `calendar-${id}`;
  let running = null;

  async function pull(f) {
    try {
      const url = await secrets.get(secret(f.id));
      if (!url) throw new Error('Its link is missing. Remove it and add it again.');
      texts.set(f.id, await get(url));
      state.set(f.id, { at: Date.now(), error: null });
    } catch (e) {
      // The link itself never goes in the log.
      const error = /https?:/i.test(String(e?.message)) ? 'Couldn\'t reach that calendar.' : e?.name === 'TimeoutError' ? 'The calendar took too long to answer.' : /fetch failed/i.test(String(e?.message)) ? 'Couldn\'t reach that calendar. Check the internet.' : String(e?.message ?? e).slice(0, 160);
      state.set(f.id, { at: state.get(f.id)?.at ?? null, error });
      log('calendar', { feed: f.id, error });
    }
  }
  const api = {
    refresh(force = false) {
      running ??= Promise.all(feeds.filter((f) => force || !texts.has(f.id) || Date.now() - (state.get(f.id)?.at ?? 0) > REFRESH_MS - 5000).map(pull)).finally(() => { running = null; cache = null; changed(); });
      return running;
    },
    range(from, to) {
      const out = events.flatMap((e) => times(e, from, to)).map(({ skip, ...e }) => ({ ...e, kind: e.kind === 'school' ? 'school' : 'life', source: 'Jarvis' }));
      for (const f of feeds) {
        const t = texts.get(f.id);
        if (!t) continue;
        try { out.push(...readIcs(t, from, to).map((e, i) => ({ ...e, id: `${f.id}:${i}:${e.start}`, kind: f.kind, source: f.name }))); }
        catch (e) { state.set(f.id, { at: Date.now(), error: "Couldn't read that calendar." }); log('calendar', { feed: f.id, error: String(e?.message ?? e).slice(0, 120) }); }
      }
      return out.sort((a, b) => a.start - b.start || Number(b.allDay) - Number(a.allDay));
    },
    /** The dashboard's months: worked out once until something changes. */
    view() {
      if (cache && cache.day === new Date().toDateString()) return cache.list;
      const n = new Date(), first = new Date(n.getFullYear(), n.getMonth() - 1, 1).getTime(), far = new Date(n.getFullYear(), n.getMonth() + 4, 1).getTime();
      // His own go a year ahead, so "every Sunday" is there however far he looks.
      const later = events.flatMap((e) => times(e, far + 1, new Date(n.getFullYear() + 1, n.getMonth() + 1, 1).getTime())).filter((e) => e.start > far).map(({ skip, ...e }) => ({ ...e, source: 'Jarvis' })).sort((a, b) => a.start - b.start), list = [...api.range(first, far).slice(0, 1200), ...later.slice(0, 800)];
      cache = { day: n.toDateString(), list };
      return list;
    },
    today(now = Date.now()) { const s = new Date(now); s.setHours(0, 0, 0, 0); return api.range(s.getTime() + 1, s.getTime() + DAY - 1); },
    async add({ title, start, end, allDay = false, place = '', kind = 'life', repeat = null, until = null }) {
      const t = tidy(title, 200);
      if (!t || !Number.isFinite(start)) throw new Error('An event needs a name and a time.');
      const every = parseRepeat(repeat); if (every === undefined || every?.rule.ms) throw new Error('I can repeat it daily, on weekdays, on certain days, every so many weeks, monthly or yearly.');
      // "Every Sunday" said on a Saturday starts on the Sunday.
      if (every?.rule.on && !every.rule.on.includes(new Date(start).getDay())) { const to = nextOccurrence(every.rule, start, start); if (Number.isFinite(end)) end += to - start; start = to; }
      const last = Number.isFinite(until) ? startOfDay(until) + DAY - 1 : null; if (every && last != null && last < start) throw new Error('It would end before it starts.');
      const e = { id: `e${hex(4)}`, title: t, start, end: Number.isFinite(end) && end > start ? end : start + (allDay ? DAY : 36e5), allDay: !!allDay, place: tidy(place, 160), kind: kind === 'school' ? 'school' : 'life', ...(every ? { repeat: every.spec, ...(last != null ? { until: last } : {}) } : {}) };
      events.push(e); cache = null; await save(); changed();
      return e;
    },
    /** which, for one that repeats: 'one' (just that day), 'after' (that day and every later one) or 'all'. */
    async remove(id, which = 'one') {
      const [base, on] = String(id).split('@'), i = events.findIndex((e) => e.id === base); if (i < 0) return null; const e = events[i], t = Number(on);
      if (!e.repeat || which === 'all' || (which === 'after' && t <= e.start)) events.splice(i, 1);
      else if (!on || !Number.isFinite(t) || !['one', 'after'].includes(which)) return null;
      else if (which === 'after') e.until = startOfDay(t) - 1; else { e.skip = [...new Set([...(e.skip ?? []), startOfDay(t)])].slice(-400); }
      cache = null; await save(); changed(); return e;
    },
    async setKind(id, kind) { const f = feeds.find((x) => x.id === id); if (f && ['school', 'life'].includes(kind)) { f.kind = kind; cache = null; await save(); changed(); } },
    async addFeed(name, raw, kind = null) {
      if (feeds.length >= MAX_FEEDS) throw new Error(`There are already ${MAX_FEEDS} calendars.`);
      const url = icsUrl(raw), text = await get(url); // checked before it's kept
      const f = { id: `c${hex(4)}`, name: tidy(name, 40) || 'Calendar', kind: kind === 'school' || kind === 'life' ? kind : kindOf(name, url) };
      await secrets.set(secret(f.id), url);
      feeds.push(f); texts.set(f.id, text); state.set(f.id, { at: Date.now(), error: null });
      cache = null; await save(); changed();
      return f;
    },
    async removeFeed(id) { const i = feeds.findIndex((f) => f.id === id); if (i < 0) return; feeds.splice(i, 1); texts.delete(id); state.delete(id); cache = null; await secrets.delete(secret(id)).catch(() => {}); await save(); changed(); },
    feeds: () => feeds.map((f) => ({ ...f, ...(state.get(f.id) ?? { at: null, error: null }) })),
  };
  let cache = null;
  return api;
}
