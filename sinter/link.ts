// `mail.checkLink(href, text)`: what a link's text claims and where the link goes, compared, for an app that warns
// before it opens a link that may not be what it says (phishing). Pure analysis, no lookups: the host the URL parser
// reads from the href, what the text names (a URL, a `www.` name, a bare `name.tld`, an email address), and short
// codes for what is worth a reader's second look (`flags`).
//
// This module imports only the punycode decoder (mime/punycode.ts, which imports nothing), never the parser or the
// reader, so mail.checkLink stays an ordinary helper when an app makes the package lazy. Pure, with no globals but the
// language's and URL, and linear in the text: the text is cut to MAX_TEXT characters and at most MAX_TOKENS names in
// it are read.
import { punycode } from './mime/punycode.js';
import type { LinkCheck, LinkFlag } from './sinter.types.js';

/** characters of the text read: a link's text past this is prose, not a name a reader takes for the target */
export const MAX_TEXT = 4096;
/** names read in one text */
export const MAX_TOKENS = 32;

/** invisible and format characters (zero-width, bidirectional controls, soft hyphen, variation selectors, fillers) */
const INVISIBLE = /[\p{Cf}\u034f\u115f\u1160\u3164\uffa0\ufe00-\ufe0f\u{e0100}-\u{e01ef}]/gu;
/** the dots IDNA reads as `.` (ideographic and fullwidth) */
const DOTS = /[\u3002\uff0e\uff61]/g;

/**
 * A name in running text, where no name character, dot, `@`, `+` or slash comes before it (so a run is read from its
 * start, and each attempt is linear): a URL with a scheme, its authority (1, 2) and the rest of it, so its path and query
 * are not read for names; an email address (3, 4); or a dotted run of letters, digits and hyphens (5) and the path
 * after it. The alternatives share no ambiguous quantifier, so the scan stays linear.
 */
const NAME = String.raw`(?<![\p{L}\p{N}\p{M}_.@+\-/\\])(?:(https?|ftp):\/\/([^\s/?#\\<>"']*)[^\s<>"']*|([\w.+\-]+)@([\p{L}\p{N}\p{M}\-]+(?:\.[\p{L}\p{N}\p{M}\-]+)+)|([\p{L}\p{N}\p{M}\-]+(?:\.[\p{L}\p{N}\p{M}\-]+)+)(?:[/?#][^\s<>"']*)?)`;

/** two-letter country codes that are file extensions in text more often than hosts (README.md, setup.py, main.rs, run.sh) */
const EXTENSIONS = new Set(['md', 'py', 'rs', 'sh']);
/** the delegated country-code TLDs */
const CC = new Set((
  'ac ad ae af ag ai al am ao aq ar as at au aw ax az ba bb bd be bf bg bh bi bj bm bn bo br bs bt bw by bz ca cc cd ' +
  'cf cg ch ci ck cl cm cn co cr cu cv cw cx cy cz de dj dk dm do dz ec ee eg er es et eu fi fj fk fm fo fr ga gd ge ' +
  'gf gg gh gi gl gm gn gp gq gr gs gt gu gw gy hk hm hn hr ht hu id ie il im in io iq ir is it je jm jo jp ke kg kh ' +
  'ki km kn kp kr kw ky kz la lb lc li lk lr ls lt lu lv ly ma mc md me mg mh mk ml mm mn mo mp mq mr ms mt mu mv mw ' +
  'mx my mz na nc ne nf ng ni nl no np nr nu nz om pa pe pf pg ph pk pl pm pn pr ps pt pw py qa re ro rs ru rw sa sb ' +
  'sc sd se sg sh si sk sl sm sn so sr ss st su sv sx sy sz tc td tf tg th tj tk tl tm tn to tr tt tv tw tz ua ug uk ' +
  'us uy uz va vc ve vg vi vn vu wf ws ye yt za zm zw').split(' ').filter((c) => !EXTENSIONS.has(c)));
/**
 * Generic TLDs a bare `name.tld` is read with: the common ones, and those phishing mail uses most. Not those that are
 * also file extensions (`zip`, `mov`, `one`, `run`), which link texts name as files.
 */
const GENERIC = new Set((
  'com net org info biz edu gov mil int name pro mobi asia jobs tel travel aero coop museum cat post ' +
  'app dev page web xyz online site website shop store top club live tech cloud blog news email link click space fun ' +
  'icu vip work today life wiki media digital network systems solutions services support help center company agency ' +
  'group global social studio design ltd inc llc finance bank money pay capital credit loan loans insurance health ' +
  'security win bid men date review trade party science racing accountant faith cricket stream download gdn kim rest ' +
  'bar cyou cfd sbs quest buzz monster lol mom beauty hair skin makeup boats autos yachts host hosting domains ' +
  'tokyo london nyc berlin paris').split(' '));

