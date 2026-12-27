// The browser's tabs and groups: what's open, in what order, and what belongs together. Only data in here, so it can be
// tested without a browser (test/tabs.test.mjs). browser.js draws it. Titles and addresses come from web pages: outside text.
export const HUES = ['#7fd4ff', '#5fe0c8', '#b7a4ff', '#5b8cff', '#f0f8ff', '#e79bd6'];
export const SEARCH = { google: ['Google', 'https://www.google.com/search?q='], duck: ['DuckDuckGo', 'https://duckduckgo.com/?q='], bing: ['Bing', 'https://www.bing.com/search?q='] };
const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : ''), MAX = 200;
const webby = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) && !!x.hostname ? x : null; } catch { return null; } };
export const host = (u) => webby(u)?.hostname.replace(/^www\./, '') ?? '';
/** docs.google.com and mail.google.com are both Google; bbc.co.uk is the BBC. */
export function site(u) { const h = host(u); if (!h || /^[\d.]+$|:/.test(h)) return h; const p = h.split('.'), two = p.length > 2 && p.at(-1).length === 2 && /^(?:co|com|org|ac|gov|net|edu)$/.test(p.at(-2)); return p.slice(two ? -3 : -2).join('.'); }
export const siteName = (u) => { const n = site(u).split('.')[0]; return n ? n[0].toUpperCase() + n.slice(1) : ''; };

