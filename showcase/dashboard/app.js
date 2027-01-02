// The dashboard: draws what the app core sends (sidecar/sidekick.mjs dashState) and sends back what's pressed. Text from
// mail, calendars and Jarvis only ever goes in as text, never as markup.
import { markSVG, wordSVG } from './logo.js';
import { schoolView } from './school.js';
import { worldView } from './world.js';
import { newsView } from './news.js';
import { editView } from './edit.js';
import { screensView } from './screens.js';
import { phoneView } from './phone.js';
import { checksView } from './checks.js';
import { guardView } from './guard.js';
import { watchView } from './watch.js';
import { homeView } from './home.js';
import { printView } from './print.js';
import { browserView } from './browser.js';
import { camera } from './camera.js';

const invoke = window.__TAURI__?.core?.invoke ?? (async () => {});
const tell = (what, more = {}) => invoke('sidecar_send', { msg: { type: 'dash', do: what, ...more } }).catch(() => {});
const $ = (id) => document.getElementById(id);
/** h('div.panel', { onclick }, …children): an element; children are nodes or text. */
function h(tag, props, ...kids) {
  if (props instanceof Node || typeof props !== 'object' || props === null || Array.isArray(props)) { if (props != null && props !== false) kids.unshift(props); props = {}; }
  const [t, ...cls] = tag.split('.'), e = document.createElement(t || 'div'); if (cls.length) e.className = cls.join(' ');
  for (const [k, v] of Object.entries(props)) { if (v == null || v === false) continue; if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'style') for (const [p, x] of Object.entries(v)) e.style.setProperty(p, x); else if (k in e && !k.includes('-') && k !== 'list') e[k] = v; else e.setAttribute(k, v === true ? '' : v); }
  if (t === 'button' && !props.type) e.type = 'button';
  e.append(...kids.flat(3).filter((k) => k != null && k !== false)); return e;
}
const fill = (el, ...kids) => { el.replaceChildren(...kids.flat(3).filter((k) => k != null && k !== false)); return el; };
const press = (text, fn, cls = '') => h(`button.btn${cls ? `.${cls}` : ''}`, { onclick: fn }, text);
/** A button that asks once more before it does something that can't be undone. */
const sure = (text, fn) => { const b = press(text, () => { if (b.dataset.on) { fn(); return; } b.dataset.on = '1'; b.textContent = 'Really?'; setTimeout(() => { delete b.dataset.on; b.textContent = text; }, 3000); }, 'quiet.bad'); return b; };
const toggle = (label, on, fn) => h('button.switch', { role: 'switch', 'aria-checked': String(!!on), 'aria-label': label, onclick: (e) => { const v = e.currentTarget.getAttribute('aria-checked') !== 'true'; e.currentTarget.setAttribute('aria-checked', String(v)); fn(v); } });
const field = (label, input) => h('label.field', label, input);
const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const money = (n) => (n > 0 && n < 0.01 ? '<1¢' : `$${(n ?? 0).toFixed(2)}`);
const ago = (ms) => { const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? 'now' : m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`; };
const since = (ms) => (Date.now() - ms < 60_000 ? 'just now' : `${ago(ms)} ago`);
const HUES = ['#7fd4ff', '#f0f8ff', '#5fe0c8', '#b7a4ff', '#5b8cff', '#8fb8d8', '#a5f0ff'];
const hueOf = (source) => (source === 'Jarvis' ? HUES[0] : HUES[1 + Math.max(0, (state?.feeds ?? []).findIndex((f) => f.name === source)) % 6]);

let state = null, tab = 'home', scenes = null, noGL = false;
// Tabs as people see them, each with the views in it. A group with more than one shows them in a second row.
const GROUPS = [['home', 'Home', ['home']], ['browser', 'Browser', ['browser']], ['school', 'School', ['school']], ['planner', 'Planner', ['calendar', 'checks', 'lists']], ['mail', 'Email', ['mail']], ['news', 'News', ['news']], ['routines', 'Routines', ['routines']], ['worlds', 'World', ['world', 'globe', 'map']], ['science', 'Science', ['elements', 'solar']], ['watch', 'Watch', ['watch']], ['studio', 'Studio', ['edit', 'printer']], ['settings', 'Settings', ['settings', 'phone', 'screens', 'protection', 'costs']]];
const NAMES = { calendar: 'Calendar', checks: 'Weekly checks', lists: 'Lists', world: 'God’s Eye View', globe: 'World map', map: 'My town', elements: 'Elements', solar: 'Solar system', settings: 'Settings', costs: 'Costs', screens: 'Other screens', phone: 'Your phone', protection: 'Protection', edit: 'Photo and video', printer: '3D printer' };
const groupOf = (id) => GROUPS.find(([, , v]) => v.includes(id)), lastIn = {};
const views = {}; // id → { root, update(state), enter(arg), leave() }
const json = {}; const data = (name) => (json[name] ??= fetch(`data/${name}.json`).then((r) => r.json()));
async function threeD(el) {
  if (noGL) return null;
  try { return (scenes ??= await import('./scenes.js')); }
  catch { noGL = true; el.append(h('p.empty', { style: { padding: '30px' } }, '3D isn’t available on this computer.')); return null; }
}
const stageShow = (s, v, el) => { try { s.show(v); return true; } catch { noGL = true; el.append(h('p.empty', { style: { padding: '30px' } }, '3D isn’t available on this computer.')); return false; } };
let toastTimer = 0;
function toast(text, bad = false) { const t = $('toast'), m = h('i', { 'aria-hidden': 'true' }); m.innerHTML = markSVG(); fill(t, m, h('span', text)); t.classList.toggle('bad', bad); t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, bad ? 7000 : 3200); }

// ---------- what Jarvis is doing ----------
const now = { mic: false, thinking: false, live: false, you: '', him: '', level: 0, queue: [], playAt: 0, from: 0, streaming: false };
/** How far through what he's saying out loud he is, 0 to 1. */
const talked = () => (now.playAt > performance.now() ? { text: now.him, part: Math.max(0, Math.min(1, (performance.now() - now.from) / Math.max(1, now.playAt - now.from))) } : null);
const mode = () => (now.mic ? 'listen' : now.playAt > performance.now() ? 'talk' : now.thinking ? 'think' : 'idle');
const WORDS = { listen: 'Listening', talk: 'Speaking', think: 'Thinking', idle: '' };
function hear(m) {
  if (m.kind === 'voice') {
    if (m.type === 'state') { now.mic = m.state === 'listening'; if (now.mic) { now.queue = []; now.playAt = 0; now.level = 0; } }
    else if (m.type === 'level') now.level = m.v;
    else if (m.type === 'meter') { for (const el of document.querySelectorAll('.meter')) { el.style.setProperty('--v', m.v); el.style.setProperty('--f', Math.min(1, m.floor + 0.2)); el.classList.toggle('voice', !!m.voice); } return; }
    else if (m.type === 'partial' || m.type === 'final') now.you = m.text;
  } else if (m.kind === 'speech') {
    // Its loudness, laid end to end the way the overlay plays the sound itself.
    if (m.levels) { const t = performance.now(), at = Math.max(t + 120, now.playAt); if (at > now.playAt) now.from = at; now.queue.push({ at, levels: m.levels }); now.playAt = at + m.secs * 1000; if (now.queue.length > 60) now.queue.shift(); }
    else if (m.stop) { now.queue = []; now.playAt = 0; }
  } else if (m.kind === 'say') { now.him = m.text; now.streaming = false; }
  else if (m.kind === 'live') now.live = !!m.on;
  else if (m.kind === 'agent') {
    const e = m.e; if (e.type === 'start') { now.thinking = true; now.streaming = false; } else if (e.type === 'text') { if (!now.streaming) { now.him = ''; now.streaming = true; } now.him += e.text; now.thinking = false; } else if (e.type === 'tool') now.thinking = true; else if (e.type === 'done') { now.thinking = false; now.streaming = false; } else if (e.type === 'error') { now.thinking = false; if (e.message) now.him = e.message; }
  }
  captions();
}
function loud() {
  if (now.mic) return now.level;
  const t = performance.now(); while (now.queue.length && now.queue[0].at + now.queue[0].levels.length * 50 < t) now.queue.shift();
  const q = now.queue[0]; return q && t >= q.at ? q.levels[Math.floor((t - q.at) / 50)] ?? 0 : 0;
}
const said = h('div.said'), sayState = h('p.state'), sayYou = h('p.you'), sayHim = h('div.him'); said.append(sayState, sayYou, sayHim);
let capTimer = 0, readTimer = 0;
function captions() {
  const m = mode(); sayState.textContent = WORDS[m]; sayYou.textContent = now.you ? `“${now.you}”` : '';
  const t = now.him.replace(/\[[a-z ,]+\]\s*/gi, '').replace(/[*_`#>]/g, '').trim(); fill(sayHim, h('span', t.length > 420 ? `…${t.slice(-420)}` : t));
  $('talk').classList.toggle('live', m === 'listen'); $('talk-label').textContent = m === 'listen' ? 'Listening' : m === 'talk' || m === 'think' ? 'Stop' : 'Talk';
  clearTimeout(capTimer); if (m === 'talk') capTimer = setTimeout(captions, now.playAt - performance.now() + 60);
  // On the other tabs what he says sits above the ask box, and goes again once there's been time to read it.
  clearTimeout(readTimer); const words = m !== 'idle' || (now.fresh && t); document.body.classList.toggle('answering', !!words); if (words && m === 'idle') readTimer = setTimeout(() => { now.fresh = false; document.body.classList.remove('answering'); }, Math.min(40_000, 7000 + t.length * 55)); else if (m !== 'idle') now.fresh = true;
}

// ---------- pieces used twice ----------
const remind = (r) => h(`div.item${r.done ? '.done' : ''}`, h(`button.tick${r.done ? '.on' : ''}`, { 'aria-label': r.done ? `Not done: ${r.text}` : `Done: ${r.text}`, onclick: () => tell('toggle', { id: r.id }) }), h('span.what', r.text), h(`span.t${r.overdue ? '.late' : ''}`, r.when));
const eventRow = (e) => h('div.item', h('span.t', e.allDay ? 'All day' : clock(e.start)), h('span.what', e.title, e.place ? h('small', e.place) : null), h('i', { style: { width: '8px', height: '8px', 'border-radius': '50%', background: hueOf(e.source) }, title: e.source }));
const onDay = (d) => { const a = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), b = a + 864e5; return (state?.events ?? []).filter((e) => e.start < b && (e.end > a || e.start >= a)); };
const clearMail = (m) => { tell('mail_hide', { keys: [m.key] }); toast('Cleared from here. It’s still in your mailbox.'); };
const mailRow = (m, short = false) => h(`div.item.mailrow${m.unread ? '' : '.read'}`, h(`i.lv.l${m.level}`, { title: ['Bulk', 'Can wait', 'Worth reading', 'Needs you'][m.level] }), h('div.what', h('b', m.from), short ? h('small', m.why || m.subject) : [h('div', m.subject), h('p', m.why ? m.why : m.snippet)]), h('span.t', ago(m.at)), h('button.tick', { 'aria-label': `Clear “${m.subject}” from this list`, title: 'Clear it from here', onclick: () => clearMail(m) }));

