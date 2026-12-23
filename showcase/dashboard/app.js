// The dashboard: draws what the app core sends (sidecar/sidekick.mjs dashState) and sends back what's pressed. Text from
// mail, calendars and Jarvis only ever goes in as text, never as markup.
import { markSVG, wordSVG } from './logo.js';
import { schoolView } from './school.js';
import { worldView } from './world.js';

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
const HUES = ['#6fdcff', '#ffc46b', '#7ff0b8', '#b7a4ff', '#ff9d94', '#8fb8ff', '#e9e27a'];
const hueOf = (source) => (source === 'Jarvis' ? HUES[0] : HUES[1 + Math.max(0, (state?.feeds ?? []).findIndex((f) => f.name === source)) % 6]);

let state = null, tab = 'home', scenes = null, noGL = false;
// Tabs as people see them, each with the views in it. A group with more than one shows them in a second row.
const GROUPS = [['home', 'Home', ['home']], ['school', 'School', ['school']], ['planner', 'Planner', ['calendar', 'lists']], ['mail', 'Email', ['mail']], ['routines', 'Routines', ['routines']], ['worlds', 'World', ['world', 'globe', 'map']], ['science', 'Science', ['elements', 'solar']], ['settings', 'Settings', ['settings', 'costs']]];
const NAMES = { calendar: 'Calendar', lists: 'Lists', world: 'God’s Eye View', globe: 'Countries', map: 'My town', elements: 'Elements', solar: 'Solar system', settings: 'Settings', costs: 'Costs' };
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
function toast(text, bad = false) { const t = $('toast'); t.textContent = text; t.classList.toggle('bad', bad); t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, bad ? 7000 : 3200); }

