// The tree of mail.parse as elements, created directly (<mail-view>'s script, components/internal/mail-view.ts).
//
// What it may write is what the generated components may write, from the same table (tags.ts): an element whose tag
// is a key of TAGS (createElement with a name from the table, never from the tree), the attributes attrsOf(tag) names
// (a URL attribute only with an allowed scheme: sinter's attrAllowed), the properties TAGS[tag].props names (style.setProperty, never a
// style attribute; no value that could load a URL), text as text nodes. No markup is parsed. A background image is a
// decorative <img> under a host's content (drawBackground), its `src` through attrAllowed, its styles a fixed list.
import { attrAllowed, styleAllowed } from '@tiaforge-ui/sinter';
import type { Scheme } from './scheme.js';
import { attrsOf, BACKGROUND_DISPLAYS, TAGS } from './tags.js';
import type { Background, Body, Element as El, Node as TreeNode, Style, Tag } from './sinter.types.js';

const has = Object.prototype.hasOwnProperty;

/**
 * In the current build: its scheme, or what tells it (asked once, at the first element with a dark style, so a body
 * without one asks nothing), and whether an element it met has a dark style.
 */
let scheme: Scheme | (() => Scheme) = 'light', metDark = false;
/** in the current build: told of each attribute the check left out */
let refused: (() => void) | undefined;
/** each element's style and dark style laid over it, by both objects (the tree shares them) */
const merged = new WeakMap<object, WeakMap<object, Style>>();
/** the style `n` is shown with in the current build's scheme: its `dark` laid over its style in a dark build */
function styleOf(n: El): Style {
  const d = n.dark;
  // (a tree from JSON may hold anything here: what is not an object is no dark style)
  if (!d || typeof d !== 'object') return n.style;
  metDark = true;
  if (typeof scheme === 'function') scheme = scheme();
  if (scheme !== 'dark') return n.style;
  let m = merged.get(n.style);
  if (!m) merged.set(n.style, (m = new WeakMap()));
  let s = m.get(d);
  if (!s) {
    s = {};
    const st = n.style as Record<string, unknown>, dk = d as Record<string, unknown>;
    // the style's properties the dark style leaves alone, then the dark style's set ones ('' unsets)
    for (const p in st) if (!has.call(dk, p)) s[p as keyof Style] = st[p] as string;
    for (const p in dk) { const v = dk[p]; if (v) s[p as keyof Style] = v as string; }
    m.set(d, s);
  }
  return s;
}
const shown = (n: TreeNode): n is El => n.type === 'element' && styleOf(n).display !== 'none';

/** per tag: its attributes (as a lookup with no prototype: a key of the tree is data), and each of its properties' place in its component's order */
const ATTRS = {} as Record<Tag, Record<string, true>>, ORDER = {} as Record<Tag, Record<string, number>>;
for (const t of Object.keys(TAGS) as Tag[]) {
  const a: Record<string, true> = Object.create(null);
  for (const k of attrsOf(t)) a[k] = true;
  ATTRS[t] = a;
  const o: Record<string, number> = Object.create(null);
  TAGS[t].props.forEach((p, i) => { o[p] = i + 1; });
  ORDER[t] = o;
}

/**
 * Emails repeat their styles: per style and tag, once it is seen a second time, an element with that style and no
 * attributes, which the next ones are copies of (cloneNode skips the property parsing that setProperty does), so a
 * style seen once costs nothing more. By style object (mail.parse shares one among elements with the same style),
 * and by content within one build, for a tree from JSON, which has an object per element.
 */
const protosOf = new WeakMap<Document, WeakMap<object, Map<Tag, HTMLElement | null>>>();
/** in the current build: the document its elements are made in, and its prototypes (never another document's: a
 * clone is of its prototype's document, and an image in the page's document loads) */
let doc: Document, protos: WeakMap<object, Map<Tag, HTMLElement | null>>;
/** in the current build: the first style object with each content */
let byText = new Map<string, object>();
function styled(n: El, tag: Tag): HTMLElement {
  const style = styleOf(n);
  let m = protos.get(style);
  if (!m) {
    let k = '';
    const s = style as Record<string, unknown>;
    for (const p in s) k += p + ':' + s[p] + ';';
    const first = byText.get(k);
    if (first) m = protos.get(first)!;
    else { byText.set(k, style); m = new Map(); }
    protos.set(style, m);
  }
  const p = m.get(tag);
  if (p) return p.cloneNode(false) as HTMLElement;
  if (p === null) { const q = fresh(style, tag); m.set(tag, q); return q.cloneNode(false) as HTMLElement; }
  m.set(tag, null);
  return fresh(style, tag);
}
/** a new element of `tag` with the style `style` */
function fresh(style: Style, tag: Tag): HTMLElement {
  const e = doc.createElement(tag);
  if (tag === 'a') { e.setAttribute('target', '_blank'); e.setAttribute('rel', 'noopener noreferrer'); e.setAttribute('data-mail-link', ''); }
  // the properties the tag binds, in its component's order: the tree's own order when that is the same (parse.ts
  // writes them so), else the table's
  const s = style as Record<string, unknown>, st = e.style, order = ORDER[tag];
  let at = 0, sorted = true;
  for (const p in s) { const i = order[p]; if (i !== undefined) { if (i < at) { sorted = false; break; } at = i; } }
  if (sorted) { for (const p in s) if (order[p] !== undefined) put(st, p, s[p]); }
  else for (const p of TAGS[tag].props) put(st, p, s[p]);
  return e;
}

