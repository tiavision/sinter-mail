// Values: each declaration checked against its property's grammar and re-serialized from its tokens, or
// dropped. Shorthands are expanded here into the longhands the cascade keeps (sinter/tags.ts,
// PROPERTIES), so a later longhand and an earlier shorthand meet in one place, in declaration order.
//
// What is kept is a simple form of what browsers accept: lengths in absolute and font-relative units,
// percentages, colours, keywords, font lists. Not kept: viewport units (the email's box is not the
// viewport), math functions, `var()`, `env()`, `attr()`, images and any other function, negative margins
// (an email must not reach outside its box over the app: a small negative margin-bottom is tracked here, and
// index.ts, finish, writes it as 0 or as the vertical-align that lowers an image as far), vendor-prefixed
// properties. A kept value
// never contains a backslash or a function the runtime refuses: strings are re-quoted from their decoded
// characters, and the only functions written are rgb(), rgba(), hsl() and hsla() with numbers in them.
import type { Property } from '../sinter.types.js';
import { parseComponents, type CV, type Func } from './tokenize.js';

/**
 * What the cascade tracks: the kept properties, the longhands of the two kept properties that are
 * shorthands in CSS (`text-decoration`, `overflow`), joined back when the element's style is written, and
 * `color-scheme`, read on the email's `<html>` and `<body>` (the schemes it is written for) and never kept.
 */
export type Longhand =
  | Exclude<Property, 'text-decoration' | 'overflow'>
  | 'text-decoration-line' | 'text-decoration-style' | 'text-decoration-color'
  | 'overflow-x' | 'overflow-y'
  | 'color-scheme'
  | BackgroundLonghand;

/**
 * The background image's longhands: cascaded as the others are, never written to a style (they are not kept
 * properties), and read by pickBackground. Their values are an internal form, not CSS: `background-image` a JSON list
 * of the layers (BgImage), the others their layers' normal forms joined by `|`.
 */
export type BackgroundLonghand = 'background-image' | 'background-position' | 'background-size' | 'background-repeat';
export const BACKGROUND_LONGHANDS: readonly BackgroundLonghand[] = ['background-image', 'background-position', 'background-size', 'background-repeat'];

export type Assignment = [Longhand, string];

const WIDE = new Set(['inherit', 'initial', 'unset']);

// ── Numbers, lengths, colours ────────────────────────────────────────────────────────────────────────

/** a number as CSS writes it: at most four decimals, no `-0` */
export function num(n: number): string {
  const r = Math.round(n * 1e4) / 1e4;
  return r === 0 ? '0' : String(r);
}

// the units kept, with their size in px for the bound on small negative values
/**
 * `o` as a table with no prototype, for the ones looked up by what the email wrote (a unit, a property's name):
 * `constructor` and `__proto__` are names an email may write, and are in none of them.
 */
const table = <T extends object>(o: T): T => Object.assign(Object.create(null), o);
const UNITS = table<Record<string, number>>({ px: 1, pt: 4 / 3, pc: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6, em: 16, rem: 16, ex: 8, ch: 8 });

interface LengthOptions {
  /** a percentage is allowed */
  pct?: boolean;
  /**
   * negative values: invalid (the default, as for widths and paddings), down to about one em ('small'),
   * or written as 0 ('clamp': valid CSS that would move the box out, as a negative margin), or kept ('any': a
   * background's position, which the layer's clip bounds)
   */
  neg?: 'small' | 'clamp' | 'any';
}

/** a length (or percentage, or unitless 0), re-serialized; null otherwise */
export function length(v: CV | undefined, o: LengthOptions = {}): string | null {
  if (!v) return null;
  if (v.t === 'number') return v.n === 0 ? '0' : null;
  let n: number;
  let unit: string;
  if (v.t === 'dimension') {
    unit = v.unit.toLowerCase();
    if (!(unit in UNITS)) return null;
    n = v.n;
  } else if (v.t === 'percentage' && o.pct) {
    unit = '%';
    n = v.n;
  } else return null;
  if (!Number.isFinite(n)) return null;
  if (n < 0) {
    if (o.neg === 'clamp') return '0';
    if (o.neg === 'any') return num(n) + unit;
    if (o.neg !== 'small') return null;
    // about one em: a heading's tightened letter-spacing, an icon nudged down, not a box moved away
    if (unit === '%' ? n < -100 : n * UNITS[unit] < -16) return null;
  }
  return num(n) + unit;
}

const NAMED = new Set(
  ('aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue ' +
    'chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey ' +
    'darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray ' +
    'darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen ' +
    'fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki ' +
    'lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen ' +
    'lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime ' +
    'limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue ' +
    'mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive ' +
    'olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum ' +
    'powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue ' +
    'slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke ' +
    'yellow yellowgreen').split(' '),
);

// system colours, the deprecated ones included: Outlook writes `windowtext` in every border
const SYSTEM = new Set(
  ('activeborder activecaption appworkspace background buttonface buttonhighlight buttonshadow buttontext captiontext graytext ' +
    'highlight highlighttext inactiveborder inactivecaption inactivecaptiontext infobackground infotext menu menutext scrollbar ' +
    'threeddarkshadow threedface threedhighlight threedlightshadow threedshadow window windowframe windowtext canvas canvastext ' +
    'linktext visitedtext activetext buttonborder field fieldtext mark marktext selecteditem selecteditemtext accentcolor accentcolortext').split(' '),
);

/** whether `name` (lowercase) is a named colour */
export const isNamedColor = (name: string): boolean => NAMED.has(name);

const isHex = (s: string) => /^[0-9a-fA-F]+$/.test(s);
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** a colour, re-serialized: a name, `#hex` (lowercase), rgb()/rgba()/hsl()/hsla() with plain numbers */
export function color(v: CV | undefined): string | null {
  if (!v) return null;
  if (v.t === 'ident') {
    const k = v.v.toLowerCase();
    return NAMED.has(k) || SYSTEM.has(k) || k === 'transparent' || k === 'currentcolor' ? k : null;
  }
  if (v.t === 'hash') {
    const h = v.v;
    return isHex(h) && (h.length === 3 || h.length === 4 || h.length === 6 || h.length === 8) ? '#' + h.toLowerCase() : null;
  }
  if (v.t === 'func') {
    const name = v.name.toLowerCase();
    if (name === 'rgb' || name === 'rgba') return rgb(v);
    if (name === 'hsl' || name === 'hsla') return hsl(v);
  }
  return null;
}

