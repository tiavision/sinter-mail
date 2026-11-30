// RFC 3492's decoding of an A-label's part after `xn--`, in a module of its own that imports nothing: address.ts
// compares addresses with it, and link.ts (mail.checkLink) reads a link's host with it without importing the reader.
const BASE = 36, TMIN = 1, TMAX = 26, MAXINT = 0x7fffffff;

function adapt(delta: number, points: number, first: boolean): number {
  delta = first ? Math.floor(delta / 700) : delta >> 1;
  delta += Math.floor(delta / points);
  let k = 0;
  for (; delta > 455; k += BASE) delta = Math.floor(delta / 35);
  return k + Math.floor(36 * delta / (delta + 38));
}

/**
 * RFC 3492's decoding of a label's part after `xn--`, strictly: basic code points before the last `-`, digits
 * after it, every step checked for overflow, no surrogates; null when it fails. Labels are at most 63 characters,
 * so the insertions stay small.
 */
export function punycode(input: string): string | null {
  const out: number[] = [];
  const b = input.lastIndexOf('-');
  for (let j = 0; j < Math.max(b, 0); j++) {
    const c = input.charCodeAt(j);
    if (c >= 0x80) return null;
    out.push(c);
  }
  let n = 128, i = 0, bias = 72;
  for (let at = b > 0 ? b + 1 : 0; at < input.length;) {
    const old = i;
    for (let w = 1, k = BASE; ; k += BASE) {
      if (at >= input.length) return null;
      const c = input.charCodeAt(at++);
      const digit = c >= 0x61 && c <= 0x7a ? c - 0x61 : c >= 0x41 && c <= 0x5a ? c - 0x41 : c >= 0x30 && c <= 0x39 ? c - 0x30 + 26 : -1;
      if (digit < 0 || digit > Math.floor((MAXINT - i) / w)) return null;
      i += digit * w;
      const t = k <= bias ? TMIN : k >= bias + TMAX ? TMAX : k - bias;
      if (digit < t) break;
      if (w > Math.floor(MAXINT / (BASE - t))) return null;
      w *= BASE - t;
    }
    const len = out.length + 1;
    bias = adapt(i - old, len, old === 0);
    if (Math.floor(i / len) > MAXINT - n) return null;
    n += Math.floor(i / len);
    i %= len;
    if (n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) return null;
    out.splice(i++, 0, n);
  }
  let r = '';
  for (let k = 0; k < out.length; k++) r += String.fromCodePoint(out[k]!);
  return r;
}

