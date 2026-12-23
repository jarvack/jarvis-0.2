// How long a hands-free take waits in silence before it counts as finished. The user types the number of seconds
// (panel → Listening → "Wait after I speak"); the voice helper clamps it again (voice-win/src/main.rs).
export const DEFAULT_PAUSE = 1.5;
export const MIN_PAUSE = 0.3;
export const MAX_PAUSE = 30;

/** A saved value → seconds to use. Anything missing or broken is the default. */
export function pauseSeconds(v) {
  const n = Number(v);
  if (v == null || v === '' || !Number.isFinite(n)) return DEFAULT_PAUSE;
  return Math.min(MAX_PAUSE, Math.max(MIN_PAUSE, Math.round(n * 10) / 10));
}

/** Typed text → { ok: true, seconds } or { ok: false, why }. "2", "2s", "1.5 seconds" and "2,5" all work. */
export function cleanPause(raw) {
  const t = String(raw ?? '').trim().toLowerCase().replace(',', '.').replace(/\s*(seconds?|secs?|s)$/, '');
  if (!t) return { ok: false, why: 'Type a number of seconds, like 1.5.' };
  const n = Number(t);
  if (!Number.isFinite(n)) return { ok: false, why: 'Type a number of seconds, like 1.5.' };
  if (n < MIN_PAUSE) return { ok: false, why: `${MIN_PAUSE} seconds is the shortest. Anything quicker cuts you off mid-word.` };
  if (n > MAX_PAUSE) return { ok: false, why: `${MAX_PAUSE} seconds is the longest.` };
  return { ok: true, seconds: Math.round(n * 10) / 10 };
}
