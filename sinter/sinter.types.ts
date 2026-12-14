// The tree that mail.parse (HTML) and mail.plain (plain text) return, and that <mail-body> renders. An app
// names these in its own declarations (`export type { Body } from '@tiavision/sinter-mail'` in its
// src/sinter.types.ts); an API that runs the parse on the server sends this tree as JSON.
//
// Every element is one the browser's own parser would build from the same HTML, restricted to the tags
// of sinter/tags.ts, with only that tag's attributes and the properties the cascade resolved for it.

/** The allowed tags (sinter/tags.ts is the table; test/components.test.ts checks that the two agree). */
export type Tag =
  | 'a' | 'abbr' | 'address' | 'article' | 'aside' | 'b' | 'bdi' | 'bdo' | 'blockquote' | 'br' | 'caption'
  | 'center' | 'cite' | 'code' | 'col' | 'colgroup' | 'dd' | 'del' | 'details' | 'dfn' | 'div' | 'dl' | 'dt'
  | 'em' | 'figcaption' | 'figure' | 'font' | 'footer' | 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6' | 'header'
  | 'hr' | 'i' | 'img' | 'ins' | 'kbd' | 'li' | 'main' | 'mark' | 'nav' | 'ol' | 'p' | 'pre' | 'q' | 's'
  | 'samp' | 'section' | 'small' | 'span' | 'strike' | 'strong' | 'sub' | 'summary' | 'sup' | 'table'
  | 'tbody' | 'td' | 'tfoot' | 'th' | 'thead' | 'time' | 'tr' | 'tt' | 'u' | 'ul' | 'var' | 'wbr';

/** The attributes an element may keep (which ones a tag keeps: sinter/tags.ts). Values are strings. */
export interface Attrs {
  href?: string;
  title?: string;
  src?: string;
  alt?: string;
  width?: string;
  height?: string;
  id?: string;
  dir?: string;
  lang?: string;
  colspan?: string;
  rowspan?: string;
  headers?: string;
  scope?: string;
  abbr?: string;
  span?: string;
  start?: string;
  reversed?: string;
  type?: string;
  value?: string;
  open?: string;
  cite?: string;
  datetime?: string;
  /** on a table: `presentation` (or `none`), a layout table, not data; no other role is kept */
  role?: string;
}

/**
 * The declarations the cascade resolved for an element: its legacy attributes, the email's `<style>`
 * rules and its `style` attribute, in that order of precedence, then only the allowed properties
 * (sinter/tags.ts, PROPERTIES), each value re-serialized. Rendered inline with `data-sn-style`.
 */
export type Style = { [P in Property]?: string };

export type Property =
  | 'color' | 'background-color'
  | 'font-family' | 'font-size' | 'font-style' | 'font-weight' | 'font-variant'
  | 'line-height' | 'letter-spacing' | 'word-spacing'
  | 'text-align' | 'text-decoration' | 'text-transform' | 'text-indent' | 'white-space'
  | 'vertical-align' | 'word-break' | 'overflow-wrap'
  | 'width' | 'height' | 'min-width' | 'max-width' | 'min-height' | 'max-height'
  | 'margin-top' | 'margin-right' | 'margin-bottom' | 'margin-left'
  | 'padding-top' | 'padding-right' | 'padding-bottom' | 'padding-left'
  | 'border-top-width' | 'border-right-width' | 'border-bottom-width' | 'border-left-width'
  | 'border-top-style' | 'border-right-style' | 'border-bottom-style' | 'border-left-style'
  | 'border-top-color' | 'border-right-color' | 'border-bottom-color' | 'border-left-color'
  | 'border-top-left-radius' | 'border-top-right-radius' | 'border-bottom-right-radius' | 'border-bottom-left-radius'
  | 'border-collapse' | 'border-spacing' | 'table-layout' | 'caption-side'
  | 'display' | 'list-style-type' | 'list-style-position' | 'overflow' | 'opacity' | 'box-sizing' | 'float' | 'clear';

export interface Text {
  type: 'text';
  value: string;
}

