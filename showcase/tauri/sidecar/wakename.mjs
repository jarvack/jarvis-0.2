// The names he wakes to, chosen by the user ("Hey Jarvis", "Hey Friday"), and whole phrases ("wake up buddy"). The voice helper (voice/main.swift, WakeWord.setName) applies
// the same rule; this one turns a typed name into one to save, or says why not, before it gets that far.
export const DEFAULT_WAKE_NAME = 'Jarvis';
// Words people say all the time: as a wake name, "Hey there"-style chatter would wake Jarvis.
const COMMON = new Set(['hello', 'there', 'okay', 'yeah', 'thanks', 'sorry', 'right', 'what', 'this', 'that', 'with', 'have',
  'just', 'like', 'about', 'would', 'could', 'really', 'maybe', 'guys', 'everyone', 'everybody', 'buddy', 'listen', 'look',
  'siri', 'alexa', 'google']);

/** Typed text → { ok: true, name } (name '' means back to Jarvis) or { ok: false, why }. */
export function cleanWakeName(raw) {
  const t = String(raw ?? '').trim().replace(/^(hey|hi)[\s,]+/i, '');
  if (!t || /^jarvis$/i.test(t)) return { ok: true, name: '' };
  if (/\s/.test(t)) return { ok: false, why: 'Just one word, please, like Jarvis.' };
  const w = t.replace(/[^\p{L}]/gu, '');
  if (w.length !== t.length) return { ok: false, why: 'Letters only, please.' };
  if (w.length < 4) return { ok: false, why: 'At least 4 letters, so it isn\'t heard by mistake.' };
  if (w.length > 20) return { ok: false, why: 'That\'s a bit long. 20 letters at most.' };
  if (COMMON.has(w.toLowerCase())) return { ok: false, why: `"${w}" comes up in everyday talk (or wakes another assistant), so I'd wake by mistake. Pick a name.` };
  return { ok: true, name: w[0].toUpperCase() + w.slice(1).toLowerCase() };
}

const FILLER = new Set(['is', 'it', 'the', 'a', 'an', 'you', 'me', 'i', 'and', 'or', 'to', 'of', 'in', 'on', 'so', 'do', 'are', 'was', 'we', 'he', 'she', 'they', 'my', 'your', 'how', 'who', 'why', 'when', 'where', 'not', 'no', 'yes']);
/** One name, or a phrase of two to five words. → like cleanWakeName. */
export function cleanWake(raw) {
  const t = String(raw ?? '').replace(/[’‘]/g, "'").trim().replace(/^(?:hey|hi)[\s,]+/i, '').replace(/[.,!?]+$/, '').replace(/[\s,]+/g, ' ');
  if (!t) return { ok: false, why: 'Type a name first.' };
  if (!t.includes(' ')) { const r = cleanWakeName(t); return r.ok ? { ok: true, name: r.name || DEFAULT_WAKE_NAME } : r; }
  const words = t.split(' ');
  if (words.length > 5) return { ok: false, why: 'Five words at most.' };
  if (!/^[\p{L}' ]+$/u.test(t)) return { ok: false, why: 'Letters only, please.' };
  if (t.replace(/[^\p{L}]/gu, '').length < 7 || words.every((w) => COMMON.has(w.toLowerCase()) || FILLER.has(w.toLowerCase()))) return { ok: false, why: `“${t}” is too easy to say by accident. Make it a little longer.` };
  return { ok: true, name: t[0].toUpperCase() + t.slice(1, 60) };
}
/** A list as it's saved: no repeats, at most 10, never empty. */
export function cleanWakes(list) {
  const out = []; for (const x of Array.isArray(list) ? list : []) { const r = cleanWake(x); if (r.ok && !out.some((o) => o.toLowerCase() === r.name.toLowerCase())) out.push(r.name); }
  return out.length ? out.slice(0, 10) : [DEFAULT_WAKE_NAME];
}
export const wakeNames = (config) => (config?.wakeNames?.length ? config.wakeNames : [config?.wakeName || DEFAULT_WAKE_NAME]);
export const wakeName = (config) => wakeNames(config)[0];
/** What to say to wake him: "Hey Jarvis", or a phrase as it is. */
export const wakeSay = (n) => (n.includes(' ') ? n : `Hey ${n}`);
