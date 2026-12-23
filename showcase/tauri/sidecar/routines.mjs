// Routines: a phrase ("daddy's home") that runs a fixed list of steps. The steps are carried out by the app itself, in
// order and straight away; the AI is only called for a step that says so. Kept in ~/Roamies/Data/routines.json.
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { MODES } from './modes.mjs';
import { DIR, readJson, writeJson } from './store.mjs';

export const MAX_ROUTINES = 60, MAX_STEPS = 20;
export const WINDOW_ACTIONS = ['minimize', 'maximize', 'restore', 'close', 'focus', 'left', 'right', 'top', 'bottom', 'top_left', 'top_right', 'bottom_left', 'bottom_right', 'center', 'other_monitor', 'pin', 'unpin', 'minimize_all', 'minimize_others'];
export const STEP_KINDS = ['open', 'window', 'music', 'lights', 'say', 'wait', 'dashboard', 'mode', 'ask'];
export const MUSIC_ACTIONS = ['play', 'pause', 'next', 'volume'];
const FILE = path.join(DIR, 'routines.json');
let list = null;
const load = () => (list ??= (readJson(FILE, { backup: true })?.routines ?? []).filter((r) => r?.id && r.name && Array.isArray(r.steps)));
const save = () => writeJson(FILE, { routines: list }, { backup: true });