// ---------- what Jarvis is doing ----------
const now = { mic: false, thinking: false, live: false, you: '', him: '', level: 0, queue: [], playAt: 0, streaming: false };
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
    if (m.levels) { const t = performance.now(), at = Math.max(t + 120, now.playAt); now.queue.push({ at, levels: m.levels }); now.playAt = at + m.secs * 1000; if (now.queue.length > 60) now.queue.shift(); }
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
let capTimer = 0;
function captions() {
  const m = mode(); sayState.textContent = WORDS[m]; sayYou.textContent = now.you ? `“${now.you}”` : '';
  const t = now.him.replace(/\[[a-z ,]+\]\s*/gi, '').replace(/[*_`#>]/g, '').trim(); fill(sayHim, h('span', t.length > 420 ? `…${t.slice(-420)}` : t));
  $('talk').classList.toggle('live', m === 'listen'); $('talk-label').textContent = m === 'listen' ? 'Listening' : m === 'talk' || m === 'think' ? 'Stop' : 'Talk';
  clearTimeout(capTimer); if (m === 'talk') capTimer = setTimeout(captions, now.playAt - performance.now() + 60);
}

// ---------- pieces used twice ----------
const remind = (r) => h(`div.item${r.done ? '.done' : ''}`, h(`button.tick${r.done ? '.on' : ''}`, { 'aria-label': r.done ? `Not done: ${r.text}` : `Done: ${r.text}`, onclick: () => tell('toggle', { id: r.id }) }), h('span.what', r.text), h(`span.t${r.overdue ? '.late' : ''}`, r.when));
const eventRow = (e) => h('div.item', h('span.t', e.allDay ? 'All day' : clock(e.start)), h('span.what', e.title, e.place ? h('small', e.place) : null), h('i', { style: { width: '8px', height: '8px', 'border-radius': '50%', background: hueOf(e.source) }, title: e.source }));
const onDay = (d) => { const a = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), b = a + 864e5; return (state?.events ?? []).filter((e) => e.start < b && (e.end > a || e.start >= a)); };
const mailRow = (m, short = false) => h(`div.item${m.unread ? '' : '.read'}`, h(`i.lv.l${m.level}`, { title: ['Bulk', 'Can wait', 'Worth reading', 'Needs you'][m.level] }), h('div.what', h('b', m.from), short ? h('small', m.why || m.subject) : [h('div', m.subject), h('p', m.why ? m.why : m.snippet)]), h('span.t', ago(m.at)));

// ---------- home ----------
views.home = (() => {
  const wx = h('section.read'), day = h('section.read'), mail = h('section.read'), todo = h('section.read'), school = h('section.read'), music = h('section.read'), stage = h('div.stage', { 'aria-hidden': 'true' });
  const more = (label, to) => h('button', { onclick: () => go(to) }, label); let orb = null; const picks = h('div.row.wrap');
  return {
    root: h('div.view.home', stage, h('div.side.l', wx, day, music), h('div.mid', said), h('div.side.r', mail, school, todo)),
    async enter() { const s = await threeD(stage); if (!s || tab !== 'home') return; orb ??= s.core(stage); stageShow(s, orb, stage); },
    tick() { orb?.set(mode(), loud()); },
    update(s) {
      const w = s.weather;
      fill(wx, h('h2', s.place ? s.place.name.split(',')[0] : 'Weather'), w ? [h('div.temp', h('b', `${w.now.temp}°`), h('span', w.now.sky, h('br'), h('span.num', `${w.days[0]?.low}° to ${w.days[0]?.high}°, feels ${w.now.feels}°`))), hours(w)] : h('p.empty', s.place ? s.weatherError ?? 'Checking…' : ['Tell me your town and I’ll keep an eye on the sky. ', h('button.btn.quiet', { onclick: () => go('settings') }, 'Set it')]));
      const ev = onDay(new Date()).filter((e) => e.allDay || e.end > Date.now()), next = ev.length ? [] : s.events.filter((e) => e.start > Date.now()).slice(0, 3);
      fill(day, h('h2', 'Today', more('Calendar', 'calendar')), ev.length ? ev.slice(0, 6).map(eventRow) : [h('p.empty', next.length ? 'Nothing left today. Next up:' : 'Nothing on the calendar.'), next.map((e) => h('div.item', h('span.t', new Date(e.start).toLocaleDateString([], { weekday: 'short', day: 'numeric' })), h('span.what', e.title), h('span.t', e.allDay ? '' : clock(e.start))))]);
      const top = s.mail.items.filter((m) => m.unread && m.level >= 2).sort((a, b) => b.level - a.level || b.at - a.at);
      fill(mail, h('h2', 'Needs you', more('Email', 'mail')), !s.mail.on ? h('p.empty', ['Link your inbox and only what matters shows up here. ', h('button.btn.quiet', { onclick: () => go('settings') }, 'Link it')]) : s.mail.error ? h('p.err', s.mail.error) : top.length ? top.slice(0, 5).map((m) => mailRow(m, true)) : h('p.empty', s.mail.at ? 'Inbox is quiet.' : 'Reading your inbox…'));
      const due = s.school.work.filter((w) => !w.done && (w.missing || (w.due > Date.now() && w.due < Date.now() + 4 * 864e5))).slice(0, 3), low = [...s.school.courses].filter((c) => c.pct != null).sort((a, b) => a.pct - b.pct);
      school.hidden = !s.school.courses.length && !s.school.canvas;
      fill(school, h('h2', 'School', more('School', 'school')), low.length ? h('div.marks', low.slice(0, 7).reverse().map((c) => h('button', { title: `${c.name}: ${c.pct}%`, onclick: () => go('school') }, h('b', c.letter), h('small', c.name)))) : null, due.map((w) => h('div.item.two-col', h('span.what', w.name, h('small', w.course)), h(`span.t${w.missing ? '.late' : ''}`, w.missing ? 'missing' : new Date(w.due).toLocaleDateString([], { weekday: 'short' })))), !due.length && s.school.canvas ? h('p.empty', 'Nothing due in the next few days.') : null);
      music.hidden = !s.windows; if (!music.firstChild) fill(music, h('h2', 'Music', more('Saved music', 'routines')), h('div.row.keys', press('Back', () => tell('music', { word: 'previous' })), press('Play or pause', () => tell('music', { word: 'toggle' }), 'solid'), press('Next', () => tell('music', { word: 'next' })), h('span.grow'), press('−', () => tell('music', { word: 'volume', level: '-10' }), 'quiet'), press('+', () => tell('music', { word: 'volume', level: '+10' }), 'quiet')), picks);
      fill(picks, s.music.slice(0, 5).map((m) => press(m.name, () => { tell('music', { word: 'play', target: m.name }); toast(`Putting on ${m.name}…`); }, 'quiet')));
      const r = [...s.today, ...s.later.filter((x) => !x.done)]; fill(todo, h('h2', 'Reminders', more('Lists', 'lists')), r.length ? r.slice(0, 7).map(remind) : h('p.empty', 'All clear. Say “remind me to…” any time.'));
    },
  };
  function hours(w) { const t = w.hours.map((x) => x.temp), lo = Math.min(...t), hi = Math.max(...t); return [h('div.hours', { title: 'The next 12 hours' }, w.hours.map((x) => h('i', { style: { height: `${20 + (80 * (x.temp - lo)) / Math.max(1, hi - lo)}%` }, title: `${x.t}: ${x.temp}°, ${x.rain}% rain or snow` }))), h('p.num', h('span', w.hours[0]?.t), h('span', `${Math.max(...w.hours.map((x) => x.rain ?? 0))}% wet at most`), h('span', w.hours.at(-1)?.t))]; }
})();

// ---------- calendar ----------
views.calendar = (() => {
  let shown = new Date(), picked = new Date(); const month = h('div.month'), name = h('h2'), list = h('div'), title = h('h2');
  const what = h('input', { type: 'text', placeholder: 'What’s happening', maxLength: 200, 'aria-label': 'Event name' }), at = h('input', { type: 'time', 'aria-label': 'Starts' }), to = h('input', { type: 'time', 'aria-label': 'Ends' }), place = h('input', { type: 'text', placeholder: 'Where (optional)', maxLength: 160, 'aria-label': 'Place' });
  const step = (n) => { shown = new Date(shown.getFullYear(), shown.getMonth() + n, 1); draw(); };
  const add = h('form.panel', { onsubmit: (e) => { e.preventDefault(); if (!what.value.trim()) return what.focus(); const d = dayKey(picked); tell('event_add', { title: what.value, start: at.value ? `${d}T${at.value}` : d, end: to.value ? `${d}T${to.value}` : undefined, place: place.value }); what.value = at.value = to.value = place.value = ''; } }, h('div.head', h('h3', 'Add to this day')), h('div', { style: { display: 'grid', gap: '9px' } }, what, h('div.row', field('From', at), field('To', to)), place, h('div.row', h('button.btn.solid', { type: 'submit' }, 'Add'), h('span.hint', 'No time means all day.'))));
  function draw() {
    if (!state) return; name.textContent = shown.toLocaleDateString([], { month: 'long', year: 'numeric' });
    const first = new Date(shown.getFullYear(), shown.getMonth(), 1), cells = [], count = first.getDay() + new Date(shown.getFullYear(), shown.getMonth() + 1, 0).getDate() > 35 ? 42 : 35;
    for (let i = 0; i < count; i++) { const d = new Date(first.getFullYear(), first.getMonth(), 1 - first.getDay() + i), ev = onDay(d), t = d.toDateString(); cells.push(h(`button.day${d.getMonth() === shown.getMonth() ? '' : '.off'}${t === new Date().toDateString() ? '.now' : ''}`, { 'aria-pressed': String(t === picked.toDateString()), 'aria-label': `${d.toLocaleDateString([], { month: 'long', day: 'numeric' })}, ${ev.length} events`, onclick: () => { picked = d; draw(); } }, h('span.d', d.getDate()), ev.slice(0, 4).map((e) => h('span.ev', { style: { '--c': hueOf(e.source) } }, e.allDay ? e.title : `${clock(e.start)} ${e.title}`)), ev.length > 4 ? h('span.num', `+${ev.length - 4}`) : null)); }
    fill(month, cells); const ev = onDay(picked); title.textContent = picked.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
    fill(list, ev.length ? ev.map((e) => { const r = eventRow(e); if (e.source === 'Jarvis') r.lastChild.replaceWith(sure('Remove', () => tell('event_remove', { id: e.id }))); return r; }) : h('p.empty', 'Free all day.'), state.feeds.length ? h('div.key', { style: { 'margin-top': '14px' } }, state.feeds.map((f) => h('span', h('i', { style: { '--c': hueOf(f.name) } }), f.name, f.error ? h('span.err', ` ${f.error}`) : ''))) : h('p.hint', { style: { 'margin-top': '14px' } }, 'Link Google, Apple, Outlook or your school’s calendar under Settings.'));
  }
  return { root: h('div.view.split', h('div.cal', h('div.head', name, h('div.row', press('‹', () => step(-1), 'quiet'), press('Today', () => { shown = new Date(); picked = new Date(); draw(); }, 'quiet'), press('›', () => step(1), 'quiet'))), h('div.dow', ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => h('span', d))), month), h('div.rail', h('div.panel', h('div.head', title), list), add)), update: draw };
})();

// ---------- lists ----------
views.lists = (() => {
  const rem = h('div'), boards = h('div.boards'), cards = new Map(), t = h('input', { type: 'text', placeholder: 'Remind me to…', maxLength: 200, 'aria-label': 'Reminder' }), d = h('input', { type: 'date', 'aria-label': 'Day' }), at = h('input', { type: 'time', 'aria-label': 'Time' }), n = h('input', { type: 'text', placeholder: 'New list', maxLength: 60, 'aria-label': 'New list name' });
  const remPanel = h('div.panel', h('div.head', h('h2', 'Reminders')), rem, h('form', { onsubmit: (e) => { e.preventDefault(); if (t.value.trim().length < 2) return t.focus(); const day = d.value || (at.value ? dayKey(new Date()) : ''); tell('remind', { text: t.value, due: day ? `${day}T${at.value || '09:00'}` : null }); t.value = d.value = at.value = ''; } }, h('div.add', t), h('div.add', d, at, h('button.btn', { type: 'submit' }, 'Add'))));
  const newOne = h('form.panel', { onsubmit: (e) => { e.preventDefault(); if (n.value.trim()) tell('list_new', { name: n.value }); n.value = ''; } }, h('div.head', h('h3', 'Start a list')), h('div.row', h('div.grow', n), h('button.btn', { type: 'submit' }, 'Create')), h('p.hint', { style: { 'margin-top': '10px' } }, 'Or just say “add milk and eggs to groceries”.'));
  function card(l) {
    let c = cards.get(l.id);
    if (!c) { const items = h('div'), i = h('input', { type: 'text', placeholder: 'Add an item', maxLength: 200, 'aria-label': `Add to ${l.name}` }), foot = h('div.row'); c = { items, foot, root: h('div.panel', h('div.head', h('h2', l.name), sure('Delete list', () => tell('list_delete', { id: l.id }))), items, h('form.add', { onsubmit: (e) => { e.preventDefault(); if (i.value.trim()) tell('list_add', { id: l.id, text: i.value }); i.value = ''; } }, i, h('button.btn', { type: 'submit' }, 'Add')), foot) }; cards.set(l.id, c); }
    fill(c.items, l.items.length ? l.items.map((x) => h(`div.item${x.done ? '.done' : ''}`, h(`button.tick${x.done ? '.on' : ''}`, { 'aria-label': x.text, onclick: () => tell('list_item', { id: l.id, item: x.id }) }), h('span.what', x.text), h('button.btn.quiet.bad', { 'aria-label': `Remove ${x.text}`, onclick: () => tell('list_item', { id: l.id, item: x.id, remove: true }) }, 'Remove'))) : h('p.empty', 'Empty.'));
    fill(c.foot, l.items.some((x) => x.done) ? press('Clear finished', () => tell('list_clear', { id: l.id }), 'quiet') : null); return c.root;
  }
  return { root: h('div.view.pages', boards), update(s) {
    fill(rem, [...s.today, ...s.later].length ? [...s.today, ...s.later].map((r) => { const x = remind(r); x.classList.add('four'); if (!r.done) x.append(h('button.btn.quiet.bad', { onclick: () => tell('drop', { id: r.id }) }, 'Drop')); return x; }) : h('p.empty', 'Nothing to remember.'));
    for (const id of cards.keys()) if (!s.lists.some((l) => l.id === id)) cards.delete(id);
    const want = [remPanel, ...s.lists.map(card), newOne]; if (want.length !== boards.children.length || want.some((x, i) => boards.children[i] !== x)) fill(boards, want);
  } };
})();

// ---------- email ----------
views.mail = (() => {
  const list = h('div.mail'), meta = h('span.num'); let all = false;
  const seg = h('div.seg', [['Matters', false], ['Everything', true]].map(([t, v]) => h('button', { 'aria-pressed': String(v === all), onclick: () => { all = v; [...seg.children].forEach((b, i) => b.setAttribute('aria-pressed', String(!!i === all))); update(state); } }, t)));
  function update(s) {
    const m = s.mail; meta.textContent = m.on ? (m.busy ? 'Reading…' : m.at ? `${m.email}, checked ${since(m.at)}` : m.email) : '';
    const l = [...m.items].filter((x) => all || x.level >= 2).sort((a, b) => (all ? b.at - a.at : Number(b.unread) - Number(a.unread) || b.level - a.level || b.at - a.at));
    fill(list, m.error ? h('p.err', m.error) : null, !m.on ? h('p.empty', 'No inbox linked yet. ', press('Link one', () => go('settings'), 'quiet')) : l.length ? l.map((x) => mailRow(x)) : h('p.empty', m.at ? 'Nothing here that needs you.' : 'Reading your inbox…'));
  }
  return { root: h('div.view.pages', h('div.narrow', h('div.head', h('div.row', seg, press('Check now', () => tell('refresh'), 'quiet')), meta), list, h('p.hint', { style: { 'margin-top': '18px' } }, 'Read only: Jarvis can’t send, delete or mark anything. Open your mail app to reply.'))), update };
})();

// ---------- routines ----------
views.routines = (() => {
  const boards = h('div.boards'), edit = h('div'), modeBox = h('div.modes'), tunes = h('div.panel'), run = new Map(); let draft = null;
  const KINDS = [['open', 'Open'], ['window', 'Window'], ['music', 'Music'], ['say', 'Say'], ['wait', 'Wait'], ['dashboard', 'Dashboard'], ['mode', 'Mode'], ['ask', 'Ask Jarvis']], ACTS = [['left', 'Left half'], ['right', 'Right half'], ['maximize', 'Maximize'], ['minimize', 'Minimize'], ['close', 'Close'], ['focus', 'Bring to front'], ['other_monitor', 'Other monitor'], ['top_left', 'Top left'], ['top_right', 'Top right'], ['bottom_left', 'Bottom left'], ['bottom_right', 'Bottom right'], ['center', 'Center'], ['pin', 'Keep on top'], ['minimize_all', 'Minimize everything']];
  const sel = (opts, v, fn, label) => h('select', { 'aria-label': label, onchange: (e) => fn(e.target.value) }, opts.map(([id, t]) => h('option', { value: id, selected: id === v }, t)));
  const box = (s, k, ph) => h('input', { type: 'text', value: s[k] ?? '', placeholder: ph, 'aria-label': ph, oninput: (e) => { s[k] = e.target.value; } });
  const songs = (s) => { const slot = h('div'), draw = () => fill(slot, s.action === 'volume' ? h('input', { type: 'number', min: 0, max: 100, value: s.level ??= 40, 'aria-label': 'Volume, 0 to 100', oninput: (e) => { s.level = Number(e.target.value); } }) : s.action === 'play' ? box(s, 'target', 'Saved name or link (empty: carry on)') : null); s.action ??= 'play'; draw(); return h('div.two', sel([['play', 'Play'], ['volume', 'Set volume'], ['next', 'Next song'], ['pause', 'Pause']], s.action, (v) => { s.action = v; draw(); }, 'What to do'), slot); };
  const body = (s) => (s.do === 'music' ? songs(s) : s.do === 'mode' ? sel([['study', 'Study'], ['game', 'Game'], ['quiet', 'Quiet'], ['off', 'None']], s.mode ??= 'study', (v) => { s.mode = v; }, 'Mode') : s.do === 'open' ? box(s, 'target', 'App, website or file') : s.do === 'window' ? h('div.two', sel(ACTS, s.action ??= 'left', (v) => { s.action = v; }, 'What to do'), box(s, 'app', 'App name')) : s.do === 'say' ? box(s, 'text', 'What he says') : s.do === 'ask' ? box(s, 'text', 'What to ask him') : s.do === 'wait' ? h('input', { type: 'number', min: 1, max: 120, value: s.seconds ??= 3, 'aria-label': 'Seconds', oninput: (e) => { s.seconds = Number(e.target.value); } }) : sel([['on', 'Open it'], ['off', 'Close it']], s.on === false ? 'off' : 'on', (v) => { s.on = v === 'on'; }, 'Dashboard'));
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
    if (!modeBox.contains(document.activeElement) || document.activeElement.tagName !== 'SELECT') fill(modeBox, s.modes.map((m) => h(`div.panel${s.mode === m.id ? '.lit' : ''}`, h('div.head', h('h2', `${m.name} mode`), toggle(`${m.name} mode`, s.mode === m.id, (v) => tell('mode', { mode: v ? m.id : null }))), h('p.hint', m.about), h('div', { style: { 'margin-top': '10px' } }, field('Also runs', sel([['', 'Nothing else'], ...s.routines.map((r) => [r.id, r.name])], m.routine, (v) => tell('mode_routine', { mode: m.id, id: v }), `Routine for ${m.name} mode`))))));
    fill(boards, tunes, s.routines.map((r) => { const st = run.get(r.id) ?? {}; return h('div.panel', { style: { opacity: r.enabled === false ? '.6' : '1' } }, h('div.head', h('h2', r.name), toggle(`${r.name} on`, r.enabled !== false, (v) => tell('routine_on', { id: r.id, on: v }))), h('p.hint', `“${r.phrases.join('” or “')}”`), h('ol.seq', { style: { 'padding-left': '0', 'list-style': 'none' } }, r.text.map((t, i) => h(`li${st[i] ? `.${st[i]}` : ''}`, t))), h('div.row', press('Run', () => tell('routine_run', { id: r.id }), 'solid'), press('Edit', () => start(r), 'quiet'), sure('Delete', () => tell('routine_delete', { id: r.id })), h('span.grow'), h('span.num', r.runs ? `run ${r.runs}×` : ''))); }), h('div.panel', h('div.head', h('h2', 'Make one')), h('p.hint', 'One phrase, any number of steps, no waiting on the AI. Build it here, or say “when I say daddy’s home, play my evening playlist, open Opera GX and welcome me back”.'), h('div', { style: { 'margin-top': '14px' } }, press('New routine', () => start(null)))));
  }
  return { root: h('div.view.pages', modeBox, edit, boards), update, ran(m) { if (m.on === true) run.set(m.id, {}); else if (m.step !== undefined) { const r = run.get(m.id) ?? {}; r[m.step] = m.state; run.set(m.id, r); } else if (m.on === false) setTimeout(() => { run.delete(m.id); if (state && tab === 'routines') update(state); }, 2600); if (state && tab === 'routines') update(state); } };
})();

// ---------- globe, solar system ----------
views.globe = (() => {
  const big = h('div.big.stage'), info = h('div'), q = h('input', { type: 'text', placeholder: 'Find a country', 'aria-label': 'Find a country' }); let g = null, homeKey = '';
  const show = (c) => fill(info, c ? [h('h2', c.n), h('p.hint', { style: { margin: '6px 0 14px' } }, `Around ${Math.abs(Math.round(c.c[1]))}°${c.c[1] < 0 ? 'S' : 'N'}, ${Math.abs(Math.round(c.c[0]))}°${c.c[0] < 0 ? 'W' : 'E'}`), h('div.row.wrap', press('Tell me about it', () => tell('ask', { text: `Give me a short, interesting briefing on ${c.n}: what it's known for and what's going on there lately.` }), 'solid'), press('What time is it there?', () => tell('ask', { text: `What time is it in ${c.n} right now?` })))] : h('p.empty', 'Click a country. Drag to turn the globe, scroll to come closer. The bright side is where it’s daytime right now.'));
  const setHome = () => { const k = JSON.stringify(state?.place ?? null); if (g && k !== homeKey) { homeKey = k; g.home(state?.place ?? null); } };
  return { root: h('div.view.split', h('div.big', big), h('div.rail', h('form.panel', { onsubmit: (e) => { e.preventDefault(); if (g && q.value.trim() && !g.find(q.value)) toast('I don’t have that country on the globe.', true); } }, h('div.row', h('div.grow', q), h('button.btn', { type: 'submit' }, 'Go'))), h('div.panel', info), press('Back to home', () => state?.place && g?.go(state.place.lon, state.place.lat, 2.6)))),
    async enter() { const s = await threeD(big); if (!s) return; if (!g) { show(null); const d = await data('globe'); if (tab !== 'globe') return; g = s.globe(big, d, show); } if (stageShow(s, g, big)) setHome(); }, update: setHome };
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
  const CAT = { Nonmetals: '#6fdcff', 'Noble gases': '#b7a4ff', 'Alkali metals': '#ff9d94', 'Alkaline earth metals': '#ffc46b', Metalloids: '#7ff0b8', Halogens: '#e9e27a', 'Poor metals': '#8fb8ff', 'Transition metals': '#4aa8e0', Lanthanides: '#e79bd6', Actinides: '#ff7fae' };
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
  async function sync() { const p = state?.place, k = JSON.stringify(p ?? null); if (tab !== 'map') return; if (!p) { fill(head, h('p.empty', 'Tell me your town first. ', press('Set it', () => go('settings'), 'quiet'))); return; } if (k === key) return map?.resize(); key = k;
    fill(head, h('div.head', { style: { 'margin-bottom': '0' } }, h('h2', p.name), press('Flat', (e) => { d3 = !d3; map?.tilt(d3); e.target.textContent = d3 ? 'Flat' : '3D'; }, 'quiet')));
    if (map) return map.go(p); try { const m = await import('./map.js'); map = await m.townMap(el, p, { onTrouble: (bad) => { note.hidden = !bad; } }); } catch { note.hidden = false; key = ''; } }
  box.append(h('div.panel', head, note)); return { root: h('div.view', el, box), enter: sync, update: sync };
})();

// ---------- costs ----------
views.costs = (() => {
  const sums = h('div.sums'), bars = h('div.bars', { role: 'img' }), lab = h('div.lab'), models = h('div'), cap = h('input', { type: 'number', min: 0, step: 0.5, 'aria-label': 'Daily limit in dollars' }), notes = h('p.hint');
  return { root: h('div.view.pages', h('div.narrow', sums, bars, lab, h('div.set', { style: { 'margin-top': '28px' } }, h('div.panel', h('div.head', h('h2', 'Where it went'), h('span.num', '30 days')), models), h('form.panel', { onsubmit: (e) => { e.preventDefault(); tell('set', { key: 'dailyCap', value: Number(cap.value) || 0 }); toast(Number(cap.value) > 0 ? `He’ll stop at $${Number(cap.value).toFixed(2)} a day.` : 'No daily limit.'); } }, h('div.head', h('h2', 'Daily limit')), h('p.hint', 'At this much in a day, Jarvis stops calling Claude until midnight. Commands and routines still work. 0 is no limit.'), h('div.row', { style: { 'margin-top': '12px' } }, h('span', '$'), h('div', { style: { width: '120px' } }, cap), h('button.btn', { type: 'submit' }, 'Save')))), h('div', { style: { 'margin-top': '20px' } }, notes))),
    update(s) {
      const c = s.cost, max = Math.max(0.01, ...c.days.map((d) => d.cost)); fill(sums, [['Today', c.today], ['7 days', c.week], ['30 days', c.month]].map(([t, v]) => h('div', h('p', { style: { color: 'var(--soft)' } }, t), h('p.big-n', money(v)))));
      bars.setAttribute('aria-label', `Cost per day: ${c.days.map((d) => `${d.day} ${money(d.cost)}`).join(', ')}`); fill(bars, c.days.map((d, i) => h(`div${i === c.days.length - 1 ? '.now' : ''}`, { title: `${d.day}: ${money(d.cost)}, ${d.requests} requests` }, d.cost ? h('span', money(d.cost)) : null, h('i', { style: { height: `${(d.cost / max) * 86}%` } })))); fill(lab, c.days.map((d) => h('span', String(Number(d.day.slice(8))))));
      fill(models, c.models.length ? c.models.map(([n, v]) => h('div.item', { style: { 'grid-template-columns': '1fr auto' } }, h('span.what', n), h('span.t', money(v)))) : h('p.empty', 'Nothing yet.')); if (document.activeElement !== cap) cap.value = s.settings.dailyCap || '';
      notes.textContent = `An estimate from Claude’s list prices. Voice (Fish Audio) and web searches are billed separately and aren’t in it.${c.unpriced.length ? ` No price known for ${c.unpriced.join(', ')}.` : ''}`;
    } };
})();

// ---------- settings ----------
views.settings = (() => {
  const slides = [], switches = [];
  const slide = (key, label, min, max, step, words, note) => { const out = h('output'), r = h('input', { type: 'range', min, max, step, 'aria-label': label }), show = () => { r.style.setProperty('--p', (r.value - min) / (max - min)); out.textContent = words(Number(r.value)); }; r.addEventListener('input', show); r.addEventListener('change', () => tell('set', { key, value: Number(r.value) })); slides.push([key, r, show]); return h('div.opt.wide', h('div.row', h('span.grow', label), out), r, note ? h('small', note) : null); };
  const flip = (key, label, note) => { const s = toggle(label, false, (v) => { tell('set', { key, value: v }); if (key === 'dashEffects') fx(v); }); switches.push([key, s]); return h('div.opt', h('span', label, h('small', note)), s); };
  const town = h('input', { type: 'text', placeholder: 'Town, state', maxLength: 80 }), townNow = h('p.hint'), feeds = h('div'), fname = h('input', { type: 'text', placeholder: 'School', maxLength: 40 }), furl = h('input', { type: 'url', placeholder: 'https://… .ics', maxLength: 2000 }), box = h('div'), email = h('input', { type: 'email', placeholder: 'you@gmail.com', autocomplete: 'off' }), pass = h('input', { type: 'password', placeholder: '16-letter app password', autocomplete: 'off' }), host = h('input', { type: 'text', placeholder: 'Only if it’s not Gmail, iCloud, Yahoo…' }), up = h('div');
  const web = (t, url) => h('a', { href: '#', onclick: (e) => { e.preventDefault(); tell('link', { url }); } }, t);
  const barge = (n) => (n < 0 ? 'Never' : n === 0 ? 'Only “stop”, “wait”, “Jarvis”' : n === 1 ? 'Any word' : `${n} words in a row`);
  const panel = (t, ...k) => h('div.panel', h('div.head', h('h2', t)), ...k);
  const mailForm = h('form', { style: { display: 'grid', gap: '10px' }, onsubmit: (e) => { e.preventDefault(); tell('mail_set', { email: email.value, pass: pass.value, host: host.value }); pass.value = ''; toast('Checking that inbox…'); } }, field('Email', email), field('App password', pass), field('Mail server', host), h('div.row', h('button.btn.solid', { type: 'submit' }, 'Link inbox')), h('p.hint', 'Gmail won’t take your normal password here. Turn on 2-Step Verification, then make an ', web('app password', 'https://myaccount.google.com/apppasswords'), '. It’s kept in Windows’ encrypted store and only used to read.'));
  return { root: h('div.view.pages', h('div.set',
    panel('Your mic', h('div.opt.wide', h('div.meter', { role: 'img', 'aria-label': 'Live microphone level' }, h('i'), h('b')), h('small', 'Talk from across the room. The bar should pass the white mark when you speak and stay under it when you don’t.')), slide('gain', 'Boost', 0.5, 8, 0.25, (n) => `${Math.round(n * 100)}%`), slide('sensitivity', 'Sensitivity', 0, 100, 5, (n) => (n < 35 ? `${n}, ignores quiet sounds` : n > 65 ? `${n}, hears quiet voices` : `${n}, normal`)), slide('pauseEnds', 'Wait after I speak', 0.3, 30, 0.1, (n) => `${n.toFixed(1)} s`)),
    panel('Conversation', slide('bargeWords', 'What it takes to interrupt him', -1, 12, 1, barge, 'He listens for real words, not noise, and ignores his own voice.'), flip('liveVoice', 'Keep the conversation going', 'After “Hey Jarvis”, just keep talking. “Goodbye” ends it.'), flip('wakeWord', 'Listen for “Hey Jarvis”', 'The mic stays on. What it hears is checked on this PC, not sent anywhere.'), flip('morningBrief', 'Morning briefing', 'With the first thing you say each day: weather, schedule, email and what’s due.')),
    panel('Messages', slide('replyTime', 'How long they stay', 0.5, 6, 0.25, (n) => (n < 1 ? 'Brief' : n <= 1.5 ? 'Short' : n <= 2.5 ? 'Normal' : n <= 4 ? 'Long' : 'Very long'), 'The bubble beside your mouse. Longer replies always stay longer. While this window is in front, replies only show here.')),
    panel('This display', flip('dashEffects', 'Glow, glass and depth', 'Turn off on a slow PC or while gaming. The 3D tabs still work, more simply.'), flip('dashFull', 'Open full screen', 'F11 switches any time.'), flip('dashStart', 'Open when Jarvis starts', 'Straight to Home.')),
    panel('Your town', townNow, h('form.row', { style: { 'margin-top': '10px' }, onsubmit: (e) => { e.preventDefault(); if (town.value.trim()) tell('place_set', { text: town.value }); town.value = ''; } }, h('div.grow', town), h('button.btn', { type: 'submit' }, 'Save')), h('p.hint', { style: { 'margin-top': '10px' } }, 'For the weather, the map and the globe. Kept on this PC.')),
    panel('Calendars', feeds, h('form', { style: { display: 'grid', gap: '10px', 'margin-top': '8px' }, onsubmit: (e) => { e.preventDefault(); if (!furl.value.trim()) return furl.focus(); tell('feed_add', { name: fname.value || 'Calendar', url: furl.value }); furl.value = fname.value = ''; toast('Fetching that calendar…'); } }, h('div.row', h('div', { style: { width: '34%' } }, field('Name', fname)), h('div.grow', field('Its private link', furl))), h('div.row', h('button.btn.solid', { type: 'submit' }, 'Link calendar'))), h('p.hint', { style: { 'margin-top': '10px' } }, 'Google: Settings, your calendar, Integrate calendar, “Secret address in iCal format”. Canvas: Calendar, then Calendar Feed at the bottom right. Read only.')),
    panel('Email', box), panel('Updates', up))),
    enter() { tell('meter', { on: true }); }, leave() { tell('meter', { on: false }); },
    update(s) {
      for (const [k, r, show] of slides) if (document.activeElement !== r || !r.matches(':active')) { r.value = s.settings[k]; show(); } for (const [k, b] of switches) b.setAttribute('aria-checked', String(!!s.settings[k]));
      townNow.textContent = s.place ? s.place.name : 'Not set.'; fill(feeds, s.feeds.map((f) => h('div.item', h('i', { style: { width: '9px', height: '9px', background: hueOf(f.name), 'border-radius': '2px' } }), h('span.what', f.name, f.error ? h('span.err', ` ${f.error}`) : h('small', f.at ? `Updated ${since(f.at)}` : 'Fetching…')), sure('Remove', () => tell('feed_remove', { id: f.id })))));
      if (s.mail.on) fill(box, h('div.item', { style: { 'grid-template-columns': '1fr auto' } }, h('span.what', s.mail.email, s.mail.error ? h('small.err', s.mail.error) : h('small', s.mail.at ? `Checked ${since(s.mail.at)}` : 'Checking…')), sure('Unlink', () => tell('mail_remove'))), sortRow(s)); else if (box.firstChild !== mailForm) fill(box, mailForm);
      const u = s.update; fill(up, h('div.item', { style: { 'grid-template-columns': '1fr auto' } }, h('span.what', `Version ${s.version}`, h('small', u.installing ? 'Installing…' : u.available ? `Version ${u.available} is ready` : u.checking ? 'Checking…' : u.result ? (u.result.ok ? 'Up to date' : u.result.error) : '')), press(u.available ? 'Update' : 'Check', () => tell('update'), u.available ? 'solid' : '')), press('Voice, model and other settings', () => tell('panel'), 'quiet'));
    } };
  function sortRow(s) { return h('div.opt', h('span', 'Let Claude sort it', h('small', 'Sends sender, subject and the first lines of new unread mail to Claude’s cheapest model. Off: simple rules on this PC.')), toggle('Let Claude sort it', s.settings.mailSort, (v) => tell('set', { key: 'mailSort', value: v }))); }
})();

// ---------- school, world ----------
const kit = { h, fill, press, sure, field, toggle, tell, toast, ago: since, getState: () => state };
views.school = schoolView(kit); views.world = worldView(kit);

// ---------- the frame ----------
// Our own shapes, not anything from outside.
$('brand').innerHTML = wordSVG(); $('maker').innerHTML = markSVG(); $('crest').innerHTML = markSVG();
$('mode').onclick = () => tell('mode', { mode: null });
const X = { min: 'M2 7h10', full: 'M2 5V2h3M9 2h3v3M12 9v3H9M5 12H2V9', close: 'M2.5 2.5l9 9M11.5 2.5l-9 9' };
for (const [k, d] of Object.entries(X)) { $(`w-${k}`).innerHTML = `<svg viewBox="0 0 14 14"><path d="${d}"/></svg>`; }
let full = true; const setFull = (on) => { full = on; invoke('dash_window', { what: on ? 'full' : 'window' }); };
$('w-min').onclick = () => invoke('dash_window', { what: 'min' }); $('w-close').onclick = () => invoke('dash_window', { what: 'close' }); $('w-full').onclick = () => setFull(!full);
const tabEls = Object.fromEntries(GROUPS.map(([id, t, v]) => [id, h('button', { role: 'tab', id: `t-${id}`, onclick: () => go(lastIn[id] ?? v[0]) }, t)])); $('tabs').append(...Object.values(tabEls));
const subEls = Object.fromEntries(GROUPS.filter(([, , v]) => v.length > 1).flatMap(([, , v]) => v.map((id) => [id, h('button', { id: `s-${id}`, onclick: () => go(id) }, NAMES[id])])));
function go(id, arg = null) {
  if (!views[id]) return; const old = views[tab]; if (tab !== id || !old.root.isConnected) { old.leave?.(); if (scenes) scenes.show(null); tab = id; const r = views[id].root; r.classList.remove('enter'); fill($('main'), r); void r.offsetWidth; r.classList.add('enter'); }
  const [g, , v] = groupOf(id); lastIn[g] = id; for (const [k, b] of Object.entries(tabEls)) { b.setAttribute('aria-selected', String(k === g)); b.tabIndex = k === g ? 0 : -1; } tabEls[g].scrollIntoView?.({ inline: 'nearest', block: 'nearest' });
  const subs = $('subs'); subs.hidden = v.length < 2; fill(subs, v.length > 1 ? v.map((x) => { subEls[x].setAttribute('aria-pressed', String(x === id)); return subEls[x]; }) : null); document.body.dataset.tab = id;
  if (state) views[id].update?.(state); views[id].enter?.(arg);
}
$('tabs').addEventListener('keydown', (e) => { const i = GROUPS.indexOf(groupOf(tab)), n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : -1; if (n >= 0 && n < GROUPS.length) { tabEls[GROUPS[n][0]].click(); tabEls[GROUPS[n][0]].focus(); } });
addEventListener('keydown', (e) => {
  const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '');
  if (e.key === 'F11') { e.preventDefault(); setFull(!full); } else if (e.key === 'Escape') { if (typing) document.activeElement.blur(); else if (mode() !== 'idle') tell('stop'); else if (full) setFull(false); else invoke('dash_window', { what: 'close' }); }
  else if (e.key === '/' && !typing) { e.preventDefault(); $('ask-text').focus(); } else if (e.ctrlKey && /^[1-9]$/.test(e.key) && GROUPS[e.key - 1]) { e.preventDefault(); tabEls[GROUPS[e.key - 1][0]].click(); }
});
$('ask').addEventListener('submit', (e) => { e.preventDefault(); const t = $('ask-text').value.trim(); if (!t) return; now.you = t; now.him = ''; captions(); tell('ask', { text: t }); $('ask-text').value = ''; });
$('talk').onclick = () => (mode() === 'idle' ? tell('talk') : tell('stop'));
$('update').onclick = () => tell('update');
const fx = (on) => { document.body.classList.toggle('fx', on); scenes?.setQuality(on); };
let mx = 0, my = 0; addEventListener('pointermove', (e) => { mx = e.clientX / innerWidth - 0.5; my = e.clientY / innerHeight - 0.5; });

// The dock's line: your voice coming in, or his going out. Flat when neither is.
const wave = $('wave'), hist = new Float32Array(56); let last = 0, lit = '';
function frame(t) {
  requestAnimationFrame(frame); if (document.hidden || t - last < 33) return; last = t;
  const b = document.body; if (b.classList.contains('fx')) { b.style.setProperty('--mx', mx.toFixed(3)); b.style.setProperty('--my', my.toFixed(3)); }
  views[tab].tick?.(); const m = mode(); if (m !== lit) { lit = m; captions(); }
  hist.copyWithin(0, 1); hist[55] += (loud() - hist[55]) * 0.6; const d = Math.min(2, devicePixelRatio || 1), w = wave.clientWidth * d, hh = wave.clientHeight * d; if (wave.width !== w) { wave.width = w; wave.height = hh; }
  const c = wave.getContext('2d'); c.clearRect(0, 0, w, hh); c.fillStyle = m === 'listen' ? '#6fdcff' : '#1f8fd6'; c.globalAlpha = 0.55; for (let i = 0; i < 56; i++) { const v = Math.max(1.5 * d, hist[i] * hh * 0.8); c.fillRect((i + 0.25) * (w / 56), (hh - v) / 2, (w / 56) * 0.5, v); }
}
const tick = () => { const d = new Date(); $('clock').textContent = `${d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}  ${clock(d)}`; };
setInterval(tick, 1000); tick(); setInterval(() => state && tab === 'home' && views.home.update(state), 60_000);

window.__dash = (m) => {
  if (m.kind === 'state') {
    const first = !state; state = m.state; if (first) full = state.settings.dashFull !== false; fx(state.settings.dashEffects !== false);
    const n = state.mail.items.filter((x) => x.unread && x.level === 3).length, late = state.today.filter((x) => x.overdue && !x.done).length;
    fill(tabEls.mail, 'Email', n ? h('b', n) : null); fill(tabEls.planner, 'Planner', late ? h('b', late) : null); fill(subEls.lists, 'Lists', late ? h('b', late) : null);
    const missing = state.school.work.filter((x) => x.missing && !x.done).length; fill(tabEls.school, 'School', missing ? h('b', missing) : null);
    const m2 = state.modes.find((x) => x.id === state.mode); $('mode').hidden = !m2; if (m2) $('mode').textContent = `${m2.name} mode`; $('update').hidden = !state.update.available; $('update').textContent = 'Update ready';
    views[tab].update?.(state);
  } else if (m.kind === 'need' || m.kind === 'what_if') views.school.hear(m); else if (m.kind === 'tab') go(m.tab, m.element); else if (m.kind === 'note') toast(m.text, m.bad); else if (m.kind === 'routine') views.routines.ran(m); else hear(m);
};
const boot = h('div.boot'); boot.innerHTML = wordSVG(); document.body.append(boot); setTimeout(() => boot.remove(), 1800);
// While this window is in front it shows what's said itself, so the bubble by the pointer stays away.
let front = null; const isFront = () => { const on = !document.hidden && document.hasFocus(); if (on !== front) { front = on; tell('front', { on }); } };
for (const e of ['focus', 'blur']) addEventListener(e, () => setTimeout(isFront, 50)); document.addEventListener('visibilitychange', isFront);
go('home'); requestAnimationFrame(frame); tell('ready'); isFront();