export interface Element {
  type: 'element';
  tag: Tag;
  attrs: Attrs;
  style: Style;
  /**
   * what the element is in the message: quoted history (a reply's earlier messages), the signature. mail.plain
   * sets them from `>` lines and `-- `; mail.parse from what mail clients write around them (Gmail, Apple Mail,
   * Thunderbird, Outlook, Yahoo, Proton). Rendered as the classes `mail-quote` and `mail-signature`.
   */
  part?: 'quote' | 'signature';
  /**
   * what the element's style is where it is shown in the dark scheme, when the email's `prefers-color-scheme: dark`
   * rules change more than its colours (which are `light-dark()` in `style`): those properties only, `''` for one the
   * dark scheme leaves unset. A logo swapped (`{ display: 'none' }` on the dark one, `{ display: 'block' }` on the
   * white one), a light spacer row hidden. `<mail-body>`'s script applies it where its root is shown dark; the
   * template rendering (a body known at build time, or the `link` and `image` slots filled) shows `style` alone.
   */
  dark?: Style;
  /**
   * Its background image, on a block or a cell (sinter/tags.ts, `background`), with a `src` the options allow: the
   * first `url()` layer of its `background`, `background-image` or `background` attribute. <mail-body> draws it under
   * the element's content, as a decorative image clipped to its box (docs/mail.md, Background images).
   */
  background?: Background;
  /**
   * Its background image where it is shown in the dark scheme, when the email's `prefers-color-scheme: dark` rules
   * change it: another one, or null for none. Absent: the same as `background`. `<mail-body>`'s script draws it where
   * its root is shown dark; the template rendering draws no background on an element that has one.
   */
  darkBackground?: Background | null;
  children: Node[];
}

/** a background image, as mail.parse keeps it (Element.background) */
export interface Background {
  /** the image's URL under `images`, `proxy`, `cid` and `dataImages`, as an `<img>`'s `src` */
  src: string;
  /** `background-size`: `cover`, `contain`, or the width and height (`auto` for the image's own) */
  size: string;
  /** `background-position`, four values: `left|right <offset> top|bottom <offset>` */
  position: string;
  /** `background-repeat`, per axis (`repeat`, `no-repeat`, `space`, `round`): the image is drawn once whatever it says */
  repeat: string;
  /** a translucent colour drawn over the image: a gradient of one colour in a layer above it */
  overlay?: string;
  /**
   * How <mail-body> draws it: the image's geometry in the element's padding box, derived from the fields above. A
   * renderer's detail, which may change with the way backgrounds are drawn.
   */
  layer: BackgroundLayer;
}

/** the image's properties in the layer <mail-body> draws a background as (Background.layer) */
export type BackgroundLayer = {
  [P in 'left' | 'right' | 'top' | 'bottom' | 'width' | 'height' | 'translate' | 'object-fit' | 'object-position']?: string;
};

export type Node = Element | Text;

export interface Body {
  type: 'body';
  /** the resolved style of the email's `<body>` (its background, its font), rendered on the root */
  style: Style;
  children: Node[];
  images: ImageInfo;
  /**
   * The colour schemes the email is written for, `light` before `dark`; absent when it says nothing (it was
   * written for a white page). Those its `color-scheme` and `supported-color-schemes` metas name, or the
   * `color-scheme` property of its `<html>` or `<body>`; and `dark` whenever its colours change with
   * `prefers-color-scheme`: then those colours are `light-dark(<light>, <dark>)` in the elements' styles, and
   * follow the colour scheme the body is shown in. With `dark` here, the email may be shown on a dark page as
   * it is; without, an app keeps it light there (`color-scheme: light` around it).
   */
  schemes?: ('light' | 'dark')[];
  /**
   * Set when the email keeps a light canvas on a dark page: it sets colours of its own (a text or background colour
   * anywhere it shows) and does not say they work on a dark page (no `dark` in `schemes`), so it was written for a
   * white one, and its dark text would be unreadable on a dark page. <mail-body> puts `mail-light` on its root,
   * which mail.css (or the app) gives a light canvas. Absent for an email without colours, which takes the page's.
   */
  light?: true;
  /** set when an element is quoted history (`part: 'quote'`): an app can offer to show it, and mail.unquoted leaves it out */
  quotes?: true;
}

export interface ImageInfo {
  /** every remote image's origin (`https://cdn.example`), sorted, once each, whatever `images` is; not a 1 × 1 pixel's, which is left out */
  origins: string[];
}

