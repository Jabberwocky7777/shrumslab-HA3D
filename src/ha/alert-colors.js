// Colours that come from an entity's attributes (the header's alerts). Ported from shrumslab-cards
// (src/lib/color.ts and named-colors.ts, same author, MIT): both cards read the same list, so keep
// the accepted forms the same. That text is not trusted and is never used itself: it is read into
// numbers here, and only those numbers go into the page.

const MAX_LENGTH = 64; // the longest real colour is far shorter
const NUMBER = '(\\d{1,3}(?:\\.\\d{1,6})?)';
const SEPARATOR = '(?:\\s*,\\s*|\\s+)';
const ALPHA = '(?:\\s*[,/]\\s*(\\d?\\.\\d{1,6}|\\d{1,3})(%)?)?';
const RGB = new RegExp(`^rgba?\\(\\s*${NUMBER}${SEPARATOR}${NUMBER}${SEPARATOR}${NUMBER}${ALPHA}\\s*\\)$`);
const HSL = new RegExp(`^hsla?\\(\\s*${NUMBER}(?:deg)?${SEPARATOR}${NUMBER}%${SEPARATOR}${NUMBER}%${ALPHA}\\s*\\)$`);

function fromHex(hex) {
  const full = hex.length < 6 ? hex.replace(/./g, '$&$&') : hex;
  const [r, g, b, a = 255] = full.match(/../g).map((pair) => parseInt(pair, 16));
  return [r, g, b, a / 255];
}

function fromHsl(h, s, l) {
  const part = (n) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [part(0), part(8), part(4)];
}

/**
 * [red, green, blue (0 to 255), opacity (0 to 1)] for hex, rgb(), rgba() and hsl() with plain
 * numbers, a colour name, or [r, g, b]. Everything else is undefined.
 */
export function parseColor(value) {
  if (Array.isArray(value)) {
    const ok = value.length === 3 && value.every((n) => typeof n === 'number' && n >= 0 && n <= 255);
    return ok ? [Math.round(value[0]), Math.round(value[1]), Math.round(value[2]), 1] : undefined;
  }
  if (typeof value !== 'string' || value.length > MAX_LENGTH) return undefined;
  const text = value.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(text)?.[1] ?? NAMED_COLORS.get(text);
  if (hex) return fromHex(hex);
  const hsl = HSL.exec(text);
  const [, a, b, c, opacity, percent] = hsl ?? RGB.exec(text) ?? [];
  if (a === undefined) return undefined;
  const alpha = opacity === undefined ? 1 : Number(opacity) / (percent ? 100 : 1);
  const limit = hsl ? 100 : 255;
  if (alpha > 1 || Number(b) > limit || Number(c) > limit || (!hsl && Number(a) > limit)) return undefined;
  const rgb = hsl ? fromHsl(Number(a) % 360, Number(b) / 100, Number(c) / 100) : [a, b, c].map((n) => Math.round(Number(n)));
  return [rgb[0], rgb[1], rgb[2], alpha];
}

export const toCss = ([r, g, b, a = 1]) => (a < 1 ? `rgba(${r}, ${g}, ${b}, ${Math.round(a * 1000) / 1000})` : `rgb(${r}, ${g}, ${b})`);

/* ---------- ours: text on an alert's colour ---------- */

const DARK = [11, 15, 24];
const WHITE = [255, 255, 255];

/** WCAG relative luminance. */
function luminance([r, g, b]) {
  const [x, y, z] = [r, g, b].map((v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * x + 0.7152 * y + 0.0722 * z;
}

export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The text colour that reads best on an opaque `color`: near-black or white. */
export const textOn = (color) => (contrast(color, DARK) >= contrast(color, WHITE) ? DARK : WHITE);

/* ---------- names ---------- */

// The colour names of CSS. A fixed list: a word from outside that is not on it is not a colour.
const NAMES = `aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 black 000000 blanchedalmond ffebcd
  blue 0000ff blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 chartreuse 7fff00 chocolate d2691e coral ff7f50 cornflowerblue 6495ed
  cornsilk fff8dc crimson dc143c cyan 00ffff darkblue 00008b darkcyan 008b8b darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400 darkgrey a9a9a9
  darkkhaki bdb76b darkmagenta 8b008b darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000 darksalmon e9967a darkseagreen 8fbc8f
  darkslateblue 483d8b darkslategray 2f4f4f darkslategrey 2f4f4f darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493 deepskyblue 00bfff
  dimgray 696969 dimgrey 696969 dodgerblue 1e90ff firebrick b22222 floralwhite fffaf0 forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc
  ghostwhite f8f8ff gold ffd700 goldenrod daa520 gray 808080 green 008000 greenyellow adff2f grey 808080 honeydew f0fff0 hotpink ff69b4 indianred cd5c5c
  indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa lavenderblush fff0f5 lawngreen 7cfc00 lemonchiffon fffacd lightblue add8e6 lightcoral f08080
  lightcyan e0ffff lightgoldenrodyellow fafad2 lightgray d3d3d3 lightgreen 90ee90 lightgrey d3d3d3 lightpink ffb6c1 lightsalmon ffa07a
  lightseagreen 20b2aa lightskyblue 87cefa lightslategray 778899 lightslategrey 778899 lightsteelblue b0c4de lightyellow ffffe0 lime 00ff00
  limegreen 32cd32 linen faf0e6 magenta ff00ff maroon 800000 mediumaquamarine 66cdaa mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db
  mediumseagreen 3cb371 mediumslateblue 7b68ee mediumspringgreen 00fa9a mediumturquoise 48d1cc mediumvioletred c71585 midnightblue 191970
  mintcream f5fffa mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080 oldlace fdf5e6 olive 808000 olivedrab 6b8e23 orange ffa500
  orangered ff4500 orchid da70d6 palegoldenrod eee8aa palegreen 98fb98 paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9
  peru cd853f pink ffc0cb plum dda0dd powderblue b0e0e6 purple 800080 rebeccapurple 663399 red ff0000 rosybrown bc8f8f royalblue 4169e1
  saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 seagreen 2e8b57 seashell fff5ee sienna a0522d silver c0c0c0 skyblue 87ceeb slateblue 6a5acd
  slategray 708090 slategrey 708090 snow fffafa springgreen 00ff7f steelblue 4682b4 tan d2b48c teal 008080 thistle d8bfd8 tomato ff6347 turquoise 40e0d0
  violet ee82ee wheat f5deb3 white ffffff whitesmoke f5f5f5 yellow ffff00 yellowgreen 9acd32`.split(/\s+/);

/** Name → six hex digits. A Map, so words such as "constructor" find nothing. */
const NAMED_COLORS = new Map(NAMES.flatMap((name, i) => (i % 2 ? [] : [[name, NAMES[i + 1]]])));
