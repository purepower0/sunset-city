// Our own poster lettering, drawn as SVG: a heavy condensed capital alphabet used for the logo, names and titles.
// Each glyph is 100 tall: w = width, s = centre-line paths (20 thick), p = filled polygons.
const C = 14; // corner radius of the centre line
const box = (w) => `M10 ${10 + C}Q10 10 ${10 + C} 10H${w - 10 - C}Q${w - 10} 10 ${w - 10} ${10 + C}V${90 - C}Q${w - 10} 90 ${w - 10 - C} 90H${10 + C}Q10 90 10 ${90 - C}Z`;
const G = {
  A: { w: 52, s: 'M10 100V24Q10 10 24 10H28Q42 10 42 24V100M10 62H42' },
  B: { w: 52, s: 'M10 0V100M10 10H28Q41 10 41 23V36Q41 49 29 49H10M28 49Q42 49 42 62V77Q42 90 28 90H10' },
  C: { w: 50, s: 'M40 36V24Q40 10 26 10H24Q10 10 10 24V76Q10 90 24 90H26Q40 90 40 76V64' },
  D: { w: 52, s: 'M10 0V100M10 10H28Q42 10 42 24V76Q42 90 28 90H10' },
  E: { w: 42, s: 'M10 0V100M10 10H42M10 50H37M10 90H42' },
  F: { w: 41, s: 'M10 0V100M10 10H41M10 52H36' },
  G: { w: 52, s: 'M42 34V24Q42 10 28 10H24Q10 10 10 24V76Q10 90 24 90H28Q42 90 42 76V56H25' },
  H: { w: 52, s: 'M10 0V100M42 0V100M10 50H42' },
  I: { w: 20, s: 'M10 0V100' },
  J: { w: 46, s: 'M36 0V76Q36 90 23 90Q10 90 10 76V64' },
  K: { w: 54, s: 'M10 0V100', p: ['20,38 32,0 53,0 38,47 55,100 33,100 24,68 20,76'] },
  L: { w: 41, s: 'M10 0V100M10 90H41' },
  M: { w: 68, p: ['0,0 22,0 34,50 46,0 68,0 68,100 49,100 49,46 40,86 28,86 19,46 19,100 0,100'] },
  N: { w: 54, p: ['0,0 20,0 35,52 35,0 54,0 54,100 34,100 19,48 19,100 0,100'] },
  O: { w: 52, s: box(52) },
  P: { w: 51, s: 'M10 0V100M10 10H27Q41 10 41 24V42Q41 56 27 56H10' },
  Q: { w: 52, s: box(52), p: ['26,70 42,70 56,108 38,108'] },
  R: { w: 53, s: 'M10 0V100M10 10H28Q42 10 42 24V40Q42 54 28 54H10', p: ['20,52 40,50 54,100 33,100'] },
  S: { w: 50, s: 'M40 34V24Q40 10 26 10H24Q10 10 10 24V32Q10 41 18 45L32 54Q40 59 40 68V76Q40 90 26 90H24Q10 90 10 76V66' },
  T: { w: 48, s: 'M0 10H48M24 0V100' },
  U: { w: 52, s: 'M10 0V76Q10 90 24 90H28Q42 90 42 76V0' },
  V: { w: 54, p: ['0,0 20,0 27,64 34,0 54,0 39,100 15,100'] },
  W: { w: 78, p: ['0,0 19,0 25,60 31,6 47,6 53,60 59,0 78,0 66,100 46,100 39,50 32,100 12,100'] },
  X: { w: 54, p: ['0,0 21,0 27,28 33,0 54,0 39,49 54,100 33,100 27,70 21,100 0,100 15,49'] },
  Y: { w: 52, p: ['0,0 20,0 26,36 32,0 52,0 36,62 36,100 16,100 16,62'] },
  Z: { w: 46, p: ['2,0 45,0 45,18 22,80 45,80 45,100 0,100 0,82 23,20 2,20'] },
  0: { w: 50, s: box(50) },
  1: { w: 32, s: 'M22 0V100', p: ['0,12 14,0 14,22 0,30'] },
  2: { w: 48, s: 'M10 34V24Q10 10 24 10Q38 10 38 24V34Q38 44 32 54L12 90H48' },
  3: { w: 49, s: 'M10 30V24Q10 10 24 10Q38 10 38 23V36Q38 49 24 49M24 49Q39 49 39 63V76Q39 90 24 90Q10 90 10 76V68' },
  4: { w: 52, s: 'M36 0V100', p: ['22,0 40,0 20,62 52,62 52,80 0,80 0,64'] },
  5: { w: 48, s: 'M44 10H12V46H24Q38 46 38 60V76Q38 90 24 90Q10 90 10 76V68' },
  6: { w: 50, s: 'M40 30V24Q40 10 25 10Q10 10 10 24V76Q10 90 25 90Q40 90 40 76V62Q40 48 26 48Q16 48 10 56' },
  7: { w: 45, p: ['0,0 45,0 45,18 28,100 7,100 24,20 0,20'] },
  8: { w: 50, s: 'M25 10Q38 10 38 23V36Q38 49 25 49Q12 49 12 36V23Q12 10 25 10ZM25 49Q40 49 40 63V76Q40 90 25 90Q10 90 10 76V63Q10 49 25 49Z' },
  9: { w: 50, s: 'M10 70V76Q10 90 25 90Q40 90 40 76V24Q40 10 25 10Q10 10 10 24V38Q10 52 24 52Q34 52 40 44' },
  $: { w: 50, s: 'M40 34V24Q40 10 26 10H24Q10 10 10 24V32Q10 41 18 45L32 54Q40 59 40 68V76Q40 90 26 90H24Q10 90 10 76V66', p: ['20,-9 30,-9 30,4 20,4', '20,96 30,96 30,109 20,109'] },
  ',': { w: 18, p: ['0,80 18,80 18,98 8,116 0,116 5,100 0,100'] },
  '.': { w: 18, p: ['0,80 18,80 18,100 0,100'] },
  "'": { w: 16, p: ['0,0 16,0 12,34 3,34'] },
  '-': { w: 30, p: ['2,42 28,42 28,60 2,60'] },
  ':': { w: 18, p: ['0,22 18,22 18,42 0,42', '0,72 18,72 18,92 0,92'] },
  '!': { w: 20, p: ['0,0 20,0 17,68 3,68', '1,80 19,80 19,100 1,100'] },
  '&': { w: 20, p: [] }, ' ': { w: 22, p: [] },
};
const GAP = 7;