/**
 * Internationalized TLDs a bare `name.tld` is read with, in scripts written with spaces between words: Cyrillic and
 * Greek. Not the Chinese, Japanese or Thai ones: prose in those scripts runs sentences together at a full stop, which
 * IDNA reads as a dot.
 */
const IDN_TLDS = new Set(['рф', 'рус', 'укр', 'бел', 'срб', 'қаз', 'мкд', 'мон', 'бг', 'ею', 'ελ', 'ευ']);

/**
 * Whether `tld`, as written, ends the bare `name.tld` `run` in text: a known TLD in lowercase, or in capitals when the
 * whole name is (`PAYPAL.COM`). Not a capitalized one: `Hello.World` is no host, and `soon.In` is two sentences
 * without a space between them.
 */
function bareTld(tld: string, run: string): boolean {
  if (/^[a-z]+$/.test(tld)) return CC.has(tld) || GENERIC.has(tld);
  if (/^[A-Z]+$/.test(tld) && run === run.toUpperCase()) { const t = tld.toLowerCase(); return CC.has(t) || GENERIC.has(t); }
  return IDN_TLDS.has(tld) || /^xn--[a-z0-9-]+$/.test(tld);
}

/** a host as the URL parser serializes it, or null when it reads none */
function hostOf(name: string): string | null {
  if (!name || name.length > 253) return null;
  try {
    const h = new URL('http://' + name + '/').hostname;
    return h.endsWith('.') ? h.slice(0, -1) || null : h;
  } catch {
    return null;
  }
}

/** a dotted run's labels are a host's: each 1 to 63 characters, no hyphen at either end */
function labelsOk(run: string): boolean {
  for (const l of run.split('.')) if (!l || l.length > 63 || l.startsWith('-') || l.endsWith('-')) return false;
  return true;
}

/** a dotted run as a host a reader takes it for (`www.` and a name, or `name.tld` with a known TLD), or null */
function bareHost(run: string): string | null {
  if (!labelsOk(run)) return null;
  const labels = run.split('.');
  const www = /^www$/i.test(labels[0]!);
  if (www ? labels.length < 3 : !bareTld(labels[labels.length - 1]!, run)) return null;
  return hostOf(run);
}

/** the host of a URL's authority as written (`user:pass@host:port`), and a host the user part names, if any */
function authorityHosts(authority: string): string[] {
  const at = authority.lastIndexOf('@');
  let host = at < 0 ? authority : authority.slice(at + 1);
  host = host.startsWith('[') ? host.slice(0, host.indexOf(']') + 1) : host.replace(/:.*$/, '');
  const out: string[] = [];
  const h = hostOf(host);
  if (h) out.push(h);
  // `https://paypal.com@evil.example`: a reader reads the name before the `@`
  if (at > 0) {
    const user = authority.slice(0, at).replace(/:.*$/, '');
    const u = /^[\p{L}\p{N}\p{M}\-]+(?:\.[\p{L}\p{N}\p{M}\-]+)+$/u.test(user) ? bareHost(user) : null;
    if (u && u !== h) out.unshift(u);
  }
  return out;
}

/** an email address with its domain as the URL parser serializes it and its local part lowercased, or null */
function address(local: string, domain: string): string | null {
  if (!labelsOk(domain) || local.length > 64 || local.startsWith('.') || local.endsWith('.')) return null;
  const d = hostOf(domain);
  return d && d.includes('.') ? local.toLowerCase() + '@' + d : null;
}

interface Names { hosts: string[]; addresses: string[] }

/** what the text names: hosts (of URLs, `www.` names, `name.tld`, and of email addresses) and email addresses */
function names(text: string): Names {
  const out: Names = { hosts: [], addresses: [] };
  // what a reader sees: no invisible characters, compatibility forms folded (fullwidth letters), IDNA's dots as dots
  const s = text.replace(INVISIBLE, '').slice(0, MAX_TEXT).normalize('NFKC').replace(DOTS, '.');
  // a fresh regex per call: its lastIndex is the scan's state
  const re = new RegExp(NAME, 'giu');
  let m: RegExpExecArray | null, count = 0;
  while ((m = re.exec(s)) && count < MAX_TOKENS) {
    if (m[1] !== undefined) {
      for (const h of authorityHosts(m[2]!)) { out.hosts.push(h); count++; }
    } else if (m[3] !== undefined) {
      const a = address(m[3], m[4]!);
      if (a) { out.addresses.push(a); out.hosts.push(a.slice(a.lastIndexOf('@') + 1)); count++; }
    } else {
      const h = bareHost(m[5]!);
      if (h) { out.hosts.push(h); count++; }
    }
  }
  return out;
}

