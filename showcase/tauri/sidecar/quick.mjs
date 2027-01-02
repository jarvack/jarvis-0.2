// Things done the moment they're said, without asking the AI first: windows ("minimize Opera GX", "put Discord on the
// left"), the dashboard, music and volume (music.mjs), modes (modes.mjs), the world view (world.mjs), what's under the
// mouse, and stop. Only whole, plain commands count; anything longer goes to the AI as usual, and so
// does a window command when no such window is open.
import { witCommand } from './wit.mjs';
import { checkCommand } from './checks.mjs';
import { callCommand } from './address.mjs';
import { filmCommand } from './films.mjs';
import { lightCommand } from './kasa.mjs';
import { modeCommand } from './modes.mjs';
import { musicCommand } from './music.mjs';
import { protectCommand } from './protect.mjs';
import { worldCommand } from './world.mjs';

const clean = (t) => String(t ?? '').toLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}' .+-]+/gu, ' ').replace(/\.(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
const FRONT = /^(?:(?:hey|ok|okay|yo|alright|so|um|uh)\s+)*(?:jarvis\s+)?(?:(?:can|could|would|will) you\s+)?(?:please\s+)?(?:just\s+)?(?:go ahead and\s+)?/;
const BACK = /(?:\s+(?:please|for me|now|right now|real quick|quickly|sir|jarvis|thanks|thank you))+$/;
export const plain = (t) => clean(t).replace(FRONT, '').replace(BACK, '').trim();

const VERBS = [
  [/^(?:minimi[sz]e|hide|put away|put down) (.+)$/, 'minimize'],
  [/^(?:maximi[sz]e|full ?screen|make) (.+?)(?: (?:full ?screen|bigger|maximi[sz]ed))?$/, 'maximize'],
  [/^(?:restore|unminimi[sz]e|bring back) (.+)$/, 'restore'],
  [/^(?:close|quit|exit|close out(?: of)?|shut(?: down)?|kill) (.+)$/, 'close'],
  [/^(?:switch (?:over )?to|go to|bring up|pull up|focus(?: on)?|show me|jump to|change to|swap to) (.+)$/, 'focus'],
  [/^(?:keep|pin) (.+?) on top$/, 'pin'],
  [/^(?:unpin|stop pinning) (.+)$/, 'unpin'],
];
const SIDE = { left: 'left', right: 'right', top: 'top', bottom: 'bottom', middle: 'center', center: 'center', centre: 'center', 'top left': 'top_left', 'top right': 'top_right', 'bottom left': 'bottom_left', 'bottom right': 'bottom_right' };
const MOVE = /^(?:move|put|snap|send|throw|stick|place|drag) (.+?) (?:to|on|in|onto|over to)?\s*(?:the |my )?(top left|top right|bottom left|bottom right|left|right|top|bottom|middle|center|centre)(?: (?:side|half|corner)(?: of (?:the |my )?screen)?| of (?:the |my )?screen)?$/;
const MONITOR = /^(?:move|put|send|throw|swap) (.+?) (?:to|on|onto|over to) (?:the |my )?(?:other|second|next|2nd) (?:monitor|screen|display)$/;
const THIS = /^(?:this|it|that|this window|that window|the window|this app|the app|this one|window|current window)$/;
// Words an app's name never has: with one of them it's a request for the AI ("close the tab", "show me how to…").
const NOT_APP = /\b(?:tab|tabs|file|files|folder|account|deal|door|light|lights|how|what|why|when|where|who|and then|then|if|because|my (?:email|emails|calendar|day|list|reminders|schedule)|emails?|calendar|reminders?|list|schedule|conversation|chat|sure|a|an|some|me|you|page|website|today|tomorrow|tonight|yesterday|school|work|bed|sleep|video|song|volume|picture|map|globe)\b/;

/** "opera gx and discord" → ['opera gx', 'discord'], '' for the window in front; null when it isn't apps. */
function apps(text) {
  const out = [];
  for (let p of text.split(/\s*(?:,|\band\b|&|\bplus\b)\s*/)) {
    p = p.replace(/^(?:the|my|all(?: of)?(?: the| my)?|every)\s+/, '').replace(/\s+(?:app|window|windows|application|program|browser)$/, '').trim();
    if (!p) continue;
    if (THIS.test(p)) { out.push(''); continue; }
    if (p.split(' ').length > 4 || NOT_APP.test(p)) return null;
    out.push(p);
  }
  return out.length && out.length <= 5 ? out : null;
}

