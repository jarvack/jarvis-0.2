// The sarcasm meter (dashboard → Settings, or "set your sarcasm to 70"): how much of it is in what he says. Only how he
// says things: what he does, and the facts, are the same at any setting.
export const WIT = 35; // where he starts: dry, now and then

const HOW = [
  [5, 'none', 'None: sincere and straight, no irony or teasing at all.'],
  [30, 'a trace', 'Mostly straight, a dry remark now and then.'],
  [55, 'dry', 'Understated irony in many replies.'],
  [80, 'sharp', 'In most replies. Tease them about dodged work, silly questions and their own excuses, deadpan.'],
  [100, 'merciless', 'In nearly every reply, quick and deadpan, mock admiration and theatrical suffering at being asked. Roast what they do, never who they are.'],
];
const band = (n) => HOW.find(([to]) => n <= to) ?? HOW.at(-1);
export const witWord = (n) => band(n)[1];

/** For the personality line of the prompt. */
export function witLine(n = WIT) {
  const line = band(n)[2];
  return `Sarcasm ${n}/100. ${line}${n > 5 ? ' Drop it when they’re upset, and in writing for others.' : ''}`;
}

const WORDS = { off: 0, zero: 0, none: 0, low: 20, normal: WIT, medium: 50, half: 50, high: 75, max: 100, maximum: 100, full: 100 };
/** "Set your sarcasm to 70", "sarcasm off", "more sarcasm", "be less sarcastic" → a number, or null. now: where it is. */
export function witCommand(t, now = WIT) {
  let m = /^(?:(?:set|turn|put|change|bring) )?(?:your |the )?sarcasm(?: (?:level|meter|setting))?(?: (?:up|down))?(?: to| at)? (\d{1,3}|off|zero|none|low|normal|medium|half|high|max|maximum|full)(?: percent)?$/.exec(t);
  if (m) return Math.min(100, WORDS[m[1]] ?? Number(m[1]));
  m = /^(?:(?:be|get) )?(?:a (?:bit|little) )?(more|less) (?:sarcasm|sarcastic)(?: please)?$|^turn (?:your |the )?sarcasm (up|down)$|^turn (up|down) (?:your |the )?sarcasm$/.exec(t);
  if (m) return Math.max(0, Math.min(100, now + (['more', 'up'].includes(m[1] ?? m[2] ?? m[3]) ? 20 : -20)));
  return /^(?:stop being|don't be|no more) (?:so )?(?:sarcastic|sarcasm)$/.test(t) ? 0 : null;
}
