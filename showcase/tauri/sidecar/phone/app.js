// Jarvis on the phone: tap and talk, and the PC does the rest (sidecar/phone.mjs). Everything that arrives goes in as text.
const $ = (id) => document.getElementById(id), store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* private window */ } } };
const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.filter((k) => k != null)); return e; };
const plain = (t) => t.replace(/\[([^\]]+)\]\((?:https?:)[^)]*\)/g, '$1').replace(/(\*\*|__|`)/g, '').replace(/^#+ /gm, '');
let es = null, last = 0, up = false, tries = 0, him = null, raw = '', busy = false, voice = store.get('voice') !== 'off', rec = null, starting = false, askId = null;

// ---------- the line to the PC ----------
const status = (t, bad = false) => { $('status').textContent = t; $('status').classList.toggle('bad', bad); };
const idle = () => status(!up ? 'Can’t reach your PC. It may be asleep or off.' : rec ? 'Listening' : player.on() ? 'Speaking. Tap to stop' : busy ? 'Thinking' : 'Tap to talk', !up);
async function post(p, body, type = 'application/json') {
  let r; try { r = await fetch(p, { method: 'POST', headers: { 'Content-Type': type }, body: type === 'application/json' ? JSON.stringify(body) : body, signal: AbortSignal.timeout(45_000) }); } catch { up = false; connect(); throw new Error('That didn’t reach your PC.'); }
  if (r.status === 401) { pairing(); throw new Error('This phone isn’t paired any more.'); } const o = await r.json().catch(() => ({})); if (!r.ok) throw new Error(o.why ?? 'That didn’t work.'); return o;
}
let retry = 0;
function connect() {
  es?.close(); clearTimeout(retry); es = new EventSource(`/live${last ? `?after=${last}` : ''}`); const mine = es;
  es.onmessage = (e) => { if (mine !== es) return; const m = JSON.parse(e.data); if (!up) { up = true; tries = 0; post('/sound', { on: voice }).catch(() => {}); } if (m.t === 'hi') { if (m.n < last) last = 0; last ||= m.n; } else { if (m.n <= last) return; last = m.n; hear(m); } idle(); };
  es.onerror = async () => {
    if (mine !== es) return; es.close(); const s = await fetch('/today', { signal: AbortSignal.timeout(5000) }).then((r) => r.status, () => 0); if (mine !== es) return; if (s === 401) return pairing(); up = false; if (!s) busy = false; idle(); retry = setTimeout(connect, Math.min(15_000, 1000 * 2 ** tries++));
  };
}
function pairing() { es?.close(); es = null; const app = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches, apple = /iPhone|iPad/.test(navigator.userAgent); $('pair').hidden = false; $('add').hidden = app || !apple; $('codes').hidden = !$('add').hidden; }
$('here').onclick = () => { $('add').hidden = true; $('codes').hidden = false; $('code').focus(); };
$('pf').onsubmit = async (e) => { e.preventDefault(); $('why').textContent = ''; const r = await fetch('/pair', { method: 'POST', body: JSON.stringify({ code: $('code').value }) }).then((x) => x.json()).catch(() => ({ why: 'Can’t reach your PC.' })); if (r.ok) { $('pair').hidden = true; last = 0; connect(); } else $('why').textContent = r.why ?? 'That didn’t work.'; };

// ---------- the conversation ----------
const line = (cls, text) => { $('hello').hidden = true; const p = el('p', cls, text); $('talk').append(p); while ($('talk').childElementCount > 60) $('hello').nextElementSibling.remove(); $('talk').scrollTop = 1e9; return p; };
function hear(m) {
  if (m.t === 'start') { busy = true; him = null; raw = ''; }
  else if (m.t === 'text') { raw += m.text; him ??= line('him', ''); him.textContent = plain(raw).trim(); $('talk').scrollTop = 1e9; }
  else if (m.t === 'say') { him = null; line('him', plain(m.text)); busy = false; }
  else if (m.t === 'work') { busy = true; him = null; raw = ''; }
  else if (m.t === 'done') { busy = false; him = null; raw = ''; if (m.error) line('him bad', m.error); }
  else if (m.t === 'graph') graph(m);
  else if (m.t === 'pcm') player.add(m);
  else if (m.t === 'hush') player.stop();
  else if (m.t === 'ask') question(m); else if (m.t === 'unask') { if (askId === m.id) question(null); }
}
/** Their weekly checks as bars, one a week (one a month past a year and a bit). */
function graph(m) {
  let l = m.weeks; if (l.length > 60) { const by = new Map(); for (const w of l) { const k = w.key.slice(0, 7), x = by.get(k) ?? { key: `${k}-01`, done: 0, unable: 0, missed: 0 }; for (const s of ['done', 'unable', 'missed']) x[s] += w[s]; by.set(k, x); } l = [...by.values()]; }
  const top = Math.max(1, ...l.map((w) => w.done + w.unable + w.missed)), when = (k) => { const [y, mo, d] = k.split('-'); return new Date(+y, mo - 1, +d).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }); }, n = (s) => l.reduce((a, w) => a + w[s], 0);
  const bars = el('div', 'bars', ...l.map((w) => { const c = el('div', 'bar', ...['missed', 'unable', 'done'].filter((s) => w[s]).map((s) => { const i = el('i', s); i.style.height = `${(100 * w[s]) / top}%`; return i; })); return c; })); bars.setAttribute('role', 'img'); bars.setAttribute('aria-label', `${m.name}: ${n('done')} done, ${n('unable')} unable, ${n('missed')} missed`);
  $('hello').hidden = true; $('talk').append(el('div', 'graph', el('b', '', `${m.name}${m.year ? ` ${m.year}` : ''}, days ${m.weeks.length > 60 ? 'a month' : 'a week'}`), bars, el('div', 'ends2', el('span', '', when(l[0].key)), el('span', '', `up to ${top}`), el('span', '', when(l.at(-1).key))), el('div', 'key', ...['done', 'unable', 'missed'].map((s) => el('span', '', el('i', s), `${s[0].toUpperCase()}${s.slice(1)} ${n(s)}`))))); $('talk').scrollTop = 1e9;
}
function question(m) {
  askId = m?.id ?? null; $('ask').hidden = !m; if (!m) return; const give = (text) => { question(null); post('/answer', { id: m.id, text }).catch((e) => line('him bad', e.message)); };
  const box = el('div', ''); if (m.choices?.length) for (const c of m.choices.slice(0, 4)) { const b = el('button', '', c); b.onclick = () => give(c); box.append(b); } else { const i = el('input', ''), b = el('button', '', 'Answer'); i.maxLength = 500; i.setAttribute('aria-label', 'Your answer'); b.onclick = () => give(i.value); box.append(b); box.prepend(i); }
  $('ask').replaceChildren(el('p', '', m.text), box);
}
async function ask(text) { line('you', text); busy = true; idle(); try { await post('/ask', { text }); } catch (e) { failed(e, () => ask(text)); } }
function failed(e, again) { busy = false; line('him bad', e.message); const b = el('button', 'mini again', 'Try again'); b.onclick = () => { b.previousElementSibling?.remove(); b.remove(); again(); }; $('talk').append(b); $('talk').scrollTop = 1e9; idle(); }
$('type').onsubmit = (e) => { e.preventDefault(); const t = $('text').value.trim(); if (!t) return; $('text').value = ''; $('text').blur(); audioFor('playback'); player.wake(); player.stop(); ask(t); };

// ---------- his voice ----------
// iPhones leave an audio context silent after the app has been away, so each tap makes a fresh one.
const player = {
  ctx: null, at: 0, nodes: new Set(), quiet: 0,
  wake() { try { this.ctx?.close(); } catch { /* closed */ } this.nodes.clear(); this.ctx = new (window.AudioContext ?? window.webkitAudioContext)(); this.at = 0; this.ctx.resume(); return this.ctx; },
  on() { return this.nodes.size > 0; },
  add(m) {
    if (!voice || !this.ctx || rec || Date.now() < this.quiet) return; if (this.ctx.state !== 'running') this.ctx.resume(); const s = atob(m.d), n = s.length >> 1, b = this.ctx.createBuffer(1, Math.max(1, n), m.rate), c = b.getChannelData(0);
    for (let i = 0; i < n; i++) { const v = s.charCodeAt(i * 2) | (s.charCodeAt(i * 2 + 1) << 8); c[i] = (v > 32767 ? v - 65536 : v) / 32768; } const x = this.ctx.createBufferSource(); x.buffer = b; x.connect(this.ctx.destination); this.at = Math.max(this.at, this.ctx.currentTime + 0.12); x.start(this.at); this.at += b.duration; this.nodes.add(x); x.onended = () => { this.nodes.delete(x); if (!this.nodes.size) idle(); }; idle();
  },
  stop() { for (const x of this.nodes) { x.onended = null; try { x.stop(); } catch { /* over */ } } this.nodes.clear(); this.at = 0; },
};
const showVoice = () => { $('sound').setAttribute('aria-pressed', String(voice)); $('sound').textContent = voice ? 'Voice on' : 'Voice off'; };
$('sound').onclick = () => { voice = !voice; store.set('voice', voice ? 'on' : 'off'); showVoice(); if (!voice) player.stop(); post('/sound', { on: voice }).catch(() => {}); idle(); }; showVoice();

// ---------- the mic ----------
/** Tells an iPhone what the sound is for: his voice then comes from the main speaker, with the ringer off too. */
const audioFor = (type) => { try { if (navigator.audioSession) navigator.audioSession.type = type; } catch { /* not offered */ } };
/** Whatever rate the phone records at → 16 kHz, 16 bits, as the PC reads it. */
function sixteen(chunks, rate) {
  let n = 0; for (const c of chunks) n += c.length; const all = new Float32Array(n); n = 0; for (const c of chunks) { all.set(c, n); n += c.length; } const k = rate / 16000, out = new Int16Array(Math.floor(all.length / k));
  for (let i = 0; i < out.length; i++) { const a = Math.floor(i * k), b = Math.max(a + 1, Math.floor((i + 1) * k)); let s = 0, j = a; for (; j < b && j < all.length; j++) s += all[j]; out[i] = Math.max(-1, Math.min(1, s / Math.max(1, j - a))) * 32767; } return out;
}
async function listen() {
  if (rec || starting) return; starting = true; player.stop(); audioFor('play-and-record'); const ctx = player.wake(); status('One moment');
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true } });
    await ctx.audioWorklet.addModule('/rec.js'); const src = ctx.createMediaStreamSource(stream), node = new AudioWorkletNode(ctx, 'rec', { numberOfOutputs: 0 }), r = rec = { stream, src, node, rate: ctx.sampleRate, chunks: [], level: 0, floor: 0.01, spoke: false, loudAt: performance.now(), from: performance.now() };
    node.port.onmessage = ({ data }) => {
      if (rec !== r) return; r.chunks.push(data); let s = 0; for (const v of data) s += v * v; const v = Math.sqrt(s / data.length), t = performance.now(); r.level += (v - r.level) * 0.3; r.floor = v < r.floor ? v : r.floor + (v - r.floor) * 0.002;
      if (r.level > Math.max(0.012, r.floor * 3)) { r.loudAt = t; if (t - r.from > 250) r.spoke = true; }
      if ((r.spoke && t - r.loudAt > 1300) || (!r.spoke && t - r.from > 8000) || t - r.from > 60_000) finish();
    };
    src.connect(node); $('mic').classList.add('on'); $('mic').setAttribute('aria-label', 'Send it');
  } catch (e) { line('him bad', e.name === 'NotAllowedError' ? 'I need the microphone. Allow it when asked, or in Settings, Apps, Safari, Microphone.' : 'The microphone didn’t start. Close Jarvis and open it again.'); } finally { starting = false; idle(); }
}
async function finish(cancel = false) {
  const r = rec; if (!r) return; rec = null; for (const t of r.stream.getTracks()) t.stop(); r.src.disconnect(); r.node.port.onmessage = null; audioFor('playback'); $('mic').classList.remove('on'); $('mic').setAttribute('aria-label', 'Talk to Jarvis');
  if (cancel || !r.spoke) { if (!cancel) status('I didn’t hear anything. Tap to try again'); return; } hearing(sixteen(r.chunks, r.rate));
}
async function hearing(pcm) { busy = true; status('Got it'); try { const { text } = await post('/hear', pcm.buffer, 'application/octet-stream'); if (text) { const at = him ?? null, p = line('you', text); if (at) at.before(p); } else { busy = false; status('I couldn’t make that out. Tap to try again'); } } catch (e) { failed(e, () => hearing(pcm)); } }
// A click and not the finger going down: only that counts as a tap to an iPhone, and without one it plays no sound.
$('mic').onclick = () => { if (rec) return finish(); if (player.on() || busy) { player.stop(); player.quiet = Date.now() + 700; post('/stop', {}).catch(() => {}); busy = false; return idle(); } listen(); };

// ---------- the ring ----------
const ring = $('ring').getContext('2d'), still = matchMedia('(prefers-reduced-motion: reduce)'); let amp = 0;
function draw(t) {
  requestAnimationFrame(draw); if (document.hidden) return; const want = rec ? Math.min(1, rec.level * 9) : player.on() ? 0.35 + 0.2 * Math.sin(t / 130) : 0; amp += (want - amp) * 0.2; ring.clearRect(0, 0, 440, 440); const turn = still.matches ? 0 : t / (busy ? 700 : 5000);
  ring.lineWidth = 3; ring.strokeStyle = 'rgba(111,220,255,.28)'; ring.beginPath(); ring.arc(220, 220, 170, 0, 7); ring.stroke(); ring.lineWidth = 7; ring.lineCap = 'round'; ring.strokeStyle = up ? '#6fdcff' : '#53707f'; for (let i = 0; i < 3; i++) { ring.beginPath(); ring.arc(220, 220, 188 + amp * 22, turn + i * 2.094, turn + i * 2.094 + (busy ? 0.7 : 1.35) + amp * 0.5); ring.stroke(); } if (amp > 0.02) { ring.fillStyle = `rgba(31,143,214,${0.3 * amp})`; ring.beginPath(); ring.arc(220, 220, 168, 0, 7); ring.fill(); }
}
requestAnimationFrame(draw);

// ---------- today ----------
const time = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), day = (ms) => { const d = new Date(ms), n = new Date(); return d.toDateString() === n.toDateString() ? '' : d.toDateString() === new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1).toDateString() ? 'Tomorrow' : d.toLocaleDateString([], { weekday: 'short' }); };
const row = (a, b, late) => el('div', `row${late ? ' late' : ''}`, el('span', '', String(a)), b ? el('small', '', String(b)) : null), part = (t, rows, none) => [el('h2', '', t), ...(rows.length ? rows : [el('p', 'none', none)])];
/** One of today's weekly checks, to tick here: the day itself, and each exercise under it. */
function checkRows(c) {
  const tick = (text, small, on, cls, send) => { const b = el('button', `check ${cls}`, el('i', on ? 'on' : ''), el('span', '', text, small ? el('small', '', small) : null)); b.setAttribute('role', 'checkbox'); b.setAttribute('aria-checked', String(on)); b.onclick = async () => { b.disabled = true; try { showDay(await post('/check', { id: c.id, day: c.key, ...send })); } catch (e) { b.disabled = false; $('list').prepend(el('p', 'none bad', e.message)); } }; return b; };
  return [tick(c.text, c.state === 'unable' ? `${c.name}, unable` : c.name, c.state === 'done', 'main', { state: c.state === 'done' ? null : 'done' }), ...c.steps.map((s) => tick(s.text, '', s.done, 'sub', { step: s.id }))];
}
function showDay(s) {
  $('list').replaceChildren(...(s.weather ? [el('p', 'big', `${s.weather.temp}°, ${s.weather.sky}`)] : []), ...(s.checks?.length ? [el('h2', '', 'Checks'), ...s.checks.flatMap(checkRows)] : []), ...part('To do', s.lists.map((i) => row(i.text, i.when, i.overdue)), 'All clear.'), ...part('Coming up', s.calendar.map((e) => row(e.title, [day(e.start), e.allDay ? (day(e.start) ? '' : 'Today') : time(e.start)].filter(Boolean).join(' '))), 'Nothing on the calendar.'));
}
$('day').onclick = async () => {
  $('today').hidden = false; $('list').replaceChildren(el('p', 'none', 'One moment'));
  try { const r = await fetch('/today', { signal: AbortSignal.timeout(8000) }); if (!r.ok) throw 0; showDay(await r.json()); } catch { $('list').replaceChildren(el('p', 'none', 'Can’t reach your PC. It may be asleep or off.')); }
};
$('back').onclick = () => { $('today').hidden = true; };

document.addEventListener('visibilitychange', () => { if (document.hidden) { finish(true); player.stop(); } else if ($('pair').hidden) { tries = 0; connect(); } });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
connect(); idle();