/** a colour function's arguments: legacy (comma-separated, 3 or 4) or modern (space-separated, `/ alpha`) */
function channels(f: Func): { legacy: boolean; c: CV[]; alpha: CV | null } | null {
  const xs = f.args.filter((x) => x.t !== 'ws');
  if (xs.some((x) => x.t === ',')) {
    // legacy: a, b, c[, alpha]
    const c: CV[] = [];
    for (let i = 0; i < xs.length; i += 2) {
      c.push(xs[i]);
      if (i + 1 < xs.length && xs[i + 1].t !== ',') return null;
    }
    if (xs.length % 2 === 0 || (c.length !== 3 && c.length !== 4)) return null;
    return { legacy: true, c: c.slice(0, 3), alpha: c[3] ?? null };
  }
  if (xs.length === 3) return { legacy: false, c: xs, alpha: null };
  if (xs.length === 5 && xs[3].t === 'delim' && xs[3].v === '/') return { legacy: false, c: xs.slice(0, 3), alpha: xs[4] };
  return null;
}

const isNone = (v: CV) => v.t === 'ident' && v.v.toLowerCase() === 'none';

function alphaOf(v: CV | null, legacy: boolean): number | null {
  if (!v) return 1;
  if (v.t === 'number' && Number.isFinite(v.n)) return clamp(v.n, 0, 1);
  if (v.t === 'percentage' && Number.isFinite(v.n)) return clamp(v.n / 100, 0, 1);
  if (!legacy && isNone(v)) return 0;
  return null;
}

function rgb(f: Func): string | null {
  const ch = channels(f);
  if (!ch) return null;
  const { legacy, c } = ch;
  // legacy syntax: all numbers or all percentages
  if (legacy && !(c.every((x) => x.t === 'number') || c.every((x) => x.t === 'percentage'))) return null;
  const out: number[] = [];
  for (const x of c) {
    if (x.t === 'number' && Number.isFinite(x.n)) out.push(clamp(x.n, 0, 255));
    else if (x.t === 'percentage' && Number.isFinite(x.n)) out.push(clamp(x.n * 2.55, 0, 255));
    else if (!legacy && isNone(x)) out.push(0);
    else return null;
  }
  const a = alphaOf(ch.alpha, legacy);
  if (a === null) return null;
  const body = out.map(num).join(', ');
  return a === 1 ? `rgb(${body})` : `rgba(${body}, ${num(a)})`;
}

const ANGLE = table<Record<string, number>>({ deg: 1, grad: 0.9, rad: 180 / Math.PI, turn: 360 });

function hsl(f: Func): string | null {
  const ch = channels(f);
  if (!ch) return null;
  const { legacy, c } = ch;
  const [h, s, l] = c;
  let hue: number;
  if (h.t === 'number' && Number.isFinite(h.n)) hue = h.n;
  else if (h.t === 'dimension' && h.unit.toLowerCase() in ANGLE && Number.isFinite(h.n)) hue = h.n * ANGLE[h.unit.toLowerCase()];
  else if (!legacy && isNone(h)) hue = 0;
  else return null;
  const pct = (x: CV): number | null => {
    if (x.t === 'percentage' && Number.isFinite(x.n)) return clamp(x.n, 0, 100);
    if (!legacy && x.t === 'number' && Number.isFinite(x.n)) return clamp(x.n, 0, 100);
    if (!legacy && isNone(x)) return 0;
    return null;
  };
  const sat = pct(s);
  const lig = pct(l);
  const a = alphaOf(ch.alpha, legacy);
  if (sat === null || lig === null || a === null) return null;
  hue = ((hue % 360) + 360) % 360;
  const body = `${num(hue)}, ${num(sat)}%, ${num(lig)}%`;
  return a === 1 ? `hsl(${body})` : `hsla(${body}, ${num(a)})`;
}

// ── Keywords ─────────────────────────────────────────────────────────────────────────────────────────

const kw = (v: CV | undefined): string | null => (v?.t === 'ident' ? v.v.toLowerCase() : null);
const oneOf = (words: string) => {
  const set = new Set(words.split(' '));
  return (v: CV | undefined) => {
    const k = kw(v);
    return k !== null && set.has(k) ? k : null;
  };
};

const BORDER_STYLE = oneOf('none hidden dotted dashed solid double groove ridge inset outset');
const BORDER_WIDTH = (v: CV | undefined) => oneOf('thin medium thick')(v) ?? length(v);
const FONT_SIZE = (v: CV | undefined) => oneOf('xx-small x-small small medium large x-large xx-large xxx-large larger smaller')(v) ?? length(v, { pct: true });
const LINE_HEIGHT = (v: CV | undefined): string | null => {
  if (kw(v) === 'normal') return 'normal';
  if (v?.t === 'number' && Number.isFinite(v.n) && v.n >= 0) return num(v.n);
  return length(v, { pct: true });
};
const FONT_WEIGHT = (v: CV | undefined): string | null => {
  const k = oneOf('normal bold bolder lighter')(v);
  if (k) return k;
  return v?.t === 'number' && v.n >= 1 && v.n <= 1000 ? num(v.n) : null;
};
const FONT_STYLE = oneOf('normal italic oblique');
const FONT_VARIANT = oneOf('normal none small-caps all-small-caps petite-caps all-petite-caps unicase titling-caps');
const OVERFLOW = oneOf('visible hidden clip scroll auto');
const SIZE_KEYWORDS = 'min-content max-content fit-content';
const box = (extra: string) => (v: CV | undefined) => oneOf(`${extra} ${SIZE_KEYWORDS}`)(v) ?? length(v, { pct: true });
const LIST_TYPES = oneOf(
  'disc circle square disclosure-open disclosure-closed decimal decimal-leading-zero lower-roman upper-roman lower-greek ' +
    'lower-alpha lower-latin upper-alpha upper-latin armenian georgian hebrew cjk-decimal cjk-ideographic hiragana katakana ' +
    'hiragana-iroha katakana-iroha arabic-indic bengali devanagari persian thai lower-armenian upper-armenian none',
);
const listType = (v: CV | undefined): string | null => (v?.t === 'string' ? quote(v.v) : LIST_TYPES(v));