export const norm = (t) => String(t ?? '').toLowerCase().replace(/[’‘']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim();
const text = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** One step as someone (or the AI) wrote it → a clean one. Throws, saying what's wrong. */
export function cleanStep(s) {
  const kind = s?.do;
  if (kind === 'open') { const target = text(s.target, 500); if (!target) throw new Error('An "open" step needs what to open: an app, a site or a file.'); const app = text(s.app, 60); return { do: 'open', target, ...(app ? { app } : {}) }; }
  if (kind === 'window') {
    const action = String(s.action ?? '');
    if (!WINDOW_ACTIONS.includes(action)) throw new Error(`"${action}" isn't a window action. Use one of: ${WINDOW_ACTIONS.join(', ')}.`);
    const app = text(s.app, 60);
    if (!app && action !== 'minimize_all') throw new Error(`"${action}" needs the app's name.`);
    return { do: 'window', action, ...(app ? { app } : {}) };
  }
  if (kind === 'say') { const t = text(s.text, 400); if (!t) throw new Error('A "say" step needs its words.'); return { do: 'say', text: t }; }
  if (kind === 'ask') { const t = text(s.text, 600); if (!t) throw new Error('An "ask" step needs the request.'); return { do: 'ask', text: t }; }
  if (kind === 'wait') { const n = Number(s.seconds); if (!(n > 0)) throw new Error('A "wait" step needs seconds.'); return { do: 'wait', seconds: Math.min(120, Math.round(n * 10) / 10) }; }
  // Music: play (a saved name, a link or an app; nothing: carry on where it left off), pause, next, or set the volume.
  if (kind === 'music') {
    const action = String(s.action ?? 'play');
    if (!MUSIC_ACTIONS.includes(action)) throw new Error(`"${action}" isn't a music action. Use one of: ${MUSIC_ACTIONS.join(', ')}.`);
    if (action === 'volume') { const n = Number(s.level); if (!(n >= 0 && n <= 100) || s.level === '' || s.level == null) throw new Error('A volume step needs a level from 0 to 100.'); return { do: 'music', action, level: Math.round(n) }; }
    const target = action === 'play' ? text(s.target, 500) : '';
    return { do: 'music', action, ...(target ? { target } : {}) };
  }
  if (kind === 'lights') { const n = s.level === '' || s.level == null ? null : Number(s.level), name = text(s.target, 60); if (n != null && !(n >= 1 && n <= 100)) throw new Error('A light level is 1 to 100.'); return { do: 'lights', on: s.on !== false, ...(name ? { target: name } : {}), ...(n != null ? { level: Math.round(n) } : {}) }; }
  if (kind === 'mode') { const m = String(s.mode ?? '').toLowerCase(); if (m && m !== 'off' && !Object.hasOwn(MODES, m)) throw new Error(`A mode is one of: ${Object.keys(MODES).join(', ')} or off.`); return { do: 'mode', mode: m || 'off' }; }
  if (kind === 'dashboard') return { do: 'dashboard', on: s.on !== false };
  throw new Error(`A step does one of: ${STEP_KINDS.join(', ')}.`);
}

export const listRoutines = () => load().map((r) => ({ ...r, phrases: [...r.phrases], steps: r.steps.map((s) => ({ ...s })) }));
export const getRoutine = (key) => load().find((r) => r.id === key || norm(r.name) === norm(key)) ?? null;

/** Saves a routine (by id, or replacing one with the same name). */
export async function saveRoutine({ id, name, phrases, steps, enabled = true }) {
  const n = text(name, 60);
  if (!n) throw new Error('A routine needs a name.');
  const ps = [...new Map((phrases?.length ? phrases : [n]).map((p) => [norm(p), text(p, 80)])).entries()].filter(([k]) => k.length > 1).map(([, p]) => p).slice(0, 8);
  if (!ps.length) throw new Error('A routine needs something to say to start it.');
  if (!Array.isArray(steps) || !steps.length) throw new Error('A routine needs at least one step.');
  if (steps.length > MAX_STEPS) throw new Error(`Keep a routine to ${MAX_STEPS} steps.`);
  const clean = steps.map(cleanStep), all = load();
  const old = all.find((r) => r.id === id) ?? all.find((r) => norm(r.name) === norm(n));
  const taken = all.find((r) => r !== old && r.phrases.some((p) => ps.some((q) => norm(p) === norm(q))));
  if (taken) throw new Error(`"${taken.name}" already starts with one of those phrases.`);
  if (!old && all.length >= MAX_ROUTINES) throw new Error(`There are already ${MAX_ROUTINES} routines. Delete one first.`);
  const r = old ?? { id: `r${randomBytes(4).toString('hex')}`, runs: 0, lastRun: null };
  Object.assign(r, { name: n, phrases: ps, steps: clean, enabled: enabled !== false });
  if (!old) all.push(r);
  await save();
  return { ...r, created: !old };
}
export async function deleteRoutine(key) {
  const r = getRoutine(key);
  if (r) { list = load().filter((x) => x !== r); await save(); }
  return r;
}
export async function setRoutine(id, on) { const r = getRoutine(id); if (r) { r.enabled = !!on; await save(); } return r; }
export async function markRoutine(id) { const r = getRoutine(id); if (r) { r.runs = (r.runs ?? 0) + 1; r.lastRun = Date.now(); await save(); } }

// How alike two phrases are, 0 to 1 (edit distance): speech recognition writes "daddy's home" as "daddies home" some days.
export function alike(a, b) {
  if (a === b) return 1;
  const m = a.length, n = b.length;
  if (!m || !n || Math.abs(m - n) / Math.max(m, n) > 0.3) return 0;
  let row = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    const next = [i];
    for (let j = 1; j <= n; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return 1 - row[n] / Math.max(m, n);
}
const LEAD = /^(?:(?:hey|ok|okay|yo|hi|hello) )*(?:jarvis )?(?:(?:run|start|do|play|begin|activate) (?:the |my )?)?/, TAIL = /(?: (?:routine|mode|please|jarvis|now))+$/;

/** The routine a request starts, or null. The whole request has to be its phrase, give or take a letter or two. */
export function matchRoutine(said, routines = load()) {
  const t = norm(said), short = t.replace(LEAD, '').replace(TAIL, '');
  if (t.length < 2 || t.length > 120) return null;
  let best = null, score = 0;
  for (const r of routines) {
    if (r.enabled === false) continue;
    for (const p of [...r.phrases, r.name]) {
      const k = norm(p), kShort = k.replace(LEAD, '').replace(TAIL, '');
      const s = Math.max(alike(t, k), short && kShort ? alike(short, kShort) : 0);
      if (s > score) { best = r; score = s; }
    }
  }
  // Short phrases need to be nearly exact: two letters off in "go live" is another phrase.
  return best && score >= (short.length < 8 ? 0.99 : 0.82) ? best : null;
}

/**
 * Runs the steps in order. do: { open, window, say, dashboard, ask }, each returning a promise. A step that fails is
 * noted and the rest still run. Consecutive opens go at once, so a routine with six apps doesn't take six turns.
 * → [{ step, ok, error }]
 */
export async function runSteps(steps, act, { signal, onStep = () => {}, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const out = [];
  const one = async (step, i) => {
    onStep(i, 'start');
    try { await (step.do === 'wait' ? sleep(step.seconds * 1000) : act[step.do](step)); out[i] = { step, ok: true }; onStep(i, 'ok'); }
    catch (e) { out[i] = { step, ok: false, error: String(e?.message ?? e) }; onStep(i, 'bad', out[i].error); }
  };
  for (let i = 0; i < steps.length;) {
    if (signal?.aborted) break;
    let j = i + 1;
    if (steps[i].do === 'open') while (j < steps.length && steps[j].do === 'open') j++;
    await Promise.all(steps.slice(i, j).map((s, k) => one(s, i + k)));
    i = j;
  }
  return out.filter(Boolean);
}

const SPOT = { left: 'on the left half', right: 'on the right half', top: 'on the top half', bottom: 'on the bottom half', center: 'in the middle', other_monitor: 'on the other monitor', top_left: 'top left', top_right: 'top right', bottom_left: 'bottom left', bottom_right: 'bottom right' };
const windowText = (s) => (SPOT[s.action] ? `Put ${s.app} ${SPOT[s.action]}` : s.action === 'focus' ? `Bring ${s.app} to the front` : s.action === 'pin' ? `Keep ${s.app} on top` : s.action === 'minimize_all' ? 'Minimize everything' : s.action === 'minimize_others' ? `Minimize everything but ${s.app}` : `${s.action[0].toUpperCase()}${s.action.slice(1)} ${s.app}`);
/** A step in words, for lists and the AI. */
export function stepText(s) {
  return s.do === 'open' ? `Open ${s.target}${s.app ? ` in ${s.app}` : ''}` : s.do === 'window' ? windowText(s)
    : s.do === 'music' ? (s.action === 'volume' ? `Volume to ${s.level}` : s.action === 'play' ? `Play ${s.target ? s.target.replace(/^spotify:(\w+):.*/, 'a Spotify $1') : 'music'}` : s.action === 'next' ? 'Next song' : 'Pause the music')
    : s.do === 'lights' ? `${s.target ? s.target[0].toUpperCase() + s.target.slice(1) : 'Lights'} ${s.on ? 'on' : 'off'}${s.on && s.level ? ` at ${s.level}%` : ''}` : s.do === 'mode' ? (s.mode === 'off' ? 'Leave any mode' : `${MODES[s.mode].name} mode`) : s.do === 'say' ? `Say “${s.text}”` : s.do === 'wait' ? `Wait ${s.seconds} s` : s.do === 'dashboard' ? `${s.on ? 'Open' : 'Close'} the dashboard` : `Ask Jarvis: ${s.text}`;
}
export const routinesText = () => load().map((r) => `- ${r.id} "${r.name}"${r.enabled === false ? ' (off)' : ''}: say ${r.phrases.map((p) => `"${p}"`).join(' or ')} → ${r.steps.map(stepText).join('; ')}`).join('\n');
/** For tests: forget what was read, so the file is read again. */
export const reloadRoutines = () => { list = null; };
