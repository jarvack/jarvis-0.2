// What he calls the person he works for: a list of their own ("sir", "Jack", "boss"), taken in turn so it isn't the same
// one every time. Lines written into the app say "sir"; this puts the next one in its place, or takes it out when the
// list is empty. Only a "sir" set off by a comma counts, so Sir Isaac Newton keeps his.
export const DEFAULT_CALLS = ['sir'];
const tidy = (v) => String(v ?? '').replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}'. -]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 24);
/** A list as it's saved: no repeats, at most 8. Empty is allowed: then he calls them nothing. */
export function cleanCalls(list) {
  const out = []; for (const x of Array.isArray(list) ? list : []) { const t = tidy(x); if (t.length > 1 && /\p{L}/u.test(t) && !out.some((o) => o.toLowerCase() === t.toLowerCase())) out.push(t); }
  return out.slice(0, 8);
}
export const calls = (config) => (Array.isArray(config?.callMe) ? config.callMe : DEFAULT_CALLS);
/** → a function that puts the right name into a line, going round the list. */
export function createAddress(list) {
  let i = 0;
  return (text) => {
    const s = String(text ?? ''); if (!/, sir\b/.test(s)) return s;
    const l = list(); if (!l.length) return s.replace(/, sir\b/g, '');
    const name = l[i++ % l.length]; return s.replace(/, sir\b/g, `, ${name}`);
  };
}
/** For the AI's instructions. */
export function callsLine(list) {
  if (!list.length) return 'Don’t call them sir or by any title.';
  return `Call them ${list.length === 1 ? list[0] : `${list.slice(0, -1).join(', ')} or ${list.at(-1)}, varying which`} (not in every line).`;
}
/** "Call me boss" → 'boss', or null. */
export function callCommand(t) {
  const m = /^(?:from now on |you can |you may |just |start )*(?:call|calling) me ([\p{L}][\p{L}\p{N}'. -]{1,23}?)(?: from now on| instead| too| as well)?$/u.exec(String(t ?? ''));
  return m && !/^(?:a|an|the|when|if|at|in|on|back|later|tomorrow|tonight|maybe|by|what|whatever|something|anything|crazy|out|for|as|after|before|again|and|now)\b/.test(m[1]) ? m[1] : null;
}