/**
 * On each link built: the tree's node it was built from, which <mail-view> checks when it is clicked. A property under
 * a registered symbol, not a WeakMap of this module: the early file has a copy of this module of its own, and
 * <mail-view>'s script reads the links that copy built (mail-view.early.ts).
 */
const NODE = Symbol.for('@tiavision/sinter-mail node');
/** the tree's node a link element of a build was built from, if it is one */
export const linkNode = (e: object): El | undefined => (e as { [NODE]?: El })[NODE];

/** the element of `n` as `tag` (a key of TAGS): its attributes, its style, its parts */
function open(n: El, tag: Tag): HTMLElement {
  const e = styled(n, tag);
  if (tag === 'a') (e as { [NODE]?: El })[NODE] = n;
  // the attributes it has that the tag may have (an element has two or three of its tag's dozen)
  const a = n.attrs as Record<string, unknown>, allowed = ATTRS[tag];
  for (const k in a) {
    if (allowed[k] !== true || !has.call(a, k)) continue;
    let v = a[k];
    if (v == null || v === false || (k === 'id' && !v)) continue;
    v = v === true ? '' : k === 'id' ? 'mail-' + v : '' + v;
    // as data-sn-attr writes it: a URL attribute only with an allowed scheme (the app's `urlSchemes` included)
    if (attrAllowed(e, k, v as string)) e.setAttribute(k, v as string);
    else refused?.();
  }
  if (tag === 'blockquote' || tag === 'div') { if (n.part === 'quote') e.className = 'mail-quote'; else if (n.part === 'signature') e.className = 'mail-signature'; }
  return e;
}
const put = (st: CSSStyleDeclaration, p: string, v: unknown) => {
  if (v != null && v !== false && styleAllowed(v as string)) st.setProperty(p, v as string);
};
/** the children of `n` into `e`: text runs, every shown element by its tag */
function flow(n: { children: TreeNode[] }, e: Node): void {
  const list = n.children;
  // text alone, as most cells, paragraphs and links hold: one call for its node
  if (list.length === 1 && list[0]!.type === 'text') { e.textContent = list[0]!.value; return; }
  for (const c of list) {
    if (c.type === 'text') e.appendChild(doc.createTextNode(c.value));
    else if (shown(c)) node(c, e);
  }
}
function node(n: El, parent: Node): void {
  const tag = n.tag;
  if (!has.call(TAGS, tag)) return;
  const info = TAGS[tag];
  // a table's part outside a table: its content
  if (info.inTable) { const e = doc.createElement('span'); flow(n, e); parent.appendChild(e); return; }
  const e = open(n, tag);
  if (tag === 'table') table(n, e);
  else if (!info.void) flow(n, e);
  // after the children: flow() writes a lone text child as textContent, which would remove it
  drawBackground(n, tag, e);
  parent.appendChild(e);
}
/** a table's structure, as mail-table writes it: caption, colgroup and its cols, the sections, rows and cells */
function table(n: El, e: HTMLElement): void {
  for (const s of n.children) {
    if (s.type !== 'element') continue;
    if (s.tag === 'caption' && shown(s)) { const c = open(s, 'caption'); flow(s, c); e.appendChild(c); }
    else if (s.tag === 'colgroup') {
      const g = open(s, 'colgroup');
      for (const k of s.children) if (k.type === 'element') g.appendChild(open(k, 'col'));
      e.appendChild(g);
    } else if (s.tag !== 'caption' && shown(s)) {
      const sec = open(s, s.tag === 'thead' || s.tag === 'tfoot' ? s.tag : 'tbody');
      for (const r of s.children) {
        if (!shown(r)) continue;
        const tr = open(r, 'tr');
        for (const d of r.children) if (shown(d)) { const t = d.tag === 'th' ? 'th' : 'td'; const c = open(d, t); flow(d, c); drawBackground(d, t, c); tr.appendChild(c); }
        sec.appendChild(tr);
      }
      e.appendChild(sec);
    }
  }
}

