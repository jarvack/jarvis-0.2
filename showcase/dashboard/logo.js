// Borman Industries' two logos, drawn as shapes so they're sharp at any size and need no font.
// The mini B: one upright and two blades driving forward. The full name: wide letters cut at the same angle, over one long
// straight line that starts square under the B and runs out to a point past the N.
const MARK = 'M0 0H19V120H0ZM29 0H67L97 29L67 58H29V39H58L68 29L58 19H29ZM29 62H67L97 91L67 120H29V101H58L68 91L58 81H29Z';
// Letters on an 80-high grid, 15 thick: [width, path].
const L = {
  B: [106, 'M0 0H88L104 16V31L95 40L104 49V64L88 80H0V32.500H84L89 28V19L84 15H0ZM15 47.500V65H84L89 61V52L84 47.500Z'],
  O: [112, 'M16 0H112V64L96 80H0V16ZM21 15L15 21V65H91L97 59V15Z'],
  R: [108, 'M0 0H90L106 16V36L92 50H72L106 80H84L51 50H15V80H0V35H85L91 30V20L85 15H0Z'],
  M: [126, 'M0 80V0H17L63 42L109 0H126V80H111V20L63 63L15 20V80Z'],
  A: [122, 'M0 80L52 0H70L122 80H104L89 57H40L49 43H80L61 14L18 80Z'],
  N: [112, 'M0 80V0H17L97 59V0H112V80H95L15 21V80Z'],
};
const S = { I: [12, 'M0 0H9V40H0Z'], N: [44, 'M0 40V0H10L32 25V0H41V40H31L9 15V40Z'], D: [43, 'M0 0H31L41 10V30L31 40H0ZM9 8.500V31.500H28L32 27V13L28 8.500Z'], U: [43, 'M0 0H9V31.500H32V0H41V31L32 40H9L0 31Z'], S: [42, 'M9 0H40V8.500H12L9 11V13L12 15.500H31L40 24V31L31 40H0V31.500H28L31 29V26L28 24H9L0 15.500V9Z'], T: [42, 'M0 0H40V8.500H24.500V40H15.500V8.500H0Z'], R: [43, 'M0 0H31L41 10V19L34 26L41 40H31L24 27H9V40H0V18.500H28L32 15V12L28 8.500H0Z'], E: [38, 'M0 0H36V8.500H9V15.500H32V24H9V31.500H36V40H0Z'] };
const word = (set, text, gap) => { let x = 0, d = ''; for (const c of text) { d += `<path d="${set[c][1]}" transform="translate(${x} 0)"/>`; x += set[c][0] + gap; } return { d, w: x - gap }; };

export const markSVG = () => `<svg viewBox="0 0 97 120" aria-hidden="true"><path d="${MARK}" fill="currentColor"/></svg>`;
/** The full name. */
export function wordSVG() {
  const a = word(L, 'BORMAN', 17), b = word(S, 'INDUSTRIES', 15), k = 0.62, W = a.w + 74, by = 118;
  return `<svg viewBox="0 0 ${W} ${by + 40 * k}" role="img" aria-label="Borman Industries" fill="currentColor" fill-rule="evenodd">${a.d}<path class="line" d="M0 93H${W}L${W - 62} 101H0Z"/><g transform="translate(${a.w - b.w * k} ${by - 1}) scale(${k})">${b.d}</g></svg>`;
}
