// The Browser tab: tabs down the side in groups, and the page itself. The page is not part of this one: it's a window of
// its own that the shell lays over `.web-stage` (src-tauri/src/web.rs), so anything that must be seen goes beside it, never
// over it. Everything a web page tells us (title, icon, address) is outside text and only ever goes in as text.
import { book, address, host, HUES, SEARCH, site } from './tabs.js';

const KEEP = 'browser', ICON = { back: 'M9 2.5 4 7l5 4.5', forward: 'M5 2.5 10 7l-5 4.5', reload: 'M11.5 7a4.5 4.5 0 1 1-1.4-3.3M11.5 1.8v2.6H8.9', stop: 'M3 3l8 8M11 3l-8 8', star: 'M7 1.8l1.6 3.4 3.6.4-2.7 2.5.8 3.6L7 9.9l-3.3 1.8.8-3.6L1.8 5.6l3.6-.4z', fill: 'M2 5V2h3M9 2h3v3M12 9v3H9M5 12H2V9', plus: 'M7 2.5v9M2.5 7h9', x: 'M3.5 3.5l7 7M10.5 3.5l-7 7', fold: 'M2 2.5h10v9H2zM5.5 2.5v9', dots: 'M3 7h.01M7 7h.01M11 7h.01', sound: 'M2 5.5v3h2L7 11V3L4 5.5zM9 5a3 3 0 0 1 0 4', mute: 'M2 5.5v3h2L7 11V3L4 5.5zM9.5 5.5l3 3M12.5 5.5l-3 3', down: 'M7 2v7M4 6.5 7 9.5l3-3M2.5 12h9' };
export function browserView({ h, fill, press, sure, tell, toast, invoke }) {
  let saved = null; try { saved = JSON.parse(localStorage.getItem(KEEP) ?? 'null'); } catch { /* nothing kept, or not readable */ }
  const B = book(saved), live = new Set(), info = new Map(), downs = [], picked = new Set(); let here = false, menu = null, sel = -1, full = false, filled = false, dragging = null, lastAt = '', seenAt = null, timer = 0, burst = [];
  const inf = (id) => { if (!info.has(id)) info.set(id, { busy: false, back: false, forward: false, sound: false, muted: false, dead: false }); return info.get(id); };
  const keep = () => { clearTimeout(timer); timer = setTimeout(() => { try { localStorage.setItem(KEEP, JSON.stringify(B.save())); } catch { /* no storage */ } }, 300); };
  const svg = (k) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); s.setAttribute('viewBox', '0 0 14 14'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', ICON[k]); s.append(p); return s; };
  const ib = (k, label, fn, cls = '') => h(`button.ib${cls ? `.${cls}` : ''}`, { 'aria-label': label, title: label, onclick: (e) => { e.stopPropagation(); fn(e); } }, svg(k));
  // One at a time and in order: a page is made before it's shown.
  let line = Promise.resolve(); const web = (what, more = {}) => (line = line.then(() => invoke('web', { m: { do: what, ...more } })).catch((e) => { toast(String(e?.message ?? e).slice(0, 160) || 'The browser didn’t answer.', true); return null; }));

  // ---------- the pieces ----------
  const tabsBox = h('div.web-tabs', { role: 'tablist', 'aria-label': 'Open tabs', 'aria-orientation': 'vertical' }), pickBar = h('div.web-pick', { hidden: true }), downBox = h('div.web-downs', { hidden: true }), answer = h('div.web-said'), find = h('input', { type: 'text', placeholder: 'Find a tab', 'aria-label': 'Find a tab', oninput: () => drawTabs() });
  const side = h('aside.web-side', h('div.web-top', h('button.btn.web-new', { onclick: () => open() }, svg('plus'), h('span', 'New tab')), ib('fold', 'Narrow or widen the tabs', () => { B.folded = !B.folded; drawAll(); })), h('div.web-find', find), tabsBox, pickBar, h('div.web-tools', press('New group', () => { const g = B.makeGroup([...picked]); picked.clear(); menu = g?.id; drawAll(); tabsBox.querySelector('.web-menu input')?.select(); }, 'quiet'), h('button.btn.quiet', { title: 'Puts loose tabs from the same site together', onclick: () => { const n = B.tidy(); drawAll(); toast(n ? `Tidied ${n} tab${n === 1 ? '' : 's'}.` : 'Already tidy.'); } }, 'Tidy up')), downBox, answer);
  const back = ib('back', 'Back', () => on('back')), fwd = ib('forward', 'Forward', () => on('forward')), again = ib('reload', 'Reload', () => { const t = B.tab(B.at); if (!t?.url) return; inf(t.id).dead ? (inf(t.id).dead = false, drawAll()) : on(inf(t.id).busy ? 'stop' : 'reload'); });
  const box = h('input.web-address', { type: 'text', autocomplete: 'off', spellcheck: false, maxLength: 4000, placeholder: 'Search or type an address', 'aria-label': 'Address' }), safe = h('span.web-safe'), star = ib('star', 'Keep on the start page', () => { const t = B.tab(B.at); if (!t?.url) return; toast(B.keepSite(t.url, t.title, t.icon) ? 'It’s on your start page.' : 'Taken off your start page.'); drawAll(); });
  const askB = h('button.btn.quiet', { title: 'Reads this page once, with a little of your Claude credit. Nothing else here uses any.', onclick: () => tell('ask', { text: 'Sum up the page open in my browser in a few sentences.' }) }, 'Ask about this page');
  const fillB = ib('fill', 'Give the browser the whole window (F11)', () => setFill(!filled));
  const hints = h('div.web-hints', { hidden: true, role: 'listbox', 'aria-label': 'Suggestions' }), stage = h('div.web-stage'), start = h('div.web-start');
  const form = h('form.web-form', { onsubmit: (e) => { e.preventDefault(); const l = guesses(), x = sel >= 0 ? l[sel] : null; x?.tab ? (hush(), show(x.tab)) : visit(x?.url ?? address(box.value, B.engine)); } }, safe, box);
  const root = h('div.view.web', side, h('div.web-main', h('div.web-bar', back, fwd, again, form, star, askB, fillB), hints, stage)); stage.append(start);

  // ---------- doing things ----------
  const on = (what) => B.at && web(what, { id: B.at });
  function visit(url) { if (!url) return; let t = B.tab(B.at) ?? B.add(); t.url = url; t.title = ''; t.icon = ''; const i = inf(t.id); i.dead = false; i.busy = true; hush(); if (live.has(t.id)) web('open', { id: t.id, url }); drawAll(); web('focus', { id: t.id }); }
  function open(url = '', o = {}) { menu = null; const at = B.tab(B.at), t = B.add(url, { group: at?.group, after: at?.id, ...o }); if (!t) return toast('That’s 200 tabs. Close a few first.', true); drawAll(); if (!url && here) box.focus(); return t; }
  function show(id) { if (!B.tab(id)) return; menu = null; B.at = id; const g = B.group(B.tab(id).group); if (g) g.open = true; drawAll(); }
  function gone(ids) { for (const id of ids) { picked.delete(id); info.delete(id); if (live.delete(id)) web('close', { id }); } if (!B.tabs.length) B.add(); drawAll(); }
  function close(id) { B.close(id); gone([id]); }
  /** Lets go of the pages without closing the tabs: they load again when pressed. */
  function sleep(ids) { let n = 0; for (const id of ids) if (id !== B.at && live.delete(id)) { web('close', { id }); info.delete(id); n++; } drawAll(); return n; }
  function hush() { hints.hidden = true; sel = -1; box.blur(); drawBar(); }
  function setFill(v) { filled = v; document.body.classList.toggle('web-fill', filled && here); requestAnimationFrame(settle); }

  /** Where the page goes, in real pixels; or nowhere, when there's nothing to show. */
  function settle() {
    if (!here) return; const t = B.tab(B.at), r = stage.getBoundingClientRect(), d = devicePixelRatio || 1; if (!t?.url || inf(t.id).dead || r.width < 40 || r.height < 40) { if (lastAt !== 'none') { lastAt = 'none'; web('hide'); } return; }
    if (!live.has(t.id)) { live.add(t.id); web('open', { id: t.id, url: t.url }); lastAt = ''; }
    const x = Math.round(r.left * d), y = Math.round(r.top * d), at = [x, y, Math.round(r.right * d) - x, Math.round(r.bottom * d) - y], k = `${t.id} ${at}`; if (k !== lastAt) { lastAt = k; web('show', { id: t.id, at }); }
  }
  new ResizeObserver(() => settle()).observe(stage); addEventListener('resize', settle);

  // ---------- the tabs ----------
  function pic(t) { const l = h('i.fav', (host(t.url)[0] ?? '+').toUpperCase()); if (/^(?:https:\/\/|data:image\/)/.test(t.icon ?? '')) { const im = h('img', { alt: '', src: t.icon, referrerPolicy: 'no-referrer', onerror: () => im.remove() }); l.append(im); } return l; }
  const title = (t) => t.title || host(t.url) || 'New tab';
  function row(t) {
    const i = inf(t.id), at = t.id === B.at, el = h(`div.web-tab${live.has(t.id) || !t.url ? '' : '.asleep'}${picked.has(t.id) ? '.picked' : ''}${i.busy ? '.busy' : ''}`, { 'data-tab': t.id, role: 'tab', tabIndex: at ? 0 : -1, 'aria-selected': String(at), 'aria-current': String(at), title: `${title(t)}\n${t.url}`,
      onclick: (e) => { if (e.ctrlKey || e.shiftKey) { picked.has(t.id) ? picked.delete(t.id) : picked.add(t.id); if (picked.size === 1 && B.at !== t.id) picked.add(B.at); return drawTabs(); } picked.clear(); menu = null; show(t.id); }, onauxclick: (e) => { if (e.button === 1) { e.preventDefault(); close(t.id); } }, oncontextmenu: (e) => { e.preventDefault(); menu = menu === t.id ? null : t.id; drawTabs(); },
      onkeydown: (e) => { if (e.target !== el) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(t.id); } else if (e.key === 'Delete') close(t.id); else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); B.step(e.key === 'ArrowDown' ? 1 : -1); drawAll(); tabsBox.querySelector('[aria-current="true"]')?.focus(); } } },
    pic(t), h('span.name', title(t)), i.sound || i.muted ? ib(i.muted ? 'mute' : 'sound', i.muted ? 'Unmute' : 'Mute', () => { i.muted = !i.muted; web(i.muted ? 'mute' : 'unmute', { id: t.id }); drawTabs(); }, 'loud') : null, ib('x', `Close ${title(t)}`, () => close(t.id), 'shut'));
    if (menu !== t.id) return el;
    return [el, h('div.web-menu', h('p.hint', 'Move to'), h('div.row.wrap', B.groups.filter((g) => g.id !== t.group).map((g) => h('button.to', { style: { '--g': g.hue }, onclick: () => { B.move(t.id, g.id); menu = null; drawAll(); } }, g.name)), h('button.to', { onclick: () => { const g = B.makeGroup([t.id], t.url ? site(t.url).split('.')[0].replace(/^./, (c) => c.toUpperCase()) : ''); menu = g?.id; drawAll(); tabsBox.querySelector('.web-menu input')?.select(); } }, 'New group'), t.group ? h('button.to', { onclick: () => { B.move(t.id); menu = null; drawAll(); } }, 'No group') : null),
      h('div.row.wrap', press('Duplicate', () => { menu = null; open(t.url, { group: t.group, after: t.id }); }, 'quiet'), live.has(t.id) && !at ? press('Sleep', () => { menu = null; sleep([t.id]); }, 'quiet') : null, press('Close', () => { menu = null; close(t.id); }, 'quiet')))];
  }
  function section(g) {
    const l = B.inGroup(g.id), awake = l.filter((t) => live.has(t.id) && t.id !== B.at), name = h('input', { type: 'text', value: g.name, maxLength: 40, 'aria-label': 'Name of this group', oninput: (e) => { g.name = e.target.value.trim() || 'Group'; keep(); }, onkeydown: (e) => { if (e.key === 'Enter' || e.key === 'Escape') { e.stopPropagation(); menu = null; drawAll(); } } });
    return h(`section.web-group${g.open ? '' : '.shut'}${l.some((t) => t.id === B.at) ? '.has' : ''}`, { 'data-group': g.id, style: { '--g': g.hue } }, h('div.web-head', { 'data-head': g.id, oncontextmenu: (e) => { e.preventDefault(); menu = menu === g.id ? null : g.id; drawTabs(); } }, h('button.web-name', { 'aria-expanded': String(g.open), title: g.name, onclick: () => { g.open = !g.open; drawTabs(); keep(); } }, h('i'), h('span', g.name), h('b.num', l.length)), ib('plus', `New tab in ${g.name}`, () => { g.open = true; open('', { group: g.id, after: l.at(-1)?.id }); }), ib('dots', `Change ${g.name}`, () => { menu = menu === g.id ? null : g.id; drawTabs(); tabsBox.querySelector('.web-menu input')?.select(); })),
      menu === g.id ? h('div.web-menu', name, h('div.row.hues', HUES.map((c) => h('button', { style: { '--g': c }, 'aria-label': 'Color', 'aria-pressed': String(c === g.hue), onclick: () => { g.hue = c; drawTabs(); keep(); } }))), h('div.row.wrap', awake.length ? press('Sleep', () => { menu = null; toast(`${sleep(awake.map((t) => t.id))} asleep. They load again when you press them.`); }, 'quiet') : null, press('Ungroup', () => { B.ungroup(g.id); menu = null; drawAll(); }, 'quiet'), sure(l.length ? 'Close all' : 'Remove', () => { menu = null; gone(B.closeGroup(g.id)); }), press('Done', () => { menu = null; drawAll(); }, 'quiet'))) : null,
      g.open ? h('div.web-list', l.length ? l.map(row) : h('p.web-none', 'Drag tabs here')) : null);
  }
  function drawTabs() {
    if (dragging?.moved) return; const q = find.value.trim().toLowerCase(), was = tabsBox.scrollTop; side.classList.toggle('slim', B.folded); root.classList.toggle('slim', B.folded); find.parentElement.hidden = B.folded || B.tabs.length < 8 && !q;
    const loose = B.inGroup(null);
    if (q) fill(tabsBox, h('div.web-list', B.order().filter((t) => `${t.title} ${t.url}`.toLowerCase().includes(q)).map(row)));
    else fill(tabsBox, B.groups.map(section), h('section.web-loose', { 'data-group': '' }, B.groups.length ? h('p.web-label', 'Not in a group') : null, h('div.web-list', loose.length ? loose.map(row) : h('p.web-none', 'Drag tabs here to take them out of a group'))));
    tabsBox.scrollTop = was; if (seenAt !== B.at) { seenAt = B.at; tabsBox.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' }); } for (const id of picked) if (!B.tab(id)) picked.delete(id); pickBar.hidden = picked.size < 2; if (picked.size > 1) fill(pickBar, h('span.grow', `${picked.size} picked`), press('Group', () => { const g = B.makeGroup([...picked]); picked.clear(); menu = g?.id; drawAll(); tabsBox.querySelector('.web-menu input')?.select(); }, 'small'), press('Close', () => { const l = [...picked]; for (const id of l) B.close(id); gone(l); }, 'small'), ib('x', 'Never mind', () => { picked.clear(); drawTabs(); }));
  }
  // Dragging: a tab (or the picked ones) to another place or group, or a whole group by its name.
  const mark = h('div.web-drop', { hidden: true }); root.append(mark);
  tabsBox.addEventListener('pointerdown', (e) => { if (e.button || e.target.closest('.ib, .web-menu, input')) return; const t = e.target.closest('[data-tab]'), g = e.target.closest('[data-head]'); if (t || g) dragging = { tab: t?.dataset.tab, group: g?.dataset.head, x: e.clientX, y: e.clientY, moved: false, id: e.pointerId, to: null }; });
  addEventListener('pointermove', (e) => {
    if (!dragging) return; const D = dragging; if (!D.moved) { if (Math.hypot(e.clientX - D.x, e.clientY - D.y) < 6) return; D.moved = true; try { tabsBox.setPointerCapture(D.id); } catch { /* let go already */ } root.classList.add('dragging'); }
    const b = tabsBox.getBoundingClientRect(); if (e.clientY < b.top + 26) tabsBox.scrollTop -= 9; else if (e.clientY > b.bottom - 26) tabsBox.scrollTop += 9;
    const el = document.elementFromPoint(Math.min(Math.max(e.clientX, b.left + 12), b.right - 14), Math.min(Math.max(e.clientY, b.top + 2), b.bottom - 2)), sec = el?.closest?.('[data-group]'); D.to = null; mark.hidden = true; if (!sec || !tabsBox.contains(sec)) return; const o = root.getBoundingClientRect(), put = (r, y) => { mark.hidden = false; mark.style.transform = `translate(${r.left - o.left}px, ${y - o.top - 1}px)`; mark.style.width = `${r.width}px`; };
    if (D.group) { const all = B.groups.map((g) => g.id), k = sec.dataset.group, r = sec.getBoundingClientRect(), low = !k || e.clientY > r.top + r.height / 2; D.to = { before: !k ? null : low ? all[all.indexOf(k) + 1] ?? null : k }; return put(r, k && low ? r.bottom + 3 : r.top - 3); }
    const g = sec.dataset.group || null, over = el.closest('[data-tab]'), l = B.inGroup(g).map((t) => t.id); if (over) { const r = over.getBoundingClientRect(), low = e.clientY > r.top + r.height / 2, k = over.dataset.tab; D.to = { group: g, before: low ? l[l.indexOf(k) + 1] ?? null : k }; put(r, low ? r.bottom : r.top); } else { D.to = { group: g, before: el.closest('[data-head]') ? l[0] ?? null : null }; const r = (sec.querySelector('.web-list')?.lastElementChild ?? sec).getBoundingClientRect(), hd = el.closest('[data-head]')?.getBoundingClientRect(); put(hd ?? r, hd ? hd.bottom : r.bottom); }
  });
  const drop = (e) => { const D = dragging; if (!D) return; dragging = null; mark.hidden = true; root.classList.remove('dragging'); if (!D.moved) return; const eat = (c) => { c.stopPropagation(); c.preventDefault(); }; addEventListener('click', eat, { capture: true, once: true }); setTimeout(() => removeEventListener('click', eat, true), 60); if (e.type === 'pointerup' && D.to) { if (D.group) B.moveGroup(D.group, D.to.before); else B.move(picked.has(D.tab) ? [...picked] : D.tab, D.to.group, D.to.before); } drawAll(); };
  addEventListener('pointerup', drop); addEventListener('pointercancel', drop);

  // ---------- the address and what it suggests ----------
  const guesses = () => (document.activeElement === box ? B.guess(box.value) : []);
  function drawHints() { const l = guesses(); sel = Math.min(sel, l.length - 1); hints.hidden = !l.length; fill(hints, l.map((x, i) => h('button', { role: 'option', 'aria-selected': String(i === sel), onmousedown: (e) => e.preventDefault(), onclick: () => (x.tab ? (hush(), show(x.tab)) : visit(x.url)) }, h('span', x.title), h('small', x.tab ? 'Go to that tab' : x.url.replace(/^https?:\/\/(?:www\.)?/, '').slice(0, 90))))); }
  box.addEventListener('focus', () => { box.value = B.tab(B.at)?.url ?? ''; box.select(); }); box.addEventListener('input', () => { sel = -1; drawHints(); }); box.addEventListener('blur', () => { hints.hidden = true; drawBar(); });
  box.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = guesses().length; if (n) { sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + n + 1) % (n + 1); if (sel === n) sel = -1; drawHints(); } } else if (e.key === 'Escape') { e.stopPropagation(); hush(); } });
  function drawBar() {
    const t = B.tab(B.at), i = t ? inf(t.id) : {}; if (document.activeElement !== box) box.value = t?.url ? t.url.replace(/^https?:\/\/(?:www\.)?/, '').replace(/\/$/, '') : '';
    back.disabled = !i.back; fwd.disabled = !i.forward; again.disabled = !t?.url; again.replaceChildren(svg(i.busy ? 'stop' : 'reload')); again.title = i.busy ? 'Stop' : 'Reload'; star.disabled = askB.disabled = !t?.url; star.setAttribute('aria-pressed', String(!!t && B.sites.some((s) => s.url === t.url)));
    const bare = /^http:/.test(t?.url ?? ''); safe.hidden = !bare; safe.textContent = 'Not private'; safe.title = 'This page came without encryption. Don’t type a password into it.';
  }

  // ---------- the start page ----------
  const big = h('input', { type: 'text', autocomplete: 'off', maxLength: 2000, placeholder: 'Search or type an address', 'aria-label': 'Search' }), engine = h('select', { 'aria-label': 'Search with', onchange: (e) => { B.engine = e.target.value; keep(); } }, Object.entries(SEARCH).map(([k, [n]]) => h('option', { value: k }, n)));
  const startForm = h('form.web-big', { onsubmit: (e) => { e.preventDefault(); const u = address(big.value, B.engine); big.value = ''; visit(u); } }, big, engine, h('button.btn.solid', { type: 'submit' }, 'Go')), startBody = h('div.web-cols'); start.append(h('div.web-in', startForm, startBody));
  const linkRow = (x, fn, off) => h('div.web-link', h('button', { title: x.url, onclick: fn }, pic(x), h('span', x.title || host(x.url), h('small', host(x.url)))), off ?? null);
  function drawStart() {
    const t = B.tab(B.at), dead = t && inf(t.id).dead; start.hidden = !!t?.url && !dead; if (start.hidden) return; engine.value = B.engine; startForm.hidden = !!dead;
    if (dead) return fill(startBody, h('div', h('h2', 'This page stopped working'), h('p.lead', 'It ran out of memory or crashed. The rest of your tabs are fine.'), press('Load it again', () => { inf(t.id).dead = false; drawAll(); }, 'solid')));
    const seen = B.seen.slice(0, 8); fill(startBody, h('section.wide', h('h2', 'Your sites'), B.sites.length ? h('div.web-sites', B.sites.map((x) => h('div.web-site', h('button', { title: x.url, onclick: () => visit(x.url) }, pic(x), h('span', x.title || host(x.url))), ib('x', `Take ${x.title || host(x.url)} off`, () => { B.keepSite(x.url); drawAll(); }, 'shut')))) : h('p.empty', 'Press the star beside an address and it stays here.')),
      h('section', h('h2', 'Just closed'), B.closed.length ? B.closed.slice(0, 8).map((x, i) => linkRow(x, () => { const now = B.at, blank = !B.tab(now)?.url; B.reopen(i); if (blank) { B.tabs = B.tabs.filter((y) => y.id !== now); info.delete(now); } drawAll(); })) : h('p.empty', 'Nothing yet.')), h('section', h('h2', 'Been to lately'), seen.length ? seen.map((x) => linkRow(x, () => visit(x.url), ib('x', 'Forget this one', () => { B.seen = B.seen.filter((y) => y !== x); drawAll(); }, 'shut'))) : h('p.empty', 'Nothing yet.')),
      h('p.hint.web-foot', 'Browsing uses none of your Claude credits. Jarvis only reads a page when you ask him about it. ', sure('Clear everything it remembers', () => { B.seen = []; B.closed = []; web('forget').then(() => toast('Cleared. You’re signed out of every site.')); drawAll(); })));
  }
  function drawDowns() { downBox.hidden = !downs.length; fill(downBox, downs.slice(0, 4).map((d) => h('div.web-down', svg('down'), h('span', d.name ?? 'File', h('small', { on: 'Downloading…', done: 'In Downloads', failed: 'Didn’t finish' }[d.state])), d.state === 'done' ? press('Show', () => web('folder', { n: d.n }), 'small') : null, ib('x', 'Off this list', () => { downs.splice(downs.indexOf(d), 1); drawDowns(); })))); }
  function drawAll() { drawTabs(); drawBar(); drawStart(); keep(); settle(); }

  // ---------- keys and what the pages say ----------
  function key(k) { ({ new: () => open(), close: () => close(B.at), reopen: () => { if (B.reopen()) drawAll(); }, address: () => { box.focus(); box.select(); }, pin: () => star.click(), next: () => { B.step(1); drawAll(); }, previous: () => { B.step(-1); drawAll(); }, full: () => setFill(!filled) })[k]?.(); }
  addEventListener('keydown', (e) => { if (!here || e.altKey) return; const k = e.key.toLowerCase(), n = e.key === 'F11' ? 'full' : !e.ctrlKey ? null : k === 't' ? (e.shiftKey ? 'reopen' : 'new') : k === 'w' ? 'close' : k === 'l' ? 'address' : k === 'd' ? 'pin' : k === 'tab' ? (e.shiftKey ? 'previous' : 'next') : k === 'r' ? 'reload' : null; if (!n) return; e.preventDefault(); e.stopImmediatePropagation(); n === 'reload' ? again.click() : key(n); }, true);
  function hear({ id, ev, v }) {
    if (ev === 'key') { if (here) key(v); return; } const t = B.tab(id); if (!t) return; const i = inf(id);
    if (ev === 'title') { t.title = String(v ?? ''); B.name(t.url, t.title); drawTabs(); if (id === B.at) drawBar(); keep(); }
    else if (ev === 'url' || ev === 'load') { if (ev === 'load') { i.busy = !!v.on; v = v.url; } if (typeof v === 'string' && /^https?:/.test(v)) { if (v !== t.url && site(v) !== site(t.url)) t.icon = ''; t.url = v; if (ev === 'load' && !i.busy) B.visit(v, t.title); } drawTabs(); if (id === B.at) drawBar(); keep(); }
    else if (ev === 'icon') { t.icon = /^(?:https:\/\/|data:image\/)/.test(v ?? '') ? String(v).slice(0, 2000) : ''; const s = B.sites.find((x) => x.url === t.url); if (s) s.icon = t.icon; drawTabs(); keep(); }
    else if (ev === 'history') { [i.back, i.forward] = v; if (id === B.at) drawBar(); } else if (ev === 'sound') { i.sound = !!v; drawTabs(); }
    else if (ev === 'new') { const now = Date.now(); burst = burst.filter((x) => now - x < 2000); if (!/^https?:\/\//.test(v?.url ?? '') || burst.push(now) > 4) return; const u = open(v.url, { group: t.group, after: t.id, front: !v.behind }); if (v.behind && u) { live.add(u.id); web('open', { id: u.id, url: u.url }); drawTabs(); } }
    else if (ev === 'full') { full = !!v && id === B.at; document.body.classList.toggle('web-video', full && here); requestAnimationFrame(settle); }
    else if (ev === 'crash') { i.dead = true; i.busy = false; live.delete(id); web('close', { id }); lastAt = ''; drawAll(); }
    else if (ev === 'download') { const d = downs.find((x) => x.n === v.n); if (d) d.state = v.state; else if (v.name) { downs.unshift({ n: v.n, name: String(v.name).slice(0, 120), state: v.state }); downs.length = Math.min(12, downs.length); } drawDowns(); if (v.state === 'failed') toast('A download didn’t finish.', true); }
  }
  if (!B.tabs.length) B.add();
  return { root, hear, slot: answer, update() {}, enter(arg) { here = true; tell('browsing', { on: true }); lastAt = ''; if (arg) { const u = address(arg, B.engine), old = B.tabs.find((t) => t.url === u); if (old) B.at = old.id; else if (B.tab(B.at) && !B.tab(B.at).url) visit(u); else open(u); } setFill(filled); drawAll(); requestAnimationFrame(settle); }, leave() { here = false; tell('browsing', { on: false }); full = false; document.body.classList.remove('web-fill', 'web-video'); lastAt = 'none'; web('hide'); } };
}
