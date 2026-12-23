// What Claude costs, from the token counts in usage.jsonl and Anthropic's list prices (USD per million tokens, from
// platform.claude.com/docs/en/about-claude/pricing, December 2026). An estimate: side calls (learning, sorting mail),
// web searches ($10 per 1,000) and voice (Fish Audio bills separately) aren't in it. On a Claude subscription nothing
// is billed per token, and this is what it would have cost.
export const PRICES = [
  // [model id starts with, input, cache write (5 min), cache read, output]
  ['claude-fable-5-2-fast', 16, 20, 0.4, 80], ['claude-opus-5-6-fast', 8, 10, 0.4, 40], ['claude-opus-5-5-fast', 8, 10, 0.4, 40],
  ['claude-fable-5-2', 8, 10, 0.2, 40], ['claude-fable-5-1', 10, 12.5, 0.25, 50], ['claude-fable-5', 10, 12.5, 1, 50],
  ['claude-opus-5-6', 4, 5, 0.2, 20], ['claude-opus-5-5', 4, 5, 0.2, 20], ['claude-opus-5', 5, 6.25, 0.5, 25], ['claude-opus-4', 5, 6.25, 0.5, 25],
  ['claude-sonnet-5-6', 2, 2.5, 0.1, 10], ['claude-sonnet-5-5', 2, 2.5, 0.1, 10], ['claude-sonnet-5', 2, 2.5, 0.2, 10], ['claude-sonnet-4', 3, 3.75, 0.3, 15],
  ['claude-haiku-5-5', 0.1, 0.125, 0.01, 0.5], ['claude-haiku-4-5', 1, 1.25, 0.1, 5],
];
/** Dollars for one usage record, or null for a model with no price here (not Claude, or newer than this list). */
export function costOf({ model = '', in: input = 0, cacheRead = 0, cacheWrite = 0, out = 0 } = {}) {
  const p = PRICES.find(([id]) => String(model).startsWith(id));
  return p ? (input * p[1] + cacheWrite * p[2] + cacheRead * p[3] + out * p[4]) / 1e6 : null;
}
/** Whether today's spending has reached the daily cap (0 or none: no cap). */
export const overCap = (today, cap) => Number(cap) > 0 && today >= Number(cap);
export const dollars = (n) => (n > 0 && n < 0.01 ? 'under 1¢' : n < 1 ? `${Math.round(n * 100)}¢` : `$${n.toFixed(2)}`);