/** What was typed in the address box → an address: a web address as it is, anything else searched for. */
export function address(text, engine = 'google') {
  const t = String(text ?? '').trim(); if (!t) return null;
  if (/^https?:\/\//i.test(t)) { const u = webby(t); if (u) return u.href; }
  else if (!/\s/.test(t) && !/^[a-z][a-z\d+.-]*:(?!\d)/i.test(t) && /^(?:localhost|(?:\d{1,3}\.){3}\d{1,3}|(?:[\p{L}\d](?:[\p{L}\d-]*[\p{L}\d])?\.)+[\p{L}]{2,})(?::\d{1,5})?(?:[/?#].*)?$/iu.test(t)) { const home = /^(?:localhost|10\.|192\.168\.|127\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(t), u = webby(`${home ? 'http' : 'https'}://${t}`); if (u) return u.href; }
  return (SEARCH[engine] ?? SEARCH.google)[1] + encodeURIComponent(t.slice(0, 1000));
}

export function book(saved = null) {
  let n = Date.now() % 1e9; const next = (p) => `${p}${(++n).toString(36)}`;
  const B = { tabs: [], groups: [], at: null, closed: [], sites: [], folders: [], seen: [], engine: 'google', prefs: { low: true, tuck: false, groups: false, suggest: true, ads: true, adsOff: [] } };
  const s = saved && typeof saved === 'object' ? saved : {}, list = (v) => (Array.isArray(v) ? v : []);
  for (const g of list(s.groups).slice(0, 60)) if (/^g[a-z\d]{1,15}$/.test(g?.id) && !B.groups.some((x) => x.id === g.id)) B.groups.push({ id: g.id, name: str(g.name, 40) || 'Group', hue: HUES.includes(g.hue) ? g.hue : HUES[0], open: g.open !== false });
  for (const t of list(s.tabs).slice(0, MAX)) if (/^t[a-z\d]{1,15}$/.test(t?.id) && !B.tabs.some((x) => x.id === t.id)) B.tabs.push({ id: t.id, url: webby(t.url)?.href ?? '', title: str(t.title, 200), icon: str(t.icon, 2000), group: B.groups.some((g) => g.id === t.group) ? t.group : null });
  const links = (l, max) => list(l).filter((x) => webby(x?.url)).slice(0, max).map((x) => ({ url: x.url, title: str(x.title, 200), icon: str(x.icon, 2000), ...(x.n ? { n: Number(x.n) || 1 } : {}), ...(B.groups.some((g) => g.id === x.group) ? { group: x.group } : {}) }));
  B.closed = links(s.closed, 25); for (const f of list(s.folders).slice(0, 60)) if (/^f[a-z\d]{1,15}$/.test(f?.id) && !B.folders.some((x) => x.id === f.id)) B.folders.push({ id: f.id, name: str(f.name, 40) || 'Folder', open: f.open !== false });
  B.sites = list(s.sites).filter((x) => webby(x?.url)).slice(0, 500).map((x) => ({ url: x.url, title: str(x.title, 200), icon: str(x.icon, 2000), folder: B.folders.some((f) => f.id === x.folder) ? x.folder : null })); B.seen = links(s.seen, 400); B.engine = SEARCH[s.engine] ? s.engine : 'google';
  { const p = s.prefs && typeof s.prefs === 'object' ? s.prefs : {}, P = B.prefs; for (const k of ['low', 'tuck', 'groups', 'suggest', 'ads']) if (typeof p[k] === 'boolean') P[k] = p[k]; P.adsOff = [...new Set(list(p.adsOff).filter((x) => typeof x === 'string' && /^[a-z\d.:[\]-]{3,253}$/.test(x)))].slice(0, 300); }
  B.at = B.tabs.some((t) => t.id === s.at) ? s.at : B.tabs[0]?.id ?? null;

  const tab = (id) => B.tabs.find((t) => t.id === id) ?? null, group = (id) => B.groups.find((g) => g.id === id) ?? null;
  /** As they're listed: each group's tabs in turn, then the loose ones. */
  const inGroup = (g) => B.tabs.filter((t) => t.group === g), order = () => [...B.groups.flatMap((g) => inGroup(g.id)), ...inGroup(null)];
  /** An empty group stays: it's a place he made. Only `ungroup` and `closeGroup` take one away. */
  function add(url = '', { group: g = null, after = null, front = true } = {}) {
    if (B.tabs.length >= MAX) return null; const t = { id: next('t'), url: webby(url)?.href ?? '', title: '', icon: '', group: group(g)?.id ?? null }, i = after ? B.tabs.findIndex((x) => x.id === after) : -1;
    if (i >= 0) B.tabs.splice(i + 1, 0, t); else B.tabs.push(t); if (front) { B.at = t.id; if (t.group) group(t.group).open = true; } return t;
  }
  function close(id) {
    const t = tab(id); if (!t) return; const o = order(), i = o.indexOf(t); if (B.at === id) { const near = [o[i + 1], o[i - 1]].filter(Boolean); B.at = (near.find((x) => x.group === t.group) ?? near[0])?.id ?? null; }
    B.tabs.splice(B.tabs.indexOf(t), 1); if (t.url) { B.closed.unshift({ url: t.url, title: t.title, icon: t.icon, ...(t.group ? { group: t.group } : {}) }); B.closed.length = Math.min(25, B.closed.length); }
  }
  function reopen(i = 0) { const [c] = B.closed.splice(i, 1); if (!c) return null; const t = add(c.url, { group: c.group }); if (t) { t.title = c.title; t.icon = c.icon; } return t; }
  /** Into a group (null: out of any), before another tab, or last. */
  function move(ids, g = null, before = null) {
    ids = [ids].flat().filter((id) => id !== before && tab(id)); g = group(g)?.id ?? null; const l = order().filter((t) => ids.includes(t.id)); B.tabs = B.tabs.filter((t) => !l.includes(t)); for (const t of l) t.group = g;
    const i = before ? B.tabs.findIndex((t) => t.id === before) : -1; if (i >= 0) B.tabs.splice(i, 0, ...l); else B.tabs.push(...l);
  }
  function makeGroup(ids = [], name = '') { if (B.groups.length >= 60) return null; const used = B.groups.map((g) => g.hue), g = { id: next('g'), name: str(name, 40).trim() || 'New group', hue: HUES.find((h) => !used.includes(h)) ?? HUES[B.groups.length % HUES.length], open: true }; B.groups.push(g); move(ids, g.id); return g; }
  function moveGroup(id, before = null) { const g = group(id); if (!g || id === before) return; B.groups.splice(B.groups.indexOf(g), 1); const i = B.groups.findIndex((x) => x.id === before); if (i >= 0) B.groups.splice(i, 0, g); else B.groups.push(g); }
  function ungroup(id) { for (const t of inGroup(id)) t.group = null; B.groups = B.groups.filter((g) => g.id !== id); }
  function closeGroup(id) { const l = inGroup(id).map((t) => t.id); for (const x of l) close(x); B.groups = B.groups.filter((g) => g.id !== id); return l; }
  /** Loose tabs from the same site go together: into the group that already has that site, or a new one from two up. Says how many it moved. */
  function tidy() {
    let moved = 0; const by = new Map(); for (const t of inGroup(null)) if (site(t.url)) by.set(site(t.url), [...(by.get(site(t.url)) ?? []), t.id]);
    for (const [s2, ids] of by) { const has = B.groups.find((g) => { const l = inGroup(g.id); return l.length && l.every((t) => site(t.url) === s2); }); if (has) move(ids, has.id); else if (ids.length > 1) makeGroup(ids, siteName(`https://${s2}`)); else continue; moved += ids.length; } return moved;
  }
  /** What the sorting came up with: [{ name, tabs: [ids] }]. A name that's there already is joined; a new one needs two. */
  function sort(plan) {
    const was = JSON.parse(JSON.stringify({ tabs: B.tabs.map((t) => [t.id, t.group]), groups: B.groups })); let moved = 0, made = 0;
    for (const { name: n2, tabs } of list(plan)) { const ids = list(tabs).filter((id) => tab(id) && !tab(id).group), has = B.groups.find((g) => g.name.toLowerCase() === String(n2).toLowerCase()); if (!ids.length || (!has && ids.length < 2)) continue; if (has) move(ids, has.id); else { if (!makeGroup(ids, String(n2))) break; made++; } moved += ids.length; }
    return { moved, made, undo: () => { B.groups = was.groups; const by = new Map(was.tabs), at = was.tabs.map(([id]) => id); for (const t of B.tabs) t.group = group(by.get(t.id))?.id ?? null; B.tabs.sort((a, b) => (at.indexOf(a.id) + 1 || 999) - (at.indexOf(b.id) + 1 || 999)); } };
  }
  function step(n) { const o = order(); if (o.length) B.at = o[(o.findIndex((t) => t.id === B.at) + n + o.length) % o.length].id; const g = group(tab(B.at)?.group); if (g) g.open = true; }
  function visit(url, title = '') { if (!B.prefs.suggest || !webby(url) || /^https?:\/\/(?:www\.)?(?:google\.[a-z.]+\/search|duckduckgo\.com\/\?|bing\.com\/search)/.test(url)) return; const i = B.seen.findIndex((x) => x.url === url), x = i >= 0 ? B.seen.splice(i, 1)[0] : { url, title: '', n: 0 }; x.n = (x.n || 0) + 1; if (title) x.title = title; B.seen.unshift(x); B.seen.length = Math.min(400, B.seen.length); }
  const name = (url, title) => { const x = B.seen.find((y) => y.url === url); if (x && title) x.title = title; };
  /** For what's typed so far: open tabs to go back to, then places been to, most visited first. */
  function guess(text) {
    const q = String(text ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean); if (!q.length) return []; const hit = (x) => { const t = `${x.title} ${x.url.replace(/^https?:\/\/(?:www\.)?/, '')}`.toLowerCase(); return q.every((w) => t.includes(w)); };
    const open = B.tabs.filter((t) => t.id !== B.at && t.url && hit(t)).slice(0, 3).map((t) => ({ tab: t.id, url: t.url, title: t.title || host(t.url) })), urls = new Set(open.map((x) => x.url));
    return [...open, ...[...B.sites.filter(hit).map((x) => ({ ...x, n: 99 })), ...B.seen.filter(hit)].filter((x) => !urls.has(x.url) && urls.add(x.url)).sort((a, b) => (b.n ?? 0) - (a.n ?? 0)).slice(0, 5 - open.length).map((x) => ({ url: x.url, title: x.title || host(x.url) }))];
  }
  // Bookmarks. The ones in no folder are on the start page too.
  const inFolder = (f) => B.sites.filter((x) => x.folder === f);
  function folder(name) { if (B.folders.length >= 60) return null; const f = { id: next('f'), name: str(name, 40).trim() || 'New folder', open: true }; B.folders.push(f); return f; }
  /** The folder goes; what was in it stays. */
  function dropFolder(id) { for (const x of inFolder(id)) x.folder = null; B.folders = B.folders.filter((f) => f.id !== id); }
  function putSite(url, f = null, before = null) { const i = B.sites.findIndex((x) => x.url === url); if (i < 0 || url === before) return; const [x] = B.sites.splice(i, 1); x.folder = B.folders.some((y) => y.id === f) ? f : null; const j = before ? B.sites.findIndex((y) => y.url === before) : -1; if (j >= 0) B.sites.splice(j, 0, x); else B.sites.push(x); }
  /** Bookmarked, or not any more. */
  function keepSite(url, title, icon) { const i = B.sites.findIndex((x) => x.url === url); if (i >= 0) { B.sites.splice(i, 1); return false; } if (!webby(url) || B.sites.length >= 500) return false; B.sites.push({ url, title: str(title, 200) || host(url), icon: str(icon, 2000), folder: null }); return true; }
  /** Ads let through on this one site, or not again. Says which it is now. */
  function adsHere(url) { const x = host(url), l = B.prefs.adsOff; if (!x) return false; const i = l.indexOf(x); if (i >= 0) l.splice(i, 1); else l.push(x); return i < 0; }
  return Object.assign(B, { adsHere, inFolder, folder, dropFolder, putSite, tab, group, inGroup, order, add, close, reopen, move, makeGroup, moveGroup, ungroup, closeGroup, tidy, sort, step, visit, name, guess, keepSite, save: () => { const { tabs, groups, at, closed, sites, folders, seen, engine, prefs } = B; return { tabs, groups, at, closed, sites, folders, seen, engine, prefs }; } });
}
