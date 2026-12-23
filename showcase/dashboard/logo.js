// The Borman Industries mark and name, drawn as shapes so they're sharp at any size and need no font.
// The mark is a B: one upright and two blades driving forward.
const MARK = 'M0 0H19V120H0ZM29 0H67L97 29L67 58H29V39H58L68 29L58 19H29ZM29 62H67L97 91L67 120H29V101H58L68 91L58 81H29Z';
// The name's letters, as centre lines on a 100-high grid (drawn 19 thick, corners cut).
const L = {
  B: [84, 'M9.5 9.5H60L74 23V37L62 50L74 63V77L60 90.5H9.5ZM9.5 50H62'], O: [92, 'M24 9.5H68L82.5 24V76L68 90.5H24L9.5 76V24Z'], R: [86, 'M9.5 100V9.5H62L76 23V46L62 59H27M48 59L78 100'],
  M: [108, 'M9.5 100V9.5H22L54 56L86 9.5H98.5V100'], A: [96, 'M9.5 100V32L32 9.5H64L86.5 32V100M27 66H69'], N: [94, 'M9.5 100V9.5H20L74 90.5H84.5V0'],
};
const word = (text, gap = 15) => { let x = 0, d = ''; for (const c of text) { d += `<path d="${L[c][1]}" transform="translate(${x} 0)"/>`; x += L[c][0] + gap; } return { d, w: x - gap }; };

export const markSVG = (cls = '') => `<svg class="${cls}" viewBox="0 0 97 120" aria-hidden="true"><path d="${MARK}" fill="currentColor"/></svg>`;
/** The mark and the name side by side. */
export function logoSVG(cls = '') {
  const w = word('BORMAN');
  return `<svg class="${cls}" viewBox="0 0 ${w.w + 136} 120" role="img" aria-label="Borman Industries"><path d="${MARK}" fill="currentColor"/>
    <g transform="translate(130 0) scale(1 .76)" fill="none" stroke="currentColor" stroke-width="19" stroke-miterlimit="4">${w.d}</g>
    <text x="130" y="118" fill="currentColor" font-family="Inter, Segoe UI, Helvetica, Arial, sans-serif" font-size="27" font-weight="600" textLength="${w.w}" lengthAdjust="spacing" opacity=".82">INDUSTRIES</text></svg>`;
}