// ── Background images ─────────────────────────────────────────────────────────────────────────────────
// As the generated components draw them (scripts/build-components.mjs): a wrapper filling the host's padding box, under
// its content and clipped to it, holding the image and the overlay. A tree from JSON may hold anything: the host is
// checked again (its tag, and a display that gives it a box, else the layer would be placed against whatever is
// positioned outside the email), and only a fixed list of the layer's keys is read, each value a string.

const BOXED = new Set<unknown>(BACKGROUND_DISPLAYS);
const LAYER_KEYS = ['left', 'right', 'top', 'bottom', 'width', 'height', 'translate', 'object-fit', 'object-position'] as const;
const FILL: [string, string][] = [['position', 'absolute'], ['top', '0'], ['right', '0'], ['bottom', '0'], ['left', '0'], ['display', 'block']];
const WRAPPER: [string, string][] = [...FILL, ['overflow', 'clip'], ['clip-path', 'inset(0)'], ['border-radius', 'inherit'], ['z-index', '-1'], ['pointer-events', 'none'], ['user-select', 'none'], ['-webkit-user-select', 'none']];
const IMAGE: [string, string][] = [['position', 'absolute'], ['display', 'block'], ['margin', '0'], ['border', '0'], ['padding', '0'], ['max-width', 'none'], ['max-height', 'none'], ['min-width', '0'], ['min-height', '0']];

/** the background `n` shows in the current build's scheme: its dark one where the build is dark and it has one */
function backgroundIn(n: El): Background | null {
  let b: unknown = n.background;
  if (n.darkBackground !== undefined) {
    metDark = true;
    if (typeof scheme === 'function') scheme = scheme();
    if (scheme === 'dark') b = n.darkBackground;
  }
  return b && typeof b === 'object' && typeof (b as Background).src === 'string' ? (b as Background) : null;
}

/** `e`'s background image, as its first child, where `n` has one, its tag may and its display gives it a box */
function drawBackground(n: El, tag: Tag, e: HTMLElement): void {
  if (!TAGS[tag].background || (n.background === undefined && n.darkBackground === undefined)) return;
  if (!BOXED.has(styleOf(n).display ?? '')) return;
  const b = backgroundIn(n);
  if (!b) return;
  const img = doc.createElement('img');
  const wrapper = doc.createElement('span');
  wrapper.setAttribute('aria-hidden', 'true');
  for (const [p, v] of WRAPPER) put(wrapper.style, p, v);
  img.setAttribute('alt', '');
  for (const [p, v] of IMAGE) put(img.style, p, v);
  const layer = (b.layer && typeof b.layer === 'object' ? b.layer : {}) as Record<string, unknown>;
  for (const k of LAYER_KEYS) { const v = layer[k]; if (typeof v === 'string') put(img.style, k, v); }
  // a `src` sinter refuses is left out, as the templates leave it: the layer is there, empty (a parsed tree has none)
  if (attrAllowed(img, 'src', b.src)) img.setAttribute('src', b.src);
  else refused?.();
  wrapper.appendChild(img);
  if (typeof b.overlay === 'string' && b.overlay !== '') {
    const o = doc.createElement('span');
    for (const [p, v] of FILL) put(o.style, p, v);
    put(o.style, 'background-color', b.overlay);
    wrapper.appendChild(o);
  }
  put(e.style, 'position', 'relative');
  put(e.style, 'isolation', 'isolate');
  e.insertBefore(wrapper, e.firstChild);
}

/**
 * The children of `b` as a fragment, of `into` (the page's document by default), for `shownIn`, the scheme or a function
 * that tells it (called at the first element with a dark style, if any): in `'dark'`, each element's `dark` style laid
 * over its style (what is hidden there is not built). `dark`: whether any element met has a dark style, so the fragment
 * would differ in the other scheme. `onRefused` is called for each URL attribute left out because its scheme is not allowed.
 */
export function build(b: Body, into: Document = document, shownIn: Scheme | (() => Scheme) = 'light', onRefused?: () => void): DocumentFragment & { dark?: boolean } {
  doc = into;
  protos = protosOf.get(into) ?? new WeakMap();
  protosOf.set(into, protos);
  scheme = shownIn;
  metDark = false;
  refused = onRefused;
  const f: DocumentFragment & { dark?: boolean } = into.createDocumentFragment();
  try { flow(b, f); } finally { byText = new Map(); scheme = 'light'; refused = undefined; }
  if (metDark) f.dark = true;
  return f;
}