export interface ParseOptions {
  /**
   * What a remote (`http:`, `https:`) image becomes: `'block'` (the default) leaves it out, keeping its box;
   * `'allow'` keeps it as written; `'proxy'` keeps it through the `proxy` template.
   */
  images?: 'block' | 'allow' | 'proxy';
  /** with `images: 'proxy'`: a URL template with `{url}` once, `'/api/email/proxy-image?url={url}'` */
  proxy?: string;
  /**
   * `cid:` images (inline parts): a map from content id (without `<>`) to a URL, or a template with
   * `{cid}` once. An unresolved one is left out.
   */
  cid?: Record<string, string> | string;
  /** the width `@media` rules are evaluated at: `'wide'` (the default, 800 px) or `'narrow'` (375 px) */
  media?: 'wide' | 'narrow';
  /** the largest `data:` image kept, in characters of its URL (default 65536; 0 keeps none) */
  dataImages?: number;
  /**
   * the HTML part has `hp-legacy-display="1"` in an encrypted payload (RFC 9788): every `div` in the body with class
   * `header-protection-legacy-display` (the protected headers repeated for clients that cannot read them) is left
   * out with its content. Default false: a class alone drops nothing.
   */
  legacyDisplay?: boolean;
  /**
   * the body was decrypted: remote images are blocked, whatever `images` says, unless `consent` is also given;
   * `images.origins` is reported either way. `cid:` and `data:` images are unaffected. Default false.
   */
  encrypted?: boolean;
  /**
   * keep background images (default true): drawn as decorative images under the element's content, under the same
   * `images`, `proxy`, `cid` and `dataImages` as `<img>`, but not through `<mail-body>`'s `image` slot. False leaves them
   * out (and their origins out of `images.origins`).
   */
  backgrounds?: boolean;
  /** with `encrypted`: the reader asked to load this message's remote images (their click, never a standing setting) */
  consent?: boolean;
}

export interface PlainOptions {
  /** the text is `format=flowed` (RFC 3676): soft line breaks are joined back into paragraphs */
  flowed?: boolean;
  /** with `flowed`: `DelSp=yes`, the space before a soft line break is removed too */
  delsp?: boolean;
}

/**
 * What is worth a second look about a link:
 * - `host-mismatch`: the text names a host (a URL, `www.…`, `name.tld`, or an email address's domain) that is not the
 *   link's host, nor a parent or a subdomain of it (`www.` aside); for an http(s) link.
 * - `address-mismatch`: a mailto link whose text holds an email address it does not write to.
 * - `userinfo`: an http(s) link with a user name or password before its host (`https://paypal.com@evil.example/`).
 * - `ip`: an http(s) link to an IP address (IPv4 in any form the URL parser reads, or IPv6) instead of a name.
 * - `idn`: an http(s) link to an internationalized host (an `xn--` label), each label in one script.
 * - `homograph`: the same with a label that mixes Latin, Greek, Cyrillic or Armenian letters, or is written in
 *   Cyrillic letters that all look Latin under a TLD that is not Cyrillic (`аррӏе.com`). Never with `idn`.
 */
export type LinkFlag = 'host-mismatch' | 'address-mismatch' | 'userinfo' | 'ip' | 'idn' | 'homograph';

/** a link checked: what mail.checkLink returns, and what mail.links and <mail-body>'s `mail-link` event carry */
export interface LinkCheck {
  /** the href, as given */
  href: string;
  /** the text, as given */
  text: string;
  /** the link's host as the URL standard serializes it (lowercase ASCII, punycode; `[…]` for IPv6), for http(s) links; else null */
  host: string | null;
  /**
   * what the text claims to be, when it claims something: for an http(s) link, the host of the first name in the text
   * that differs from `host` (else of the first name), in the same form as `host`; for a mailto link, the first
   * address in the text that it does not write to (else the first address); null when the text names nothing
   */
  shown: string | null;
  /** what is worth a second look, in the order of LinkFlag's list; empty for an unremarkable link */
  flags: LinkFlag[];
}

/**
 * a link of the body, as mail.links returns it and <mail-body>'s `mail-link` event carries it: mail.checkLink's
 * result, with `text` the link's text as mail.text gives it (the check reads it without what the email's styles hide)
 */
export interface LinkInfo extends LinkCheck {}