/** a host without a trailing dot (a fully qualified name) and a leading `www.` (when a name is left after it) */
function bare(h: string): string {
  if (h.endsWith('.')) h = h.slice(0, -1);
  return h.startsWith('www.') && h.indexOf('.', 4) > 0 ? h.slice(4) : h;
}

/** whether the text's host `a` and the link's host `b` are the same site: equal, or one a subdomain of the other */
function related(a: string, b: string): boolean {
  a = bare(a); b = bare(b);
  if (a === b) return true;
  // on a label boundary, and never a lone label (`com`) as the parent
  const [long, short] = a.length > b.length ? [a, b] : [b, a];
  return short.includes('.') && long.endsWith('.' + short);
}

const LATIN = /\p{Script=Latin}/u, GREEK = /\p{Script=Greek}/u, CYRILLIC = /\p{Script=Cyrillic}/u, ARMENIAN = /\p{Script=Armenian}/u;
/** Cyrillic letters that look like Latin ones (Chrome's list for whole-script confusables) */
const CYRILLIC_LATIN = /^[асԁеһіјӏорԛѕԝхуъЬҽпгѵѡ0-9-]+$/u;

/** whether the host's `xn--` labels mix scripts, or one of them is Cyrillic that reads as Latin under a non-Cyrillic TLD */
function homograph(labels: readonly string[]): boolean {
  const tld = labels[labels.length - 1]!;
  const tldU = tld.startsWith('xn--') ? punycode(tld.slice(4)) ?? '' : tld;
  for (const l of labels) {
    if (!l.startsWith('xn--')) continue;
    const u = punycode(l.slice(4));
    if (u === null) return true;
    let scripts = 0;
    for (const re of [LATIN, GREEK, CYRILLIC, ARMENIAN]) if (re.test(u)) scripts++;
    if (scripts > 1) return true;
    if (l !== tld && CYRILLIC_LATIN.test(u) && !CYRILLIC.test(tldU)) return true;
  }
  return false;
}

/** a mailto URL's addresses (before any `?`, comma-separated), each as address() writes it */
function mailtoAddresses(u: URL): string[] {
  let path = u.pathname;
  try { path = decodeURIComponent(path); } catch { /* as written */ }
  const out: string[] = [];
  for (const part of path.split(',')) {
    const p = part.trim(), at = p.lastIndexOf('@');
    const a = at > 0 ? address(p.slice(0, at), p.slice(at + 1)) : null;
    if (a) out.push(a);
  }
  return out;
}

/**
 * A link checked: its host, what its text claims (`shown`), and what is worth a second look (`flags`, LinkFlag's list).
 * `href` as the tree keeps it (an absolute `http:`, `https:`, `mailto:` or `tel:` URL, or an in-email `#mail-…`);
 * `text` what the reader sees of the link (mail.links passes the text the email shows). Invisible characters are ignored,
 * fullwidth forms and IDNA's dots read as ASCII, and only the first MAX_TEXT characters are read. Hosts compare after
 * IDNA's ASCII form and without a leading `www.`; a subdomain matches its parent either way (`paypal.com` and
 * `login.paypal.com`), with no public suffix list: `paypal.com.evil.example` is another host. Pure, and linear in the
 * text.
 */
export function checkLink(href: string, text: string): LinkCheck {
  const h = typeof href === 'string' ? href : '', t = typeof text === 'string' ? text : '';
  const out: LinkCheck = { href: h, text: t, host: null, shown: null, flags: [] };
  let u: URL;
  try { u = new URL(h); } catch { return out; }
  if (u.protocol === 'mailto:') {
    const to = mailtoAddresses(u);
    const shown = names(t).addresses;
    const other = shown.find((a) => !to.includes(a));
    out.shown = other ?? shown[0] ?? null;
    if (other) out.flags.push('address-mismatch');
    return out;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return out;
  const host = u.hostname;
  out.host = host;
  const shown = names(t).hosts;
  const other = shown.find((s) => !related(s, host));
  out.shown = other ?? shown[0] ?? null;
  if (other) out.flags.push('host-mismatch');
  if (u.username || u.password) out.flags.push('userinfo');
  if (host.startsWith('[') || /^\d+\.\d+\.\d+\.\d+$/.test(host)) out.flags.push('ip');
  else {
    const labels = host.split('.');
    if (labels.some((l) => l.startsWith('xn--'))) out.flags.push(homograph(labels) ? 'homograph' : 'idn');
  }
  return out;
}
