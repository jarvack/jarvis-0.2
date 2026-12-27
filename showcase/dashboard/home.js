// Home: the mind in the middle and dark glass sheets around it. Each can be dragged anywhere, stays there, and lies solid
// over the mind; the one Jarvis is talking about comes forward while the others dim. Nothing here is a decision of the
// page's own: what's on the sheets comes from the app core.
import { startMind } from './mind.js';

const SPOTS = 'home-sheets', WIDE = 1080;
export function homeView({ h, fill, press, tell, toast, go, clock, dayKey, ago, eventRow, remind, mailRow, onDay, said, mode, loud, talked, fxOn, getState }) {
  const more = (label, to) => h('button', { onclick: () => go(to) }, label), head = (t, ...k) => h('h2', h('span', t), ...k);
  const time = h('p.time'), date = h('p.date'), sky = h('div.sky'), needs = h('div.needs'), day = h('div'), school = h('div'), news = h('div'), keys = h('div'), picks = h('div.row.wrap'), lamps = h('div'), vital = h('p.vital');
  const mind = h('canvas.mind', { 'aria-hidden': 'true' }), bloom = h('canvas.bloom', { width: 220, height: 220, 'aria-hidden': 'true' }), room = h('div.room');
  const back = press('Put the sheets back', () => { spots = {}; keep(); place(); }, 'quiet.back');
  const sheet = (id, about, ...kids) => { const el = h(`section.panel.sheet.s-${id}`, { 'aria-label': about }, h('div.in', kids)); room.append(el); return { id, el, x: 0, y: 0, tx: 0, ty: 0, vx: 0, ry: 0, z: 0, dim: 0, lay: 0 }; };
  const sheets = [sheet('main', 'Now', time, date, sky, needs, vital), sheet('today', 'Today', day), sheet('school', 'School', school), sheet('news', 'News', news), sheet('music', 'Music and lights', keys, picks, lamps)], by = Object.fromEntries(sheets.map((s) => [s.id, s]));
  const root = h('div.view.home', bloom, mind, h('div.mid', said), room, back);

  // ---------- where the sheets are ----------
  let spots = {}, front = 1, held = null, W = 0, H = 0, first = true;
  try { const m = JSON.parse(localStorage.getItem(SPOTS) ?? '{}'); for (const [k, v] of Object.entries(m)) if (by[k] && Array.isArray(v) && v.length === 2 && v.every(Number.isFinite)) spots[k] = v; } catch { /* no storage */ }
  const keep = () => { back.hidden = !Object.keys(spots).length || W < WIDE; try { localStorage.setItem(SPOTS, JSON.stringify(spots)); } catch { /* no storage */ } };
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  function place() {
    W = root.clientWidth; H = root.clientHeight; root.classList.toggle('stacked', W < WIDE); if (!W || W < WIDE) return keep();
    const pad = Math.max(16, W * 0.022), px = (e, v) => e.el.style.setProperty('--w', `${Math.round(v)}px`), cap = (e, v) => e.el.style.setProperty('--h', `${Math.round(v)}px`);
    const mw = Math.min(520, W * 0.292), tw = Math.min(400, W * 0.225), rw = Math.min(400, W * 0.218); px(by.main, mw); cap(by.main, H * 0.86); px(by.today, tw); cap(by.today, H * 0.42); for (const k of ['school', 'news', 'music']) px(by[k], k === 'news' ? rw + 24 : rw); cap(by.school, H * 0.44); cap(by.news, H * 0.22); cap(by.music, H * 0.36);
    const at = { main: [pad, 12], today: [pad + mw - 110, H - by.today.el.offsetHeight - 36] }; let y = 12; const right = ['school', 'news', 'music'].map((k) => by[k]).filter((s) => !s.el.hidden), used = right.reduce((n, s) => n + s.el.offsetHeight, 0), gap = Math.max(10, Math.min(30, (H - 24 - used) / Math.max(1, right.length - 1)));
    for (const s of right) { at[s.id] = [W - pad - s.el.offsetWidth, Math.max(0, Math.min(y, H - s.el.offsetHeight - 6))]; y += s.el.offsetHeight + gap; }
    for (const s of sheets) { const w = s.el.offsetWidth, hh = s.el.offsetHeight, p = spots[s.id]; [s.tx, s.ty] = p ? [Math.max(60 - w, Math.min(W - 60, p[0] * W)), Math.max(0, Math.min(H - 50, p[1] * H))] : at[s.id] ?? [pad, 12]; s.w = w; s.h = hh; if (first) { s.x = s.tx; s.y = s.ty; } }
    root.style.setProperty('--from', `${Math.round(pad + mw + tw - 96)}px`); root.style.setProperty('--to', `${Math.round(pad + rw + 30)}px`); first = false; keep(); if (!raf) for (const s of sheets) { s.x = s.tx; s.y = s.ty; paint(s); }
  }
  for (const s of sheets) s.el.addEventListener('pointerdown', (e) => {
    if (e.button || W < WIDE || e.target.closest('button, input, select, a')) return; const r = s.el.getBoundingClientRect(); if (e.clientX > r.right - 14 && s.el.firstChild.scrollHeight > s.el.firstChild.clientHeight) return; // its scrollbar
    held = { s, dx: e.clientX - s.tx, dy: e.clientY - s.ty, x: e.clientX, y: e.clientY, moved: false }; s.lay = ++front; s.el.setPointerCapture(e.pointerId);
  });
  root.addEventListener('pointermove', (e) => {
    const r = root.getBoundingClientRect(); mx = (e.clientX - r.left) / r.width - 0.5; my = (e.clientY - r.top) / r.height - 0.5;
    const over = e.target.closest?.('.sheet'); if (over) { const b = over.getBoundingClientRect(); over.style.setProperty('--lx', `${e.clientX - b.left}px`); over.style.setProperty('--ly', `${e.clientY - b.top}px`); }
    if (!held) return; if (!held.moved && Math.hypot(e.clientX - held.x, e.clientY - held.y) < 5) return; held.moved = true; const { s } = held; s.el.classList.add('held'); s.tx = Math.max(60 - s.w, Math.min(W - 60, e.clientX - held.dx)); s.ty = Math.max(0, Math.min(H - 50, e.clientY - held.dy)); if (!raf) { s.x = s.tx; s.y = s.ty; paint(s); }
  });
  const drop = () => { if (!held) return; const { s, moved } = held; held = null; s.el.classList.remove('held'); if (moved) { spots[s.id] = [s.tx / W, s.ty / H]; keep(); } };
  root.addEventListener('pointerup', drop); root.addEventListener('pointercancel', drop); addEventListener('resize', () => { if (root.isConnected) place(); });

  // ---------- which one he's talking about ----------
  const WORDS = { main: /\b(?:e-?mails?|inbox|remind\w*|overdue|weather|degrees|rain\w*|snow\w*|sunny|cloud\w*|forecast)\b/gi, today: /\b(?:calendar|schedule|appointments?|meetings?|practice|dentist)\b/gi, school: /\b(?:grades?|homework|canvas|assignments?|quiz(?:zes)?|class(?:es)?|essays?|tests?)\b/gi, news: /\b(?:news|headlines?|outlets?)\b/gi, music: /\b(?:music|songs?|playlists?|volume|lights?|lamps?)\b/gi };
  let extra = {};
  function topic() {
    const t = talked(); if (!t) return null; const upTo = t.text.length * t.part + 14; let best = null, at = -1;
    for (const [k, re] of Object.entries(WORDS)) { if (by[k].el.hidden) continue; for (const m of t.text.matchAll(re)) if (m.index <= upTo && m.index > at) { at = m.index; best = k; } const low = t.text.toLowerCase(); for (const w of extra[k] ?? []) { const i = low.lastIndexOf(w, upTo); if (i > at) { at = i; best = k; } } }
    return best;
  }

  // ---------- drawing ----------
  let raf = 0, last = 0, mx = 0, my = 0, ex = 0, ey = 0, frame = null, tried = false, late = [0, 0], warn = [0, 0], focus = null, checked = 0, odd = false;
  const b2 = bloom.getContext('2d'), STATE = { idle: 'rest', listen: 'listen', think: 'think', talk: 'talk' }, near = (a, b, k) => a + (b - a) * k;
  function paint(s) {
    const flat = !fxOn() || calm.matches; s.el.style.transform = flat ? `translate(${s.x.toFixed(1)}px,${s.y.toFixed(1)}px)` : `translate3d(${(s.x - ex * 20).toFixed(1)}px,${(s.y - ey * 14).toFixed(1)}px,${(s.z * 80 - s.dim * 24).toFixed(1)}px) rotateY(${s.ry.toFixed(2)}deg)`;
    s.el.style.zIndex = focus === s.id ? 999 : s.lay; s.el.style.setProperty('--dim', s.dim.toFixed(3)); s.el.style.setProperty('--on', s.z.toFixed(3));
  }
  function loop(t) {
    raf = requestAnimationFrame(loop); if (document.hidden) return; const rich = fxOn(); if (!rich && (odd = !odd)) return;
    const dt = Math.min(0.05, Math.max(0.001, (t - last) / 1000)); last = t; ex = near(ex, mx, 1 - Math.exp(-dt * 3)); ey = near(ey, my, 1 - Math.exp(-dt * 3)); if (t - checked > 200) { checked = t; focus = topic(); }
    for (let i = 0; i < 2; i++) warn[i] = near(warn[i], late[i], 1 - Math.exp(-dt * 1.6));
    if (frame) { frame(calm.matches ? 0 : dt, ex, ey, warn); if (rich) { b2.clearRect(0, 0, 220, 220); b2.drawImage(mind, 0, 0, 220, 220); } }
    if (W >= WIDE) for (const s of sheets) {
      const ox = s.x, k = 1 - Math.exp(-dt * 15); s.x = near(s.x, s.tx, k); s.y = near(s.y, s.ty, k); s.vx = near(s.vx, (s.x - ox) / dt, 0.25); const e = 1 - Math.exp(-dt * 5);
      s.z = near(s.z, focus === s.id ? 1 : held?.s === s && held.moved ? 0.5 : 0, e); s.dim = near(s.dim, focus && focus !== s.id ? 1 : 0, e); s.ry = near(s.ry, -((s.x + (s.w ?? 0) / 2 - W / 2) / (W / 2)) * 15 * (1 - s.z * 0.55) + Math.max(-12, Math.min(12, s.vx * 0.01)), 1 - Math.exp(-dt * 10)); paint(s);
    }
  }

  const deg = (w) => `${w.now.temp}° and ${w.now.sky.toLowerCase()}, ${w.days[0]?.low}° to ${w.days[0]?.high}°, feels ${w.now.feels}°`;
  const hours = (w) => { const t = w.hours.map((x) => x.temp), lo = Math.min(...t), hi = Math.max(...t); return [h('div.hours', { title: 'The next 12 hours' }, w.hours.map((x) => h('i', { style: { height: `${20 + (80 * (x.temp - lo)) / Math.max(1, hi - lo)}%` }, title: `${x.t}: ${x.temp}°, ${x.rain}% rain or snow` }))), h('p.num', h('span', w.hours[0]?.t), h('span', `${Math.max(...w.hours.map((x) => x.rain ?? 0))}% wet at most`), h('span', w.hours.at(-1)?.t))]; };
  const byKind = (ev) => { const a = ev.filter((e) => e.kind === 'school'), b = ev.filter((e) => e.kind !== 'school'); return a.length && b.length ? [h('h3', 'School'), a.map(eventRow), h('h3', 'Life'), b.map(eventRow)] : ev.map(eventRow); };
  const tock = () => { const d = new Date(); time.textContent = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M$/i, ''); date.textContent = d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }); };
  setInterval(tock, 1000); tock();
  return {
    root,
    enter() {
      place(); const s = Math.min(1900, Math.round(Math.min(root.clientWidth, root.clientHeight * 1.25) * Math.min(2, devicePixelRatio || 1)));
      if (!tried) { tried = true; mind.width = mind.height = Math.max(700, s); try { frame = startMind(mind, () => STATE[mode()], loud); } catch { frame = null; } mind.hidden = bloom.hidden = !frame; }
      if (!raf) { last = performance.now(); raf = requestAnimationFrame(loop); }
    },
    leave() { cancelAnimationFrame(raf); raf = 0; drop(); },
    vitals(p) { vital.hidden = !p || getState()?.settings.pcLine === false; if (p) fill(vital, h('span', 'This PC'), ` ${p.cpu ?? 0}% busy, memory ${p.mem}% of ${p.memGb} GB${p.free != null ? `, ${p.free} GB free` : ''}`, p.trouble ? h('b', ` ${p.trouble}`) : null); },
    update(s) {
      const w = s.weather;
      fill(sky, w ? [h('p.dim', s.place ? `${s.place.name.split(',')[0]}, ` : '', deg(w)), hours(w)] : h('p.empty', s.place ? s.weatherError ?? 'Checking the weather…' : ['Tell me your town and I’ll keep an eye on the sky. ', press('Set it', () => go('settings', 'house'), 'quiet')]),
        s.places.length ? h('div.towns', s.places.map((p) => h('div', { title: p.weather ? `${p.weather.now.sky}, feels ${p.weather.now.feels}°, ${p.weather.days[0]?.rain ?? 0}% wet` : '' }, h('span', p.name.split(',')[0]), h('b', p.weather ? `${p.weather.now.temp}°` : '–'), h('small', p.weather ? `${p.weather.now.sky}, ${p.weather.days[0]?.low}° to ${p.weather.days[0]?.high}°` : 'Checking…')))) : null);
      const mail = s.mail.items.filter((m) => m.unread && m.level >= 2).sort((a, b) => b.level - a.level || b.at - a.at), r = [...s.today, ...s.later.filter((x) => !x.done)].sort((a, b) => Number(b.overdue && !b.done) - Number(a.overdue && !a.done));
      fill(needs, head('Needs you', more('Email', 'mail'), more('Lists', 'lists')), s.mail.error ? h('p.err', s.mail.error) : null, r.slice(0, 5).map(remind), mail.slice(0, 4).map((m) => mailRow(m, true)),
        !r.length && !mail.length ? h('p.empty', s.mail.on && !s.mail.at ? 'Reading your inbox…' : 'All clear. Say “remind me to…” any time.') : null, !s.mail.on ? h('p.empty', 'Link your inbox and only what matters shows up here. ', press('Link it', () => go('settings', 'accounts'), 'quiet')) : null);
      const ev = onDay(new Date()).filter((e) => e.allDay || e.end > Date.now()), next = ev.length ? [] : s.events.filter((e) => e.start > Date.now()).slice(0, 3);
      fill(day, head('Today', more('Calendar', 'calendar')), ev.length ? byKind(ev.slice(0, 7)) : [h('p.empty', next.length ? 'Nothing left today. Next up:' : 'Nothing on the calendar.'), next.map((e) => h('div.item', h('span.t', new Date(e.start).toLocaleDateString([], { weekday: 'short', day: 'numeric' })), h('span.what', e.title), h('span.t', e.allDay ? '' : clock(e.start))))]);
      const due = s.school.work.filter((x) => !x.done && (x.missing || (x.due > Date.now() && x.due < Date.now() + 4 * 864e5))).slice(0, 3), marks = [...s.school.courses].filter((c) => c.pct != null).sort((a, b) => b.pct - a.pct); by.school.el.hidden = !s.school.courses.length && !s.school.canvas;
      fill(school, head('School', more('Open', 'school')), marks.length ? h('div.marks', marks.slice(0, 7).map((c) => h('button', { title: `${c.name}: ${c.pct}%`, onclick: () => go('school') }, h('b', c.letter), h('small', c.name)))) : null, due.map((x) => h('div.item', h('button.tick', { 'aria-label': `Clear ${x.name}`, title: 'Clear it from here. Nothing changes in Canvas.', onclick: () => { tell('work_hide', { id: x.id }); toast('Cleared from here. Nothing changed in Canvas.'); } }), h('span.what', x.name, h('small', x.course)), h(`span.t${x.missing ? '.late' : ''}`, x.missing ? 'missing' : new Date(x.due).toLocaleDateString([], { weekday: 'short' })))), !due.length && s.school.canvas ? h('p.empty', 'Nothing due in the next few days.') : null);
      const top = s.headlines ?? []; by.news.el.hidden = !top.length; fill(news, top.slice(0, 1).map((x) => h('button.lead-story', { onclick: () => go('news') }, h('span', x.title), h('small', `${x.size} outlet${x.size === 1 ? '' : 's'}, ${ago(x.at)}`))));
      by.music.el.hidden = !s.windows && !s.lights.list.length;
      keys.hidden = picks.hidden = !s.windows; if (!keys.firstChild) fill(keys, head('Music', more('Saved', 'routines')), h('div.row.keys', press('Back', () => tell('music', { word: 'previous' }), 'quiet'), press('Play or pause', () => tell('music', { word: 'toggle' })), press('Next', () => tell('music', { word: 'next' }), 'quiet'), h('span.grow'), h('button.btn.quiet', { 'aria-label': 'Quieter', onclick: () => tell('music', { word: 'volume', level: '-10' }) }, '−'), h('button.btn.quiet', { 'aria-label': 'Louder', onclick: () => tell('music', { word: 'volume', level: '+10' }) }, '+')));
      fill(picks, s.music.slice(0, 5).map((m) => press(m.name, () => { tell('music', { word: 'play', target: m.name }); toast(`Putting on ${m.name}…`); }, 'quiet')));
      const on = s.lights.list.some((l) => l.on); lamps.hidden = !s.lights.list.length; if (s.lights.list.length) fill(lamps, head('Lights', h('button', { onclick: () => tell('ask', { text: on ? 'lights off' : 'lights on' }) }, on ? 'All off' : 'All on')), h('div.row.wrap.lamps', s.lights.list.slice(0, 10).map((l) => h('button.lamp', { 'aria-pressed': String(!!l.on), disabled: l.on == null, title: l.on == null ? 'Not answering' : '', onclick: () => tell('light', { id: l.id, on: !l.on }) }, h('i'), l.name))));
      this.vitals(s.pc);
      late = [s.today.some((x) => x.overdue && !x.done) || mail.some((m) => m.level === 3) ? 1 : 0, s.school.work.some((x) => x.missing && !x.done) ? 0.8 : 0];
      const names = (l) => l.map((x) => String(x).toLowerCase()).filter((x) => x.length > 3); extra = { main: names([...r.slice(0, 5).map((x) => x.text), ...mail.slice(0, 4).map((m) => m.from)]), today: names([...ev, ...next].map((e) => e.title)), school: names([...due.map((x) => x.name), ...marks.map((c) => c.name)]) };
      if (root.isConnected && !held) place();
    },
  };
}