export function measure(text) { let x = 0; for (const ch of text.toUpperCase()) x += (G[ch] || G[' ']).w + GAP; return Math.max(0, x - GAP); }

// the raw shapes for a word, at (x, y) in a 100-tall line; stroke and fill both use `paint`
export function glyphs(text, paint = 'currentColor', x = 0, y = 0) {
  let out = '', cx = x;
  for (const ch of text.toUpperCase()) {
    const g = G[ch] || G[' '];
    out += `<g transform="translate(${cx.toFixed(1)} ${y})">`;
    if (g.s) out += `<path d="${g.s}" fill="none" stroke="${paint}" stroke-width="20"/>`;
    for (const p of g.p || []) out += `<polygon points="${p}" fill="${paint}"/>`;
    out += '</g>'; cx += g.w + GAP;
  }
  return out;
}

// a whole word or title as an inline SVG that scales with the CSS height you give it
export function title(text, { slant = 9, cls = 'ltr' } = {}) {
  const w = measure(text), k = Math.tan(slant * Math.PI / 180) * 100;
  return `<svg class="${cls}" viewBox="-2 -2 ${(w + k + 6).toFixed(0)} 104" role="img" aria-label="${text}" preserveAspectRatio="xMinYMid meet"><g transform="translate(${k.toFixed(1)} 0) skewX(${-slant})">${glyphs(text)}</g></svg>`;
}

// the SUNSET CITY logo: two stacked words on a setting sun
export function logo() {
  const a = measure('SUNSET'), b = measure('CITY'), k2 = 1.34, W = 470;
  const ax = (W - a * 1.2) / 2 + 14, bx = (W - b * k2) / 2 + 4;
  const words = (paint, dx, dy) => `<g transform="translate(${dx} ${dy}) skewX(-9)"><g transform="translate(${ax + 12} 92) scale(1.2)">${glyphs('SUNSET', paint)}</g><g transform="translate(${bx + 36} 224) scale(${k2})">${glyphs('CITY', paint)}</g></g>`;
  const stripes = [0, 1, 2, 3, 4, 5].map((i) => `<rect x="0" y="${176 + i * 23}" width="${W}" height="${3 + i * 2.1}" fill="#000"/>`).join('');
  return `<svg class="logo" viewBox="0 -14 ${W} 400" role="img" aria-label="Sunset City"><defs>
    <linearGradient id="lg-t" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="100"><stop offset="0" stop-color="#fffaf0"/><stop offset=".55" stop-color="#fff0cf"/><stop offset="1" stop-color="#ffd58a"/></linearGradient>
    <linearGradient id="lg-s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe27a"/><stop offset=".5" stop-color="#ff8b4a"/><stop offset="1" stop-color="#e0356f"/></linearGradient>
    <mask id="lg-m"><rect x="0" y="-14" width="${W}" height="400" fill="#fff"/>${stripes}</mask></defs>
    <circle cx="${W / 2}" cy="186" r="178" fill="url(#lg-s)" mask="url(#lg-m)"/>
    ${words('#3a0f35', 7, 8)}${words('#3a0f35', 3.5, 4)}${words('url(#lg-t)', 0, 0)}</svg>`;
}
