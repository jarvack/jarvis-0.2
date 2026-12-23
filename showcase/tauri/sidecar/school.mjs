// The School tab: classes and grades (read from the grades window, or typed in), homework (Canvas), and what to do about them. Kept in
// ~/Roamies/Data/school.json on this PC. Sign-ins are in the secret store, never in this file or the logs.
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { DIR, readJson, writeJson } from './store.mjs';
import { CUTS, advise, changeText, changes, findCat, letterOf, needed, nextUp, simulate, standing, whatIf, worthRedoing } from './grades.mjs';
import { readBooks } from './studentvue.mjs';
import { canvasHost, readCanvas } from './canvas.mjs';

const FILE = path.join(DIR, 'school.json'), HOUR = 36e5, DAY = 864e5;
const tidy = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n), one = (n) => (n == null ? null : Math.round(n * 10) / 10);
const key = (t) => String(t ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const today = (now) => { const d = new Date(now); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export function createSchool({ secrets, round = () => false, changed = () => {}, news = () => {}, log = () => {}, openGrades = () => {}, homework = readCanvas, now = Date.now }) {
  const d = { melon: null, canvas: null, hidden: [], period: '', periods: [], courses: [], history: {}, targets: {}, work: [], rules: '', at: null, workAt: null, ...(readJson(FILE, { backup: true }) ?? {}) };
  const save = () => writeJson(FILE, d, { backup: true });
  delete d.sv;
  let waiting = null, workBusy = null, svError = null, workError = null;
  const opt = () => ({ round: round(), cuts: CUTS });

  function note(courses) {
    const day = today(now());
    for (const c of courses) { if (c.pct == null) continue; const h = (d.history[c.id] ??= []); if (h.at(-1)?.[0] === day) h.at(-1)[1] = one(c.pct); else h.push([day, one(c.pct)]); if (h.length > 220) h.splice(0, h.length - 220); }
  }
  // The window's gradebook came in: the classes are replaced, what changed is news.
  async function take(books) {
    const g = readBooks(books, now());
    if (!g) return false;
    const mine = d.courses.filter((c) => c.manual), before = d.courses.filter((c) => !c.manual), samePeriod = d.period === g.period;
    const diff = samePeriod && before.length ? changes(before, g.courses) : [];
    if (!samePeriod && d.period) d.history = {}; // a new quarter starts its own line
    Object.assign(d, { period: g.period, periods: g.periods, others: g.others, courses: [...g.courses, ...mine], at: now() });
    if (d.melon) d.melon.ok = true;
    note(g.courses); svError = null; clearTimeout(waiting); waiting = null;
    log('grades', { courses: g.courses.length, changed: diff.length });
    await save(); changed();
    if (diff.length) news(diff.map(changeText), diff);
    return true;
  }
  // Opens the site: shown, for signing in, or quietly, for someone the site still remembers.
  function look(show) {
    if (!d.melon) return;
    openGrades(d.melon.url, show); clearTimeout(waiting);
    waiting = setTimeout(() => { waiting = null; if (!show) { openGrades(null); svError = 'Your sign-in there has run out. Open it and sign in again.'; } changed(); }, show ? 15 * 60_000 : 60_000);
    waiting.unref?.();
  }
  async function pullWork() {
    const token = await secrets.get('canvas').catch(() => null);
    if (!token) { workError = 'Add the Canvas token again: it isn’t saved on this PC.'; return; }
    try { d.work = await homework({ ...d.canvas, token }); d.workAt = now(); workError = null; await save(); }
    catch (e) { workError = e?.name === 'TimeoutError' ? 'Canvas took too long to answer.' : /fetch failed/i.test(String(e?.message)) ? 'Couldn’t reach Canvas. Check the address and the internet.' : tidy(e?.message, 200); log('canvas', { error: workError.slice(0, 80) }); }
  }
  const gone = () => new Set(d.hidden.map((x) => x.id)), shown = () => { const g = gone(); return d.work.filter((w) => !g.has(w.id)); };
  const course = (name) => {
    const k = key(name), l = d.courses;
    if (!k) return l.length === 1 ? l[0] : null;
    const short = (c) => key(c.name).split(' ').map((w) => w[0]).join('');
    return l.find((c) => c.id === name) ?? l.find((c) => key(c.name) === k) ?? l.find((c) => key(c.name).includes(k)) ?? l.find((c) => k.includes(key(c.name)))
      // "gov" for AP US Government, "calc" for Precalculus, "apush"
      ?? l.find((c) => k.split(' ').filter((w) => w.length > 2 && !['class', 'honors', 'the', 'grade'].includes(w)).some((w) => key(c.name).split(' ').some((x) => x.startsWith(w) || (x.length > 2 && w.startsWith(x)) || (w.length > 3 && x.includes(w))))) ?? l.find((c) => k.length > 2 && short(c) === k) ?? null;
  };
  const must = (name) => { const c = course(name); if (!c) throw new Error(d.courses.length ? `Which class? There's ${d.courses.map((x) => x.name).join(', ')}.` : 'No classes yet. They’re set up on the dashboard’s School tab.'); return c; };
  const catOf = (c, said) => { const hit = findCat(c, said); if (!hit) throw new Error(`Which category in ${c.name}? ${c.cats.map((x) => `${x.name} (${x.weight}%)`).join(', ')}.`); return hit.name; };
  const target = (t) => { const s = String(t ?? '').trim().toUpperCase(), cut = CUTS.find(([l]) => l === s); if (cut) return cut[1]; const n = Number(s.replace('%', '')); if (n > 0 && n <= 110) return n; throw new Error('Aim for a letter, or a percentage.'); };
  function view(c) {
    const s = standing(c), pct = c.pct ?? s.pct, off = c.pct != null && s.pct != null && Math.abs(c.pct - s.pct) > 1;
    return { id: c.id, name: c.name, period: c.period, teacher: c.teacher, manual: !!c.manual, letter: c.letter ?? letterOf(pct, opt()), pct: one(pct), est: one(s.pct), off, groups: s.groups.map((g) => ({ ...g, pct: one(g.pct) })), weighted: s.weighted,
      target: d.targets[c.id] ?? null, next: nextUp(pct, opt()), redo: worthRedoing(c), missing: c.items.filter((i) => i.missing).map((i) => i.name), tips: advise(c, { ...opt(), goal: d.targets[c.id] ? target(d.targets[c.id]) : null }), cats: c.cats, items: c.items.slice(0, 80), history: (d.history[c.id] ?? []).slice(-60) };
  }
  const api = {
    take, simulate: (id, play) => simulate(must(id), play, opt()),
    refresh(force = false) {
      const jobs = [];
      if (d.melon?.ok && !waiting && !svError && now() - (d.at ?? 0) > (force ? 60_000 : 3 * HOUR)) look(false);
      if (d.canvas && (force || now() - (d.workAt ?? 0) > HOUR / 2)) jobs.push(workBusy ??= pullWork().finally(() => { workBusy = null; changed(); }));
      return Promise.all(jobs);
    },
    /** The site to sign in to. Opens its window; the grades follow once they're signed in. */
    async linkGrades(url) { let u; try { u = new URL(/^https?:/i.test(url) ? String(url).replace(/^http:/i, 'https:') : `https://${url}`); } catch { throw new Error('That isn’t a web address.'); } if (u.username || !u.hostname.includes('.')) throw new Error('That isn’t a web address.'); d.melon = { ...(d.melon?.url === u.href ? d.melon : {}), url: u.href }; svError = null; await save(); look(true); },
    async unlinkGrades() { d.melon = null; svError = null; clearTimeout(waiting); waiting = null; d.courses = d.courses.filter((c) => c.manual); d.history = {}; d.period = ''; d.periods = []; d.others = []; d.at = null; await save(); },
    /** The window was closed: nothing more is coming. */
    closed() { if (waiting) { clearTimeout(waiting); waiting = null; changed(); } },
    /** Off the dashboard, or back on it. Nothing changes in Canvas. */
    async hide(id, on = true) { d.hidden = d.hidden.filter((x) => x.id !== id); if (on) d.hidden = [...d.hidden, { id, at: now() }].slice(-400); await save(); },
    async linkCanvas({ host, token }) {
      const h = canvasHost(host), t = String(token ?? '').trim();
      if (!t) throw new Error('Paste the token too.');
      d.work = await homework({ host: h, token: t }); // checked before it's kept
      await secrets.set('canvas', t); d.canvas = { host: h }; d.workAt = now(); workError = null; await save();
    },
    async unlinkCanvas() { d.canvas = null; d.work = []; workError = null; await secrets.delete('canvas').catch(() => {}); await save(); },
    /** A class typed in, or read off a page: { name, pct?, letter?, cats?, items? }. Replaces the one of that name. */
    async saveCourse({ id, name, pct, letter, teacher, cats = [], items = [] }) {
      const n = tidy(name, 90); if (!n) throw new Error('A class needs a name.');
      const old = d.courses.find((c) => c.manual && (c.id === id || key(c.name) === key(n))); if (!old && d.courses.length >= 24) throw new Error('That’s a lot of classes. Remove one first.');
      const c = old ?? { id: `m${randomBytes(4).toString('hex')}`, manual: true, period: '', items: [] }, p = Number(pct);
      const list = items.slice(0, 200).map((i) => ({ id: tidy(i.id, 40) || randomBytes(4).toString('hex'), name: tidy(i.name, 160) || 'Assignment', cat: tidy(i.cat, 60), date: null, due: null, got: i.got === '' || i.got == null || !Number.isFinite(Number(i.got)) ? null : Number(i.got), of: Number(i.of) || 0, counts: true, missing: !!i.missing, redo: !!i.redo }));
      Object.assign(c, { name: n, teacher: tidy(teacher ?? c.teacher, 60), letter: tidy(letter, 4) || null, pct: pct !== '' && pct != null && Number.isFinite(p) ? p : null, cats: cats.map((x) => ({ name: tidy(x.name, 60), weight: Number(x.weight) || 0 })).filter((x) => x.name), items: list });
      if (list.length && standing(c).pct != null) { c.pct = null; c.letter = null; } // worked out from the work itself
      if (!old) d.courses.push(c); note([{ id: c.id, pct: c.pct ?? standing(c).pct }]); d.at ??= now(); await save(); return c;
    },
    async removeCourse(id) { d.courses = d.courses.filter((c) => !(c.manual && c.id === id)); delete d.history[id]; delete d.targets[id]; await save(); },
    async setTarget(name, t) { const c = must(name); if (t == null || t === '') delete d.targets[c.id]; else { target(t); d.targets[c.id] = tidy(t, 6).toUpperCase(); } await save(); return c; },
    async setRules(t) { d.rules = String(t ?? '').trim().slice(0, 1200); await save(); },
    need({ course: name, points, category, target: t }) { const c = must(name), cat = catOf(c, category), goal = target(t ?? d.targets[c.id] ?? 'A'); return { course: c.name, cat, ...needed(c, { of: Number(points), cat, target: goal, round: round() }) }; },
    whatIf({ course: name, score, points, category }) { const c = must(name), cat = catOf(c, category); return { course: c.name, cat, ...whatIf(c, [{ got: Number(score), of: Number(points), cat }], opt()) }; },
    due: (days = 7) => { const t = now(); return shown().filter((w) => !w.done && (w.missing || (w.due != null && w.due > t - DAY && w.due < t + days * DAY))); },
    state: () => ({ melon: d.melon ? { url: d.melon.url, host: new URL(d.melon.url).hostname, ok: !!d.melon.ok } : null, canvas: d.canvas ? { host: new URL(d.canvas.host).hostname } : null, busy: !!(waiting || workBusy), error: svError, workError, at: d.at, workAt: d.workAt, period: d.period, others: d.others ?? [], rules: d.rules, courses: d.courses.map(view), work: shown().filter((w) => !w.done || w.due > now() - DAY).slice(0, 80), cleared: d.work.filter((w) => gone().has(w.id)).slice(0, 60) }),
    /** For the AI: every class in a line, or one in full. Numbers here are worked out, so it never has to. */
    text(name) {
      if (!d.courses.length) return svError ?? 'No classes yet. They’re set up on the dashboard’s School tab: signing in to Grade Melon there, or typed in.';
      const line = (v) => `${v.name}: ${v.pct ?? 'no grade'}${v.pct != null ? '%' : ''}${v.letter ? ` (${v.letter})` : ''}${v.target ? `, aiming for ${v.target}` : ''}${v.next ? `, ${v.next.gap} below ${v.next.letter}` : ''}${v.missing.length ? `, ${v.missing.length} missing` : ''}`;
      const head = `${svError ? `(${svError})\n` : ''}${d.period ? `${d.period}. ` : ''}${d.at ? `Checked ${new Date(d.at).toLocaleString()}.` : ''}`;
      if (!name) return `${head}\n${d.courses.map((c) => line(view(c))).join('\n')}${d.rules ? `\nTheir school's rules: ${d.rules}` : ''}`.replace(/[<>]/g, '');
      const v = view(must(name));
      return `${head}\n${line(v)}\nCategories: ${v.groups.map((g) => `${g.name}${v.weighted ? ` ${g.weight}%` : ''}: ${g.pct ?? 'nothing yet'}${g.pct != null ? `% (${one(g.got)}/${one(g.of)})` : ''}`).join('; ')}${v.off ? `\nMy sums give ${v.est}%, not the ${v.pct}% shown, so the school counts something differently: call answers estimates.` : ''}\nMost worth redoing (to 90%): ${v.redo.map((r) => `${r.name} ${r.got}/${r.of}, +${r.gain}${r.redo ? ' [marked as open to a redo]' : ''}`).join('; ') || 'nothing stands out'}\nWorth doing: ${v.tips.map((t) => `${t.title}: ${t.from}% to ${t.to}% (${t.letter})`).join('; ') || 'nothing stands out'}\nMissing: ${v.missing.join('; ') || 'none'}\nWork: ${v.items.slice(0, 40).map((i) => `${i.name} [${i.cat}] ${i.got ?? '-'}/${i.of ?? '-'}`).join('; ')}${d.rules ? `\nTheir school's rules: ${d.rules}` : ''}`.replace(/[<>]/g, '');
    },
    dueText(days) { const l = api.due(days); return `${workError ? `(${workError})\n` : ''}${!d.canvas ? 'Canvas isn’t linked (dashboard, School tab). Their calendar may have the school’s feed.' : l.length ? l.slice(0, 40).map((w) => `- ${w.missing ? '[missing] ' : ''}${w.name}${w.course ? ` (${w.course})` : ''}${w.due ? `, due ${new Date(w.due).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : ''}${w.points != null ? `, ${w.points} points` : ''}`).join('\n') : 'Nothing due.'}`.replace(/[<>]/g, ''); },
    /** A line or two for the briefing. */
    brief() { const l = api.due(2), late = l.filter((w) => w.missing).length, soon = l.filter((w) => !w.missing); return [soon.length ? `School work due in the next two days: ${soon.slice(0, 5).map((w) => `${w.name}${w.course ? ` for ${w.course}` : ''}`).join('; ')}.` : '', late ? `${late} school assignment${late === 1 ? ' is' : 's are'} missing.` : ''].filter(Boolean).join(' '); },
  };
  return api;
}
export const needText = (r) => (r.state === 'safe' ? `Even a zero keeps ${r.course} at ${r.zero}%, above ${r.goal}.` : r.state === 'out' ? `Full marks would bring ${r.course} to ${r.full}%, short of ${r.goal}. It can't be done with this one assignment.` : `${r.need} points (${r.needPct}%) ${r.now != null && r.now >= r.goal ? 'keeps' : 'gets'} ${r.course} ${r.now != null && r.now >= r.goal ? 'at' : 'to'} ${r.goal} or above. Full marks would make it ${r.full}%, a zero ${r.zero}%.`);