/** a string re-quoted from its decoded characters; null when it cannot be written without an escape */
export function quote(s: string): string | null {
  // control characters would need an escape; text the runtime refuses is refused here first
  if (/[\u0000-\u001f\u007f\\]/.test(s) || /url\(|image\(|image-set\(/i.test(s)) return null;
  if (!s.includes('"')) return `"${s}"`;
  if (!s.includes("'")) return `'${s}'`;
  return null;
}

// the single-value longhands: each a check of the one component value
type Check = (v: CV | undefined) => string | null;

/**
 * margin-bottom: a negative length down to about one em is tracked as written, for finish (index.ts) to write
 * as 0 or as an image's vertical-align (`margin-bottom: -6px`, an icon lowered onto the middle of its line);
 * a larger one, or a negative percentage, is 0 as every negative margin is
 */
const MARGIN_BOTTOM: Check = (v) => (kw(v) === 'auto' ? 'auto' : length(v, { neg: 'small' }) ?? length(v, { pct: true, neg: 'clamp' }));

const SINGLE = table<Partial<Record<Longhand, Check>>>({
  color,
  'background-color': color,
  'font-size': FONT_SIZE,
  'font-style': FONT_STYLE,
  'font-weight': FONT_WEIGHT,
  'font-variant': FONT_VARIANT,
  'line-height': LINE_HEIGHT,
  'letter-spacing': (v) => (kw(v) === 'normal' ? 'normal' : length(v, { neg: 'small' })),
  'word-spacing': (v) => (kw(v) === 'normal' ? 'normal' : length(v, { neg: 'small' })),
  'text-align': oneOf('left right center justify start end match-parent -webkit-center -webkit-left -webkit-right'),
  'text-transform': oneOf('none capitalize uppercase lowercase full-width full-size-kana'),
  'text-indent': (v) => length(v, { pct: true, neg: 'clamp' }),
  'white-space': oneOf('normal nowrap pre pre-wrap pre-line break-spaces'),
  'vertical-align': (v) => oneOf('baseline sub super text-top text-bottom middle top bottom')(v) ?? length(v, { pct: true, neg: 'small' }),
  'word-break': oneOf('normal break-all keep-all break-word'),
  'overflow-wrap': oneOf('normal break-word anywhere'),
  width: box('auto'),
  height: box('auto'),
  'min-width': box('auto'),
  'min-height': box('auto'),
  'max-width': box('none'),
  'max-height': box('none'),
  'margin-top': (v) => (kw(v) === 'auto' ? 'auto' : length(v, { pct: true, neg: 'clamp' })),
  'margin-right': (v) => (kw(v) === 'auto' ? 'auto' : length(v, { pct: true, neg: 'clamp' })),
  'margin-bottom': MARGIN_BOTTOM,
  'margin-left': (v) => (kw(v) === 'auto' ? 'auto' : length(v, { pct: true, neg: 'clamp' })),
  'padding-top': (v) => length(v, { pct: true }),
  'padding-right': (v) => length(v, { pct: true }),
  'padding-bottom': (v) => length(v, { pct: true }),
  'padding-left': (v) => length(v, { pct: true }),
  'border-top-width': BORDER_WIDTH,
  'border-right-width': BORDER_WIDTH,
  'border-bottom-width': BORDER_WIDTH,
  'border-left-width': BORDER_WIDTH,
  'border-top-style': BORDER_STYLE,
  'border-right-style': BORDER_STYLE,
  'border-bottom-style': BORDER_STYLE,
  'border-left-style': BORDER_STYLE,
  'border-top-color': color,
  'border-right-color': color,
  'border-bottom-color': color,
  'border-left-color': color,
  'border-collapse': oneOf('collapse separate'),
  'table-layout': oneOf('auto fixed'),
  'caption-side': oneOf('top bottom'),
  display: oneOf(
    'block inline inline-block none flex inline-flex grid inline-grid list-item flow-root table inline-table table-row-group ' +
      'table-header-group table-footer-group table-row table-cell table-column-group table-column table-caption',
  ),
  'list-style-type': listType,
  'list-style-position': oneOf('inside outside'),
  opacity: (v) => (v?.t === 'number' && Number.isFinite(v.n) ? num(clamp(v.n, 0, 1)) : v?.t === 'percentage' && Number.isFinite(v.n) ? num(clamp(v.n / 100, 0, 1)) : null),
  'box-sizing': oneOf('content-box border-box'),
  float: oneOf('left right none'),
  clear: oneOf('left right both none'),
  'text-decoration-style': oneOf('solid double dotted dashed wavy'),
  'text-decoration-color': color,
  'overflow-x': OVERFLOW,
  'overflow-y': OVERFLOW,
});

const SIDES = ['top', 'right', 'bottom', 'left'] as const;
const CORNERS = ['top-left', 'top-right', 'bottom-right', 'bottom-left'] as const;

/** 1 to 4 values to top, right, bottom, left, as CSS repeats them */
function fourSides(xs: CV[], check: Check, name: (side: (typeof SIDES)[number]) => Longhand): Assignment[] | null {
  if (xs.length < 1 || xs.length > 4) return null;
  const vs: string[] = [];
  for (const x of xs) {
    const v = check(x);
    if (v === null) return null;
    vs.push(v);
  }
  const [t, r = t, b = t, l = r] = vs;
  return [[name('top'), t], [name('right'), r], [name('bottom'), b], [name('left'), l]];
}

// ── Shorthands ───────────────────────────────────────────────────────────────────────────────────────

/** the longhands each shorthand sets, for CSS-wide keywords */
const SHORTHANDS = table<Record<string, Longhand[]>>({
  margin: SIDES.map((s) => `margin-${s}` as Longhand),
  padding: SIDES.map((s) => `padding-${s}` as Longhand),
  'border-width': SIDES.map((s) => `border-${s}-width` as Longhand),
  'border-style': SIDES.map((s) => `border-${s}-style` as Longhand),
  'border-color': SIDES.map((s) => `border-${s}-color` as Longhand),
  border: SIDES.flatMap((s) => [`border-${s}-width`, `border-${s}-style`, `border-${s}-color`] as Longhand[]),
  ...Object.fromEntries(SIDES.map((s) => [`border-${s}`, [`border-${s}-width`, `border-${s}-style`, `border-${s}-color`] as Longhand[]])),
  'border-radius': CORNERS.map((c) => `border-${c}-radius` as Longhand),
  background: ['background-color', ...BACKGROUND_LONGHANDS],
  'background-image': ['background-image'],
  'background-position': ['background-position'],
  'background-size': ['background-size'],
  'background-repeat': ['background-repeat'],
  font: ['font-style', 'font-variant', 'font-weight', 'font-size', 'line-height', 'font-family'],
  'list-style': ['list-style-type', 'list-style-position'],
  overflow: ['overflow-x', 'overflow-y'],
  'text-decoration': ['text-decoration-line', 'text-decoration-style', 'text-decoration-color'],
  'text-decoration-line': ['text-decoration-line'],
  'font-family': ['font-family'],
  'border-spacing': ['border-spacing'],
  'word-wrap': ['overflow-wrap'],
  'color-scheme': ['color-scheme'],
  ...Object.fromEntries(CORNERS.map((c) => [`border-${c}-radius`, [`border-${c}-radius` as Longhand]])),
});

/**
 * The longhands a declaration sets, its value re-serialized; null when the property is not kept or the
 * value is invalid or unsafe (the declaration is then ignored, as an invalid one is by a browser).
 */
export function expand(name: string, value: CV[] | string): Assignment[] | null {
  const items = typeof value === 'string' ? parseComponents(value) : value;
  const xs = items.filter((x) => x.t !== 'ws');
  if (xs.length === 0) return null;
  const single = SINGLE[name as Longhand];
  const longhands = SHORTHANDS[name] ?? (single ? [name as Longhand] : null);
  if (!longhands) return null;
  // inherit, initial, unset: for every longhand (revert and revert-layer are not kept: they would reach
  // the page's own styles in a way the email's author did not see)
  if (xs.length === 1) {
    const k = kw(xs[0]);
    if (k !== null && WIDE.has(k)) return longhands.map((l) => [l, k]);
  }
  if (single) {
    if (xs.length !== 1) return null;
    const v = single(xs[0]);
    return v === null ? null : [[name as Longhand, v]];
  }
  switch (name) {
    case 'margin': {
      // every side checked as margin-bottom, then the other sides' negatives written as 0
      const a = fourSides(xs, MARGIN_BOTTOM, (s) => `margin-${s}` as Longhand);
      return a && a.map(([l, v]) => [l, l !== 'margin-bottom' && v[0] === '-' ? '0' : v]);
    }
    case 'padding': return fourSides(xs, SINGLE['padding-top']!, (s) => `padding-${s}` as Longhand);
    case 'border-width': return fourSides(xs, BORDER_WIDTH, (s) => `border-${s}-width` as Longhand);
    case 'border-style': return fourSides(xs, BORDER_STYLE, (s) => `border-${s}-style` as Longhand);
    case 'border-color': return fourSides(xs, color, (s) => `border-${s}-color` as Longhand);
    case 'border': return border(xs, SIDES);
    case 'border-top': return border(xs, ['top']);
    case 'border-right': return border(xs, ['right']);
    case 'border-bottom': return border(xs, ['bottom']);
    case 'border-left': return border(xs, ['left']);
    case 'border-radius': return borderRadius(xs);
    case 'border-top-left-radius': case 'border-top-right-radius': case 'border-bottom-right-radius': case 'border-bottom-left-radius': {
      const v = corner(xs);
      return v === null ? null : [[name, v]];
    }
    case 'border-spacing': {
      if (xs.length > 2) return null;
      const vs = xs.map((x) => length(x));
      return vs.includes(null) ? null : [['border-spacing', vs.join(' ')]];
    }
    case 'background': return background(items);
    case 'background-image': case 'background-position': case 'background-size': case 'background-repeat': {
      const v = backgroundList(name, xs);
      return v === null ? null : [[name, v]];
    }
    case 'font': return font(items);
    case 'font-family': {
      const v = fontFamily(items);
      return v === null ? null : [['font-family', v]];
    }
    case 'list-style': return listStyle(xs);
    case 'overflow': {
      if (xs.length > 2) return null;
      const x = OVERFLOW(xs[0]);
      const y = xs.length === 2 ? OVERFLOW(xs[1]) : x;
      return x === null || y === null ? null : [['overflow-x', x], ['overflow-y', y]];
    }
    case 'text-decoration': return textDecoration(xs, true);
    case 'text-decoration-line': return textDecoration(xs, false);
    case 'word-wrap': {
      const v = xs.length === 1 ? SINGLE['overflow-wrap']!(xs[0]) : null;
      return v === null ? null : [['overflow-wrap', v]];
    }
    case 'color-scheme': {
      const v = colorScheme(xs);
      return v === null ? null : [['color-scheme', v]];
    }
  }
  return null;
}

/**
 * `color-scheme`: `normal`, or the schemes (`light`, `dark`, names of others) with `only` before or after
 * them; written as the known schemes, `light dark` in that order, or `normal` when it names neither
 */
function colorScheme(xs: CV[]): string | null {
  const names = xs.map(kw);
  if (names.includes(null)) return null;
  if (names.length === 1 && names[0] === 'normal') return 'normal';
  if (names.includes('normal') || names.filter((n) => n === 'only').length > 1) return null;
  if (names.indexOf('only') > 0 && names.indexOf('only') < names.length - 1) return null;
  const known = (['light', 'dark'] as const).filter((s) => names.includes(s));
  if (names.filter((n) => n !== 'only').length === 0) return null;
  return known.length ? known.join(' ') : 'normal';
}

/** `border` and `border-<side>`: width || style || colour, each at most once; the rest initial */
function border(xs: CV[], sides: readonly (typeof SIDES)[number][]): Assignment[] | null {
  if (xs.length > 3) return null;
  let w: string | null = null, s: string | null = null, c: string | null = null;
  for (const x of xs) {
    let v: string | null;
    if (s === null && (v = BORDER_STYLE(x)) !== null) s = v;
    else if (w === null && (v = BORDER_WIDTH(x)) !== null) w = v;
    else if (c === null && (v = color(x)) !== null) c = v;
    else return null;
  }
  return sides.flatMap((side): Assignment[] => [
    [`border-${side}-width`, w ?? 'medium'],
    [`border-${side}-style`, s ?? 'none'],
    [`border-${side}-color`, c ?? 'currentcolor'],
  ]);
}

const RADIUS = (v: CV | undefined) => length(v, { pct: true });

/** one corner: one radius, or a horizontal and a vertical one */
function corner(xs: CV[]): string | null {
  if (xs.length > 2) return null;
  const vs = xs.map(RADIUS);
  if (vs.includes(null)) return null;
  return vs.length === 2 && vs[0] === vs[1] ? vs[0] : vs.join(' ');
}

/** `border-radius`: 1–4 horizontal radii, then optionally `/` and 1–4 vertical ones, per corner */
function borderRadius(xs: CV[]): Assignment[] | null {
  const slash = xs.findIndex((x) => x.t === 'delim' && x.v === '/');
  const h = slash < 0 ? xs : xs.slice(0, slash);
  const v = slash < 0 ? null : xs.slice(slash + 1);
  const expandFour = (ys: CV[]): string[] | null => {
    if (ys.length < 1 || ys.length > 4) return null;
    const out = ys.map(RADIUS);
    if (out.includes(null)) return null;
    const [a, b = a, c = a, d = b] = out as string[];
    return [a, b, c, d];
  };
  const hs = expandFour(h);
  const vs = v ? expandFour(v) : hs;
  if (!hs || !vs) return null;
  return CORNERS.map((c, i): Assignment => [`border-${c}-radius` as Longhand, hs[i] === vs[i] ? hs[i] : `${hs[i]} ${vs[i]}`]);
}

const GENERIC = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded', 'math', 'emoji', 'fangsong']);
const NOT_FAMILY = new Set(['inherit', 'initial', 'unset', 'default', 'revert', 'revert-layer']);

/**
 * The families kept of a list, and the longest name kept. No font is named in more than a few dozen characters, and
 * no list reaches its sixteenth family; a value of a megabyte would be on every element a rule reaches: read again
 * for each in the cascade, and written into the tree each time. A browser skips a family it has not got, so leaving
 * out a name no font has, or families after the sixteenth, changes nothing on the screen.
 */
const MAX_FAMILIES = 16, MAX_FAMILY_NAME = 128;

/**
 * A font-family list: each family a string or a run of identifiers, written back as a string (a generic
 * family as its keyword). A family that cannot be written without an escape is left out of the list, as is one
 * named longer than MAX_FAMILY_NAME, or after the first MAX_FAMILIES.
 */
export function fontFamily(items: CV[]): string | null {
  const out: string[] = [];
  const keep = (name: string) => {
    if (out.length >= MAX_FAMILIES || name.length > MAX_FAMILY_NAME) return;
    const q = quote(name);
    if (q !== null) out.push(q);
  };
  let part: CV[] = [];
  const flush = (): boolean => {
    const xs = part.filter((x) => x.t !== 'ws');
    part = [];
    if (xs.length === 0) return false;
    if (xs.length === 1 && xs[0].t === 'string') { keep(xs[0].v); return true; }
    if (!xs.every((x) => x.t === 'ident')) return false;
    const words = xs.map((x) => (x as { v: string }).v);
    const first = words[0].toLowerCase();
    if (words.length === 1 && GENERIC.has(first)) { if (out.length < MAX_FAMILIES) out.push(first); return true; }
    if (NOT_FAMILY.has(first)) return false;
    keep(words.join(' '));
    return true;
  };
  for (const v of items) {
    if (v.t === ',') { if (!flush()) return null; } else part.push(v);
  }
  if (!flush()) return null;
  return out.length ? out.join(', ') : null;
}

const STRETCH = new Set(['ultra-condensed', 'extra-condensed', 'condensed', 'semi-condensed', 'semi-expanded', 'expanded', 'extra-expanded', 'ultra-expanded']);
const SYSTEM_FONTS = new Set(['caption', 'icon', 'menu', 'message-box', 'small-caption', 'status-bar']);

/**
 * `font`: [style || variant || weight || stretch]? size [/ line-height]? family. It sets every font
 * longhand: what it does not name goes back to its initial value. System fonts are not kept.
 */
function font(items: CV[]): Assignment[] | null {
  const xs = items.filter((x) => x.t !== 'ws');
  if (xs.length === 1 && SYSTEM_FONTS.has(kw(xs[0]) ?? '')) return null;
  let style: string | null = null, variant: string | null = null, weight: string | null = null;
  let stretch = false;
  let i = 0;
  for (let n = 0; n < 4 && i < xs.length; n++) {
    const x = xs[i];
    const k = kw(x);
    if (k === 'normal') { i++; continue; }
    if (style === null && (k === 'italic' || k === 'oblique')) { style = k; i++; continue; }
    if (variant === null && k === 'small-caps') { variant = k; i++; continue; }
    if (weight === null && k !== null && ['bold', 'bolder', 'lighter'].includes(k)) { weight = k; i++; continue; }
    if (weight === null && x.t === 'number' && x.n >= 1 && x.n <= 1000) { weight = num(x.n); i++; continue; }
    if (!stretch && k !== null && STRETCH.has(k)) { stretch = true; i++; continue; }
    break;
  }
  const size = FONT_SIZE(xs[i]);
  if (size === null) return null;
  i++;
  let lineHeight = 'normal';
  if (xs[i]?.t === 'delim' && (xs[i] as { v: string }).v === '/') {
    const lh = LINE_HEIGHT(xs[i + 1]);
    if (lh === null) return null;
    lineHeight = lh;
    i += 2;
  }
  // the family is the rest of the original items, after the component values consumed
  const rest = items.slice(items.indexOf(xs[i - 1]) + 1);
  const family = fontFamily(rest);
  if (family === null) return null;
  return [
    ['font-style', style ?? 'normal'],
    ['font-variant', variant ?? 'normal'],
    ['font-weight', weight ?? 'normal'],
    ['font-size', size],
    ['line-height', lineHeight],
    ['font-family', family],
  ];
}

const IMAGE_FUNCTIONS = new Set([
  'url', 'linear-gradient', 'radial-gradient', 'conic-gradient', 'repeating-linear-gradient', 'repeating-radial-gradient',
  'repeating-conic-gradient', 'image-set', '-webkit-image-set', '-webkit-linear-gradient', '-webkit-radial-gradient',
  '-webkit-repeating-linear-gradient', '-webkit-repeating-radial-gradient', '-webkit-gradient', 'cross-fade', '-webkit-cross-fade',
]);

const GRADIENT_SIDES = new Set(['top', 'bottom', 'left', 'right']);
const ANGLES = new Set(['deg', 'rad', 'grad', 'turn']);
const isLengthPercentage = (p: CV) => (p.t === 'number' && p.n === 0) || p.t === 'percentage' || (p.t === 'dimension' && p.unit.toLowerCase() in UNITS);
/** an opaque colour as color() writes it: no alpha, not transparent, not the text's colour */
const opaque = (c: string) => c !== 'transparent' && c !== 'currentcolor' && !c.startsWith('rgba(') && !c.startsWith('hsla(')
  && !(c[0] === '#' && (c.length === 5 || c.length === 9));

/** the one colour of a linear gradient whose stops are all that colour, opaque or not (gradientColor), or null */
const solidGradient = (x: CV): string | null => {
  const c = gradientColor(x);
  return c !== null && opaque(c) ? c : null;
};

/**
 * The one colour of a linear gradient whose stops are all that colour (`linear-gradient(#222, #222)`), or
 * null; solidGradient's when it is opaque. Emails write it to keep a background in clients that invert colours (Outlook's dark mode leaves images alone),
 * and it paints as that colour would. Its arguments are checked as a browser would: a direction (an angle, `to` and
 * sides), then stops (the colour and up to two positions), with a position alone between two as a hint.
 */
function gradientColor(x: CV): string | null {
  if (x.t !== 'func') return null;
  const name = x.name.toLowerCase();
  if (name !== 'linear-gradient' && name !== '-webkit-linear-gradient' && name !== 'repeating-linear-gradient' && name !== '-webkit-repeating-linear-gradient') return null;
  const parts: CV[][] = [[]];
  for (const a of x.args) {
    if (a.t === 'ws') continue;
    if (a.t === ',') parts.push([]);
    else parts[parts.length - 1].push(a);
  }
  let c: string | null = null, stops = 0;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (part.length === 0) return null;
    const colors = part.map(color);
    const found = colors.filter((v): v is string => v !== null);
    if (found.length === 0) {
      // the direction, first: an angle, or `to` and one or two sides (-webkit- writes the sides alone)
      if (i === 0) {
        const p0 = part[0];
        if (part.length === 1 && ((p0.t === 'dimension' && ANGLES.has(p0.unit.toLowerCase())) || (p0.t === 'number' && p0.n === 0))) continue;
        const words = part.map(kw);
        const sides = words[0] === 'to' ? words.slice(1) : name.startsWith('-webkit-') ? words : [];
        if (sides.length >= 1 && sides.length <= 2 && sides.every((w) => w !== null && GRADIENT_SIDES.has(w))) continue;
        return null;
      }
      // a hint: one position, between two stops
      if (part.length === 1 && isLengthPercentage(part[0]) && stops > 0 && i < parts.length - 1) continue;
      return null;
    }
    // a stop: one colour and up to two positions
    if (found.length !== 1 || part.length > 3) return null;
    for (let j = 0; j < part.length; j++) if (colors[j] === null && !isLengthPercentage(part[j])) return null;
    if (c !== null && found[0] !== c) return null;
    c = found[0];
    stops++;
  }
  return stops >= 2 && c !== null ? c : null;
}

// ── Backgrounds ───────────────────────────────────────────────────────────────────────────────────────

/** a background layer's image in the internal form: a URL as written, a gradient of one colour, another image */
export type BgImage = { u: string } | { g: string } | { x: 1 } | null;

/** the initial values, in the internal form ('' in background-repeat: not written, which is `repeat`) */
const BG_INITIAL: Readonly<Record<BackgroundLonghand, string>> = {
  'background-image': '[null]', 'background-position': 'left 0% top 0%', 'background-size': 'auto auto', 'background-repeat': '',
};

/** an image: a `url` token, `url("…")`, a gradient of one colour, or another image function; undefined for none of these */
function bgImage(x: CV): BgImage | undefined {
  if (x.t === 'url') return { u: x.v };
  if (x.t !== 'func') return undefined;
  const name = x.name.toLowerCase();
  if (name === 'url') {
    const a = x.args.filter((y) => y.t !== 'ws');
    return a.length === 1 && a[0].t === 'string' ? { u: a[0].v } : undefined;
  }
  if (!IMAGE_FUNCTIONS.has(name)) return undefined;
  const g = gradientColor(x);
  return g !== null ? { g } : { x: 1 };
}

const POSITION_WORDS = new Set(['left', 'right', 'top', 'bottom', 'center']);
const isPositionPart = (x: CV) => POSITION_WORDS.has(kw(x) ?? '') || isLengthPercentage(x);
/** a position's offset; 0 as `0%`, so that the normal form has one way of writing the origin */
const offset = (x: CV | undefined) => { const v = length(x, { pct: true, neg: 'any' }); return v === '0' ? '0%' : v; };

/** one axis of a position in its normal form: `left|top <offset>`, or `right|bottom <length>` */
function axis(edge: string, off: string | null, x: boolean): string {
  const start = x ? 'left' : 'top', end = x ? 'right' : 'bottom';
  if (edge === 'center') return `${start} 50%`;
  if (edge === start) return `${start} ${off ?? '0%'}`;
  if (off === null) return `${start} 100%`;
  return `${end} ${off}`;
}

/**
 * `<bg-position>` (one to four values, CSS Backgrounds 3) in its normal form, `left|right <offset> top|bottom <offset>`
 * (`center` is `left 50%`, `right` alone `left 100%`); null when invalid
 */
export function bgPosition(xs: CV[]): string | null {
  const n = xs.length;
  if (n < 1 || n > 4) return null;
  if (n <= 2) {
    const k = xs.map(kw);
    if (n === 1) {
      if (k[0] === null) { const o = offset(xs[0]); return o === null ? null : `left ${o} top 50%`; }
      if (k[0] === 'top' || k[0] === 'bottom') return `left 50% ${axis(k[0], null, false)}`;
      return POSITION_WORDS.has(k[0]) ? `${axis(k[0], null, true)} top 50%` : null;
    }
    // two keywords, in either order: one of each axis (center for either)
    if (k[0] !== null && k[1] !== null) {
      if (!POSITION_WORDS.has(k[0]) || !POSITION_WORDS.has(k[1])) return null;
      const vertical = (w: string) => w === 'top' || w === 'bottom';
      const horizontal = (w: string) => w === 'left' || w === 'right';
      let [h, v] = k as [string, string];
      if (vertical(h) || horizontal(v)) [h, v] = [v, h];
      if (vertical(h) || horizontal(v)) return null;
      return `${axis(h, null, true)} ${axis(v, null, false)}`;
    }
    // otherwise the horizontal first
    const h = k[0] === null ? offset(xs[0]) : k[0] === 'left' || k[0] === 'right' || k[0] === 'center' ? k[0] : null;
    const v = k[1] === null ? offset(xs[1]) : k[1] === 'top' || k[1] === 'bottom' || k[1] === 'center' ? k[1] : null;
    if (h === null || v === null) return null;
    const hx = k[0] === null ? `left ${h}` : axis(h, null, true);
    const vy = k[1] === null ? `top ${v}` : axis(v, null, false);
    return `${hx} ${vy}`;
  }
  // three or four: two groups of a keyword and an optional offset (none after center), one per axis
  const groups: { edge: string; off: string | null }[] = [];
  for (let i = 0; i < n;) {
    const k = kw(xs[i]);
    if (k === null || !POSITION_WORDS.has(k)) return null;
    let off: string | null = null;
    if (k !== 'center' && i + 1 < n && kw(xs[i + 1]) === null) {
      off = offset(xs[i + 1]);
      if (off === null) return null;
      i += 2;
    } else i += 1;
    groups.push({ edge: k, off });
  }
  if (groups.length !== 2) return null;
  let [a, b] = groups as [{ edge: string; off: string | null }, { edge: string; off: string | null }];
  const isV = (g: { edge: string }) => g.edge === 'top' || g.edge === 'bottom';
  const isH = (g: { edge: string }) => g.edge === 'left' || g.edge === 'right';
  if (isV(a) || isH(b)) [a, b] = [b, a];
  if (isV(a) || isH(b)) return null;
  return `${axis(a.edge, a.off, true)} ${axis(b.edge, b.off, false)}`;
}

/** `<bg-size>`: `cover`, `contain`, or one or two of `auto` and non-negative length-percentages, as `<w> <h>`; null when invalid */
export function bgSize(xs: CV[]): string | null {
  if (xs.length === 1) {
    const k = kw(xs[0]);
    if (k === 'cover' || k === 'contain') return k;
  }
  if (xs.length < 1 || xs.length > 2) return null;
  const vs = xs.map((x) => (kw(x) === 'auto' ? 'auto' : length(x, { pct: true })));
  if (vs.includes(null)) return null;
  return `${vs[0]} ${vs[1] ?? 'auto'}`;
}

const REPEAT = new Set(['repeat', 'no-repeat', 'space', 'round']);
/** `<repeat-style>` per axis, `<x> <y>`; null when invalid */
function bgRepeat(ks: (string | null)[]): string | null {
  if (ks.length === 1) {
    if (ks[0] === 'repeat-x') return 'repeat no-repeat';
    if (ks[0] === 'repeat-y') return 'no-repeat repeat';
    return ks[0] !== null && REPEAT.has(ks[0]) ? `${ks[0]} ${ks[0]}` : null;
  }
  return ks.length === 2 && ks.every((k) => k !== null && REPEAT.has(k)) ? ks.join(' ') : null;
}

/** the layers of a comma-separated value, whitespace left out; null when one is empty */
function layersOf(xs: CV[]): CV[][] | null {
  const layers: CV[][] = [[]];
  for (const x of xs) {
    if (x.t === 'ws') continue;
    if (x.t === ',') layers.push([]);
    else layers[layers.length - 1].push(x);
  }
  return layers.some((l) => l.length === 0) ? null : layers;
}

/**
 * The layers kept of a background longhand: what pickBackground reads below them would be a `url()` under 32 others,
 * which no email writes; a value of thousands would be read again for each element it reaches. An image list longer
 * keeps an image that is not drawn in their place (so nothing under them is); a list of positions, sizes or repeats
 * longer is the same for the layers kept.
 */
const MAX_LAYERS = 32;
const keptImages = (images: BgImage[]) => (images.length > MAX_LAYERS ? [...images.slice(0, MAX_LAYERS), { x: 1 } as const] : images);
const keptList = (list: string[]) => (list.length > MAX_LAYERS ? list.slice(0, MAX_LAYERS) : list).join('|');

/** a background longhand's value in the internal form; null when invalid */
function backgroundList(name: BackgroundLonghand, xs: CV[]): string | null {
  const layers = layersOf(xs);
  if (!layers) return null;
  if (name === 'background-image') {
    const out: BgImage[] = [];
    for (const l of layers) {
      if (l.length !== 1) return null;
      if (kw(l[0]) === 'none') { out.push(null); continue; }
      const im = bgImage(l[0]);
      if (im === undefined) return null;
      out.push(im);
    }
    return JSON.stringify(keptImages(out));
  }
  const out: string[] = [];
  for (const l of layers) {
    const v = name === 'background-position' ? bgPosition(l) : name === 'background-size' ? bgSize(l) : bgRepeat(l.map(kw));
    if (v === null) return null;
    out.push(v);
  }
  return keptList(out);
}

const ATTACHMENT = new Set(['scroll', 'fixed', 'local']);
const BOXES = new Set(['border-box', 'padding-box', 'content-box', 'text']);
const REPEAT_WORDS = new Set([...REPEAT, 'repeat-x', 'repeat-y']);

/** one layer of the `background` shorthand */
interface Layer {
  image: BgImage;
  position: string | null;
  size: string | null;
  repeat: string | null;
  /** nothing in it keeps an image from covering the box: no position, size or `no-repeat` (a gradient of one colour paints as a colour) */
  whole: boolean;
}

/**
 * `background`: per layer `<image> || <position> [/ <size>]? || <repeat> || <attachment> || <box>{1,2}`, a colour in
 * the last one; checked as a browser would, so an invalid value does not reset anything. It sets the colour, and the
 * image's longhands (for the layer drawn under the content, pickBackground), each reset to its initial value where
 * the value leaves it out. A valid value without a colour sets it to its initial value, `transparent`. A gradient of
 * one opaque colour (solidGradient) as its top layer, with nothing beside it that keeps it from covering the box (a
 * size, a position, `no-repeat`), paints over the colour and everything under it, and is kept as the colour instead.
 */
function background(items: CV[]): Assignment[] | null {
  const layers = layersOf(items);
  if (!layers) return null;
  let c: string | null = null;
  const out: Layer[] = [];
  for (let l = 0; l < layers.length; l++) {
    const xs = layers[l];
    const layer: Layer = { image: null, position: null, size: null, repeat: null, whole: true };
    let image = false, attachment = false, boxes = 0;
    for (let i = 0; i < xs.length;) {
      const x = xs[i];
      const k = kw(x);
      if (k === 'none' || (k === null && bgImage(x) !== undefined)) {
        if (image) return null;
        image = true;
        layer.image = k === 'none' ? null : bgImage(x)!;
        i++;
      } else if (k !== null && REPEAT_WORDS.has(k)) {
        if (layer.repeat !== null) return null;
        const ks = [k];
        if (k !== 'repeat-x' && k !== 'repeat-y' && i + 1 < xs.length && REPEAT.has(kw(xs[i + 1]) ?? '')) ks.push(kw(xs[i + 1])!);
        layer.repeat = bgRepeat(ks);
        if (layer.repeat === null) return null;
        if (ks.includes('no-repeat')) layer.whole = false;
        i += ks.length;
      } else if (k !== null && ATTACHMENT.has(k)) {
        if (attachment) return null;
        attachment = true;
        i++;
      } else if (k !== null && BOXES.has(k)) {
        if (++boxes > 2) return null;
        i++;
      } else if (isPositionPart(x)) {
        if (layer.position !== null) return null;
        let j = i;
        while (j < xs.length && j - i < 4 && isPositionPart(xs[j])) j++;
        // a run of position parts that is not a position may be a shorter one: the longest that is
        let p: string | null = null;
        for (; j > i; j--) if ((p = bgPosition(xs.slice(i, j))) !== null) break;
        if (p === null) return null;
        layer.position = p;
        layer.whole = false;
        i = j;
        const d = xs[i];
        if (d?.t === 'delim' && d.v === '/') {
          let e = i + 1;
          const first = xs[e];
          const fk = first && kw(first);
          if (fk === 'cover' || fk === 'contain') e++;
          else {
            while (e < xs.length && e - i - 1 < 2 && (kw(xs[e]) === 'auto' || (isLengthPercentage(xs[e]) && length(xs[e], { pct: true }) !== null))) e++;
          }
          const sz = bgSize(xs.slice(i + 1, e));
          if (sz === null) return null;
          layer.size = sz;
          i = e;
        }
      } else {
        const v = color(x);
        // a colour only once, and only in the last layer
        if (v !== null && c === null && l === layers.length - 1) { c = v; i++; continue; }
        return null;
      }
    }
    out.push(layer);
  }
  const top = out[0]!;
  const g = top.image && 'g' in top.image ? top.image.g : null;
  const solid = g !== null && top.whole && opaque(g) ? g : null;
  return [
    ['background-color', solid ?? c ?? 'transparent'],
    ['background-image', JSON.stringify(keptImages(out.map((l) => l.image)))],
    ['background-position', keptList(out.map((l) => l.position ?? BG_INITIAL['background-position']))],
    ['background-size', keptList(out.map((l) => l.size ?? BG_INITIAL['background-size']))],
    ['background-repeat', keptList(out.map((l) => l.repeat ?? ''))],
  ];
}

/** the layer drawn under an element's content, as pickBackground reads it from its longhands */
export interface RawBackground {
  /** the URL as written */
  url: string;
  /** normal forms (bgPosition, bgSize, bgRepeat; '' for a repeat not written) */
  position: string;
  size: string;
  repeat: string;
  /** a translucent colour above it: the gradient of one colour of a layer above */
  overlay?: string;
}

/**
 * The background layer an element shows under its content, from its cascaded longhands (undefined: not set), or
 * null. Version 1 draws one image (docs/proposals/background-images.md): the first `url()` layer, and only when what
 * is above it lets it show as it would in CSS: layers of `none`, and at most one gradient of one translucent colour
 * covering the box (drawn over it as `overlay`). An opaque one hides it; any other image above (a gradient, another
 * URL) would not be drawn, so nothing is. And not where the email writes a repeat on an axis where tiles would show
 * (the size neither `cover` nor `100%` on it): a texture, which one tile in a corner would misrepresent; the default
 * repeat, never written, is drawn once (a hero sized to its box).
 */
export function pickBackground(image: string | undefined, position: string | undefined, size: string | undefined, repeat: string | undefined): RawBackground | null {
  const v = (s: string | undefined, l: BackgroundLonghand) => (s === undefined || WIDE.has(s) ? BG_INITIAL[l] : s);
  const images = JSON.parse(v(image, 'background-image')) as BgImage[];
  const at = (s: string, i: number) => { const list = s.split('|'); return list[i % list.length]!; };
  const ps = v(position, 'background-position'), ss = v(size, 'background-size'), rs = v(repeat, 'background-repeat');
  let overlay: string | undefined;
  for (let i = 0; i < images.length; i++) {
    const im = images[i];
    if (im === null) continue;
    const sz = at(ss, i), rp = at(rs, i);
    if ('g' in im) {
      // over the whole box: a size of the box (a gradient's own size is the box), repeated, or where a percentage
      // or a keyword puts it (each is a point of the image on the same point of the box: the box); only a length moves it
      const covers = (sz === 'auto auto' || sz === '100% 100%' || sz === 'cover' || sz === 'contain')
        && (!rp.includes('no-repeat') || /^(left|right) -?[\d.]+% (top|bottom) -?[\d.]+%$/.test(at(ps, i)));
      if (!covers || opaque(im.g) || overlay !== undefined) return null;
      overlay = im.g;
      continue;
    }
    if (!('u' in im)) return null;
    if (rp !== '') {
      const [rx, ry] = rp.split(' ');
      const [w, h] = sz === 'cover' ? ['100%', '100%'] : sz.split(' ');
      if ((rx !== 'no-repeat' && w !== '100%') || (ry !== 'no-repeat' && h !== '100%')) return null;
    }
    const out: RawBackground = { url: im.u, position: at(ps, i), size: sz, repeat: rp || 'repeat repeat' };
    if (overlay !== undefined) out.overlay = overlay;
    return out;
  }
  return null;
}

/** `list-style`: type || position || image; `none` sets whichever of type and image is not given */
function listStyle(xs: CV[]): Assignment[] | null {
  if (xs.length > 3) return null;
  let type: string | null = null, position: string | null = null;
  let image = false;
  let nones = 0;
  for (const x of xs) {
    const k = kw(x);
    if (k === 'none') { nones++; continue; }
    let v: string | null;
    if (position === null && (v = SINGLE['list-style-position']!(x)) !== null) position = v;
    else if (type === null && (v = listType(x)) !== null) type = v;
    else if (!image && (x.t === 'url' || (x.t === 'func' && IMAGE_FUNCTIONS.has(x.name.toLowerCase())))) image = true;
    else return null;
  }
  // `none` fills the type when nothing else did; two need both type and image free
  if (nones > 2 || (nones === 2 && (type !== null || image)) || (nones === 1 && type !== null && image)) return null;
  if (nones > 0 && type === null) type = 'none';
  return [['list-style-type', type ?? 'disc'], ['list-style-position', position ?? 'outside']];
}

const LINES = new Set(['underline', 'overline', 'line-through', 'blink']);

/**
 * `text-decoration` (line || style || colour || thickness; the thickness is checked and not kept) or,
 * with `shorthand` false, `text-decoration-line`.
 */
function textDecoration(xs: CV[], shorthand: boolean): Assignment[] | null {
  const lines: string[] = [];
  let none = false;
  let style: string | null = null, c: string | null = null, thickness = false;
  for (const x of xs) {
    const k = kw(x);
    let v: string | null;
    if (k === 'none' && !none && lines.length === 0) { none = true; continue; }
    if (k !== null && LINES.has(k) && !none && !lines.includes(k)) { lines.push(k); continue; }
    if (!shorthand) return null;
    if (style === null && (v = SINGLE['text-decoration-style']!(x)) !== null) { style = v; continue; }
    if (c === null && (v = color(x)) !== null) { c = v; continue; }
    if (!thickness && (k === 'auto' || k === 'from-font' || length(x, { pct: true }) !== null)) { thickness = true; continue; }
    return null;
  }
  const line = lines.length ? lines.join(' ') : none ? 'none' : null;
  if (!shorthand) return line === null ? null : [['text-decoration-line', line]];
  return [['text-decoration-line', line ?? 'none'], ['text-decoration-style', style ?? 'solid'], ['text-decoration-color', c ?? 'currentcolor']];
}

/** the `text-decoration` value from its tracked longhands, or null */
export function joinTextDecoration(line?: string, style?: string, c?: string): string | null {
  if (line === undefined && style === undefined && c === undefined) return null;
  // a CSS-wide keyword is written as itself when the other two are unset or the same keyword
  if (line !== undefined && WIDE.has(line)) return (style === undefined || style === line) && (c === undefined || c === line) ? line : null;
  const parts = [line ?? 'none'];
  if (style !== undefined && !WIDE.has(style) && style !== 'solid') parts.push(style);
  if (c !== undefined && !WIDE.has(c) && c !== 'currentcolor') parts.push(c);
  return parts.join(' ');
}

/** `overflow` from its tracked longhands: kept when both axes are the same (`clip` written as `hidden`) */
export function joinOverflow(x?: string, y?: string): string | null {
  const norm = (v: string | undefined) => (v === 'clip' ? 'hidden' : v ?? 'visible');
  if (x === undefined && y === undefined) return null;
  const a = norm(x);
  const b = norm(y);
  return a === b ? a : null;
}