// ---------- calendar ----------
/** 'sun' → "every Sunday"; 'every 2 weeks' as it is. */
const everyWord = (r) => { const D = { sun: 'Sunday', mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday' }; return r === 'daily' ? 'every day' : r === 'weekdays' ? 'every weekday' : /^[a-z]{3}(?:,|$)/.test(r) ? `every ${r.split(',').map((d) => D[d] ?? d).join(', ')}` : { weekly: 'every week', monthly: 'every month', yearly: 'every year' }[r] ?? r; };
views.calendar = (() => {
  let shown = new Date(), picked = new Date(), only = 'all'; try { only = localStorage.getItem('cal') || 'all'; } catch { /* no storage */ }
  const kinds = h('div.seg', [['all', 'Both'], ['school', 'School'], ['life', 'Life']].map(([k, t]) => h('button', { 'data-k': k, onclick: () => { only = k; try { localStorage.setItem('cal', k); } catch { /* no storage */ } draw(); } }, t))), forKind = h('select', { 'aria-label': 'Which calendar' }, h('option', { value: 'life' }, 'Life'), h('option', { value: 'school' }, 'School'));
  const kindOk = (e) => only === 'all' || (e.kind === 'school' ? 'school' : 'life') === only, dayOf = (d) => onDay(d).filter(kindOk);
  const month = h('div.month'), week = h('div.week-view'), dow = h('div.dow', ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => h('span', d))), name = h('h2'), list = h('div'), title = h('h2'), soon = h('div'), soonBox = h('div.panel', h('div.head', h('h2', 'Coming up')), soon); let span = 'month'; try { span = localStorage.getItem('cal-span') === 'week' ? 'week' : 'month'; } catch { /* no storage */ }
  const spans = h('div.seg', [['month', 'Month'], ['week', 'Week']].map(([k, t]) => h('button', { 'data-k': k, onclick: () => { span = k; shown = new Date(picked); try { localStorage.setItem('cal-span', k); } catch { /* no storage */ } draw(); } }, t)));
  const what = h('input', { type: 'text', placeholder: 'What’s happening', maxLength: 200, 'aria-label': 'Event name' }), at = h('input', { type: 'time', 'aria-label': 'Starts' }), to = h('input', { type: 'time', 'aria-label': 'Ends' }), place = h('input', { type: 'text', placeholder: 'Where (optional)', maxLength: 160, 'aria-label': 'Place' }), again = h('select', { 'aria-label': 'Repeats', onchange: () => { untilBox.hidden = !again.value; } }), until = h('input', { type: 'date', 'aria-label': 'Until' }), untilBox = field('Until (or leave it)', until); untilBox.hidden = true; let asking = null;
  const step = (n) => { if (span === 'week') { picked = new Date(picked.getFullYear(), picked.getMonth(), picked.getDate() + 7 * n); shown = new Date(picked); } else shown = new Date(shown.getFullYear(), shown.getMonth() + n, 1); draw(); };
  /** The seven days against the clock: as many hours as there's something in, at least eight to eight. */
  function drawWeek() {
    const sun = new Date(picked.getFullYear(), picked.getMonth(), picked.getDate() - picked.getDay()), days = Array.from({ length: 7 }, (_, i) => new Date(sun.getFullYear(), sun.getMonth(), sun.getDate() + i)), timed = (d) => dayOf(d).filter((e) => !e.allDay && e.end - e.start < 864e5), hr = (ms, d) => (ms - d.getTime()) / 36e5, all = days.flatMap((d) => timed(d).flatMap((e) => [hr(e.start, d), hr(e.end, d)]));
    const from = Math.max(0, Math.min(8, Math.floor(Math.min(...all, 8)))), to = Math.min(24, Math.max(20, Math.ceil(Math.max(...all, 20)))), y = (n) => `${(100 * (Math.max(from, Math.min(to, n)) - from)) / (to - from)}%`, isNow = (d) => d.toDateString() === new Date().toDateString();
    fill(week, h('div.wk-top', h('span'), days.map((d) => h(`button${isNow(d) ? '.now' : ''}`, { 'aria-pressed': String(d.toDateString() === picked.toDateString()), onclick: () => { picked = d; draw(); } }, h('span', d.toLocaleDateString([], { weekday: 'short' })), h('b', d.getDate()), dayOf(d).filter((e) => !timed(d).includes(e)).slice(0, 3).map((e) => h('span.ev', { style: { '--c': hueOf(e.source) }, title: e.title }, e.title))))),
      h('div.wk-grid', h('div.wk-hours', Array.from({ length: to - from }, (_, i) => h('span', { style: { top: y(from + i) } }, new Date(2000, 0, 1, from + i).toLocaleTimeString([], { hour: 'numeric' })))), days.map((d) => {
        const l = timed(d).sort((p, q) => p.start - q.start), lanes = []; for (const e of l) { let k = lanes.findIndex((end) => end <= e.start); if (k < 0) k = lanes.length; lanes[k] = e.end; e.lane = k; }
        return h(`div.wk-day${isNow(d) ? '.now' : ''}`, { style: { '--n': to - from }, onclick: () => { picked = d; draw(); } }, l.map((e) => h('div.wk-ev', { title: `${clock(e.start)} to ${clock(e.end)}, ${e.title}${e.place ? `, ${e.place}` : ''}`, style: { '--c': hueOf(e.source), top: y(hr(e.start, d)), height: `calc(${y(hr(e.end, d))} - ${y(hr(e.start, d))})`, left: `${(100 * e.lane) / lanes.length}%`, width: `${100 / lanes.length}%` } }, h('b', e.title), h('small', clock(e.start)))), isNow(d) ? h('i.wk-now', { style: { top: y(hr(Date.now(), d)) } }) : null);
      })));
  }
  const add = h('form.panel.day-add', { onsubmit: (e) => { e.preventDefault(); if (!what.value.trim()) return what.focus(); const d = dayKey(picked); tell('event_add', { title: what.value, start: at.value ? `${d}T${at.value}` : d, end: to.value ? `${d}T${to.value}` : undefined, place: place.value, kind: forKind.value, repeat: again.value || undefined, until: until.value || undefined }); if (again.value) toast(`Added: ${what.value.trim()}, ${everyWord(again.value)}.`); what.value = at.value = to.value = place.value = again.value = until.value = ''; untilBox.hidden = true; } }, h('div.head', h('h3', 'Add to this day')), h('div', { style: { display: 'grid', gap: '9px' } }, what, h('div.row', field('From', at), field('To', to), field('Calendar', forKind)), h('div.row', h('div.grow', field('Repeats', again)), h('div.grow', untilBox)), place, h('div.row', h('button.btn.solid', { type: 'submit' }, 'Add'), h('span.hint', 'No time means all day.'))));
  function draw() {
    if (!state) return; for (const b of kinds.children) b.setAttribute('aria-pressed', String(b.dataset.k === only)); if (only !== 'all') forKind.value = only; name.textContent = shown.toLocaleDateString([], { month: 'long', year: 'numeric' });
    for (const b of spans.children) b.setAttribute('aria-pressed', String(b.dataset.k === span)); month.hidden = dow.hidden = span === 'week'; week.hidden = span !== 'week'; if (span === 'week') drawWeek();
    const first = new Date(shown.getFullYear(), shown.getMonth(), 1), cells = [], count = first.getDay() + new Date(shown.getFullYear(), shown.getMonth() + 1, 0).getDate() > 35 ? 42 : 35;
    for (let i = 0; i < count; i++) { const d = new Date(first.getFullYear(), first.getMonth(), 1 - first.getDay() + i), ev = dayOf(d), t = d.toDateString(); cells.push(h(`button.day${d.getMonth() === shown.getMonth() ? '' : '.off'}${t === new Date().toDateString() ? '.now' : d < new Date().setHours(0, 0, 0, 0) ? '.past' : ''}`, { 'aria-pressed': String(t === picked.toDateString()), 'aria-label': `${d.toLocaleDateString([], { month: 'long', day: 'numeric' })}, ${ev.length} events`, onclick: () => { picked = d; draw(); } }, h('span.d', d.getDate()), ev.slice(0, 4).map((e) => h('span.ev', { style: { '--c': hueOf(e.source) } }, e.allDay ? e.title : `${clock(e.start)} ${e.title}`)), ev.length > 4 ? h('span.num', `+${ev.length - 4}`) : null)); }
    fill(month, cells); const ev = dayOf(picked); title.textContent = picked.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
    { const dn = picked.toLocaleDateString([], { weekday: 'long' }), was = again.value, k = `${picked.getDay()}-${picked.getDate()}`; if (again.dataset.k !== k) { again.dataset.k = k; fill(again, [['', 'Never'], [['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][picked.getDay()], `Every ${dn}`], ['every 2 weeks', `Every other ${dn}`], ['weekdays', 'Every weekday'], ['daily', 'Every day'], ['monthly', 'Every month'], ['yearly', 'Every year']].map(([v, t], i) => h('option', { value: v, selected: v === was || (i === 1 && /^[a-z]{3}$/.test(was)) }, t))); } }
    fill(list, ev.length ? ev.map((e) => { const r = eventRow(e); if (e.repeat) r.querySelector('.what').append(h('small', `Repeats ${everyWord(e.repeat)}`)); if (e.source !== 'Jarvis') return r; if (!e.repeat) { r.lastChild.replaceWith(sure('Remove', () => tell('event_remove', { id: e.id }))); return r; }
      r.lastChild.replaceWith(press('Remove', () => { asking = asking === e.id ? null : e.id; draw(); }, 'quiet')); return asking !== e.id ? r : [r, h('div.which', ['one', 'after', 'all'].map((w, i) => press(['Just this day', 'This and later', 'All of them'][i], () => { asking = null; tell('event_remove', { id: e.id, which: w }); }, 'small')))]; }) : h('p.empty', 'Free all day.'), state.feeds.length ? h('div.key', { style: { 'margin-top': '14px' } }, state.feeds.filter((f) => only === 'all' || f.kind === only).map((f) => h('span', h('i', { style: { '--c': hueOf(f.name) } }), f.name, f.error ? h('span.err', ` ${f.error}`) : ''))) : h('p.hint', { style: { 'margin-top': '14px' } }, 'Link Google, Apple, Outlook or your school’s calendar under Settings.'));
    const ahead = state.events.filter((e) => e.start >= new Date().setHours(24, 0, 0, 0) && kindOk(e)).slice(0, 7); soonBox.hidden = !ahead.length; fill(soon, ahead.map((e) => h('button.item.soon', { onclick: () => { const d = new Date(e.start); picked = d; shown = new Date(d); draw(); } }, h('span.t', new Date(e.start).toLocaleDateString([], { weekday: 'short', day: 'numeric' })), h('span.what', e.title), h('span.t', e.allDay ? 'all day' : clock(e.start)))));
  }
  return { root: h('div.view.split.cal-view', h('div.cal', h('div.head', h('div.row', name, h('div.row.tight', press('‹', () => step(-1), 'quiet'), press('Today', () => { shown = new Date(); picked = new Date(); draw(); }, 'quiet'), press('›', () => step(1), 'quiet'))), h('div.row', kinds, spans)), dow, month, week), h('div.rail', h('div.panel', h('div.head', title), list), add, soonBox)), update: draw };
})();

// ---------- lists ----------
views.lists = (() => {
  const rem = h('div'), boards = h('div.boards'), cards = new Map(), t = h('input', { type: 'text', placeholder: 'Remind me to…', maxLength: 200, 'aria-label': 'Reminder' }), d = h('input', { type: 'date', 'aria-label': 'Day' }), at = h('input', { type: 'time', 'aria-label': 'Time' }), n = h('input', { type: 'text', placeholder: 'New list', maxLength: 60, 'aria-label': 'New list name' });
  const remPanel = h('div.panel.reminders', h('div.head', h('h2', 'Reminders')), h('form', { onsubmit: (e) => { e.preventDefault(); if (t.value.trim().length < 2) return t.focus(); const day = d.value || (at.value ? dayKey(new Date()) : ''); tell('remind', { text: t.value, due: day ? `${day}T${at.value || '09:00'}` : null }); t.value = d.value = at.value = ''; } }, h('div.add', t), h('div.add', d, at, h('button.btn', { type: 'submit' }, 'Add'))), rem);
  const newOne = h('form.panel', { onsubmit: (e) => { e.preventDefault(); if (n.value.trim()) tell('list_new', { name: n.value }); n.value = ''; } }, h('div.head', h('h3', 'Start a list')), h('div.row', h('div.grow', n), h('button.btn', { type: 'submit' }, 'Create')), h('p.hint', { style: { 'margin-top': '10px' } }, 'Or just say “add milk and eggs to groceries”.'));
  function card(l) {
    let c = cards.get(l.id);
    if (!c) { const items = h('div'), i = h('input', { type: 'text', placeholder: 'Add an item', maxLength: 200, 'aria-label': `Add to ${l.name}` }), foot = h('div.row'); c = { items, foot, root: h('div.panel', h('div.head', h('h2', l.name), sure('Delete list', () => tell('list_delete', { id: l.id }))), items, h('form.add', { onsubmit: (e) => { e.preventDefault(); if (i.value.trim()) tell('list_add', { id: l.id, text: i.value }); i.value = ''; } }, i, h('button.btn', { type: 'submit' }, 'Add')), foot) }; cards.set(l.id, c); }
    fill(c.items, l.items.length ? l.items.map((x) => h(`div.item${x.done ? '.done' : ''}`, h(`button.tick${x.done ? '.on' : ''}`, { 'aria-label': x.text, onclick: () => tell('list_item', { id: l.id, item: x.id }) }), h('span.what', x.text), h('button.rid', { 'aria-label': `Remove ${x.text}`, title: 'Remove it', onclick: () => tell('list_item', { id: l.id, item: x.id, remove: true }) }, '×'))) : h('p.empty', 'Empty.'));
    fill(c.foot, l.items.some((x) => x.done) ? press('Clear finished', () => tell('list_clear', { id: l.id }), 'quiet') : null); return c.root;
  }
  return { root: h('div.view.lists-view', h('div.lists-left', remPanel), h('div.lists-right', boards)), update(s) {
    const one = (r) => { const x = remind(r); x.classList.add('four'); if (!r.done) x.append(h('button.rid', { 'aria-label': `Drop ${r.text}`, title: 'Drop it', onclick: () => tell('drop', { id: r.id }) }, '×')); return x; }, part = (t, l, c = '') => (l.length ? [h(`h3.part${c}`, t, h('span.num', l.length)), l.map(one)] : null), open = s.today.filter((x) => !x.done), done = [...s.today, ...s.later].filter((x) => x.done);
    fill(rem, open.length || s.later.length || done.length ? [part('Late', open.filter((x) => x.overdue), '.late'), part('Today', open.filter((x) => !x.overdue)), part('Later', s.later.filter((x) => !x.done)), part('Done', done)] : h('p.empty', 'Nothing to remember. Add one above, or just say “remind me to…”.'));
    for (const id of cards.keys()) if (!s.lists.some((l) => l.id === id)) cards.delete(id);
    const want = [...s.lists.map(card), newOne]; if (want.length !== boards.children.length || want.some((x, i) => boards.children[i] !== x)) fill(boards, want);
  } };
})();

// ---------- email ----------
// Three columns by how much each one matters, so nothing is behind a filter.
views.mail = (() => {
  const meta = h('span.num'), boxes = h('div.seg'), acts = h('div.row'), cols = h('div.mail-cols'); let at = ''; const COLS = [['Needs you', 'Nothing urgent.', (l) => l === 3], ['Worth reading', 'Nothing new.', (l) => l === 2], ['Can wait', 'Empty.', (l) => l < 2]];
  function update(s) {
    const m = s.mail; meta.textContent = m.on ? (m.busy ? 'Reading…' : m.at ? `Checked ${since(m.at)}` : '') : '';
    if (!m.boxes.some((b) => b.id === at)) at = ''; const mine = m.items.filter((x) => !at || x.box === at), left = (id) => m.items.filter((x) => (!id || x.box === id) && x.unread && x.level >= 2).length;
    boxes.hidden = m.boxes.length < 2; fill(boxes, [{ id: '', email: 'All inboxes' }, ...m.boxes].map((b) => h('button', { 'aria-pressed': String(b.id === at), onclick: () => { at = b.id; update(state); } }, b.email, left(b.id) ? h('b', left(b.id)) : null)));
    const read = mine.filter((x) => !x.unread).length; fill(acts, meta, read ? press(`Clear read (${read})`, () => tell('mail_hide_read', { box: at || null })) : null, m.cleared ? press(`Bring back (${m.cleared})`, () => tell('mail_unhide'), 'quiet') : null, press('Check now', () => tell('refresh'), 'quiet'));
    if (!m.on) return fill(cols, h('div.hello', h('h2', 'Your inbox, sorted'), h('p', 'Link it and every email lands in one of three columns: needs you, worth reading, can wait.'), press('Link an inbox', () => go('settings', 'accounts'), 'solid')));
    const tops = [...cols.querySelectorAll('.scroll')].map((x) => x.scrollTop);
    fill(cols, m.error ? h('p.err.wide', m.error) : null, COLS.map(([t, none, is], i) => { const l = mine.filter((x) => is(x.level)).sort((a, b) => Number(b.unread) - Number(a.unread) || b.at - a.at); return h(`section.panel.mail-col.l${3 - i}`, h('div.head', h('h2', t), h('span.num', l.filter((x) => x.unread).length ? `${l.filter((x) => x.unread).length} new` : '')), h('div.scroll', l.length ? l.slice(0, 60).map((x) => mailCard(x, at ? '' : m.boxes.length > 1 ? m.boxes.find((b) => b.id === x.box)?.email : '')) : h('p.empty', m.at ? none : 'Reading your inbox…'))); }));
    [...cols.querySelectorAll('.scroll')].forEach((x, i) => { x.scrollTop = tops[i] ?? 0; });
  }
  const mailCard = (m, box) => h(`article.mail-card${m.unread ? '' : '.read'}`, h('div.row', h('b.grow', m.from), h('span.num', ago(m.at)), h('button.tick', { 'aria-label': `Clear “${m.subject}” from this list`, title: 'Clear it from here', onclick: () => clearMail(m) })), h('p.sub', m.subject), m.why || m.snippet ? h('p.why', m.why || m.snippet) : null, box ? h('small', box) : null);
  return { root: h('div.view.mail-view', h('div.head', boxes, acts), cols, h('p.hint', 'Ticking an email clears it from here only. Jarvis can’t send, delete or mark anything in your mailbox.')), update };
})();

// ---------- routines ----------
views.routines = (() => {
  const boards = h('div.boards'), edit = h('div'), modeBox = h('div.modes'), tunes = h('div.panel'), run = new Map(); let draft = null;
  const KINDS = [['open', 'Open'], ['window', 'Window'], ['music', 'Music'], ['lights', 'Lights'], ['say', 'Say'], ['wait', 'Wait'], ['dashboard', 'Dashboard'], ['mode', 'Mode'], ['ask', 'Ask Jarvis']], ACTS = [['left', 'Left half'], ['right', 'Right half'], ['maximize', 'Maximize'], ['minimize', 'Minimize'], ['close', 'Close'], ['focus', 'Bring to front'], ['other_monitor', 'Other monitor'], ['top_left', 'Top left'], ['top_right', 'Top right'], ['bottom_left', 'Bottom left'], ['bottom_right', 'Bottom right'], ['center', 'Center'], ['pin', 'Keep on top'], ['minimize_all', 'Minimize everything']];
  const sel = (opts, v, fn, label) => h('select', { 'aria-label': label, onchange: (e) => fn(e.target.value) }, opts.map(([id, t]) => h('option', { value: id, selected: id === v }, t)));
  const box = (s, k, ph) => h('input', { type: 'text', value: s[k] ?? '', placeholder: ph, 'aria-label': ph, oninput: (e) => { s[k] = e.target.value; } });
  const songs = (s) => { const slot = h('div'), draw = () => fill(slot, s.action === 'volume' ? h('input', { type: 'number', min: 0, max: 100, value: s.level ??= 40, 'aria-label': 'Volume, 0 to 100', oninput: (e) => { s.level = Number(e.target.value); } }) : s.action === 'play' ? box(s, 'target', 'Saved name or link (empty: carry on)') : null); s.action ??= 'play'; draw(); return h('div.two', sel([['play', 'Play'], ['volume', 'Set volume'], ['next', 'Next song'], ['pause', 'Pause']], s.action, (v) => { s.action = v; draw(); }, 'What to do'), slot); };
  const body = (s) => (s.do === 'music' ? songs(s) : s.do === 'lights' ? h('div.two', sel([['on', 'On'], ['off', 'Off']], s.on === false ? 'off' : 'on', (v) => { s.on = v === 'on'; }, 'On or off'), box(s, 'target', 'Which one (empty: all)')) : s.do === 'mode' ? sel([['study', 'Study'], ['game', 'Game'], ['quiet', 'Quiet'], ['off', 'None']], s.mode ??= 'study', (v) => { s.mode = v; }, 'Mode') : s.do === 'open' ? box(s, 'target', 'App, website or file') : s.do === 'window' ? h('div.two', sel(ACTS, s.action ??= 'left', (v) => { s.action = v; }, 'What to do'), box(s, 'app', 'App name')) : s.do === 'say' ? box(s, 'text', 'What he says') : s.do === 'ask' ? box(s, 'text', 'What to ask him') : s.do === 'wait' ? h('input', { type: 'number', min: 1, max: 120, value: s.seconds ??= 3, 'aria-label': 'Seconds', oninput: (e) => { s.seconds = Number(e.target.value); } }) : sel([['on', 'Open it'], ['off', 'Close it']], s.on === false ? 'off' : 'on', (v) => { s.on = v === 'on'; }, 'Dashboard'));
  function editor() {
    if (!draft) return fill(edit); const steps = h('div.steps'), name = h('input', { type: 'text', value: draft.name, placeholder: 'Daddy’s home', maxLength: 60, oninput: (e) => { draft.name = e.target.value; } }), say = h('input', { type: 'text', value: draft.phrases.join(', '), placeholder: 'daddy’s home, I’m home', maxLength: 400, oninput: (e) => { draft.phrases = e.target.value.split(',').map((x) => x.trim()).filter(Boolean); } });
    const draw = () => fill(steps, draft.steps.map((s, i) => h('div.step', h('span.n', i + 1), sel(KINDS, s.do, (v) => { draft.steps[i] = { do: v }; draw(); }, `Step ${i + 1}`), body(s), h('div.row', { style: { gap: '0' } }, h('button.btn.quiet', { 'aria-label': 'Move up', disabled: !i, onclick: () => { draft.steps.splice(i - 1, 0, draft.steps.splice(i, 1)[0]); draw(); } }, '↑'), h('button.btn.quiet.bad', { onclick: () => { draft.steps.splice(i, 1); draw(); } }, 'Remove'))))); draw();
    fill(edit, h('div.panel', { style: { 'margin-bottom': '18px' } }, h('div.head', h('h2', draft.id ? `Edit ${draft.name}` : 'New routine')), h('div.row.wrap', h('div.grow', field('Name', name)), h('div.grow', field('What you say (commas between)', say))), steps, h('div.row', press('Add a step', () => { draft.steps.push({ do: 'open' }); draw(); }), h('span.grow'), press('Cancel', () => { draft = null; editor(); }, 'quiet'), press('Save', () => { tell('routine_save', { ...draft }); draft = null; editor(); }, 'solid')))); name.focus();
  }
  const start = (r) => { draft = r ? { id: r.id, name: r.name, phrases: [...r.phrases], steps: structuredClone(r.steps), enabled: r.enabled } : { name: '', phrases: [], steps: [{ do: 'open' }] }; editor(); edit.scrollIntoView({ block: 'start', behavior: 'smooth' }); };
  const mName = h('input', { type: 'text', placeholder: 'gym', maxLength: 60, 'aria-label': 'Name to say' }), mLink = h('input', { type: 'text', placeholder: 'Spotify or YouTube link', maxLength: 500, 'aria-label': 'Link' }), mList = h('div');
  tunes.append(h('div.head', h('h2', 'Saved music')), mList, h('form.add', { onsubmit: (e) => { e.preventDefault(); if (!mName.value.trim() || !mLink.value.trim()) return toast('It needs a name and a link.', true); tell('music_save', { name: mName.value, link: mLink.value }); mName.value = mLink.value = ''; } }, h('div', { style: { width: '32%' } }, mName), mLink, h('button.btn', { type: 'submit' }, 'Save')), h('p.hint', { style: { 'margin-top': '10px' } }, 'Then “play gym”, or a Music step in a routine. In Spotify: Share, Copy link. “Pause”, “next song” and “turn it down” work any time.'));
  function update(s) {
    fill(mList, s.music.map((m) => h('div.item.two-col', h('span.what', m.name, h('small', m.link.replace(/^spotify:(\w+):.*/, 'Spotify $1').replace(/^https?:\/\/(?:www\.)?/, '').slice(0, 48))), h('span.row', press('Play', () => tell('music', { word: 'play', target: m.name }), 'quiet'), sure('Remove', () => tell('music_remove', { id: m.id }))))));
    if (!modeBox.contains(document.activeElement) || document.activeElement.tagName !== 'SELECT') fill(modeBox, s.modes.map((m) => h(`div.mode-row${s.mode === m.id ? '.lit' : ''}`, h('div.head', h('h3', m.name), toggle(`${m.name} mode`, s.mode === m.id, (v) => tell('mode', { mode: v ? m.id : null }))), h('p.hint', m.about), h('div', { style: { 'margin-top': '8px' } }, field('Also runs', sel([['', 'Nothing else'], ...s.routines.map((r) => [r.id, r.name])], m.routine, (v) => tell('mode_routine', { mode: m.id, id: v }), `Routine for ${m.name} mode`))))));
    fill(boards, s.routines.map((r) => { const st = run.get(r.id) ?? {}; return h('div.panel', { style: { opacity: r.enabled === false ? '.6' : '1' } }, h('div.head', h('h2', r.name), toggle(`${r.name} on`, r.enabled !== false, (v) => tell('routine_on', { id: r.id, on: v }))), h('p.hint', `“${r.phrases.join('” or “')}”`), h('ol.seq', { style: { 'padding-left': '0', 'list-style': 'none' } }, r.text.map((t, i) => h(`li${st[i] ? `.${st[i]}` : ''}`, t))), h('div.row', press('Run', () => tell('routine_run', { id: r.id }), 'solid'), press('Edit', () => start(r), 'quiet'), sure('Delete', () => tell('routine_delete', { id: r.id })), h('span.grow'), h('span.num', r.runs ? `run ${r.runs}×` : ''))); }), h('div.panel', h('div.head', h('h2', 'Make one')), h('p.hint', 'One phrase, any number of steps, no waiting on the AI. Build it here, or say “when I say daddy’s home, play my evening playlist, open Opera GX and welcome me back”.')));
  }
  return { root: h('div.view.split.routines', h('div.main-col', h('div.head', h('h2', 'Routines'), press('New routine', () => start(null), 'solid')), edit, boards), h('div.rail', h('div.panel', h('div.head', h('h2', 'Modes')), modeBox), tunes)), update, ran(m) { if (m.on === true) run.set(m.id, {}); else if (m.step !== undefined) { const r = run.get(m.id) ?? {}; r[m.step] = m.state; run.set(m.id, r); } else if (m.on === false) setTimeout(() => { run.delete(m.id); if (state && tab === 'routines') update(state); }, 2600); if (state && tab === 'routines') update(state); } };
})();

// ---------- globe, solar system ----------
views.globe = (() => {
  const big = h('div.big.stage'), info = h('div'), q = h('input', { type: 'text', placeholder: 'Find a country or town', 'aria-label': 'Find a country' }); let g = null, homeKey = '';
  let at = null; const facts = new Map(), pKey = (p) => `${p.lat},${p.lon}`, all = () => [state?.place && { ...state.place, weather: state.weather, home: true }, ...(state?.places ?? [])].filter(Boolean), addTown = h('input', { type: 'text', placeholder: 'Add a town: Austin, TX', maxLength: 80, 'aria-label': 'Add a town' }), pins = h('div');
  function town(k) {
    const p = all().find((x) => pKey(x) === k); if (!p) { at = null; return show(null); } at = k; const w = p.weather, a = facts.get(k); if (a === undefined) { facts.set(k, null); tell('town', { id: k }); }
    fill(info, h('h2', p.name), w ? [h('div.temp', { style: { margin: '10px 0 4px' } }, h('b', `${w.now.temp}°`), h('span', w.now.sky, h('br'), h('span.num', `feels ${w.now.feels}°, wind ${w.now.wind} ${w.wind ?? ''}`))), h('div.week', w.days.slice(0, 6).map((d) => h('div', { title: d.sky }, h('span', new Date(`${d.day}T12:00`).toLocaleDateString([], { weekday: 'short' })), h('b', `${d.high}°`), h('small', `${d.low}°`), h('small', `${d.rain ?? 0}%`))))] : h('p.empty', 'Checking the weather…'), a ? h('p.about', a.text) : null, h('div.row.wrap', { style: { 'margin-top': '12px' } }, press('What’s going on there?', () => tell('ask', { text: `What’s going on in ${p.name} lately? Look it up and give me three or four sentences.` }), 'solid'), a?.url ? press('Wikipedia', () => tell('link', { url: a.url }), 'quiet') : null, p.home ? null : press('Make it home', () => tell('place_set', { text: p.name }), 'quiet'), p.home ? null : sure('Remove', () => { at = null; show(null); tell('place_remove', { id: k }); })));
  }
  const show = (c) => { at = null; fill(info, c ? [h('h2', c.n), h('p.hint', { style: { margin: '6px 0 14px' } }, `Around ${Math.abs(Math.round(c.c[1]))}°${c.c[1] < 0 ? 'S' : 'N'}, ${Math.abs(Math.round(c.c[0]))}°${c.c[0] < 0 ? 'W' : 'E'}`), h('div.row.wrap', press('Tell me about it', () => tell('ask', { text: `Give me a short, interesting briefing on ${c.n}: what it's known for and what's going on there lately.` }), 'solid'), press('What time is it there?', () => tell('ask', { text: `What time is it in ${c.n} right now?` })))] : h('p.empty', 'Click a country. Drag to turn the globe, scroll to come closer. The bright side is where it’s daytime right now.')); };
  const setHome = () => { const l = all(); g?.towns(l.filter((p) => !p.home)); fill(pins, l.map((p) => h('button.pin2', { 'aria-pressed': String(at === pKey(p)), onclick: () => { g?.go(p.lon, p.lat, 1.7); town(pKey(p)); setHome(); } }, h(`i${p.home ? '.base' : ''}`), h('span', p.name), h('b.num', p.weather ? `${p.weather.now.temp}°` : '–')))); if (at) town(at); const k = JSON.stringify(state?.place ?? null); if (g && k !== homeKey) { homeKey = k; g.home(state?.place ?? null); } };
  return { root: h('div.view.split', h('div.big', big), h('div.rail', h('form.panel', { onsubmit: (e) => { e.preventDefault(); const v = q.value.trim(), t = v && all().find((p) => p.name.toLowerCase().startsWith(v.toLowerCase())); if (t) { g?.go(t.lon, t.lat, 1.7); town(pKey(t)); } else if (g && v && !g.find(v)) toast('I don’t have that country on the globe.', true); } }, h('div.row', h('div.grow', q), h('button.btn', { type: 'submit' }, 'Go'))), h('div.panel', info), h('div.panel', h('div.head', h('h2', 'Your towns')), pins, h('form.row', { style: { 'margin-top': '10px' }, onsubmit: (e) => { e.preventDefault(); if (addTown.value.trim()) { tell(state?.place ? 'place_add' : 'place_set', { text: addTown.value }); addTown.value = ''; } } }, h('div.grow', addTown), h('button.btn', { type: 'submit' }, 'Add'))), press('Back to home', () => state?.place && g?.go(state.place.lon, state.place.lat, 2.6)))),
    async enter() { const s = await threeD(big); if (!s) return; if (!g) { show(null); const d = await data('globe'); if (tab !== 'globe') return; g = s.globe(big, d, (c, lon, lat, k) => { if (k) town(k === 'home' ? pKey(state.place) : k); else show(c); setHome(); }); } if (stageShow(s, g, big)) setHome(); }, update: setHome, about(m) { facts.set(m.id, m.about); if (at === m.id && tab === 'globe') town(m.id); } };
})();
views.solar = (() => {
  const big = h('div.big.stage'), info = h('div'), date = h('span.num'), sp = h('input', { type: 'range', min: 0, max: 100, value: 0, 'aria-label': 'How fast time runs' }), said2 = h('output.num', 'Real time'); let v = null, P = null;
  const speed = () => { const n = Number(sp.value), d = n < 4 ? 0 : Math.round(Math.pow(n / 100, 2.4) * 900); sp.style.setProperty('--p', n / 100); v?.speed(d); said2.textContent = d ? `${d < 60 ? `${d} days` : `${(d / 365.25).toFixed(1)} years`} a second` : 'Real time'; }; sp.addEventListener('input', speed);
  const show = (i) => { const p = P?.[i]; fill(info, p ? [h('h2', p.name), h('p', { style: { margin: '6px 0' } }, p.fact), h('dl.facts', [['From the Sun', `${p.au} AU`], ['Width', `${(p.km * 2).toLocaleString()} km`], ['Year', p.year], ['Moons', String(p.moons)], ['Temperature', p.temp]].flatMap(([a, b]) => [h('dt', a), h('dd', b)])), h('div.row', { style: { 'margin-top': '14px' } }, press('Tell me more', () => tell('ask', { text: `Tell me something fascinating about ${p.name}.` }), 'solid'))] : i === -1 ? [h('h2', 'The Sun'), h('p', { style: { margin: '6px 0' } }, 'More than 99.8% of everything in the solar system, by weight.')] : h('p.empty', 'Click a planet to fly to it. They’re where they really are today; sizes and distances are squeezed to fit.')); };
  return { root: h('div.view.split', h('div.big', big), h('div.rail', h('div.panel', h('div.head', h('h3', 'Time'), date), sp, h('div.row', { style: { 'margin-top': '8px', 'justify-content': 'space-between' } }, said2, press('Today', () => { v?.today(); sp.value = 0; speed(); }, 'quiet'))), h('div.panel', info), press('See the whole system', () => { v?.pick(NaN); show(null); }))),
    async enter() { const s = await threeD(big); if (!s || tab !== 'solar') return; P = s.PLANETS; if (!v) { v = s.solar(big, show); show(null); } stageShow(s, v, big); }, tick() { if (v) { const t = v.date().toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' }); if (date.textContent !== t) date.textContent = t; } }, update() {} };
})();

// ---------- elements and compounds ----------
views.elements = (() => {
  const CAT = { Nonmetals: '#6fdcff', 'Noble gases': '#b7a4ff', 'Alkali metals': '#5b8cff', 'Alkaline earth metals': '#f0f8ff', Metalloids: '#7ff0b8', Halogens: '#e9e27a', 'Poor metals': '#8fb8ff', 'Transition metals': '#4aa8e0', Lanthanides: '#e79bd6', Actinides: '#ff7fae' };
  const pickBox = h('div'), view = h('div.stage'), top = h('div.top'), info = h('div.info'), q = h('input', { type: 'text', placeholder: 'Iron, Fe, caffeine…', 'aria-label': 'Find an element or compound' }); let kind = 'el', v = null, E = null, C = null, at = null, want = null;
  const seg = h('div.seg', [['Elements', 'el'], ['Compounds', 'comp']].map(([t, k]) => h('button', { 'aria-pressed': String(k === kind), onclick: () => { kind = k; list(); if (k === 'comp' && at?.sh) pick(C[0]); if (k === 'el' && at && !at.sh) pick(E[0]); } }, t)));
  function list() {
    [...seg.children].forEach((b, i) => b.setAttribute('aria-pressed', String((i ? 'comp' : 'el') === kind))); const f = q.value.trim().toLowerCase(), hit = (x) => !f || x.name.toLowerCase().includes(f) || (x.s ?? x.formula).toLowerCase() === f || String(x.n ?? '') === f;
    if (kind === 'el') fill(pickBox, h('div.table', E.map((e) => h(`button.el${hit(e) ? '' : '.dim'}`, { style: { '--c': CAT[e.cat] ?? '#8aa', 'grid-row': String(e.row), 'grid-column': String(e.col) }, 'aria-label': e.name, 'aria-pressed': String(at === e), title: e.name, onclick: () => pick(e) }, h('small', e.n), h('b', e.s)))), h('div.key', Object.entries(CAT).map(([n, c]) => h('span', h('i', { style: { '--c': c } }), n))));
    else fill(pickBox, h('div.comp', C.filter(hit).map((c) => h('button', { 'aria-pressed': String(at === c), onclick: () => pick(c) }, c.name, h('small', sub(c.formula))))), C.some(hit) ? null : h('p.empty', 'Not in here. ', press('Ask Jarvis to draw it', () => tell('ask', { text: `Draw the compound ${q.value}.` }), 'quiet')));
  }
  const sub = (f) => f.replace(/\d/g, (d) => '₀₁₂₃₄₅₆₇₈₉'[d]), temp = (k) => (k == null ? 'not known' : `${Math.round(k - 273.15).toLocaleString()} °C`);
  function pick(x) {
    at = x; if (x.sh) v?.atom(x); else v?.molecule(x);
    if (x.sh) { fill(top, h('div.sym', { style: { color: CAT[x.cat] } }, x.s), h('h2', `${x.name}, ${x.n}`), h('p', { style: { color: 'var(--soft)', 'max-width': '34ch' } }, x.use)); const st = x.mp == null ? null : x.mp > 298 ? 'Solid' : x.bp && x.bp < 298 ? 'Gas' : 'Liquid'; fill(info, h('div.panel', { style: { 'pointer-events': 'auto' } }, h('dl.facts', { style: { 'margin-top': '0', 'grid-template-columns': 'auto 1fr auto 1fr' } }, [['Weight', String(x.m)], ['Shells', x.sh.join(' · ')], ['Melts', temp(x.mp)], ['Boils', temp(x.bp)], ['Density', x.d == null ? 'not known' : `${x.d} g/cm³`], ['At room temp.', st ?? 'varies'], ['Electrons', x.ec], ['Found', x.y ? String(x.y) : 'Ancient']].flatMap(([a, b]) => [h('dt', a), h('dd', b)])), h('div.row', { style: { 'margin-top': '10px' } }, press('Tell me more', () => tell('ask', { text: `Tell me about the element ${x.name}: what makes it interesting and where I'd run into it.` })), h('span.hint', 'A simplified (Bohr) picture: real electrons are clouds.')))); }
    else { const n = {}; for (const a of x.atoms) n[a[0]] = (n[a[0]] ?? 0) + 1; fill(top, h('div.sym', { style: { 'font-size': '40px' } }, sub(x.formula)), h('h2', x.name), h('p', { style: { color: 'var(--soft)', 'max-width': '36ch' } }, x.why)); fill(info, h('div.panel', { style: { 'pointer-events': 'auto' } }, h('div.key', { style: { 'margin-top': '0' } }, Object.entries(n).map(([s, c]) => h('span', h('i', { style: { '--c': scenes?.ATOM_COLOR[s] ?? '#d0a0ff' } }), E.find((e) => e.s === s)?.name ?? s, x.crystal ? '' : ` ×${c}`))), h('div.row', { style: { 'margin-top': '10px' } }, press('Tell me more', () => tell('ask', { text: `Tell me about ${x.name} (${x.formula}): what it does and how it's made.` })), h('span.num', `${x.mass} g/mol`)))); }
    for (const b of pickBox.querySelectorAll('[aria-pressed]')) b.setAttribute('aria-pressed', String((b.getAttribute('aria-label') ?? b.firstChild?.textContent) === x.name));
  }
  const find = (t) => { const f = String(t).trim().toLowerCase(); return E.find((e) => e.name.toLowerCase() === f || e.s.toLowerCase() === f) ?? C.find((c) => c.name.toLowerCase() === f || c.formula.toLowerCase() === f) ?? E.find((e) => e.name.toLowerCase().startsWith(f)) ?? C.find((c) => c.name.toLowerCase().includes(f)); };
  q.addEventListener('input', () => { if (!E) return; const f = q.value.trim().toLowerCase(); if (f && !E.some((e) => e.name.toLowerCase().includes(f) || e.s.toLowerCase() === f) && C.some((c) => c.name.toLowerCase().includes(f) || c.formula.toLowerCase() === f)) kind = 'comp'; list(); });
  return { root: h('div.view.matter', h('div.pick', h('form.row', { onsubmit: (e) => { e.preventDefault(); const x = E && find(q.value); if (x) { kind = x.sh ? 'el' : 'comp'; list(); pick(x); } } }, seg, h('div.grow', q)), pickBox), h('div.viewer', view, top, info)),
    async enter(arg) { if (arg) want = arg; const s = await threeD(view); [E, C] = await Promise.all([data('elements'), data('compounds')]); if (tab !== 'elements') return; if (s && !v) v = s.matter(view); if (s) stageShow(s, v, view); const x = (want && find(want)) || at || E[25]; want = null; kind = x.sh ? 'el' : 'comp'; list(); pick(x); }, update() {} };
})();

// ---------- map ----------
views.map = (() => {
  const el = h('div', { id: 'map' }), note = h('p.err', { hidden: true }, 'The map needs the internet, and I can’t reach it right now.'), box = h('div.over'), head = h('div'); let map = null, key = '', d3 = true;
  async function sync() { const p = state?.place, k = JSON.stringify(p ?? null); if (tab !== 'map') return; if (!p) { fill(head, h('p.empty', 'Tell me your town first. ', press('Set it', () => go('settings', 'house'), 'quiet'))); return; } if (k === key) return map?.resize(); key = k;
    fill(head, h('div.head', { style: { 'margin-bottom': '0' } }, h('h2', p.name), press('Flat', (e) => { d3 = !d3; map?.tilt(d3); e.target.textContent = d3 ? 'Flat' : '3D'; }, 'quiet')));
    if (map) return map.go(p); try { const m = await import('./map.js'); map = await m.townMap(el, p, { onTrouble: (bad) => { note.hidden = !bad; } }); } catch { note.hidden = false; key = ''; } }
  box.append(h('div.panel', head, note)); return { root: h('div.view', el, box), enter: sync, update: sync };
})();

// ---------- costs ----------
views.costs = (() => {
  const sums = h('div.sums'), bars = h('div.bars', { role: 'img' }), lab = h('div.lab'), models = h('div'), cap = h('input', { type: 'number', min: 0, step: 0.5, 'aria-label': 'Daily limit in dollars' }), notes = h('p.hint');
  return { root: h('div.view.pages', h('div.narrow.costs', sums, bars, lab, h('div.set', { style: { 'margin-top': '28px' } }, h('div.panel', h('div.head', h('h2', 'Where it went'), h('span.num', '30 days')), models), h('form.panel', { onsubmit: (e) => { e.preventDefault(); tell('set', { key: 'dailyCap', value: Number(cap.value) || 0 }); toast(Number(cap.value) > 0 ? `He’ll stop at $${Number(cap.value).toFixed(2)} a day.` : 'No daily limit.'); } }, h('div.head', h('h2', 'Daily limit')), h('p.hint', 'At this much in a day, Jarvis stops calling Claude until midnight. Commands and routines still work. 0 is no limit.'), h('div.row', { style: { 'margin-top': '12px' } }, h('span', '$'), h('div', { style: { width: '120px' } }, cap), h('button.btn', { type: 'submit' }, 'Save')))), h('div', { style: { 'margin-top': '20px' } }, notes))),
    update(s) {
      const c = s.cost, max = Math.max(0.01, ...c.days.map((d) => d.cost)); fill(sums, [['Today', c.today], ['7 days', c.week], ['30 days', c.month]].map(([t, v]) => h('div', h('p', { style: { color: 'var(--soft)' } }, t), h('p.big-n', money(v)))));
      bars.setAttribute('aria-label', `Cost per day: ${c.days.map((d) => `${d.day} ${money(d.cost)}`).join(', ')}`); fill(bars, c.days.map((d, i) => h(`div${i === c.days.length - 1 ? '.now' : ''}`, { title: `${d.day}: ${money(d.cost)}, ${d.requests} requests` }, d.cost ? h('span', money(d.cost)) : null, h('i', { style: { height: `${(d.cost / max) * 86}%` } })))); fill(lab, c.days.map((d) => h('span', String(Number(d.day.slice(8))))));
      fill(models, c.models.length ? c.models.map(([n, v]) => h('div.item', { style: { 'grid-template-columns': '1fr auto' } }, h('span.what', n), h('span.t', money(v)))) : h('p.empty', 'Nothing yet.')); if (document.activeElement !== cap) cap.value = s.settings.dailyCap || '';
      notes.textContent = `An estimate from Claude’s list prices. Voice (Fish Audio) and web searches are billed separately and aren’t in it.${c.unpriced.length ? ` No price known for ${c.unpriced.join(', ')}.` : ''}`;
    } };
})();

// ---------- settings ----------
// One subject at a time, listed down the side with the rest of the group.
const SECTIONS = [['him', 'Jarvis himself', ['Names', 'Personality', 'Speaking up']], ['voice', 'Listening and talking', ['Your mic', 'Your voice', 'Conversation', 'Messages']], ['display', 'Display and updates', ['This display', 'Updates']], ['house', 'Town, lights, camera', ['Your town', 'Lights', 'Camera']], ['accounts', 'Calendars and email', ['Calendars', 'Email']]]; let section = 'him';
const into = (el, ...k) => { el.append(...k); return el; };
views.settings = (() => {
  const slides = [], switches = [], picks = []; let learnKey = '', had = -1, byHand = false; const lampAt = h('input', { type: 'text', placeholder: '192.168.1.23', maxLength: 40, 'aria-label': 'The light’s address' });
  const slide = (key, label, min, max, step, words, note) => { const out = h('output'), r = h('input', { type: 'range', min, max, step, 'aria-label': label }), show = () => { r.style.setProperty('--p', (r.value - min) / (max - min)); out.textContent = words(Number(r.value)); if (key === 'sarcasm') wit.textContent = `“${WIT.find(([n]) => r.value <= n)[1]}”`; }; r.addEventListener('input', show); r.addEventListener('change', () => tell('set', { key, value: Number(r.value) })); slides.push([key, r, show]); return h('div.opt.wide', h('div.row', h('span.grow', label), out), r, note ? h('small', note) : null); };
  const flip = (key, label, note) => { const s = toggle(label, false, (v) => { tell('set', { key, value: v }); if (key === 'dashEffects') fx(v); }); switches.push([key, s]); return h('div.opt', h('span', label, h('small', note)), s); };
  const town = h('input', { type: 'text', placeholder: 'Town, state', maxLength: 80 }), townNow = h('p.hint'), feeds = h('div'), fname = h('input', { type: 'text', placeholder: 'School', maxLength: 40 }), furl = h('input', { type: 'url', placeholder: 'https://… .ics', maxLength: 2000 }), box = h('div'), email = h('input', { type: 'email', placeholder: 'you@gmail.com', autocomplete: 'off' }), pass = h('input', { type: 'password', placeholder: '16-letter app password', autocomplete: 'off' }), host = h('input', { type: 'text', placeholder: 'Only if it’s not Gmail, iCloud, Yahoo…' }), up = h('div');
  const web = (t, url) => h('a', { href: '#', onclick: (e) => { e.preventDefault(); tell('link', { url }); } }, t);
  const barge = (n) => (n < 0 ? 'Never' : n === 0 ? 'Only “stop”, “wait”, “Jarvis”' : n === 1 ? 'Any word' : `${n} words in a row`);
  const panel = (t, ...k) => h('div.panel', h('div.head', h('h2', t)), ...k);
  // Lists of their own: what wakes him, and what he calls them. Each says what it holds, with a way out and a way in.
  const lists = []; const own = (key, label, hold, note, empty) => {
    const box = h('div.chips'), inp = h('input', { type: 'text', placeholder: hold, maxLength: 60, 'aria-label': label }); let l = [];
    const save = (n) => tell('set', { key, value: n }); lists.push([key, (v) => { l = v; fill(box, v.length ? v.map((x) => h('span.chip2', h('span', x), h('button', { 'aria-label': `Remove ${x}`, title: 'Remove', onclick: () => save(l.filter((y) => y !== x)) }, '×'))) : h('p.hint', empty)); }]);
    return h('div.own', h('h3', label), box, h('form.row', { onsubmit: (e) => { e.preventDefault(); const t = inp.value.trim(); inp.value = ''; if (t) tell('name_add', { key, text: t }); } }, h('div.grow', inp), h('button.btn', { type: 'submit' }, 'Add')), h('p.hint', { style: { 'margin-top': '8px' } }, note));
  };
  const near = h('div'), learnBox = h('div'), lampBox = h('div'), arrive = h('div'), town2 = h('input', { type: 'text', placeholder: 'Another town, state', maxLength: 80, 'aria-label': 'Another town' }), fkind = h('select', {}, h('option', { value: '' }, 'Guess'), h('option', { value: 'school' }, 'School'), h('option', { value: 'life' }, 'Life')), kUser = h('input', { type: 'email', autocomplete: 'off' }), kPass = h('input', { type: 'password', autocomplete: 'off' }), mailBoxes = h('div'), hourWord = (n) => (n % 24 === 0 ? 'midnight' : n === 12 ? 'noon' : `${n % 12 || 12} ${n < 12 ? 'AM' : 'PM'}`);
  const choice = (key, label, opts, note) => { const s = h('select', { 'aria-label': label, onchange: (e) => tell('set', { key, value: e.target.value }) }, opts.map(([v, t]) => h('option', { value: v }, t))); picks.push([key, s]); return h('div.opt', h('span', label, note ? h('small', note) : null), h('div', { style: { width: '150px' } }, s)); };
  const kasaForm = h('form.stack', { onsubmit: (e) => { e.preventDefault(); tell('kasa_link', { user: kUser.value, pass: kPass.value }); kPass.value = ''; toast('Trying that with your lights…'); } }, h('p.hint', 'Newer Kasa lights only listen to their owner. Use the email and password from the Kasa app: they’re kept in Windows’ encrypted store and only used with the lights, over your own Wi-Fi.'), field('Kasa email', kUser), field('Kasa password', kPass), h('div.row', h('button.btn.solid', { type: 'submit' }, 'Sign in')));
  // Updates from a private page: a key of his own that can only read this one project.
  const upKey = h('input', { type: 'password', autocomplete: 'off', maxLength: 300, placeholder: 'github_pat_…' }); let keyOpen = false;
  const upHow = h('form.stack', { hidden: true, onsubmit: (e) => { e.preventDefault(); if (!upKey.value.trim()) return upKey.focus(); tell('update_key', { key: upKey.value }); upKey.value = ''; toast('Trying that key…'); } },
    h('ol.steps', h('li', 'Press ', press('Make a key on GitHub', () => tell('link', { url: 'https://github.com/settings/personal-access-tokens/new?name=Jarvis%20updates&description=Lets%20Jarvis%20download%20its%20updates&contents=read' }), 'small'), ' and sign in.'), h('li', 'Under Repository access, choose “Only select repositories”, then jarvis-0.2.'), h('li', 'Under Permissions, give it Contents, set to Read-only. Nothing else.'), h('li', 'Pick the longest expiry it offers, press Generate token, and copy it.')), field('Paste the key here', upKey), h('div.row', h('button.btn.solid', { type: 'submit' }, 'Use this key'), press('Cancel', () => { keyOpen = false; upHow.hidden = true; upKey.value = ''; }, 'quiet')), h('p.hint', 'It’s kept in Windows’ encrypted store and only ever sent to GitHub.')), upPriv = h('div');
  const addMail = press('Add another inbox', () => { mailForm.hidden = false; addMail.hidden = true; email.focus(); });
  const mailForm = h('form', { style: { display: 'grid', gap: '10px' }, onsubmit: (e) => { e.preventDefault(); tell('mail_set', { email: email.value, pass: pass.value, host: host.value }); pass.value = ''; toast('Checking that inbox…'); } }, field('Email', email), field('App password', pass), field('Mail server', host), h('div.row', h('button.btn.solid', { type: 'submit' }, 'Link inbox')), h('p.hint', 'Gmail won’t take your normal password here. Turn on 2-Step Verification, then make an ', web('app password', 'https://myaccount.google.com/apppasswords'), '. It’s kept in Windows’ encrypted store and only used to read.'));
  const wit = h('i');
  const WIT = [[5, 'Your essay is due tomorrow, sir.'], [30, 'Your essay is due tomorrow, sir. I thought you might like to know today.'], [55, 'Your essay is due tomorrow, sir. A detail, I’m sure.'], [80, 'Your essay is due tomorrow, sir. I see we’ve chosen suspense again.'], [100, 'Your essay is due tomorrow, sir. Shall I notify the teacher now, or let the blank page speak for itself?']];
  const page = h('div.view.pages'), sec = (id) => { if (!SECTIONS.some(([k]) => k === id)) return; section = id; const l = SECTIONS.find(([k]) => k === id)[2]; for (const p of page.querySelectorAll('.set > .panel')) p.hidden = !l.includes(p.querySelector('h2').textContent); page.scrollTop = 0; };
  setTimeout(() => sec(section));
  return { root: into(page, h('div.set',
    panel('Names', own('wakeNames', 'What wakes him', 'Friday, or: wake up buddy', 'A name works after “hey”. Two to five words work as you say them. Longer ones are heard more reliably.', 'Jarvis'), flip('wakeBare', 'The name alone is enough', '“Jarvis, lights off”, without “hey”. He may wake by mistake now and then when you talk about him.'), own('callMe', 'What he calls you', 'Boss', 'He goes round the list. You can also say “call me boss”.', 'Nothing at all. Add one if you like.')),
    panel('Your mic', h('div.opt.wide', h('div.meter', { role: 'img', 'aria-label': 'Live microphone level' }, h('i'), h('b')), h('small', 'Talk from across the room. The bar should pass the white mark when you speak and stay under it when you don’t.')), slide('gain', 'Boost', 0.5, 8, 0.25, (n) => `${Math.round(n * 100)}%`), slide('sensitivity', 'Sensitivity', 0, 100, 5, (n) => (n < 35 ? `${n}, ignores quiet sounds` : n > 65 ? `${n}, hears quiet voices` : `${n}, normal`)), slide('pauseEnds', 'Wait after I speak', 0.3, 30, 0.1, (n) => `${n.toFixed(1)} s`)),
    panel('Your voice', learnBox, flip('voiceId', 'Only listen to me', 'Ignores people and TVs that clearly aren’t you. Holding the talk keys always works.'), slide('voiceLoose', 'How sure he needs to be', 0, 100, 5, (n) => (n < 35 ? 'Strict' : n < 70 ? 'Relaxed' : 'Very relaxed'), 'Relaxed lets your morning voice, a cold or a whisper through. It’s a filter, not a lock: a close match can still get in.')),
    panel('Speaking up', choice('speakUp', 'How much he brings up himself', [['off', 'Nothing'], ['little', 'Only what can’t wait'], ['normal', 'The useful things'], ['lots', 'Everything']], 'Practice in 40 minutes, work due tonight, a test tomorrow, an urgent email. Uses no credits.'), slide('upFrom', 'From', 0, 23, 1, hourWord), slide('upTo', 'Until', 1, 24, 1, hourWord), flip('duck', 'Quieter music while we talk', 'Turns music down while you or he speaks, then back up.')),
    panel('Conversation', flip('soonEnds', 'Answer when I sound finished', 'He starts after a short breath instead of the whole wait. “Turn on the…” still gets time.'), flip('quickThink', 'Answer without thinking first', 'Quicker. Off: slower, and better at hard questions.'), slide('bargeWords', 'What it takes to interrupt him', -1, 12, 1, barge, 'He listens for real words, not noise, and ignores his own voice.'), flip('liveVoice', 'Keep the conversation going', 'After you wake him, just keep talking. “Goodbye” ends it.'), flip('wakeWord', 'Listen for his name', 'The mic stays on. What it hears is checked on this PC, not sent anywhere.'), flip('morningBrief', 'Morning briefing', 'With the first thing you say each day: weather, schedule, email and what’s due.')),
    panel('Personality', slide('sarcasm', 'Sarcasm', 0, 100, 5, (n) => `${n}%, ${n <= 5 ? 'none' : n <= 30 ? 'a trace' : n <= 55 ? 'dry' : n <= 80 ? 'sharp' : 'merciless'}`, 'Only how he puts things, never what he does. Or say “set your sarcasm to 70”. It starts with his next answer.'), h('p.hint.wit', { 'aria-live': 'polite' }, wit)),
    panel('Messages', slide('replyTime', 'How long they stay', 0.5, 6, 0.25, (n) => (n < 1 ? 'Brief' : n <= 1.5 ? 'Short' : n <= 2.5 ? 'Normal' : n <= 4 ? 'Long' : 'Very long'), 'The bubble beside your mouse. Longer replies always stay longer. While this window is in front, replies only show here.')),
    panel('This display', flip('dashEffects', 'Glow, glass and depth', 'Turn off on a slow PC or while gaming. The 3D tabs still work, more simply.'), flip('dashFull', 'Open full screen', 'F11 switches any time.'), flip('dashStart', 'Open when Jarvis starts', 'Straight to Home.'), flip('worldSmooth', 'Smoother God’s Eye View', 'Lighter graphics and fewer layers to start with. Off looks sharper and works the graphics card harder.'), flip('pcLine', 'This PC on Home', 'How busy it is, memory and free space, in one small line.')),
    panel('Your town', townNow, h('form.row', { style: { 'margin-top': '10px' }, onsubmit: (e) => { e.preventDefault(); if (town.value.trim()) tell('place_set', { text: town.value }); town.value = ''; } }, h('div.grow', town), h('button.btn', { type: 'submit' }, 'Save')), h('p.hint', { style: { 'margin-top': '10px' } }, 'For the weather, the map and the globe. Kept on this PC.'), h('h3', { style: { 'margin-top': '14px' } }, 'Other towns'), near, h('form.row', { style: { 'margin-top': '8px' }, onsubmit: (e) => { e.preventDefault(); if (town2.value.trim()) tell('place_add', { text: town2.value }); town2.value = ''; } }, h('div.grow', town2), h('button.btn', { type: 'submit' }, 'Add'))),
    panel('Lights', lampBox),
    panel('Camera', flip('camera', 'Let him see', 'Off unless you turn it on, and only while this window is open. A light in the top bar shows when it’s on. Say “what am I holding?”: one picture goes to Claude with that question, and none are kept.'), flip('cameraGreet', 'Greet me when I sit down', 'Notices a face, on this PC. It can’t tell whose.'), arrive),
    panel('Calendars', feeds, h('form', { style: { display: 'grid', gap: '10px', 'margin-top': '8px' }, onsubmit: (e) => { e.preventDefault(); if (!furl.value.trim()) return furl.focus(); tell('feed_add', { name: fname.value || 'Calendar', url: furl.value, kind: fkind.value || null }); furl.value = fname.value = ''; toast('Fetching that calendar…'); } }, h('div.row', h('div', { style: { width: '34%' } }, field('Name', fname)), h('div.grow', field('Its private link', furl)), h('div', { style: { width: '92px' } }, field('Kind', fkind))), h('div.row', h('button.btn.solid', { type: 'submit' }, 'Link calendar'))), h('p.hint', { style: { 'margin-top': '10px' } }, 'Google: Settings, your calendar, Integrate calendar, “Secret address in iCal format”. Canvas: Calendar, then Calendar Feed at the bottom right. Read only.')),
    panel('Email', mailBoxes, box), panel('Updates', up, upPriv, upHow))),
    enter(arg) { if (arg) sec(String(arg)); tell('meter', { on: true }); }, leave() { tell('meter', { on: false }); },
    update(s) {
      for (const [k, r, show] of slides) if (document.activeElement !== r || !r.matches(':active')) { r.value = s.settings[k]; show(); } for (const [k, b] of switches) b.setAttribute('aria-checked', String(!!s.settings[k])); for (const [k, x] of picks) if (document.activeElement !== x) x.value = s.settings[k];
      for (const [k, f] of lists) f(s[k] ?? []); learn(s); lamps(s); fill(near, s.places.map((p) => h('div.item.two-col', h('span.what', p.name, h('small', p.weather ? `${p.weather.now.temp}°, ${p.weather.now.sky}` : 'Checking…')), sure('Remove', () => tell('place_remove', { id: `${p.lat},${p.lon}` })))));
      if (!arrive.contains(document.activeElement)) fill(arrive, h('div.opt', h('span', 'When I come back, run', h('small', 'After 20 minutes away, instead of a greeting.')), h('div', { style: { width: '170px' } }, h('select', { 'aria-label': 'Routine when I come back', onchange: (e) => tell('arrive_routine', { id: e.target.value }) }, h('option', { value: '' }, 'Just a greeting'), s.routines.map((r) => h('option', { value: r.id, selected: r.id === s.arriveRoutine }, r.name))))));
      townNow.textContent = s.place ? s.place.name : 'Not set.'; fill(feeds, s.feeds.map((f) => h('div.item', h('i', { style: { width: '9px', height: '9px', background: hueOf(f.name), 'border-radius': '2px' } }), h('span.what', f.name, f.error ? h('span.err', ` ${f.error}`) : h('small', f.at ? `Updated ${since(f.at)}` : 'Fetching…')), h('span.row', h('button.btn.small', { title: 'Which calendar it belongs to. Press to switch', onclick: () => tell('feed_kind', { id: f.id, to: f.kind === 'school' ? 'life' : 'school' }) }, f.kind === 'school' ? 'School' : 'Life'), sure('Remove', () => tell('feed_remove', { id: f.id }))))));
      fill(mailBoxes, s.mail.boxes.map((b) => h('div.item.two-col', h('span.what', b.email, b.error ? h('small.err', b.error) : h('small', b.at ? `Checked ${since(b.at)}` : 'Checking…')), sure('Unlink', () => tell('mail_remove', { id: b.id })))), s.mail.on ? sortRow(s) : null);
      if (!box.firstChild) fill(box, addMail, mailForm); const n = s.mail.boxes.length; if (n !== had) { mailForm.hidden = n > 0; had = n; } addMail.hidden = !n || !mailForm.hidden;
      const u = s.update; fill(up, h('div.item', { style: { 'grid-template-columns': '1fr auto' } }, h('span.what', `Version ${s.version}`, h('small', u.installing ? 'Installing…' : u.available ? `Version ${u.available} is ready` : u.checking ? 'Checking…' : u.result ? (u.result.ok ? 'Up to date' : u.result.error) : '')), press(u.available ? 'Update' : 'Check', () => tell('update'), u.available ? 'solid' : '')), press('Voice, model and other settings', () => tell('panel'), 'quiet'));
      const src = u.source ?? { on: false }, day = (ms) => new Date(ms).toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' }); if (src.on && !src.error && !keyOpen) upHow.hidden = true;
      fill(upPriv, h('div.item', { style: { 'grid-template-columns': '1fr auto' } }, h('span.what', 'Private updates', src.error ? h('small.err', src.error) : h('small', !src.on ? 'For when the GitHub page is private' : [src.private == null ? 'On' : src.private ? 'On, and the GitHub page is private' : 'The key works. The GitHub page is still public', src.until ? `key lasts until ${day(src.until)}` : ''].filter(Boolean).join(', '))),
        h('span.row', src.on ? [press('Check', () => { tell('update_key_look'); toast('Asking GitHub…'); }, 'small'), src.private === false ? press('Make it private', () => tell('link', { url: 'https://github.com/jarvack/jarvis-0.2/settings' }), 'small') : null, press('New key', () => { keyOpen = true; upHow.hidden = false; }, 'small.quiet'), sure('Remove', () => tell('update_key_out'))] : upHow.hidden ? press('Set it up', () => { upHow.hidden = false; upKey.focus(); fill(upPriv); }, 'small') : null)));
    } };
  function learn(s) {
    const v = s.voiceId, on = v.step != null, k = JSON.stringify([v, s.voiceReady]); if (k === learnKey) return; learnKey = k;
    fill(learnBox, on ? h('div.reading', h('p.num', v.step ? `${v.step} of ${v.of}` : ''), v.say ? h('p.line', `“${v.say}”`) : null, h('p.hint', v.note), press('Stop', () => tell('voice_learn_stop'), 'quiet'))
      : [h('p', { style: { color: 'var(--soft)' } }, v.known ? 'He knows your voice.' : 'Read eight short sentences and he’ll know you from anyone else in the room. It takes a minute, and your voice never leaves this PC.'), h('div.row.wrap', { style: { margin: '10px 0' } }, press(v.known ? 'Teach him again' : 'Teach him my voice', () => tell('voice_learn'), v.known ? '' : 'solid'), v.known ? press('Add how I sound now', () => tell('voice_learn', { add: true })) : null, v.known ? sure('Forget my voice', () => tell('voice_forget')) : null), v.known ? h('p.hint', 'If he ever doesn’t recognise you, press “Add how I sound now” right then: mornings, a cold, a new mic.') : null]);
  }
  function lamps(s) {
    const l = s.lights, shut = l.trouble.filter((t) => t.why === 'closed'); if (lampBox.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
    fill(lampBox, l.list.map((x) => h('div.item.two-col', h('span.what', x.name, h('small', [x.model, x.on == null ? 'not answering' : x.on ? 'on' : 'off'].filter(Boolean).join(', '))), h('span.row', toggle(x.name, x.on, (v) => tell('light', { id: x.id, on: v })), sure('Remove', () => tell('light_forget', { id: x.id }))))),
      !l.list.length && !l.busy ? h('p.hint', l.error ?? 'Kasa lights and plugs, switched over your own Wi-Fi. Then “lights off”, “turn on the desk lamp”, or a step in a routine.') : null,
      h('div.row', { style: { margin: '10px 0' } }, press(l.busy ? 'Looking…' : l.list.length || l.trouble.length ? 'Look again' : 'Find my lights', () => tell('lights_find'), l.list.length ? 'quiet' : 'solid'), l.account ? sure('Sign out of Kasa', () => tell('kasa_unlink')) : null),
      l.busy ? null : shut.length ? h('div.reading', h('p', `Found ${shut.length === 1 ? 'one' : shut.length}: ${[...new Set(shut.map((t) => t.model || 'a light'))].join(', ')} at ${shut.map((t) => t.ip).join(', ')}. ${shut.length === 1 ? 'It’s' : 'They’re'} locked to TP-Link’s own app until you allow others:`), h('p', h('b', 'Kasa app: '), 'Me, Settings, Third-Party Compatibility, on.'), h('p', h('b', 'Tapo app: '), 'Me, Third-Party Services, Third-Party Compatibility, on.'), h('p.hint', 'Then press Look again. If nothing changes after a minute, unplug one and plug it back in. After that it asks for your Kasa sign-in.')) : null,
      l.busy ? null : l.trouble.filter((t) => t.why !== 'login' && t.why !== 'closed').map((t) => h('p.err', `${t.model || 'A light'} at ${t.ip}: ${t.why}`, t.how ? h('small', { style: { display: 'block', color: 'var(--faint)' } }, `Send me this if it stays: ${t.how}`) : null)),
      l.locked && !l.busy ? [h('p.err', `Found ${l.trouble.filter((t) => t.why === 'login').map((t) => t.model || t.ip).join(', ')}. ${l.locked === 1 ? 'It wants' : 'They want'} your Kasa sign-in${l.account ? ', and the one I have didn’t work. Capitals count, in the email too' : ''}.`), kasaForm] : null,
      h('details', { open: byHand, ontoggle: (e) => { byHand = e.target.open; } }, h('summary.hint', 'It’s not finding one?'), h('form.row', { style: { margin: '8px 0' }, onsubmit: (e) => { e.preventDefault(); if (lampAt.value.trim()) tell('lights_find', { at: lampAt.value.trim() }); } }, h('div.grow', lampAt), h('button.btn', { type: 'submit' }, 'Try it')), h('p.hint', 'The address is in the Kasa app: the light, then the gear, then Device Info. Same Wi-Fi as this PC, not a guest network, and any VPN off.')));
  }
  function sortRow(s) { return h('div.opt', h('span', 'Let Claude sort it', h('small', 'Sends sender, subject and the first lines of new unread mail to Claude’s cheapest model. Off: simple rules on this PC.')), toggle('Let Claude sort it', s.settings.mailSort, (v) => tell('set', { key: 'mailSort', value: v }))); }
})();

// ---------- school, world ----------
const kit = { h, fill, press, sure, field, toggle, tell, toast, ago: since, getState: () => state };
views.home = homeView({ ...kit, go, clock, dayKey, ago, eventRow, remind, mailRow, onDay, said, mode, loud, talked, fxOn: () => state?.settings.dashEffects !== false }); views.printer = printView({ ...kit, threeD, stageShow, sayDate: (ms) => new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric' }), isOpen: () => tab === 'printer' });
views.school = schoolView(kit); views.world = worldView(kit); views.watch = watchView(kit); views.news = newsView(kit); views.edit = editView(kit); views.screens = screensView(kit); views.checks = checksView(kit); views.phone = phoneView(kit); views.protection = guardView(kit); views.browser = browserView({ ...kit, invoke });
const cam = camera({ tell, toast, light: $('cam') }); $('cam').onclick = () => { tell('set', { key: 'camera', value: false }); toast('Camera off.'); };

// ---------- the frame ----------
// Our own shapes, not anything from outside.
// The B on every sheet of glass: small in the corner, or large and faint in the main one.
for (const [k, o] of [['--mark', 0.6], ['--etch', 0.05]]) document.documentElement.style.setProperty(k, `url("data:image/svg+xml,${encodeURIComponent(markSVG().replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="97" height="120" ').replace('fill="currentColor"', `fill="#cdeaff" fill-opacity="${o}"`))}")`);
$('brand').innerHTML = wordSVG(); $('maker').innerHTML = markSVG(); $('crest').innerHTML = markSVG(); const sign = $('sign'); sign.innerHTML = wordSVG();
$('mode').onclick = () => tell('mode', { mode: null });
const X = { min: 'M2 7h10', full: 'M2 5V2h3M9 2h3v3M12 9v3H9M5 12H2V9', close: 'M2.5 2.5l9 9M11.5 2.5l-9 9' };
for (const [k, d] of Object.entries(X)) { $(`w-${k}`).innerHTML = `<svg viewBox="0 0 14 14"><path d="${d}"/></svg>`; }
let full = true; const setFull = (on) => { full = on; invoke('dash_window', { what: on ? 'full' : 'window' }); };
$('w-min').onclick = () => invoke('dash_window', { what: 'min' }); $('w-close').onclick = () => invoke('dash_window', { what: 'close' }); $('w-full').onclick = () => setFull(!full);
const tabEls = Object.fromEntries(GROUPS.map(([id, t, v]) => [id, h('button', { role: 'tab', id: `t-${id}`, onclick: () => go(lastIn[id] ?? v[0]) }, t)])); // The everyday ones are always there. The rest take their place when he presses More, so nothing has to drop down over a page.
const MORE = new Set(['routines', 'worlds', 'science', 'watch', 'studio']); let wide = false; const moreB = h('button.more', { 'aria-expanded': 'false', onclick: () => { wide = !wide; menuNow(); } }, 'More');
const menuNow = (at = groupOf(tab)?.[0]) => { for (const [k, b] of Object.entries(tabEls)) b.hidden = k !== 'settings' && MORE.has(k) !== wide && k !== at && !(k === 'home'); moreB.textContent = wide ? 'Back' : 'More'; moreB.setAttribute('aria-expanded', String(wide)); };
$('tabs').append(...Object.entries(tabEls).filter(([k]) => k !== 'settings').map(([, b]) => b), moreB); tabEls.settings.classList.add('cog'); tabEls.settings.title = 'Settings'; tabEls.settings.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="2.300"/><circle cx="8" cy="8" r="4.800"/><path d="M8 1.200v2M8 12.800v2M1.200 8h2M12.800 8h2M3.200 3.200l1.400 1.400M11.400 11.400l1.400 1.400M3.200 12.800l1.400-1.400M11.400 4.600l1.400-1.400"/></svg>'; tabEls.settings.setAttribute('aria-label', 'Settings'); $('clock').after(tabEls.settings);
const subEls = Object.fromEntries(GROUPS.filter(([, , v]) => v.length > 1).flatMap(([, , v]) => v.map((id) => [id, h('button', { id: `s-${id}`, onclick: () => go(id) }, NAMES[id])])));
// Quiet pages end with the full name; the busy ones have it in the top bar only.
const dockEl = document.querySelector('.dock'), askEl = $('ask'), talkEl = $('talk'); // in the browser they sit beside the page
const SIGNED = new Set(['protection', 'phone', 'screens', 'settings', 'costs']);
const sideEls = SECTIONS.map(([id, t]) => h('button', { 'data-sec': id, onclick: () => go('settings', id) }, t));
function go(id, arg = null) {
  if (!views[id]) return; const old = views[tab]; if (tab !== id || !old.root.isConnected) { old.leave?.(); if (scenes) scenes.show(null); tab = id; const r = views[id].root; r.classList.remove('enter'); fill($('main'), r); void r.offsetWidth; r.classList.add('enter'); }
  if (SIGNED.has(id)) { sign.hidden = false; views[id].root.append(sign); } const [g, , v] = groupOf(id); lastIn[g] = id; for (const [k, b] of Object.entries(tabEls)) { b.setAttribute('aria-selected', String(k === g)); b.tabIndex = k === g ? 0 : -1; } wide = MORE.has(g); menuNow(g); tabEls[g].scrollIntoView?.({ inline: 'nearest', block: 'nearest' });
  if (id === 'settings' && arg) { views.settings.enter(arg); arg = null; } const subs = $('subs'), set = g === 'settings'; subs.hidden = v.length < 2; fill(subs, set ? sideEls.map((b) => { b.setAttribute('aria-pressed', String(id === 'settings' && b.dataset.sec === section)); return b; }) : null, v.length > 1 ? v.filter((x) => x !== 'settings').map((x) => { subEls[x].setAttribute('aria-pressed', String(x === id)); return subEls[x]; }) : null); document.body.dataset.tab = id; document.body.dataset.group = g;
  // What he's saying: in the middle of Home, beside the page in the browser, above the ask box anywhere else.
  { const D = id === 'browser' ? views.browser.dock : dockEl; if (askEl.parentElement !== D) D.prepend(talkEl, askEl); } // they're the same two, wherever he's asked from
  (id === 'home' ? views.home.root.querySelector('.mid') : id === 'browser' ? views.browser.slot : $('answer')).append(said); document.body.classList.toggle('locked', state?.mode === 'edit' && id === 'edit'); $('ask-text').placeholder = id === 'edit' ? 'Tell Jarvis what to change' : 'Ask Jarvis, or say “Hey Jarvis”';
  if (state) views[id].update?.(state); views[id].enter?.(arg);
}
$('tabs').addEventListener('keydown', (e) => { const i = GROUPS.indexOf(groupOf(tab)), n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : -1; if (n >= 0 && n < GROUPS.length) { tabEls[GROUPS[n][0]].click(); tabEls[GROUPS[n][0]].focus(); } });
addEventListener('keydown', (e) => {
  if (tab === 'browser' && e.key === 'Escape' && document.activeElement === document.body) return;
  const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '');
  if (e.key === 'F11') { e.preventDefault(); setFull(!full); } else if (e.key === 'Escape') { if (typing) document.activeElement.blur(); else if (mode() !== 'idle') tell('stop'); else if (full) setFull(false); else invoke('dash_window', { what: 'close' }); }
  else if (e.key === '/' && !typing) { e.preventDefault(); $('ask-text').focus(); } else if (e.ctrlKey && /^[1-9]$/.test(e.key) && GROUPS[e.key - 1]) { e.preventDefault(); tabEls[GROUPS[e.key - 1][0]].click(); }
});
$('ask').addEventListener('submit', (e) => { e.preventDefault(); const t = $('ask-text').value.trim(); if (!t) return; now.you = t; now.him = ''; captions(); tell('ask', { text: t }); $('ask-text').value = ''; });
$('talk').onclick = () => (mode() === 'idle' ? tell('talk') : tell('stop'));
$('update').onclick = () => tell('update');
const fx = (on) => { document.body.classList.toggle('fx', on); scenes?.setQuality(on); };

// The dock's line: your voice coming in, or his going out. Flat when neither is.
const wave = $('wave'), hist = new Float32Array(56); let last = 0, lit = '';
function frame(t) {
  requestAnimationFrame(frame); if (document.hidden || t - last < 33) return; last = t;
    views[tab].tick?.(); const m = mode(); if (m !== lit) { lit = m; captions(); }
  hist.copyWithin(0, 1); hist[55] += (loud() - hist[55]) * 0.6; const d = Math.min(2, devicePixelRatio || 1), w = wave.clientWidth * d, hh = wave.clientHeight * d; if (wave.width !== w) { wave.width = w; wave.height = hh; }
  const c = wave.getContext('2d'); c.clearRect(0, 0, w, hh); c.fillStyle = m === 'listen' ? '#7fd4ff' : '#4a93c4'; c.globalAlpha = 0.55; for (let i = 0; i < 56; i++) { const v = Math.max(1.5 * d, hist[i] * hh * 0.8); c.fillRect((i + 0.25) * (w / 56), (hh - v) / 2, (w / 56) * 0.5, v); }
}
const tick = () => { const d = new Date(); $('clock').textContent = clock(d); $('clock').title = d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }); };
setInterval(tick, 1000); tick(); setInterval(() => state && tab === 'home' && views.home.update(state), 60_000);

window.__dash = (m) => {
  if (m.kind === 'state') {
    const first = !state; state = m.state; if (first) full = state.settings.dashFull !== false; fx(state.settings.dashEffects !== false);
    const n = state.mail.items.filter((x) => x.unread && x.level === 3).length, late = state.today.filter((x) => x.overdue && !x.done).length;
    fill(tabEls.mail, 'Email', n ? h('b', n) : null); fill(tabEls.planner, 'Planner', late ? h('b', late) : null); fill(subEls.lists, 'Lists', late ? h('b', late) : null);
    const missing = state.school.work.filter((x) => x.missing && !x.done).length; fill(tabEls.school, 'School', missing ? h('b', missing) : null);
    document.body.classList.toggle('locked', state.mode === 'edit' && tab === 'edit'); $('ask-text').placeholder = tab === 'edit' ? 'Tell Jarvis what to change' : 'Ask Jarvis, or say “Hey Jarvis”';
    const m2 = state.modes.find((x) => x.id === state.mode); $('mode').hidden = !m2; if (m2) $('mode').textContent = `${m2.name} mode`; $('update').hidden = !state.update.available; $('update').textContent = 'Update ready';
    cam.update(!!state.settings.camera, state.settings.cameraGreet !== false || !!state.arriveRoutine);
    views[tab].update?.(state);
  } else if (m.kind === 'pc') { if (state) state.pc = m.pc; views.home.vitals(m.pc); } else if (m.kind === 'look') cam.look(m.id); else if (m.kind === 'web') views.browser.hear(m); else if (m.kind === 'news') views.news.hear(m); else if (m.kind === 'print') views.printer.hear(m); else if (m.kind.startsWith('films')) views.watch.hear(m); else if (/^studio/.test(m.kind)) views.edit.hear(m); else if (m.kind === 'checks_history') views.checks.history(m.h); else if (m.kind === 'checks_saved') views.checks.saved(m.id); else if (m.kind === 'town') views.globe.about(m); else if (m.kind === 'need' || m.kind === 'what_if' || m.kind === 'simulate') views.school.hear(m); else if (m.kind === 'tab') go(m.tab, m.element); else if (m.kind === 'note') toast(m.text, m.bad); else if (m.kind === 'routine') views.routines.ran(m); else hear(m);
};
const boot = h('div.boot'); boot.innerHTML = wordSVG(); document.body.append(boot); setTimeout(() => boot.remove(), 1800);
// While this window is in front it shows what's said itself, so the bubble by the pointer stays away.
let front = null; const isFront = () => { const on = !document.hidden && document.hasFocus(); if (on !== front) { front = on; tell('front', { on }); } };
for (const e of ['focus', 'blur']) addEventListener(e, () => setTimeout(isFront, 50)); document.addEventListener('visibilitychange', isFront);
go('home'); requestAnimationFrame(frame); tell('ready'); isFront();
