// Music and volume by voice, with no AI in between: "pause", "next song", "turn it down", "volume 40", "play my gym
// playlist". What's said becomes a small order here; the hands helper (media.rs) carries it out. Also the user's saved
// music (a name and a link each), for "play …" and for routines.
import { randomBytes } from 'node:crypto';

const tidy = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const MUSIC = '(?:the |my |this |that )?(?:music|song|track|tune|tunes|playlist|audio|spotify|youtube music|apple music|it|this|that)';
const STEP = 10;
const APP_WORDS = '(spotify|youtube|youtube music|apple music|discord|chrome|opera(?: gx)?|edge|firefox|steam|vlc|tidal|soundcloud)';
const UNITS = { zero: 0, five: 5, ten: 10, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100, 'a hundred': 100, 'one hundred': 100, half: 50, full: 100, max: 100, maximum: 100, 'twenty five': 25, 'seventy five': 75 };
const number = (t) => { const s = String(t ?? '').replace(/-/g, ' ').replace(/\s*(?:percent|%)$/, '').trim(); if (/^\d{1,3}$/.test(s)) return Math.min(100, Number(s)); return Object.hasOwn(UNITS, s) ? UNITS[s] : null; };

/** Plain words (quick.mjs `plain`) → { do: 'music', … }, or null when it isn't a plain music order. */
export function musicCommand(t) {
  const order = (word, more = {}) => ({ do: 'music', word, ...more });
  let m;
  if (new RegExp(`^(?:pause|stop|cut|kill|turn off|shut off)(?: ${MUSIC})$|^pause$`).test(t)) return order('pause');
  if (new RegExp(`^(?:play|resume|unpause|continue|start|turn on|put on)(?: (?:some|playing))?(?: ${MUSIC})$|^(?:play|resume|unpause|keep playing)$`).test(t) && !/^start (?:it|this|that)$/.test(t)) return order('play');
  if (/^(?:skip|next)(?: (?:the |this |that )?(?:song|track|one|it|this))?$|^(?:play |go to )?(?:the )?next (?:song|track|one)$/.test(t)) return order('next');
  if (/^(?:(?:play |go (?:back )?to )?(?:the )?(?:previous|last) (?:song|track|one)|go back a (?:song|track)|previous)$/.test(t)) return order('previous');
  if (/^(?:what(?:'s| is)(?: this)? (?:song|track|playing|this song)|what song is (?:this|that|playing)|what's playing(?: right now)?|who(?:'s| is) (?:this by|singing(?: this)?)|name (?:this|that) (?:song|tune))(?: is this| is playing)?$/.test(t)) return order('status');
  // His own voice, apart from the computer's volume.
  if (/^(?:speak up|talk louder|speak louder|(?:raise|turn up) your (?:voice|volume))$/.test(t)) return order('voice', { by: 20 });
  if (/^(?:speak (?:more )?(?:quietly|softly)|(?:talk|speak) quieter|lower your (?:voice|volume)|turn (?:down your (?:voice|volume)|your (?:voice|volume) down)|quiet voice)$/.test(t)) return order('voice', { by: -20 });
  if ((m = new RegExp(`^(un)?mute(?: (?:the |my )?(?:${APP_WORDS}|(?:computer|pc|sound|volume|audio|speakers|music|everything|it|this)))?$`).exec(t))) return order('volume', { level: m[1] ? 'unmute' : 'mute', ...(m[2] ? { app: m[2] } : {}) });
  const by = (dir, how, n) => { const step = n ?? (/lot|way|much/.test(how ?? '') ? 25 : /bit|little|touch|tad/.test(how ?? '') ? 5 : STEP); return `${dir > 0 ? '+' : '-'}${step}`; };
  const HOW = '(a lot|way|much|a (?:little )?bit|a little|a touch|a tad)';
  const WHAT = `(?:the |my )?(?:${APP_WORDS}|volume|sound|music|song|computer|pc|speakers|it|this|that)`;
  // "turn it up", "turn the volume down a bit", "volume up by 20", "louder"
  if ((m = new RegExp(`^(?:turn|crank|bring|put) ${WHAT}(?: volume)? ${HOW}? ?(up|down)(?: ${HOW})?(?: by (.+))?$`).exec(t)) || (m = /^()()(?:turn |crank |bring )(up|down)()()$/.exec(t))) { const n = m[5] ? number(m[5]) : undefined; return m[5] && n == null ? null : order('volume', { level: by(m[3] === 'up' ? 1 : -1, m[2] ?? m[4], n), ...(m[1] ? { app: m[1] } : {}) }); }
  if ((m = new RegExp(`^(?:turn|crank|bring) (up|down) ${WHAT}(?: volume)?(?: ${HOW})?(?: by (.+))?$`).exec(t))) { const n = m[4] ? number(m[4]) : undefined; return m[4] && n == null ? null : order('volume', { level: by(m[1] === 'up' ? 1 : -1, m[3], n), ...(m[2] ? { app: m[2] } : {}) }); }
  if ((m = new RegExp(`^(?:turn|bring|put) ${WHAT}(?: volume)? (?:up|down) to (.+)$`).exec(t))) { const n = number(m[2]); return n == null ? null : order('volume', { level: String(n), ...(m[1] ? { app: m[1] } : {}) }); }
  if ((m = /^(?:the )?volume (up|down)(?: by (.+))?$/.exec(t))) { const n = m[2] ? number(m[2]) : undefined; return m[2] && n == null ? null : order('volume', { level: by(m[1] === 'up' ? 1 : -1, '', n) }); }
  if ((m = /^(?:(a lot|way|much|a (?:little )?bit|a little) )?(louder|quieter|softer)$/.exec(t))) return order('volume', { level: by(m[2] === 'louder' ? 1 : -1, m[1]) });
  // "volume 40", "set the volume to 40 percent", "put Spotify at 30", "max volume"
  if ((m = /^(max|maximum|full|half) volume$/.exec(t))) return order('volume', { level: String(UNITS[m[1]]) });
  if ((m = new RegExp(`^(?:(?:set|put|turn|change|make) )?(?:the |my )?(?:${APP_WORDS}(?:'s)? ?)?(?:volume|sound)?(?: (?:up|down))? ?(?:to|at|on)? ?(.+)$`).exec(t)) && /volume|sound|(?:set|put|turn) .*(?:to|at) \S+$/.test(t)) { const n = number(m[2]); if (n != null && (/volume|sound/.test(t) || m[1])) return order('volume', { level: String(n), ...(m[1] ? { app: m[1] } : {}) }); }
  // Anything else to play: a saved one by name (the caller looks it up; the AI gets the rest).
  if ((m = /^(?:play|put on|start)(?: me)? (?:some |the |my )?(.{2,60})$/.exec(t))) return order('find', { what: m[1].replace(/\s+(?:playlist|mix|album|music)$/, '').replace(/\s+on (?:spotify|youtube)$/, '') });
  return null;
}

// ---------- saved music ----------
const SPOTIFY = /^(?:spotify:|https?:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?)(track|album|playlist|artist|show|episode)[:/]([A-Za-z0-9]{10,40})(?:[?#].*)?$/i;
/** A Spotify page's link → the kind that opens in the app, or null. */
export function spotifyLink(text) { const m = SPOTIFY.exec(String(text ?? '').trim()); return m ? { kind: m[1].toLowerCase(), uri: `spotify:${m[1].toLowerCase()}:${m[2]}` } : null; }
/** What may be saved or played: a Spotify link, a web link, or an app's name. */
export function cleanLink(text) {
  const t = tidy(text, 500);
  if (!t) throw new Error('Paste a link: a Spotify playlist, a YouTube video or playlist, or an app’s name.');
  const s = spotifyLink(t);
  if (s) return s.uri;
  if (/^https?:\/\//i.test(t)) { const u = new URL(t); if (u.username || u.password) throw new Error('That link can’t be used.'); return u.href; }
  if (/^[a-z][a-z0-9+.-]*:/i.test(t)) throw new Error('Only Spotify and web links work here.');
  return t.slice(0, 60);
}
const flat = (t) => String(t ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\b(?:my|the|playlist|music|mix|songs?)\b/g, ' ').replace(/\s+/g, ' ').trim();
export function findSaved(list, name) { const k = flat(name); if (!k) return null; return list.find((x) => flat(x.name) === k) ?? list.find((x) => k.length > 2 && flat(x.name).startsWith(k)) ?? null; }
export function saveMusic(list, { id, name, link }) {
  const n = tidy(name, 60); if (!n) throw new Error('Give it a name to say, like “gym”.');
  const l = cleanLink(link), old = list.find((x) => x.id === id) ?? list.find((x) => flat(x.name) === flat(n));
  if (!old && list.length >= 60) throw new Error('That’s 60 saved already. Remove one first.');
  return old ? list.map((x) => (x === old ? { ...x, name: n, link: l } : x)) : [...list, { id: `p${randomBytes(3).toString('hex')}`, name: n, link: l }];
}

/** The big play button of a page in a music app: the largest one called Play that isn't in the bar along the bottom. */
export function playButton(controls, [x, y, w, h]) {
  return controls.filter((c) => /button/i.test(c.role ?? '') && /^(?:play|shuffle play)\b/i.test((c.label ?? '').trim()) && !c.offscreen && Array.isArray(c.bounds) && c.bounds[1] + c.bounds[3] / 2 < y + h * 0.86 && c.bounds[1] > y && c.bounds[0] >= x && c.bounds[0] < x + w)
    .sort((a, b) => b.bounds[2] * b.bounds[3] - a.bounds[2] * a.bounds[3] || a.bounds[1] - b.bounds[1])[0] ?? null;
}
export const songText = (n) => (n?.title ? `${n.title}${n.artist ? ` by ${n.artist}` : ''}` : '');
/** The few words said back for an order. */
export function musicLine(o, r) {
  if (o.word === 'status') { const p = r.players?.find((x) => x.playing) ?? r.players?.[0]; return p && songText(p) ? `${p.playing ? '' : 'Paused: '}${songText(p)}.` : 'Nothing is playing, sir.'; }
  if (o.word === 'volume') return o.level === 'mute' ? `${o.app ? cap(o.app) : 'Sound'} off.` : o.level === 'unmute' ? 'Sound on.' : `${o.app ? `${cap(o.app)} at` : 'Volume'} ${r.volume}.`;
  if (o.word === 'pause') return r.quiet ? 'Nothing was playing.' : 'Paused.';
  return songText(r.now) ? `${songText(r.now)}.` : 'Playing.';
}
const cap = (s) => s.replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\bGx\b/, 'GX').replace('Youtube', 'YouTube');
