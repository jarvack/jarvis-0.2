// The Browser tab: tabs along the top in colored groups, the address, and the page itself. The page is not part of this
// one: it's a window of its own that the shell lays over `.web-stage` (src-tauri/src/web.rs), so anything that must be seen
// goes beside it, never over it: menus are a row under the tabs, Jarvis is a column at the side. Everything a web page tells
// us (title, icon, address) is outside text and only ever goes in as text.
import { book, address, host, HUES, SEARCH, site, siteName } from './tabs.js';
import { markSVG, wordSVG } from './logo.js';

const KEEP = 'browser', ICON = { back: 'M9 2.5 4 7l5 4.5', forward: 'M5 2.5 10 7l-5 4.5', reload: 'M11.5 7a4.5 4.5 0 1 1-1.4-3.3M11.5 1.8v2.6H8.9', stop: 'M3 3l8 8M11 3l-8 8', star: 'M7 1.8l1.6 3.4 3.6.4-2.7 2.5.8 3.6L7 9.9l-3.3 1.8.8-3.6L1.8 5.6l3.6-.4z', fill: 'M2 5V2h3M9 2h3v3M12 9v3H9M5 12H2V9', plus: 'M7 2.5v9M2.5 7h9', x: 'M3.5 3.5l7 7M10.5 3.5l-7 7', board: 'M2 2.5h4v4H2zM8 2.5h4v4H8zM2 8.500h4v3H2zM8 8.500h4v3H8z', sort: 'M2 3.500h4M2 7h4M2 10.500h4M9 2.500v9M9 2.500l3 2-3 2M9 11.500l3-2', dots: 'M3 7h.01M7 7h.01M11 7h.01', sound: 'M2 5.5v3h2L7 11V3L4 5.5zM9 5a3 3 0 0 1 0 4', mute: 'M2 5.5v3h2L7 11V3L4 5.5zM9.5 5.5l3 3M12.5 5.5l-3 3', down: 'M7 2v7M4 6.5 7 9.5l3-3M2.5 12h9', lock: 'M3.500 6.500h7v5h-7zM5 6.500V4.500a2 2 0 0 1 4 0v2', shield: 'M7 1.500l4.500 1.700v3.600c0 2.700-1.800 4.700-4.500 5.700-2.700-1-4.500-3-4.500-5.700V3.200zM5 7l1.500 1.500L9.200 5.700', shieldoff: 'M7 1.500l4.500 1.700v3.600c0 2.700-1.800 4.700-4.500 5.700-2.700-1-4.500-3-4.500-5.700V3.200zM5.500 5.500l3 3M8.500 5.500l-3 3', gear: 'M2 4h5.500M10.500 4H12M2 10h1.500M6.500 10H12M9 2.500a1.500 1.500 0 1 1 0 3 1.500 1.500 0 0 1 0-3M5 8.500a1.500 1.500 0 1 1 0 3 1.500 1.500 0 0 1 0-3', find: 'M6 2.500a3.500 3.500 0 1 1 0 7 3.500 3.500 0 0 1 0-7M8.700 8.700 12 12' };
export function browserView({ h, fill, press, sure, toggle, tell, toast, invoke }) {
  let saved = null; try { saved = JSON.parse(localStorage.getItem(KEEP) ?? 'null'); } catch { /* nothing kept, or not readable */ }
  const B = book(saved), live = new Set(), info = new Map(), downs = [], picked = new Set(); let here = false, menu = null, sel = -1, full = false, filled = false, board = false, setting = false, shielded = false, dragging = null, lastAt = '', seenAt = null, timer = 0, burst = [], sorting = 0, asked = 0;
  const inf = (id) => { if (!info.has(id)) info.set(id, { busy: false, back: false, forward: false, sound: false, muted: false, dead: false }); return info.get(id); };
  const keep = () => { clearTimeout(timer); timer = setTimeout(() => { try { localStorage.setItem(KEEP, JSON.stringify(B.save())); } catch { /* no storage */ } }, 300); };
  const svg = (k) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); s.setAttribute('viewBox', '0 0 14 14'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', ICON[k]); s.append(p); return s; };
  const ib = (k, label, fn, cls = '') => h(`button.ib${cls ? `.${cls}` : ''}`, { 'aria-label': label, title: label, onclick: (e) => { e.stopPropagation(); fn(e); } }, svg(k)), logo = (cls, s) => { const i = h(`i.${cls}`, { 'aria-hidden': 'true' }); i.innerHTML = s; return i; };
  // One at a time and in order: a page is made before it's shown.
  let line = Promise.resolve(); const web = (what, more = {}) => (line = line.then(() => invoke('web', { m: { do: what, ...more } })).catch((e) => { toast(String(e?.message ?? e).slice(0, 160) || 'The browser didn’t answer.', true); return null; }));

  // ---------- the pieces ----------
  const tabsBox = h('div.web-tabs', { role: 'tablist', 'aria-label': 'Open tabs' }), boardB = ib('board', 'See every tab at once', () => { board = !board; setting = false; menu = null; drawAll(); }), sortB = h('button.web-sort', { title: 'Looks at what your loose tabs are about and puts the ones that belong together in a group. Uses a tiny bit of Claude credit.', onclick: () => sortTabs() }, svg('sort'), h('span', 'Group for me')), downB = ib('down', 'Downloads', () => { menu = menu?.kind === 'downs' ? null : { kind: 'downs' }; drawRow(); }, 'has');
  const strip = h('div.web-strip', boardB, tabsBox, ib('plus', 'New tab (Ctrl+T)', () => open()), h('span.grow'), sortB), row2 = h('div.web-row', { hidden: true });
  const back = ib('back', 'Back', () => on('back')), fwd = ib('forward', 'Forward', () => on('forward')), again = ib('reload', 'Reload', () => { const t = B.tab(B.at); if (!t?.url) return; inf(t.id).dead ? (inf(t.id).dead = false, drawAll()) : on(inf(t.id).busy ? 'stop' : 'reload'); });
  const box = h('input.web-address', { type: 'text', autocomplete: 'off', spellcheck: false, maxLength: 4000, placeholder: 'Search or type an address', 'aria-label': 'Address' }), shown = h('div.web-shown', { 'aria-hidden': 'true', onmousedown: (e) => { e.preventDefault(); box.focus(); } }), safe = h('span.web-safe'), star = ib('star', 'Keep on the start page (Ctrl+D)', () => { const t = B.tab(B.at); if (!t?.url) return; toast(B.keepSite(t.url, t.title, t.icon) ? 'It’s on your start page.' : 'Taken off your start page.'); drawAll(); });
  const askB = h('button.web-b', { 'aria-label': 'Jarvis beside the page', title: 'Jarvis beside the page', 'aria-expanded': 'false', onclick: () => aside(!root.classList.contains('asking')) }, logo('web-mark', markSVG())), adB = ib('shield', 'Ads', () => { const t = B.tab(B.at); if (!t?.url) return; if (!B.prefs.ads) { B.prefs.ads = true; return shield(true, 'Blocking ads again.'); } const through = B.adsHere(t.url); shield(true, through ? `Ads are allowed on ${host(t.url)} now.` : `Blocking ads on ${host(t.url)} again.`); }), gearB = ib('gear', 'Browser settings', () => { setting = !setting; board = false; menu = null; drawAll(); }), fillB = ib('fill', 'Give the browser the whole window (F11)', () => setFill(!filled));
  const hints = h('div.web-hints', { hidden: true, role: 'listbox', 'aria-label': 'Suggestions' }), stage = h('div.web-stage'), start = h('div.web-start'), boardBox = h('div.web-board', { hidden: true }), setBox = h('div.web-set', { hidden: true });
  const form = h('form.web-form', { onsubmit: (e) => { e.preventDefault(); const l = guesses(), x = sel >= 0 ? l[sel] : null; x?.tab ? (hush(), show(x.tab)) : visit(x?.url ?? address(box.value, B.engine)); } }, safe, h('div.web-in-box', box, shown), adB, star);
  const slot = h('div.web-said'), dock = h('div.web-dock'), quickly = h('div.web-quick', [['Sum it up', 'Sum up the page open in my browser in a few sentences.'], ['Explain it simply', 'Explain the page open in my browser in simple terms.'], ['Quiz me on it', 'Quiz me on the page open in my browser, one question at a time.']].map(([t, q]) => press(t, () => tell('ask', { text: q }), 'small')));
  const jarvis = h('aside.web-jarvis', { 'aria-label': 'Jarvis' }, h('div.head', h('h2', 'Jarvis'), ib('x', 'Close', () => aside(false))), slot, h('p.hint', 'He reads this page only when you ask about it. That uses a little credit; browsing doesn’t.'), quickly, dock);
  const bar = h('div.web-bar', back, fwd, again, form, downB, askB, gearB, fillB), body = h('div.web-body', stage, jarvis), root = h('div.view.web', strip, row2, bar, hints, body); stage.append(start, boardBox, setBox);
  /** Tabs along the bottom or the top; the menu of Jarvis' own tabs always there, or only when the mouse goes to the top edge. */
  function lay() { const P = B.prefs; root.classList.toggle('under', P.low); root.append(...(P.low ? [bar, hints, body, row2, strip] : [strip, row2, bar, hints, body]), mark); document.body.classList.toggle('web-tuck', P.tuck && here); requestAnimationFrame(settle); }
  addEventListener('mousemove', (e) => { if (!here || !B.prefs.tuck) return; const c = document.body.classList; if (e.clientY <= 4) c.add('peek'); else if (e.clientY > 62) c.remove('peek'); }); document.documentElement.addEventListener('mouseleave', (e) => { if (e.clientY > 4) document.body.classList.remove('peek'); });
  /** The ad blocker as he's set it. Before the first page, and again when he changes it. */
  function shield(again2 = false, note = '') { web('shield', { on: B.prefs.ads, off: B.prefs.adsOff }).then((r) => { if (r === 'failed' && again2) toast('The ad blocker didn’t answer. Try once more.', true); else if (note) toast(note); if (again2) on('reload'); }); if (again2) drawAll(); }
  function aside(v) { root.classList.toggle('asking', v); askB.setAttribute('aria-expanded', String(v)); if (v) document.getElementById('ask-text')?.focus(); else document.body.classList.remove('answering'); requestAnimationFrame(settle); }

  const mark = h('div.web-drop', { hidden: true });

  // ---------- doing things ----------
  const on = (what) => B.at && web(what, { id: B.at });
  function visit(url) { if (!url) return; const t = B.tab(B.at) ?? B.add(); t.url = url; t.title = ''; t.icon = ''; const i = inf(t.id); i.dead = false; i.busy = true; board = setting = false; hush(); if (live.has(t.id)) web('open', { id: t.id, url }); drawAll(); web('focus', { id: t.id }); }
  function open(url = '', o = {}) { menu = null; const at = B.tab(B.at), t = B.add(url, { group: at?.group, after: at?.id, ...o }); if (!t) return toast('That’s 200 tabs. Close a few first.', true); if (o.front !== false) board = setting = false; drawAll(); if (!url && here) box.focus(); return t; }
  function show(id) { if (!B.tab(id)) return; menu = null; board = setting = false; B.at = id; const g = B.group(B.tab(id).group); if (g) g.open = true; drawAll(); }
  function gone(ids) { for (const id of ids) { picked.delete(id); info.delete(id); if (live.delete(id)) web('close', { id }); } if (!B.tabs.length) B.add(); drawAll(); }
  function close(id) { if (menu?.id === id) menu = null; B.close(id); gone([id]); }
  /** Lets go of the pages without closing the tabs: they load again when pressed. */
  function sleep(ids) { let n = 0; for (const id of ids) if (id !== B.at && live.delete(id)) { web('close', { id }); info.delete(id); n++; } drawAll(); return n; }
  function hush() { hints.hidden = true; sel = -1; box.blur(); drawBar(); }
  function setFill(v) { filled = v; document.body.classList.toggle('web-fill', filled && here); requestAnimationFrame(settle); }
  function newGroup(ids = [], name = '') { const g = B.makeGroup(ids, name); picked.clear(); menu = g && !board ? { kind: 'group', id: g.id } : null; drawAll(); (board ? boardBox : row2).querySelector(board ? `[data-group="${g?.id}"] input` : 'input')?.select(); }

  /** "Group for me": Claude is asked once which loose tabs belong together. Without him, same site goes with same site. */
  function sortTabs() {
    if (sorting) return; const l = B.inGroup(null).filter((t) => t.url).slice(0, 120); if (l.length < 2 && !(l.length && B.groups.length)) return toast(l.length ? 'Only one loose tab, and nothing to put it with.' : 'Every tab is already in a group.');
    sorting = ++asked; asked = sorting; sortB.disabled = true; sortB.lastChild.textContent = 'Looking…'; sorts = l.map((t) => t.id); tell('web_sort', { n: sorting, tabs: l.map((t) => ({ title: t.title || host(t.url), site: host(t.url) })), groups: B.groups.map((g) => g.name) }); const n = sorting; setTimeout(() => sorting === n && sorted({ n, why: 'Claude took too long' }), 30_000);
  }
  let sorts = [];
  function sorted(v) {
    if (!sorting || v.n !== sorting) return; sorting = 0; sortB.disabled = false; sortB.lastChild.textContent = 'Group for me'; let plan = (v.groups ?? []).map((g) => ({ name: g.name, tabs: g.tabs.map((i) => sorts[i]) }));
    if (v.why) { const by = new Map(); for (const id of sorts) { const t = B.tab(id); if (t && site(t.url)) by.set(site(t.url), [...(by.get(site(t.url)) ?? []), id]); } plan = [...by].map(([s, tabs]) => ({ name: siteName(`https://${s}`), tabs })); }
    const r = B.sort(plan); menu = { kind: 'sorted', text: `${v.why ? `${v.why}, so I went by site. ` : ''}${r.moved ? `Put ${r.moved} tab${r.moved === 1 ? '' : 's'} ${r.made ? `into ${r.made} new group${r.made === 1 ? '' : 's'}` : 'with the groups you had'}.` : 'Nothing that clearly belongs together.'}`, undo: r.moved ? r.undo : null }; drawAll();
  }

  /** Where the page goes, in real pixels; or nowhere, when there's nothing to show. */
  function settle() {
    if (!here) return; const t = B.tab(B.at), r = stage.getBoundingClientRect(), d = devicePixelRatio || 1; if (board || setting || !t?.url || inf(t.id).dead || r.width < 40 || r.height < 40) { if (lastAt !== 'none') { lastAt = 'none'; web('hide'); } return; }
    if (!live.has(t.id)) { live.add(t.id); web('open', { id: t.id, url: t.url }); lastAt = ''; }
    const x = Math.round(r.left * d), y = Math.round(r.top * d), at = [x, y, Math.round(r.right * d) - x, Math.round(r.bottom * d) - y], k = `${t.id} ${at}`; if (k !== lastAt) { lastAt = k; web('show', { id: t.id, at }); }
  }
  new ResizeObserver(() => settle()).observe(stage); addEventListener('resize', settle);

  // ---------- the tabs ----------
  /** The site's own picture: the one it named, else the one at its usual address, else its first letter. */
  const noPic = new Set();
  function pic(t) {
    const l = h('i.fav', (host(t.url)[0] ?? '+').toUpperCase()), srcs = [/^(?:https:\/\/|data:image\/)/.test(t.icon ?? '') ? t.icon : null, /^https:/.test(t.url) ? `https://${new URL(t.url).host}/favicon.ico` : null].filter((x) => x && !noPic.has(x));
    if (srcs.length) { const im = h('img', { alt: '', referrerPolicy: 'no-referrer', onerror: () => { noPic.add(im.src); const n = srcs.shift(); if (n) im.src = n; else im.remove(); } }); im.draggable = false; im.src = srcs.shift(); l.append(im); } return l;
  }
  const title = (t) => t.title || host(t.url) || 'New tab';
  function row(t) {
    const i = inf(t.id), at = t.id === B.at, el = h(`div.web-tab${live.has(t.id) || !t.url ? '' : '.asleep'}${picked.has(t.id) ? '.picked' : ''}${i.busy ? '.busy' : ''}`, { 'data-tab': t.id, role: 'tab', tabIndex: at ? 0 : -1, 'aria-selected': String(at), 'aria-current': String(at), title: `${title(t)}\n${t.url}`,
      onclick: (e) => { if (e.ctrlKey || e.shiftKey) { picked.has(t.id) ? picked.delete(t.id) : picked.add(t.id); if (picked.size === 1 && B.at !== t.id) picked.add(B.at); menu = null; return drawTabs(); } picked.clear(); show(t.id); }, onauxclick: (e) => { if (e.button === 1) { e.preventDefault(); close(t.id); } }, oncontextmenu: (e) => { e.preventDefault(); menu = menu?.id === t.id ? null : { kind: 'tab', id: t.id }; drawRow(); },
      onkeydown: (e) => { if (e.target !== el) return; const n = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(t.id); } else if (e.key === 'Delete') close(t.id); else if (n) { e.preventDefault(); B.step(n); drawAll(); tabsBox.querySelector('[aria-current="true"]')?.focus(); } } },
    pic(t), h('span.name', title(t)), i.sound || i.muted ? ib(i.muted ? 'mute' : 'sound', i.muted ? 'Unmute' : 'Mute', () => { i.muted = !i.muted; web(i.muted ? 'mute' : 'unmute', { id: t.id }); drawTabs(); }, 'loud') : null, ib('x', `Close ${title(t)}`, () => close(t.id), 'shut')); return el;
  }
  const chip = (g, l) => h('button.web-chip', { 'data-head': g.id, 'aria-expanded': String(g.open), title: `${g.name}: press to ${g.open ? 'fold' : 'open'}, right-click to change`, onclick: () => { g.open = !g.open; drawTabs(); keep(); }, oncontextmenu: (e) => { e.preventDefault(); menu = menu?.id === g.id ? null : { kind: 'group', id: g.id }; drawRow(); } }, h('span', g.name), g.open ? null : h('b', l.length));
  function drawTabs() {
    if (dragging?.moved) return; for (const id of picked) if (!B.tab(id)) picked.delete(id); const was = tabsBox.scrollLeft, loose = B.inGroup(null);
    fill(tabsBox, B.groups.map((g) => { const l = B.inGroup(g.id); return h(`section.web-isle${g.open ? '' : '.shut'}${l.some((t) => t.id === B.at) ? '.has' : ''}`, { 'data-group': g.id, style: { '--g': g.hue } }, chip(g, l), g.open ? l.map(row) : null); }), h('section.web-loose', { 'data-group': '' }, loose.map(row)));
    tabsBox.scrollLeft = was; if (seenAt !== B.at) { seenAt = B.at; tabsBox.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } boardB.setAttribute('aria-pressed', String(board)); drawRow(); if (board) drawBoard();
  }
  tabsBox.addEventListener('wheel', (e) => { if (!e.deltaX) { tabsBox.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
  const huesOf = (g) => h('div.hues', HUES.map((c) => h('button', { style: { '--g': c }, 'aria-label': 'Color', 'aria-pressed': String(c === g.hue), onclick: () => { g.hue = c; drawTabs(); keep(); } }))), nameOf = (g, done = null) => h('input', { type: 'text', value: g.name, maxLength: 40, 'aria-label': 'Name of this group', oninput: (e) => { g.name = e.target.value.trim() || 'Group'; keep(); const c = tabsBox.querySelector(`[data-head="${g.id}"] span`); if (c) c.textContent = g.name; }, onkeydown: (e) => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); e.target.blur(); done?.(); } } });
  const shutGroup = (g) => sure(B.inGroup(g.id).length ? 'Close all' : 'Remove', () => { menu = null; gone(B.closeGroup(g.id)); });
  /** The row under the tabs: what was right-clicked, what's picked, downloads, or what the sorting did. */
  function drawRow() {
    const m = menu, t = m?.kind === 'tab' ? B.tab(m.id) : null, g = m?.kind === 'group' ? B.group(m.id) : null, shut = () => { menu = null; drawAll(); }; downB.hidden = !downs.length; if (row2.contains(document.activeElement) && document.activeElement.tagName === 'INPUT' && g) return; let l = null;
    if (picked.size > 1) l = [h('b', `${picked.size} picked`), press('Make a group', () => newGroup([...picked]), 'small'), B.groups.slice(0, 8).map((x) => h('button.to', { style: { '--g': x.hue }, onclick: () => { B.move([...picked], x.id); picked.clear(); drawAll(); } }, x.name)), press('Close them', () => { const a = [...picked]; for (const id of a) B.close(id); gone(a); }, 'quiet')];
    else if (t) l = [h('b.name', title(t)), h('span.hint', 'Move to'), B.groups.filter((x) => x.id !== t.group).map((x) => h('button.to', { style: { '--g': x.hue }, onclick: () => { B.move(t.id, x.id); shut(); } }, x.name)), press('New group', () => newGroup([t.id], siteName(t.url)), 'small'), t.group ? press('Take out', () => { B.move(t.id); shut(); }, 'quiet') : null, press('Copy tab', () => open(t.url, { group: t.group, after: t.id }), 'quiet'), live.has(t.id) && t.id !== B.at ? press('Sleep', () => { menu = null; sleep([t.id]); }, 'quiet') : null];
    else if (g) { const awake = B.inGroup(g.id).filter((x) => live.has(x.id) && x.id !== B.at); l = [nameOf(g, shut), huesOf(g), press('Add a tab', () => { g.open = true; open('', { group: g.id, after: B.inGroup(g.id).at(-1)?.id }); }, 'small'), awake.length ? press('Sleep', () => { menu = null; toast(`${sleep(awake.map((x) => x.id))} asleep. They load again when you press them.`); }, 'quiet') : null, press('Ungroup', () => { B.ungroup(g.id); shut(); }, 'quiet'), shutGroup(g)]; }
    else if (m?.kind === 'downs') l = downs.length ? downs.slice(0, 5).map((d) => h('span.web-down', svg('down'), h('span', d.name ?? 'File'), d.state === 'done' ? press('Show it', () => web('folder', { n: d.n }), 'small') : h('small', d.state === 'failed' ? 'didn’t finish' : 'coming…'))) : null;
    else if (m?.kind === 'sorted') l = [h('span', m.text), m.undo ? press('Undo', () => { m.undo(); shut(); }, 'small') : null];
    if (!l && m) menu = null; row2.hidden = !l; if (l) fill(row2, h('div.web-row-in', l), ib('x', 'Close this row', () => { picked.clear(); shut(); }));
  }

  // ---------- every tab at once ----------
  const find = h('input', { type: 'text', placeholder: 'Find a tab', 'aria-label': 'Find a tab', oninput: () => drawBoard() }), cols = h('div.web-cols'); boardBox.append(h('div.head', h('h2', 'Every tab'), h('div.row', h('div', { style: { width: '240px' } }, find), press('New group', () => newGroup()))), cols);
  function drawBoard() {
    const q = find.value.trim().toLowerCase(), hit = (t) => !q || `${t.title} ${t.url}`.toLowerCase().includes(q), typing = cols.contains(document.activeElement) && document.activeElement.tagName === 'INPUT'; if (typing) return;
    fill(cols, B.groups.map((g) => { const l = B.inGroup(g.id).filter(hit); return h('section.web-col', { 'data-group': g.id, style: { '--g': g.hue } }, h('div.web-col-top', { 'data-head': g.id }, nameOf(g), h('b.num', l.length)), h('div.web-list', l.length ? l.map(row) : h('p.empty', q ? 'No match.' : 'Drag tabs here.')), h('div.web-col-end', huesOf(g), press('Ungroup', () => { B.ungroup(g.id); drawAll(); }, 'quiet'), shutGroup(g))); }),
      h('section.web-col.loose', { 'data-group': '' }, h('div.web-col-top', h('h3', 'Not in a group')), h('div.web-list', B.inGroup(null).filter(hit).length ? B.inGroup(null).filter(hit).map(row) : h('p.empty', q ? 'No match.' : 'Drag tabs here to take them out.'))));
  }

  // Dragging: a tab (or the picked ones) to another place or group, or a whole group by its name. Across in the strip, down on the board.
  
  root.addEventListener('pointerdown', (e) => { if (e.button || e.target.closest('.ib, input, .web-col-end')) return; const t = e.target.closest('[data-tab]'), g = e.target.closest('[data-head]'); if (t || g) dragging = { tab: t?.dataset.tab, group: g?.dataset.head, x: e.clientX, y: e.clientY, moved: false, id: e.pointerId, area: e.target.closest('.web-tabs, .web-cols'), to: null }; });
  addEventListener('pointermove', (e) => {
    if (!dragging) return; const D = dragging, area = D.area; if (!D.moved) { if (Math.hypot(e.clientX - D.x, e.clientY - D.y) < 6) return; D.moved = true; try { area.setPointerCapture(D.id); } catch { /* let go already */ } root.classList.add('dragging'); }
    const flat = area === tabsBox, b = area.getBoundingClientRect(), o = root.getBoundingClientRect(); if (flat) { if (e.clientX < b.left + 40) area.scrollLeft -= 12; else if (e.clientX > b.right - 40) area.scrollLeft += 12; } else if (e.clientY < b.top + 30) area.scrollTop -= 10; else if (e.clientY > b.bottom - 30) area.scrollTop += 10;
    const px = Math.min(Math.max(e.clientX, b.left + 3), b.right - 3), py = flat ? b.top + b.height / 2 : Math.min(Math.max(e.clientY, b.top + 3), b.bottom - 3), el = document.elementFromPoint(px, py), secs = [...area.querySelectorAll('[data-group]')], sec = el?.closest?.('[data-group]') ?? (flat ? secs.findLast((s) => s.getBoundingClientRect().left <= px) : null); D.to = null; mark.hidden = true; if (!sec) return;
    const put = (r, side) => { mark.hidden = false; const x = flat ? (side ? r.right : r.left) : r.left, y = flat ? r.top : side ? r.bottom : r.top; mark.style.transform = `translate(${x - o.left - (flat ? 2 : 0)}px, ${y - o.top - (flat ? 0 : 2)}px)`; mark.style.width = flat ? '3px' : `${r.width}px`; mark.style.height = flat ? `${r.height}px` : '3px'; }, past = (r) => (flat ? px > r.left + r.width / 2 : py > r.top + r.height / 2);
    if (D.group) { const all = B.groups.map((g) => g.id), k = sec.dataset.group, r = sec.getBoundingClientRect(), after = !!k && (px > r.left + r.width / 2); D.to = { before: !k ? null : after ? all[all.indexOf(k) + 1] ?? null : k }; const x = after ? r.right : r.left; mark.hidden = false; mark.style.transform = `translate(${x - o.left - 2}px, ${r.top - o.top}px)`; mark.style.width = '3px'; mark.style.height = `${r.height}px`; return; }
    const g = sec.dataset.group || null, over = el?.closest?.('[data-tab]'), l = B.inGroup(g).map((t) => t.id); if (over) { const r = over.getBoundingClientRect(), k = over.dataset.tab; D.to = { group: g, before: past(r) ? l[l.indexOf(k) + 1] ?? null : k }; put(r, past(r)); } else { const hd = el?.closest?.('[data-head]'); D.to = { group: g, before: hd ? l[0] ?? null : null }; const last = [...sec.querySelectorAll('[data-tab]')].at(-1) ?? sec.querySelector('[data-head]') ?? sec; put((hd ?? last).getBoundingClientRect(), true); }
  });
  const drop = (e) => { const D = dragging; if (!D) return; dragging = null; mark.hidden = true; root.classList.remove('dragging'); if (!D.moved) return; const eat = (c) => { c.stopPropagation(); c.preventDefault(); }; addEventListener('click', eat, { capture: true, once: true }); setTimeout(() => removeEventListener('click', eat, true), 60); if (e.type === 'pointerup' && D.to) { if (D.group) B.moveGroup(D.group, D.to.before); else B.move(picked.has(D.tab) ? [...picked] : D.tab, D.to.group, D.to.before); } drawAll(); };
  addEventListener('pointerup', drop); addEventListener('pointercancel', drop);

  // ---------- the address and what it suggests ----------
  const guesses = () => (document.activeElement === box ? B.guess(box.value) : []);
  function drawHints() { const l = guesses(); sel = Math.min(sel, l.length - 1); hints.hidden = !l.length; fill(hints, l.map((x, i) => h('button', { role: 'option', 'aria-selected': String(i === sel), onmousedown: (e) => e.preventDefault(), onclick: () => (x.tab ? (hush(), show(x.tab)) : visit(x.url)) }, pic(x), h('span', x.title), h('small', x.tab ? 'Go to that tab' : x.url.replace(/^https?:\/\/(?:www\.)?/, '').slice(0, 90))))); }
  box.addEventListener('focus', () => { box.value = B.tab(B.at)?.url ?? ''; box.select(); }); box.addEventListener('input', () => { sel = -1; drawHints(); }); box.addEventListener('blur', () => { hints.hidden = true; drawBar(); });
  box.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = guesses().length; if (n) { sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + n + 1) % (n + 1); if (sel === n) sel = -1; drawHints(); } } else if (e.key === 'Escape') { e.stopPropagation(); hush(); } });
  function drawBar() {
    const t = B.tab(B.at), i = t ? inf(t.id) : {}, at = document.activeElement === box, url = t?.url ?? ''; if (!at) box.value = ''; box.placeholder = url && !at ? '' : 'Search or type an address';
    shown.hidden = !url; if (url) { const u = new URL(url); fill(shown, h('b', u.host.replace(/^www\./, '')), h('span', `${decodeSoft(u.pathname === '/' ? '' : u.pathname)}${u.search}`.slice(0, 300))); }
    back.disabled = !i.back; fwd.disabled = !i.forward; again.disabled = !url; again.replaceChildren(svg(i.busy ? 'stop' : 'reload')); again.title = i.busy ? 'Stop' : 'Reload'; star.disabled = !url; star.setAttribute('aria-pressed', String(!!t && B.sites.some((s) => s.url === url))); for (const b of quickly.children) b.disabled = !url;
    const bare = /^http:/.test(url); safe.classList.toggle('bad', bare); bare ? fill(safe, 'Not private') : fill(safe, svg(url ? 'lock' : 'find')); { const u = host(url), off = !B.prefs.ads || B.prefs.adsOff.includes(u); adB.hidden = !url; adB.replaceChildren(svg(off ? 'shieldoff' : 'shield')); adB.classList.toggle('off', off); adB.title = adB.ariaLabel = !B.prefs.ads ? 'Ads are allowed everywhere. Press to block them again' : off ? `Ads are allowed on ${u}. Press to block them` : `Blocking ads. Press if ${u} doesn’t work right`; } gearB.setAttribute('aria-pressed', String(setting)); safe.title = bare ? 'This page came without encryption. Don’t type a password into it.' : '';
  }
  const decodeSoft = (s) => { try { return decodeURI(s); } catch { return s; } };

  // ---------- the start page: your logo, one box to type in, your sites ----------
  const big = h('input', { type: 'text', autocomplete: 'off', maxLength: 2000, placeholder: 'Search or type an address', 'aria-label': 'Search' });
  const startForm = h('form.web-big', { onsubmit: (e) => { e.preventDefault(); const u = address(big.value, B.engine); big.value = ''; visit(u); } }, svg('find'), big), startBody = h('div.web-home'); start.append(h('div.web-in', logo('web-word', wordSVG()), startForm, startBody)); let adding = false;
  const short = (x) => (x.title || host(x.url)).split(/\s+[|\-–:·]\s+/)[0];
  /** A block with a face, sides and a shadow. It leans towards the mouse, and the light on it moves along. */
  function block(cls, face) { const el = h(`div.block.${cls}`, face); el.addEventListener('pointermove', (e) => { const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height; for (const [k, v] of [['--x', `${x * 100}%`], ['--y', `${y * 100}%`], ['--rx', `${(0.5 - y) * 16}deg`], ['--ry', `${(x - 0.5) * 18}deg`]]) el.style.setProperty(k, v); }); el.addEventListener('pointerleave', () => { for (const k of ['--rx', '--ry']) el.style.removeProperty(k); }); return el; }
  /** A site's picture set into its block, with its own color glowing behind it. */
  const well = (x) => { const g = pic(x); g.classList.add('glow'); return h('span.well', g, pic(x)); };
  function drawStart() {
    const t = B.tab(B.at), dead = t && inf(t.id).dead; boardBox.hidden = !board; setBox.hidden = !setting; if (board) drawBoard(); if (setting) drawSet(); start.hidden = board || setting || (!!t?.url && !dead); if (start.hidden) return; startForm.hidden = !!dead;
    if (dead) return fill(startBody, h('div', h('h2', 'This page stopped working'), h('p.lead', 'It ran out of memory or crashed. The rest of your tabs are fine.'), press('Load it again', () => { inf(t.id).dead = false; drawAll(); }, 'solid')));
    if (startBody.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
    const addIn = h('input', { type: 'text', placeholder: 'youtube.com', 'aria-label': 'Address to keep', maxLength: 500 }), groups = B.prefs.groups ? B.groups.filter((g) => B.inGroup(g.id).some((x) => x.url)) : [];
    fill(startBody, h('div.web-sites', B.sites.map((x) => { const el = block('site', h('button.face', { title: x.url, onclick: () => visit(x.url) }, well(x), h('span.what', short(x)))); el.append(ib('x', `Take ${short(x)} off`, () => { B.keepSite(x.url); drawAll(); }, 'shut')); return el; }), adding ? h('form.site-add', { onsubmit: (e) => { e.preventDefault(); const v = addIn.value.trim(), u = v && address(v, B.engine); adding = false; addIn.blur(); if (u) B.keepSite(u, siteName(u)); drawAll(); } }, h('span', 'Which site?'), addIn, h('div.row', h('button.btn.solid.small', { type: 'submit' }, 'Keep it'), press('Cancel', () => { adding = false; addIn.blur(); drawAll(); }, 'quiet'))) : h('button.site-new', { onclick: () => { adding = true; drawAll(); startBody.querySelector('.site-add input')?.focus(); } }, svg('plus'), h('span', 'Add a site'))),
      groups.length ? h('div.web-groups', groups.map((g) => { const l = B.inGroup(g.id).filter((x) => x.url), el = block('group', h('button.face', { onclick: () => show(l[0].id) }, h('b', g.name), h('small', `${l.length} tab${l.length === 1 ? '' : 's'}`), h('span.web-pics', l.slice(0, 7).map(pic)))); el.style.setProperty('--g', g.hue); return el; })) : null);
  }
  // ---------- browser settings ----------
  function drawSet() {
    const P = B.prefs, flip = (k, label, note, then) => h('div.opt', h('span', label, h('small', note)), toggle(label, P[k], (v) => { P[k] = v; keep(); then?.(v); })), top = setBox.scrollTop;
    const seg = h('div.seg', [['Bottom', true], ['Top', false]].map(([t, v]) => h('button', { 'aria-pressed': String(P.low === v), onclick: () => { P.low = v; lay(); drawAll(); } }, t))), engine = h('select', { 'aria-label': 'Search with', onchange: (e) => { B.engine = e.target.value; keep(); } }, Object.entries(SEARCH).map(([k, [n]]) => h('option', { value: k, selected: k === B.engine }, n)));
    fill(setBox, h('div.head', h('h2', 'Browser settings'), press('Done', () => { setting = false; drawAll(); }, 'solid')), h('div.web-set-in',
      h('div.panel', h('h2', 'Layout'), h('div.opt', h('span', 'Tabs go along the'), seg), flip('tuck', 'Hide the Jarvis menu while browsing', 'It slides down when your mouse touches the top edge.', lay), flip('groups', 'Show my groups on the start page', 'Under your sites.')),
      h('div.panel', h('h2', 'Ads'), flip('ads', 'Block ads and trackers', 'With uBlock Origin Lite. Some sites, YouTube most of all, keep finding ways around any blocker.', () => shield(true)), P.adsOff.length ? h('div', h('h3', 'Allowed on'), P.adsOff.map((x) => h('div.item.two-col', h('span.what', x), press('Block again', () => { P.adsOff = P.adsOff.filter((y) => y !== x); shield(true); }, 'quiet')))) : h('p.hint', 'If a site acts up, press the shield in the address bar to allow ads just there.')),
      h('div.panel', h('h2', 'Searching'), h('div.opt', h('span', 'Search with'), h('div', { style: { width: '150px' } }, engine)), flip('suggest', 'Suggest places I’ve been', 'While you type an address. Kept only on this PC.', (v) => { if (!v) B.seen = []; }), h('div.row', sure('Forget where I’ve been', () => { B.seen = []; B.closed = []; keep(); toast('Forgotten.'); }))),
      h('div.panel', h('h2', 'Passwords and sign-ins'), h('p.hint', 'Passwords you save are kept encrypted on this PC and filled in for you. Jarvis can’t see them.'), h('div.row.wrap', { style: { 'margin-top': '12px' } }, sure('Forget saved passwords', () => web('forget', { what: 'passwords' }).then(() => toast('Saved passwords are gone.'))), sure('Clear everything and sign out', () => { B.seen = []; B.closed = []; web('forget').then(() => { shield(); toast('Cleared. You’re signed out of every site.'); }); drawAll(); })))));
    setBox.scrollTop = top;
  }
  function drawAll() { drawTabs(); drawBar(); drawStart(); keep(); settle(); }

  // ---------- keys and what the pages say ----------
  function key(k) { ({ new: () => open(), close: () => close(B.at), reopen: () => { if (B.reopen()) drawAll(); }, address: () => { box.focus(); box.select(); }, pin: () => star.click(), next: () => { B.step(1); board = setting = false; drawAll(); }, previous: () => { B.step(-1); board = setting = false; drawAll(); }, full: () => setFill(!filled) })[k]?.(); }
  addEventListener('keydown', (e) => { if (!here || e.altKey) return; if (e.key === 'Escape' && (board || setting || menu)) { e.stopImmediatePropagation(); board = setting = false; menu = null; drawAll(); return; } const k = e.key.toLowerCase(), n = e.key === 'F11' ? 'full' : !e.ctrlKey ? null : k === 't' ? (e.shiftKey ? 'reopen' : 'new') : k === 'w' ? 'close' : k === 'l' ? 'address' : k === 'd' ? 'pin' : k === 'tab' ? (e.shiftKey ? 'previous' : 'next') : k === 'r' ? 'reload' : null; if (!n) return; e.preventDefault(); e.stopImmediatePropagation(); n === 'reload' ? again.click() : key(n); }, true);
  function hear({ id, ev, v }) {
    if (ev === 'key') { if (here) key(v); return; } if (ev === 'sort') return sortTabs(); if (ev === 'sorted') return sorted(v); const t = B.tab(id); if (!t) return; const i = inf(id);
    if (ev === 'title') { t.title = String(v ?? ''); B.name(t.url, t.title); drawTabs(); keep(); }
    else if (ev === 'url' || ev === 'load') { if (ev === 'load') { i.busy = !!v.on; v = v.url; } if (typeof v === 'string' && /^https?:/.test(v)) { if (v !== t.url && site(v) !== site(t.url)) t.icon = ''; t.url = v; if (ev === 'load' && !i.busy) B.visit(v, t.title); } drawTabs(); if (id === B.at) drawBar(); keep(); }
    else if (ev === 'icon') { t.icon = /^(?:https:\/\/|data:image\/)/.test(v ?? '') ? String(v).slice(0, 2000) : ''; for (const s of [B.sites, B.seen]) for (const x of s) if (t.icon && host(x.url) === host(t.url)) x.icon = t.icon; drawTabs(); keep(); }
    else if (ev === 'history') { [i.back, i.forward] = v; if (id === B.at) drawBar(); } else if (ev === 'sound') { i.sound = !!v; drawTabs(); }
    else if (ev === 'new') { const now = Date.now(); burst = burst.filter((x) => now - x < 2000); if (!/^https?:\/\//.test(v?.url ?? '') || burst.push(now) > 4) return; const u = open(v.url, { group: t.group, after: t.id, front: !v.behind }); if (v.behind && u) { live.add(u.id); web('open', { id: u.id, url: u.url }); drawTabs(); } }
    else if (ev === 'full') { full = !!v && id === B.at; document.body.classList.toggle('web-video', full && here); requestAnimationFrame(settle); }
    else if (ev === 'crash') { i.dead = true; i.busy = false; live.delete(id); web('close', { id }); lastAt = ''; drawAll(); }
    else if (ev === 'download') { const d = downs.find((x) => x.n === v.n); if (d) d.state = v.state; else if (v.name) { downs.unshift({ n: v.n, name: String(v.name).slice(0, 120), state: v.state }); downs.length = Math.min(12, downs.length); if (!menu) menu = { kind: 'downs' }; } drawRow(); if (v.state === 'failed') toast('A download didn’t finish.', true); }
  }
  if (!B.tabs.length) B.add();
  return { root, hear, slot, dock, update() {}, enter(arg) { here = true; if (!shielded) { shielded = true; shield(); } lay(); tell('browsing', { on: true }); lastAt = ''; if (arg) { board = setting = false; const u = address(arg, B.engine), old = B.tabs.find((t) => t.url === u); if (old) B.at = old.id; else if (B.tab(B.at) && !B.tab(B.at).url) visit(u); else open(u); } setFill(filled); drawAll(); requestAnimationFrame(settle); }, leave() { here = false; tell('browsing', { on: false }); full = false; document.body.classList.remove('web-fill', 'web-video', 'web-tuck', 'peek'); lastAt = 'none'; web('hide'); } };
}
