# Background images, drawn as a layer

Status: design, GO after review 2 (findings of both reviews folded in: [Review 1](#review-1), [Review 2](#review-2)); implemented, GO after [Implementation review 2](#implementation-review-2).

## The problem

Emails draw pictures with CSS backgrounds: an animation in an empty box
(`<div style="width:146px;height:146px;background:url(a.gif) center / contain no-repeat, url(a.png) center / contain no-repeat">`),
a hero image behind a cell's text (`<td background="hero.jpg" style="background-image:url(hero.jpg);background-size:cover">`,
the "bulletproof background" email builders write). sinter-mail keeps only a background's colour
(`background()` in sinter/css/values.ts), so the first is an empty box and the second a plain cell.

A CSS background cannot be written: sinter refuses any style value with `url(`, `image(`, `image-set(` or a backslash
(`STYLE_BAD`, for `data-sn-style` and `styleAllowed` alike), and sinter-mail's `safe` gate in sinter/css/index.ts
mirrors it. That refusal stays: relaxing it would hand every sinter app a sink for same-site credentialed requests
(`url(/account/…)`), escape tricks and other URL-loading properties. (Changing sinter for a typed background binding was
weighed and set aside for now: see [Later](#later).)

## The approach

An element with a background image gets, as its first child, a decorative `<img>` inside a wrapper that is laid
under its content and clipped to its box. The image is an `<img src>`, written as every image of the email is: through
the same URL policy in parse.ts and sinter's `attrAllowed`. No style value ever holds a URL.

```html
<td style="…; position: relative; isolation: isolate">            <!-- the host -->
  <span aria-hidden="true" style="position:absolute; top:0; right:0; bottom:0; left:0; overflow:clip;
        border-radius:inherit; z-index:-1; pointer-events:none; user-select:none; -webkit-user-select:none;
        display:block">                                                 <!-- the wrapper -->
    <img alt="" src="…" style="position:absolute; display:block; margin:0; border:0; padding:0;
         max-width:none; max-height:none; min-width:0; min-height:0; <the layer's geometry>">
    <span style="position:absolute; top:0; right:0; bottom:0; left:0; display:block;
          background-color:<overlay>"></span>                          <!-- only with an overlay colour -->
  </span>
  …the cell's content…
</td>
```

- `isolation: isolate` makes the host a stacking context: the wrapper's `z-index: -1` paints it above the host's own
  background colour and below its content, and never outside the host. The email can set neither `position` nor
  `z-index` (never kept), so nothing of the email's competes with these.
- The wrapper is the background's positioning area: `inset: 0` of a positioned host is its padding box, which is where
  CSS places a background (`background-origin: padding-box`). `overflow: clip` clips the image to it (not `hidden`,
  which would make it a scroll container).
- `pointer-events: none`, `user-select: none`, `aria-hidden` and `alt=""`: the layer is not clickable, not selected
  (select-all or a drag over the host neither tints nor copies the image), not read, and the email's links over it work
  as before (mail-view's `activated()` never sees it).
- The host must have a box of its own for `position: relative` to make it the wrapper's containing block. parse.ts only
  writes a background on such a host, but a tree may arrive as JSON (it "may hold anything"), so **each renderer checks
  it again before drawing**: the host's tag has `background: true` in tags.ts and the `display` it is shown with is
  one of `BACKGROUND_DISPLAYS` (tags.ts, shared by parse.ts, build.ts and the generator). A `display: contents` or
  `inline` host, or a table-internal one, draws nothing: otherwise the wrapper's containing block would be the app's
  nearest positioned ancestor, or the viewport, and the image would paint outside the email over the app.
- Every style of the wrapper and of the host's two properties is written as the email's own styles are, data-dependent
  and through `setProperty` (`position: node.background ? 'absolute' : null`), never a constant style attribute, which a
  `style-src 'self'` policy blocks (see mail-body.html). None of them is left to mail.css, which an app need not import.

## Scope of version 1

In:
- `background-image` (the first layer that is a `url()`), `background-size`, `background-position`, `background-repeat`,
  as longhands, and in the `background` shorthand (which resets the ones it leaves out, as in CSS).
- The legacy `background` attribute, as a presentational hint (`background-image`) on `body`, `table`, `thead`, `tbody`,
  `tfoot`, `tr`, `td`, `th`, as HTML specifies it; drawn only where the host is supported (below).
- Hosts: `div`, `p`, `center`, `section`, `article`, `header`, `footer`, `main`, `aside`, `nav`, `figure`, `blockquote`,
  `address`, `h1`–`h6`, `td`, `th` (a new `background: true` in tags.ts's TagInfo), whose resolved `display` gives them a
  box a positioned child can fill: none (the tag's own), `block`, `inline-block`, `flow-root`, `list-item`,
  `table-cell`, `flex`, `inline-flex`, `grid`, `inline-grid`. Not `inline` or `contents` (no box of their own),
  nor the table-internal displays a `div` may be given.

Out, each falling back to the background colour, today's rendering:
- Tiling. Where the email leaves `background-repeat` at its default (`repeat`, never written), the image is drawn
  once, where the first tile would be: right for a hero sized to its cell, the common case (builders leave the
  default). Where the email *writes* a repeat on an axis (`repeat`, `repeat-x`, `repeat-y`, `space`, `round`, in the
  longhand or the shorthand) and tiles would show on it (the size is neither `cover` nor `100%` on that axis), it is a
  texture, and one tile in a corner is worse than the colour: no background is drawn.
- `table`, `tr`, `thead`, `tbody`, `tfoot` and the body. Nothing can stand inside a table's structure in markup (the
  HTML parser would foster-parent it out of a template rendered as HTML), and body backgrounds are mostly tiles.
- The layers below the first `url()` one, and falling back to them when it fails to load.
- Layers above it: the image is drawn only when every layer above it is `none` or one gradient of one colour. An
  opaque one hides the image (as in CSS: no background is drawn, the colour as today); a translucent one
  (`linear-gradient(rgba(0,0,0,.5), rgba(0,0,0,.5)), url(hero.jpg)`, the darkened hero builders write under light
  text) is drawn over the image as its `overlay` colour. Any other image above (another `url()`, a real gradient,
  two overlays): no background is drawn, as today.
- Other gradients (beyond one colour), `image-set()`.
- `background-attachment` (always `scroll`), `background-origin`, `background-clip`.
- In the template rendering (a body known at build time, a use that fills a slot), a background the dark scheme
  changes: none is drawn there, so the colours (`light-dark()`, which follow the scheme) never put dark-scheme text on
  the light image. The script builder draws both ([Dark scheme](#dark-scheme)).
- The layer drawn through the app's `image` slot (below).

## Parsing and the cascade

values.ts:
- New longhands, cascaded like the others but never written to a `Style`: `background-image`,
  `background-position`, `background-size`, `background-repeat`. Each holds its whole layer list. Their values are an
  internal form, never CSS (so the `safe` gate and `finish` never see them; they are not in PROPERTIES):
  `background-image` a JSON array of the layers' URLs as written (the `url` token's decoded value, or a `url()`
  function's one string argument), `null` for `none` and for any other image; the others the re-serialized lists,
  `|`-separated. `background-repeat` keeps `''` for a value the email did not write (the shorthand's reset, the initial
  value), so the renderer can tell the default `repeat` from a written one (Scope, tiling).
- `background-image`: `none` or images, comma-separated; each a `url` token, `url("…")`, or a function of
  IMAGE_FUNCTIONS. Anything else invalidates the declaration. `bad-url` invalidates it. A one-colour gradient is kept as
  its colour (`{ color }` in the internal form; solidGradient's checks, without its opacity condition, which the
  overlay rule applies), any other function as `null`.
- `background-position` (CSS Backgrounds 3's `<bg-position>`, one to four values) normalized to the four-value form
  `left|right <length-percentage> top|bottom <length-percentage>` (`center` is `left 50%`, `right` alone `left 100%`,
  `bottom 10px` stays `bottom 10px`). Lengths as `length()` reads them (no viewport units, no calc()); negative
  offsets allowed (a background may start outside its box; it is clipped).
- `background-size`: `cover`, `contain`, or one or two of `auto` and non-negative length-percentages (one value means
  `<v> auto`).
- `background-repeat`: per axis, `repeat-x` is `repeat no-repeat`, etc.; kept as the two-keyword form.
- `background` shorthand: per layer `<image> || <position> [/ <size>]? || <repeat> || <attachment> || <box>{1,2}`,
  the colour only in the last layer, as today. The position is one contiguous run (one to four values, the three-value
  forms such as `center top 10px` included), the size only right after `/`, which only follows a position. Today's
  `background()` is a lax keyword bag; the strict grammar must accept everything browsers accept, so the colour of
  every value browsers accept stays as it is (checked against Chromium, Tests).
  It assigns `background-color` exactly as it does today (its tests must pass unchanged), plus the four new longhands
  (`none` / `left 0% top 0%` / `auto auto` / `''`, the unwritten repeat, for what a layer leaves out). A value invalid under this
  grammar is invalid as a whole, as in a browser; the existing colour cases are checked not to change.
- `inherit`, `initial`, `unset` on the new longhands are their initial value (backgrounds do not inherit; `inherit`
  copying a parent's image into a child is a rarity not worth the cascade work).

hints.ts: `background` attribute on the elements above → `background-image` with the attribute's trimmed value as its
one URL.

index.ts: `LONGHANDS` gains the four (the 90-longhand mask bound still holds). `Resolved` gains
`backgrounds: Map<RawElement, RawBackground>` (`{ url, position, size, repeat }`, the first `url()` layer and the
other lists' entry at its index, cycling as CSS does), from the light cascade's values, and
`darkBackgrounds: Map<RawElement, RawBackground | null>` for an element whose dark cascade (computed already when a
matched rule is of one scheme only) gives another one (`null`: none in the dark scheme). Both are cached on the same
shared node as the style (`at.bg`, `at.darkBg`), so an element whose style is shared shares them too. The four
longhands are not colours, so a dark rule that changes them makes the existing `other` check run the dark `finish`;
its `Style` diff ignores them (they are not in PROPERTIES), so `darkStyles` is unchanged. `finish` and `safe` are
unchanged.

## The tree

sinter.types.ts:

```ts
export interface Element {
  …
  /**
   * Its background image, where it may have one (version 1: the first `url()` layer, on a block or a cell), with a
   * `src` the options allow. <mail-body> draws it under the element's content as a decorative image.
   */
  background?: Background;
  /**
   * Its background image where it is shown in the dark scheme, when the email's `prefers-color-scheme: dark` rules
   * change it: another one, or `null` for none. Absent: the same as `background`. Applied by `<mail-body>`'s script as
   * `dark` is; the template rendering draws `background` alone.
   */
  darkBackground?: Background | null;
}

export interface Background {
  /** the image's URL under `images`, `proxy`, `cid` and `dataImages`, as an `<img>`'s `src` */
  src: string;
  /** `background-size`: `cover`, `contain`, or the width and height (`auto` for the image's own) */
  size: string;
  /** `background-position`, four values: `left|right <offset> top|bottom <offset>` */
  position: string;
  /** `background-repeat`, per axis: `repeat`, `no-repeat`, `space` or `round`, each (drawn once, in version 1) */
  repeat: string;
  /** a translucent colour drawn over the image: the one-colour gradient layer above it, if any */
  overlay?: string;
  /**
   * How <mail-body> draws it: the image's geometry in the element's padding box. Derived from the fields above by
   * parse.ts; a renderer's detail, which may change with the way backgrounds are drawn.
   */
  layer: BackgroundLayer;
}

export type BackgroundLayer = {
  [P in 'left' | 'right' | 'top' | 'bottom' | 'width' | 'height' | 'translate' | 'object-fit' | 'object-position']?: string;
};

export interface ParseOptions {
  …
  /** keep background images (default true); false leaves them out, their origins not counted */
  backgrounds?: boolean;
}
```

`Background` keeps the meaning (what a later renderer, or an app, needs); `layer` is what the templates bind, as they
cannot call a function of the library.

parse.ts:
- `image()` is split: `imageSrc(raw, cx)` returns the `src` under the options for a raw URL (cid map or template;
  raster `data:` within `dataImages`; absolute `http(s)` counted in `origins`, then allowed, proxied or left out;
  `encrypted` without `consent` already folded into `images`), used by `<img>` and backgrounds alike. A relative URL is
  no image, as for `<img>`.
- In `element()`, after the style is projected (for the dark background, the host's style with its `dark` laid over,
  as build.ts's `styleOf` lays it, so a host hidden or made inline in the dark scheme is checked as it is shown there): a raw background on a host tag, with a supported `display`, whose box
  is not a pixel (`pixel(style)`: its width and height both known and ≤ 1px, as for images) and with the option on,
  goes through `imageSrc`. Otherwise it is dropped before that, so it loads nothing and its origin is not counted.
  An element hidden by the email (`display: none`) keeps it, as an `<img>` there keeps its `src`, and counts its
  origin; the renderers never build it.
- With a `src`, `background` is set and frozen with the rest; without (blocked), it is left out and the origin counted,
  as for a blocked `<img>`. The dark background goes through the same steps, and its origin is counted too (either may
  load); `darkBackground` is set only when what it gives differs from `background` (another `src`, size, position or
  repeat, or one kept where the other is not: `null` when the dark scheme has none or it is dropped there).
- `backgrounds` joins `optionsOf`, `last()`'s comparison, `parseTree`'s key and `parseOnce`.
- A budget per body: at most 500 backgrounds (light and dark together) and 1 MiB of their `src` characters in all.
  One rule of the email's `<style>` can give the same 64 KB `data:` URL to ten thousand cells; one string in memory, but
  hundreds of MB in a tree sent as JSON (the documented server flow), and ten thousand `<img>`. Past the budget a
  background is dropped before `imageSrc` (nothing loads, its origin is not counted), in document order.
- `Background` and its `layer` are frozen when made (`F()` in `element()` is shallow, and `frozen()` relies on each
  node freezing its own).
- `layer(size, position)`:
  - `cover` / `contain`: `left: 0; top: 0; width: 100%; height: 100%; object-fit: <it>; object-position: <position>`
    (object-position takes the same four-value syntax and places the content as background-position places the image).
  - `100% 100%`: the same with `object-fit: fill`.
  - otherwise `object-fit: fill`, `width` and `height` the size's (`auto` keeps the image's own size, or its ratio
    with the other one set; a percentage is of the wrapper, the padding box, as background-size's), and per axis:
    `left p%` → `left: p%` with a translate of `-p%` (CSS puts the image's p% point on the box's p% point);
    `right p%` → `left: (100 − p)%`, translate `−(100 − p)%`; `left <len>` → `left: <len>`; `right <len>` →
    `right: <len>`; the same for `top`/`bottom`. `translate: <x> <y>` only when one is not 0.

Untouched: mail.plain (no backgrounds), mail.text and mail.links (the layer is not a node), mail.unquoted (copies
elements with `...n`, so `background` stays).

## Rendering

The three renderers draw the same markup.

- Generated components (scripts/build-components.mjs): for each tag with `background: true`, and for `td`/`th` in
  mail-table, a condition `drawn` = `typeof node.background?.src === 'string' && node.darkBackground === undefined &&`
  the display check (`!node.style.display || <one of BACKGROUND_DISPLAYS>`, written out by the generator). The host's
  `data-sn-style` gains `position: drawn ? 'relative' : null, isolation: drawn ? 'isolate' : null`, and its content
  starts with `<template data-sn-if="drawn">…wrapper, img, overlay…</template>`. The img binds `src` from
  `node.background.src` (`data-sn-attr`, with `srcset: null` as mail-img does) and its geometry from a fixed list of
  keys, read with optional chaining (`node.background?.layer?.left`), so a truthy non-object in a JSON tree throws
  nothing. The constant ones are bound on the condition, as above.
- Sinter's compile checks on the generated markup (an `<img>` with a bound `src` and no `width`/`height`, literal
  `aria-hidden`, which mail-width.html already writes) are run on one generated component first, before the rest.
- mail-live: unchanged (it is mail-tree's markup).
- build.ts (mail-view): in `node()` and in `table()`'s cells, **after** the children are built (`flow()`'s fast path,
  `e.textContent = …` for a lone text child, would remove anything added before it: the common hero cell), a host
  whose tag and shown display pass the check gets the two host properties and the wrapper, img and overlay, created
  with `createElement` and inserted as its first child. The element is a clone of its prototype (cached by style and
  tag), and the layer is added to the clone only, never to a prototype. `src` through `attrAllowed`, every property
  through `put()` (`styleAllowed`), the geometry from the same fixed key list, never by iterating `layer` (a tree from
  JSON may hold anything). A `background` that is not an object, or whose `src` is not a string, draws nothing.
- Not through the `image` slot: a fill renders an `<img>` in flow with the email's box styles, and the layer needs its
  own. Documented: an app that enforces something in its `image` fill sets `backgrounds: false`, or handles them
  through `images` and `proxy`, which apply to backgrounds too.

## Dark scheme

An email that swaps its hero or its illustration for the dark scheme
(`@media (prefers-color-scheme: dark) { .hero { background-image: url(hero-dark.jpg) !important } }`), or drops it there,
gets `darkBackground`.

- build.ts (mail-view): a host's background in a build is `darkBackground` (when present, `null` meaning none) where the
  build's scheme is dark, else `background`; asking for the scheme exactly as `styleOf` does, at the first element
  with a dark style or a dark background, so the build sets `dark` on its fragment and mail-view rebuilds when the
  scheme the root is shown in changes, as it does for dark styles. The host properties (`position`, `isolation`) are
  set only when the build draws a layer. Only the image of the scheme shown is built, so only it loads.
- Templates: where `darkBackground` is present (the dark scheme changes the background), no background is drawn (the
  colours follow the scheme through `light-dark()`, and dark-scheme text on the light image would be unreadable);
  where it is absent, `background`, which is the same in both. Considered and not taken: a `<picture>` with a
  `<source media="(prefers-color-scheme: dark)">`, which needs no script but follows the system's scheme, not the one
  the email is shown in: an app that keeps an email light on a dark system (`mail-light`) would get the dark image on
  a light canvas. Inline CSS cannot switch an image by scheme (`light-dark()` takes colours only).
- Privacy: the dark image loads only where the email is shown dark, which tells its sender the reader's scheme, as a
  dark-only `<img>` (a swapped logo) already does; both stay under `images`, blocked by default.

## Safety

- No new sink: the layer is an `<img src>` through `attrAllowed`; its styles are fixed keys, checked by `styleAllowed`.
  `url(` is still never written to a style.
- Same URL policy as `<img>`, from one function: blocked by default, proxied, `cid:` only through the app's map or
  template, raster `data:` only, within `dataImages`; a decrypted body loads none without consent; origins reported.
- Contained: the image cannot leave its host (clipped by the wrapper, under the host's stacking context) and cannot
  cover the host's text or take its clicks. A JSON tree's `layer` can only move or size the image inside that clip,
  and its host is drawn only after the renderer's own tag and display check (The approach). Considered and not
  taken: making `.mail-box` positioned and isolated as a second containment, which would change the paint order of
  every email against the app (below) to guard what the renderer's check already rules out.
- Bounded: the budget per body (parse.ts), spent in document order, bounds the tree's size and the number of layers.
  The parse stays linear: a value keeps at most 32 layers; a long value is a short token in the cascade (V8 hashes a
  string over about 16 K characters by its length alone, so long values of one length would be compared in full at
  every Map lookup); the layer drawn is picked once per distinct value, light and dark compared once per pair, and a
  URL goes through the policy once per picked background.
- Tracking pixels: a background on a ≤ 1 × 1 box is dropped and its origin not listed, as an `<img>` is.
- Requests: one per element (the first layer only), at most as many as the email has hosts, as images are now.
  Hidden elements are not built, so their backgrounds load nothing (as for images).
- Accessibility: decorative, hidden from assistive technology, as a CSS background is.

## Known differences from CSS

- Tiling, as above.
- With a border, CSS paints the background under it (`background-clip: border-box`); the layer stops at the padding
  box, and `border-radius: inherit` rounds it with the outer radius rather than the inner one. Invisible with a solid
  border; a dashed or translucent one shows the difference.
- `background-attachment: fixed` scrolls.
- An image that fails to load shows nothing (`alt=""`; checked to show no broken-image placeholder), where CSS would
  show the next layer.
- Paint order: a host with a layer is positioned and a stacking context, so it paints with positioned content. A float
  before it that intrudes into its box (`<img align=left>`, `<table align=left>`) is painted under the host's colour
  and image, where CSS paints the float on top; and the host paints over an app's element earlier in the page that is
  positioned without a `z-index` (a `position: sticky` header). docs/mail.md tells apps to give such overlays a
  `z-index`.
- Printing prints the image, where browsers leave CSS backgrounds out by default.

## Tests

- Dark scheme: parse.test.ts for `darkBackground` (swapped, removed in dark, added in dark only, unchanged → absent,
  origins of both); a browser test that mail-view draws the dark image when the root is shown dark and rebuilds on a
  scheme change, and the template rendering draws the light one.
- css.test.ts: each longhand's grammar and normal form; the shorthand's layers, its resets and its `/` placement;
  every existing `background` colour case unchanged; cascade order between shorthand and longhands, `!important`,
  `<style>` rules; the legacy attribute.
- css.browser.test.ts: validity and normalized position and size compared with Chromium for a table of values, and the
  shorthand's colour result for a table of valid and invalid `background` values (beyond today's cases).
- parse.test.ts: the shapes (an empty animated box with two layers, a cell with the attribute and `cover`, explicit
  sizes and positions per edge); `layer` for each; every policy (`block`, `allow`, `proxy`, `cid` map and template,
  `data:` limit, `encrypted` with and without `consent`); origins counted or not (unsupported host, inline, pixel,
  option off); a frozen tree; the parse cache keyed by the option.
- components.test.ts: the generator's `--check`; the layer's markup in a div and in a cell.
- Hostile trees (JSON): a host with `display: contents`, `inline`, `table-row`, a non-host tag, a truthy non-object
  `background`, a `layer` with extra keys: nothing drawn outside the host's box or at all, nothing thrown.
- build.ts: a cell whose only child is text keeps its layer.
- Budget: the 500th and 1 MiB limits; past them, no `background` and no origin.
- Overlay and repeat rules: a translucent gradient above (overlay), an opaque one (none), two (none); default repeat
  (drawn), written `repeat` with `auto` size (none), written `repeat` with `cover` (drawn).
- The float case of Known differences, as documented.
- Pixel comparisons allow 1 px, as backgrounds and replaced content snap differently.
- Cross-browser: CI runs Chromium only (docs/mail.md). Before release, a manual check in Firefox and Safari of cells
  (`border-collapse: collapse`, `rowspan`, `vertical-align: middle`), blocks and the broken-image case.
- Browser tests, in all three renderers: the layer's image lands where Chromium paints the same CSS background
  (cover, contain, explicit sizes, each edge and percentage) by pixel comparison against a reference element with the
  real CSS; the host's size is unchanged; text over it is visible and its links clickable; nothing paints outside the
  host; no style attribute in a body built at run time (CSP).

## Docs

docs/mail.md: the background section (what is drawn and how, the limits, the `backgrounds` option, the `image` slot
note, the paint-order note for apps' overlays); "`url()` in any value" (docs/mail.md:127) stays true for styles, with a
pointer, and "No `position`" (:1163) is reworded: the email still sets none, the library sets it on a host it draws a
background in. docs/proposals/sinter-mail.md: the "Later" entry
for background images points here. llms.txt and README where they list what is kept.

## Later

- A typed background binding in sinter (the app passes a URL, sinter validates it as an image `src` and writes
  `background-image` itself), for tiling and table, row and body backgrounds; `Background`'s fields are what it would
  need, so the tree need not change.
- Lower layers as fallbacks; dark backgrounds in the template rendering.

## Review 1

NO-GO, one blocking finding; each finding and what the design does now:

1. Blocking: a JSON tree's `display: contents` host lets the layer escape → each renderer checks the host's tag and
   shown display (The approach; Rendering). The suggested `.mail-box` containment is not taken (Safety).
2. `flow()`'s fast path removes the layer → built after the children (Rendering).
3. Layers above the first `url()` ignored → drawn only under `none` or one one-colour gradient, a translucent one as
   `overlay` (Scope).
4. Paint order outside the host → Known differences, docs, a test.
5. Template rendering in the dark scheme → no background there where the dark scheme changes it (Dark scheme).
6. The image is selectable → `user-select: none`.
7. Size amplification → a budget per body (parse.ts).
8. Written tiling → no background where tiles would show (Scope).
9. The shorthand's grammar → three-value positions, `<box>{1,2}`, `/` after a position; a Chromium table on the colour.
10. Cross-browser → a manual Firefox and Safari check before release (Tests).
Nits: frozen explicitly; optional chaining; `overflow: clip`; 1 px tolerance; printing; docs/mail.md:1163; the
compiler run first.

## Review 2

GO. Should-fix items, folded into the implementation:

1. The shorthand resets `background-repeat` to `''` (unwritten), not `repeat repeat`: `background: url(hero.jpg) center`
   is drawn.
2. The generated condition uses an object lookup for the display (`({ '': 1, block: 1, … })[node.style.display ?? ''] === 1`),
   as mail-node dispatches, to stay under sinter's expression complexity limit (SN507).
3. SN530 (an `<img>` with no `width`/`height` in a list that arrives late) is checked with an app build over a late
   resource early on; the layer always writes `width` and `height` (`auto` included), which also keeps an app's
   `img { width: 100% }` off an `auto auto` layer; literal attributes are added if the check still warns.
4. `colored()` counts a kept `background` as a colour of its own, so an email with a light image and no colours gets
   `body.light` (a light canvas) on a dark page.
5. Never in the orphan branch: a cell outside a table (build.ts's bare `<span>`, mail-orphan) draws no background;
   in the hostile-tree tests.
6. Overlay: `darkBackground` compares `overlay` too; the overlay layer must cover the box (the existing `WHOLE`
   test: no size, no position, no `no-repeat`), otherwise no background is drawn.
7. Default on: apps that gate images in their `image` fill now see backgrounds load past it under `allow` or `proxy`.
   Called out in docs/mail.md and the release notes; `backgrounds: false` turns them off.

Nits taken: a host with `overflow: auto|scroll` scrolls the layer with its content, and a tile under the default
repeat shows once (Known differences); an opaque one-colour gradient above the `url()` keeps its colour as the
background colour (today's multi-layer path gives `transparent`); `unquoted()`'s image check counts backgrounds; the
Scope wording on table-internal displays; positions read lengths with a mode for any negative value.

## Implementation review 1

NO-GO, one blocking finding; all addressed:

1. Blocking: the parse was quadratic (elements × the length of a background value): pickBackground parsed the value
   again per element, and the policy read the URL again. Now picked once per distinct value (a memo per resolve), a
   URL's `src` once per body, at most 32 layers kept per value; a test parses five thousand elements under a 900 KB
   rule, 20,000 layers and 20,000 positions, in well under a second each.
2. A translucent gradient placed by a percentage or a keyword (`background-position: center` written as a longhand)
   was not taken as the overlay: a box-sized gradient covers the box wherever a percentage puts it; only a length
   moves it.
3. The containment test could not fail (it looked at the wrapper's box, and hit-tested through `pointer-events:
   none`): now pixels, the ring around the host the page's white, a check that fails when the clip is taken out.
4. The renderings differed on untrusted values: the templates now use a display, a layer value or an overlay only
   when it is a string (and an overlay when not empty), and the script draws the layer with a `src` sinter refuses
   left out, as the templates do; the hostile tree's markup is compared.
5. Tests added: the layer's markup in the components, the budget past its end (no origin), a host that has a box in
   the dark scheme only (now drawn there).
6. The budget was spent children first: now in document order, so the hero around the cells keeps its own.
7. Docs: a floated linked image under a background loses its clicks there; a background on an element of no height
   loads under `allow`, as an image would.

## Implementation review 2

GO, with should-fixes, all addressed:

1. Still O(elements × length) where two long values have one length (a `data:` URL in a light rule, another in a
   dark one), or one URL reaches elements through two rules: V8 hashes long strings by length, so every Map lookup
   and comparison read them in full. Long background values are now tokens during a resolve (module state held in a
   const object: a module with a top-level `let` is not run at build time), light and dark are compared once per
   pair, the policy's cache is by background object, and the dark cascade's check for other styles skips the
   background longhands. The perf test covers these cases, each element with its own style.
2. The clip relies on `overflow: clip`, which Safari before 16 ignores: the wrapper has `clip-path: inset(0)` too.
3. A background sized at most 1 × 1 pixel (`0 0`, `1px 1px`) on a box of any size is a beacon, left out as a pixel is.

Not changed: an overlay whose image is blocked is not kept as the background colour (as before this feature); a
`-9999px` position on a normal box still loads under `allow` (documented: proxy). Found, and fixed with it: a long
`font-family` value given to many elements had the same quadratic cost (before this feature too), and was written
into the tree once per element; a list now keeps 16 families of at most 128 characters (values.ts, fontFamily).