// Its own tabs, by what people call them.
export const TABS = { home: 'home', main: 'home', browser: 'browser', 'jarvis browser': 'browser', 'web browser': 'browser', calendar: 'calendar', schedule: 'calendar', lists: 'lists', list: 'lists', checks: 'checks', 'weekly checks': 'checks', workouts: 'checks', 'gym chart': 'checks', reminders: 'lists', 'to do list': 'lists', screens: 'screens', phone: 'phone', 'phone settings': 'phone', protection: 'protection', security: 'protection', antivirus: 'protection', email: 'mail', emails: 'mail', mail: 'mail', inbox: 'mail', routines: 'routines', routine: 'routines', globe: 'globe', earth: 'globe', world: 'globe', 'solar system': 'solar', planets: 'solar', space: 'solar', elements: 'elements', 'periodic table': 'elements', element: 'elements', compounds: 'elements', molecules: 'elements', map: 'map', 'town map': 'map', "god's eye view": 'world', "god's eye": 'world', 'gods eye view': 'world', 'gods eye': 'world', 'world view': 'world', satellite: 'world',
  printer: 'printer', '3d printer': 'printer', '3d printing': 'printer', '3d models': 'printer', filament: 'printer',
  school: 'school', grades: 'school', grade: 'school', 'report card': 'school', classes: 'school', homework: 'school', assignments: 'school', canvas: 'school', 'to do': 'lists', costs: 'costs', news: 'news', headlines: 'news', 'the news': 'news', edit: 'edit', editor: 'edit', 'photo editor': 'edit', 'video editor': 'edit', watch: 'watch', movies: 'watch', movie: 'watch', shows: 'watch', cost: 'costs', spending: 'costs', settings: 'settings' };

// "Explain this": what the mouse is on. "That" is left out: it's usually the last thing talked about.
const POINTED = /^(?:(?:explain|describe|define|translate|summari[sz]e|solve|check) this(?: (?:thing|button|part|word|sentence|paragraph|question|problem|equation|error|message|picture|image|graph|chart|setting|icon|page|here|to me|for me|in simple terms|simply)){0,2}|what(?:'s| is) this(?: (?:thing|button|word|error|icon|setting|symbol|graph|here))?(?: (?:here|do|for|mean))?|what does this(?: (?:button|word|error|icon|setting|symbol|sentence|thing))? (?:do|mean|say)|(?:read|help me with) this(?: (?:to me|out loud|question|problem|one))?|what am i (?:pointing at|looking at|hovering over)|what(?:'s| is) under (?:my|the) (?:mouse|cursor|pointer))$/;

/** "Search for camera lenses in my browser", "open youtube in the browser" → the Browser tab, there. Only when he names it. */
function browse(text, t) {
  if (/^(?:group|organi[sz]e|sort(?: out)?|tidy(?: up)?|clean up) (?:all )?(?:of )?(?:my |the |these )?(?:browser |open )?tabs(?: (?:into|in) groups)?$/.test(t)) return { do: 'tabs' };
  const m = /^(open|go to|pull up|bring up|search(?: up| for)?|look up|google|find) (.+?) (?:in|on|with|using) (?:the |my |your |jarvis(?:'s)? )*browser$/.exec(t); if (!m) return null;
  let what = m[2]; const i = String(text).toLowerCase().indexOf(what); if (i >= 0) what = String(text).slice(i, i + what.length);
  const site = /^(?:open|go to|pull up|bring up)$/.test(m[1]) && /^[a-z\d-]+(?: [a-z\d-]+)?$/i.test(what) && what.length < 24;
  return { do: 'dashboard', on: true, tab: 'browser', element: site ? `${what.replace(/\s+/g, '').toLowerCase()}.com` : what };
}

/** What was said → { do: 'window', action, apps } | { do: 'dashboard', … } | { do: 'stop' } | { do: 'brief' }, or null. */
export function quickCommand(text, { sarcasm, browsing = false } = {}) {
  const t = plain(text);
  if (!t || t.length > 90) return null;
  // With a page open in the browser, "this page" is that page, read by the AI (web_page), not what's under the mouse.
  if (POINTED.test(t) && !(browsing && /\b(?:page|here|to me)\b/.test(t))) return { do: 'point' };
  { const w = browse(text, t); if (w) return w; }
  if (/^(?:stop|stop talking|be quiet|quiet|shut up|hush|enough|that's enough|never ?mind|cancel|silence)$/.test(t)) return { do: 'stop' };
  if (/^(?:(?:give me|read me|do|what's) )?(?:my |the )?(?:morning |daily )?(?:briefing|brief)$|^brief me$|^catch me up$/.test(t)) return { do: 'brief' };
  if (/^(?:show (?:me )?(?:the |my )?desktop|minimi[sz]e (?:everything|all|all (?:the |my )?windows|every window)|hide everything|clear (?:the |my )?(?:screen|desktop))$/.test(t)) return { do: 'window', action: 'minimize_all', apps: [''] };
  let m = /^minimi[sz]e (?:everything|all(?: windows)?) (?:except|but)(?: for)? (.+)$/.exec(t);
  if (m) { const a = apps(m[1]); return a?.length === 1 ? { do: 'window', action: 'minimize_others', apps: a } : null; }
  // The dashboard
  if (/^(?:open|show|launch|bring up|pull up|start)(?: me)?(?: up)? (?:the |your |my )?(?:full ?screen )?dashboard$|^dashboard$/.test(t)) return { do: 'dashboard', on: true };
  if (/^(?:close|hide|exit|leave|quit|minimi[sz]e|shut) (?:the |your |my )?dashboard$/.test(t)) return { do: 'dashboard', on: false };
  m = /^(?:open|show(?: me)?|bring up|pull up|go to|switch to)(?: up)? (?:the |my )?(.+?)(?: (?:tab|page|panel|view))?(?: on (?:the |my )?dashboard)?$/.exec(t);
  if (m && Object.hasOwn(TABS, m[1])) return { do: 'dashboard', on: true, tab: TABS[m[1]] };
  if (/^(?:look at this|(?:what|who) (?:am i|do i have) (?:holding|in my hand|wearing)(?: up)?|what(?:'s| is) (?:this )?in my hand|read what i'm holding|what do you see|can you see (?:me|this)|look at me|how do i look)$/.test(t)) return { do: 'eyes' };
  if (/^(?:learn|retest|relearn|reset|train) my voice$/.test(t)) return { do: 'learn' };
  const wit = witCommand(t, sarcasm);
  if (wit != null) return { do: 'sarcasm', level: wit };
  const name = callCommand(t);
  if (name) return { do: 'callme', name: name[0].toUpperCase() + name.slice(1) };
  const more = protectCommand(t) ?? lightCommand(t) ?? modeCommand(t) ?? musicCommand(t) ?? worldCommand(t) ?? checkCommand(t) ?? filmCommand(t);
  if (more) return more;
  // "Turn off the fan": a plug by its name, when there is one (the caller knows; the AI gets the rest).
  m = /^(?:turn|switch) (on|off) (?:the |my )?([a-z0-9' ]{2,30})$|^(?:turn|switch) (?:the |my )?([a-z0-9' ]{2,30}?) (on|off)$/.exec(t);
  if (m && !/^(?:it|this|that|everything)$/.test(m[2] ?? m[3])) return { do: 'lights', on: (m[1] ?? m[4]) === 'on', name: m[2] ?? m[3], level: null, maybe: true };
  // Windows
  m = MONITOR.exec(t);
  if (m) { const a = apps(m[1]); return a ? { do: 'window', action: 'other_monitor', apps: a } : null; }
  m = MOVE.exec(t);
  if (m) { const a = apps(m[1]); return a ? { do: 'window', action: SIDE[m[2]], apps: a } : null; }
  for (const [re, action] of VERBS) {
    m = re.exec(t);
    if (!m) continue;
    if (action === 'maximize' && /^make /.test(t) && !/(?:full ?screen|bigger|maximi[sz]ed)$/.test(t)) return null;
    const a = apps(m[1]);
    return a ? { do: 'window', action, apps: a } : null;
  }
  return null;
}

const DONE = { minimize: 'Minimised', maximize: 'Maximised', restore: 'Restored', close: 'Closed', focus: 'Here is', left: 'On the left', right: 'On the right', top: 'On top', bottom: 'Along the bottom', center: 'Centred', other_monitor: 'Moved across', pin: 'Keeping on top:', unpin: 'Unpinned', top_left: 'Top left', top_right: 'Top right', bottom_left: 'Bottom left', bottom_right: 'Bottom right' };
/** A few words for what was done. */
export function quickLine(action, names) {
  if (action === 'minimize_all') return 'Desktop clear, sir.';
  if (action === 'minimize_others') return 'Everything else is out of the way.';
  const who = names.filter(Boolean).join(' and ');
  return who ? `${DONE[action] ?? 'Done'} ${who}.` : 'Done, sir.';
}
