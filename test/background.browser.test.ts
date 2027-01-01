// Background images (docs/proposals/background-images.md), in a browser, under the strict policy: each drawn by both of
// <mail-body>'s renderings (the templates and <mail-view>'s script) lands where the browser paints the same CSS
// background, compared by pixels; a tree from JSON cannot place one outside its host; the email's text and links stay
// over it; the dark scheme's is drawn by the script where the root is shown dark.
import { createServer, type Server } from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync, crc32 } from 'node:zlib';
import { build } from 'vite';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { type Browser, type Page } from 'playwright';
import { ENGINE, launch } from './launch.js';
import sinter from '@tiaforge-ui/sinter/vite';
import { parse } from '../sinter/parse.js';
import { app, el, page } from './app.js';
import type { Element } from '../sinter/sinter.types.js';

const CSP = "script-src 'self'; style-src 'self'; require-trusted-types-for 'script'";
const a = app({ 'index.html': page('<sn-resource name="message" src="/api/message" type="Body"></sn-resource>\n<main><mail-body id="a" data-sn-with="{ body: message, templates: true }"></mail-body><mail-body id="b" data-sn-with="{ body: message }"></mail-body><button id="again" data-sn-on-click="refresh(message)">again</button></main>', `<meta http-equiv="Content-Security-Policy" content="${CSP}">`) });
let server: Server, url = '', browser: Browser, message = 'null', reference = '';

/** a PNG of `w` × `h` pixels in blocks of colour (three columns, two rows), so that a misplaced or misscaled image shows */
function png(w: number, h: number, colours: number[][]): string {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const c = colours[(y < h / 2 ? 0 : 3) + Math.min(2, Math.floor((x * 3) / w))]!;
      raw.set(c, y * (w * 3 + 1) + 1 + x * 3);
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const file = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  return 'data:image/png;base64,' + file.toString('base64');
}
const IMG = png(48, 24, [[220, 30, 30], [30, 160, 30], [30, 30, 220], [240, 200, 20], [20, 200, 200], [160, 30, 160]]);
const IMG2 = png(48, 24, [[0, 0, 0], [80, 80, 80], [160, 160, 160], [255, 255, 255], [40, 0, 0], [0, 40, 0]]);

/** each case in a white frame, the unit compared */
const frame = (host: string) => `<div style="padding:8px;width:200px;background-color:#ffffff">${host}</div>`;
const CASES = [
  // an animation in an empty box, a poster of the same size under it (the case that started this): the top one shows
  `<div style="width:146px;height:146px;margin:0 auto;background:url(${IMG}) center / contain no-repeat, url(${IMG2}) center / contain no-repeat;border-radius:20px;overflow:hidden"></div>`,
  // a hero cell: the legacy attribute and cover, its only child text (the script builder's fast path)
  `<table cellpadding="0" cellspacing="0"><tr><td background="${IMG}" style="background-size:cover;width:180px;height:90px;color:#ffffff;font:bold 16px/20px sans-serif">Hero</td></tr></table>`,
  `<div style="width:180px;height:100px;background:#eeeeee url(${IMG}) right 10px bottom 20% / 60px auto no-repeat"></div>`,
  `<div style="height:80px;background-image:url(${IMG});background-repeat:no-repeat;background-position:30% 70%"></div>`,
  `<div style="width:120px;height:60px;background:url(${IMG}) 0 0 / 100% 100% no-repeat"></div>`,
  `<div style="width:150px;height:90px;background:url(${IMG}) center / 50% auto no-repeat"></div>`,
  // a darkened hero
  `<div style="width:160px;height:80px;background:linear-gradient(rgba(0,0,0,.5),rgba(0,0,0,.5)),url(${IMG}) center / cover"></div>`,
  `<div style="width:100px;height:50px;background:url(${IMG}) -10px -5px no-repeat"></div>`,
  `<div style="width:120px;height:70px;background:url(${IMG}) right 5px top no-repeat"></div>`,
  // padding and a solid border, which hides what the background paints under it
  `<div style="width:100px;height:50px;padding:10px;border:2px solid #000000;background:url(${IMG}) left bottom no-repeat"></div>`,
  `<div style="font-size:20px;width:150px;height:60px;background:url(${IMG}) 1em 0.5em / 2em auto no-repeat"></div>`,
  // contain in a box of another ratio, from the right
  `<div style="width:180px;height:60px;background:url(${IMG}) right center / contain no-repeat"></div>`,
  // a hero image bigger than its cell, at the default repeat: drawn once, as the tiles would not show
  `<div style="width:40px;height:20px;background:url(${IMG})"></div>`,
];
const EMAIL = CASES.map(frame).join('');

beforeAll(async () => {
  await build({ root: a.root, logLevel: 'silent', plugins: [sinter({ libraries: ['@tiavision/sinter-mail'] }) as never], build: { outDir: join(a.root, 'dist'), emptyOutDir: true } });
  reference = page(EMAIL);
  server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    if (path === '/api/message') { res.setHeader('Content-Type', 'application/json'); return res.end(message); }
    if (path === '/reference.html') { res.setHeader('Content-Type', 'text/html'); return res.end(reference); }
    try {
      const body = readFileSync(join(a.root, 'dist', path === '/' ? '/index.html' : path));
      res.setHeader('Content-Type', path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : 'text/html');
      res.end(body);
    } catch { res.statusCode = 404; res.end(); }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
  browser = await launch();
});
afterAll(async () => { await browser?.close(); server?.close(); a.remove(); });

/** a page of the app, reporting policy violations and errors */
async function open(options: Parameters<Browser['newPage']>[0] = {}, setup?: (p: Page) => Promise<unknown>): Promise<{ p: Page; problems: () => Promise<string[]> }> {
  const p = await browser.newPage(options);
  await setup?.(p);
  const errors: string[] = [];
  p.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('Failed to load resource')) errors.push(m.text()); });
  p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript(() => {
    (window as never as { __v: string[] }).__v = [];
    document.addEventListener('securitypolicyviolation', (e) => (window as never as { __v: string[] }).__v.push(`${e.violatedDirective} ${e.sample}`));
  });
  await p.goto(url);
  return { p, problems: async () => [...errors, ...(await p.evaluate(() => (window as never as { __v: string[] }).__v))] };
}

/**
 * the background layers drawn in `#id`, as text: tags, attributes by name (Firefox serializes them in the order they
 * were set, which the two renderings do not share) and children
 */
const markup = (p: Page, id: string) => p.evaluate((i) => {
  const write = (e: globalThis.Element): string =>
    `<${e.localName}${[...e.attributes].map((a) => ` ${a.name}="${a.value}"`).sort().join('')}>${[...e.children].map(write).join('')}</${e.localName}>`;
  return [...document.querySelectorAll(`#${i} span[aria-hidden]`)].map(write).join('');
}, id);

/** problems() after screenshots: Playwright adds a <style> to take one in WebKit, which the page's policy reports */
const afterShots = (found: string[]) => (ENGINE === 'webkit' ? found.filter((x) => !/^Refused to apply a stylesheet because its hash|^style-src-elem $/.test(x)) : found);

/** screenshots of the frames in `selector`, as PNG data */
async function frames(p: Page, selector: string): Promise<Buffer[]> {
  const out: Buffer[] = [];
  for (const h of await p.$$(selector)) out.push(await h.screenshot());
  return out;
}

/** how many pixels of two screenshots differ by more than a little, and how many there are */
async function diff(p: Page, x: Buffer, y: Buffer): Promise<{ differ: number; of: number; size: string }> {
  return p.evaluate(async ([u, v]) => {
    const load = (s: string) => new Promise<HTMLImageElement>((r) => { const i = new Image(); i.onload = () => r(i); i.src = s; });
    const [i, j] = await Promise.all([load(u!), load(v!)]);
    const data = (im: HTMLImageElement) => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d')!; g.drawImage(im, 0, 0); return g.getImageData(0, 0, im.width, im.height).data; };
    if (i.width !== j.width || i.height !== j.height) return { differ: -1, of: 0, size: `${i.width}x${i.height} vs ${j.width}x${j.height}` };
    const d = data(i), e = data(j);
    let differ = 0;
    for (let k = 0; k < d.length; k += 4) if (Math.max(Math.abs(d[k]! - e[k]!), Math.abs(d[k + 1]! - e[k + 1]!), Math.abs(d[k + 2]! - e[k + 2]!)) > 48) differ++;
    return { differ, of: d.length / 4, size: `${i.width}x${i.height}` };
  }, ['data:image/png;base64,' + x.toString('base64'), 'data:image/png;base64,' + y.toString('base64')]);
}

/**
 * In a screenshot of a host with `pad` pixels around it: whether the host shows several colours (an image), and how
 * the colours the ring around it shows (each channel in sixteenths), a few pixels off its edges (antialiasing) left out
 */
async function colours(p: Page, shot: Buffer, pad: number): Promise<{ inside: boolean; outside: string[] }> {
  return p.evaluate(async ([u, m]) => {
    const i = await new Promise<HTMLImageElement>((r) => { const x = new Image(); x.onload = () => r(x); x.src = u as string; });
    const c = document.createElement('canvas'); c.width = i.width; c.height = i.height;
    const g = c.getContext('2d')!; g.drawImage(i, 0, 0);
    const d = g.getImageData(0, 0, i.width, i.height).data;
    const edge = (m as number) * devicePixelRatio, slack = 3 * devicePixelRatio;
    const inner = new Set<string>(), ring = new Set<string>();
    for (let y = 0; y < i.height; y++) for (let x = 0; x < i.width; x++) {
      const k = (y * i.width + x) * 4;
      const colour = `${d[k]! >> 4},${d[k + 1]! >> 4},${d[k + 2]! >> 4}`;
      const inX = x >= edge + slack && x < i.width - edge - slack, inY = y >= edge + slack && y < i.height - edge - slack;
      const outX = x < edge - slack || x >= i.width - edge + slack, outY = y < edge - slack || y >= i.height - edge + slack;
      if (inX && inY) inner.add(colour);
      else if (outX || outY) ring.add(colour);
    }
    return { inside: inner.size > 2, outside: [...ring] };
  }, ['data:image/png;base64,' + shot.toString('base64'), pad] as const);
}

test('each background lands where the browser paints the same CSS, in both renderings, under the strict policy', async () => {
  const ref = await browser.newPage();
  await ref.goto(url + 'reference.html');
  const expected = await frames(ref, 'body > div');
  expect(expected.length).toBe(CASES.length);
  message = JSON.stringify(parse(EMAIL, { images: 'allow' }));
  const { p, problems } = await open();
  await expect.poll(() => p.evaluate(() => [...document.querySelectorAll('#a img, #b img')].filter((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0).length)).toBe(CASES.length * 2);
  expect(await problems()).toEqual([]);
  for (const id of ['a', 'b']) {
    const got = await frames(p, `#${id} > .mail-box > div`);
    expect(got.length, id).toBe(CASES.length);
    for (let k = 0; k < CASES.length; k++) {
      const d = await diff(ref, expected[k]!, got[k]!);
      // edges: a background and a replaced image snap to pixels differently, about a pixel's row along each edge
      const [w, h] = d.size.split('x').map(Number) as [number, number];
      expect(d.differ, `${id}, case ${k} (${d.size}): ${CASES[k]!.replace(/data:[^)]*/g, 'IMG').slice(0, 120)}`).toBeGreaterThanOrEqual(0);
      expect(d.differ, `${id}, case ${k} (${d.size}): ${CASES[k]!.replace(/data:[^)]*/g, 'IMG').slice(0, 120)}`).toBeLessThanOrEqual(2 * (w + h));
    }
  }
  // the same markup from both
  expect(await markup(p, 'a')).toBe(await markup(p, 'b'));
  // the layer is not what a click or a selection reaches
  expect(await p.evaluate(() => {
    const td = document.querySelector('#b td')!;
    td.scrollIntoView();
    const r = td.getBoundingClientRect();
    return [document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.localName, document.elementFromPoint(r.right - 5, r.bottom - 5)?.localName];
  })).toEqual(['td', 'td']);
  expect(await p.evaluate(() => getComputedStyle(document.querySelector('#b span[aria-hidden]')!).userSelect)).toBe('none');
  expect(afterShots(await problems())).toEqual([]);
  await ref.close();
  await p.close();
});

test('a link over a background is clicked, not the image', async () => {
  message = JSON.stringify(parse(`<div style="width:200px;height:60px;background:url(${IMG}) center / cover"><a href="https://example.com/x" style="display:block;height:60px">link</a></div>`, { images: 'allow' }));
  const { p, problems } = await open();
  await expect.poll(() => p.evaluate(() => document.querySelectorAll('#a img, #b img').length)).toBe(2);
  for (const id of ['a', 'b']) {
    expect(await p.evaluate((i) => {
      const a = document.querySelector(`#${i} a`)!;
      const r = a.getBoundingClientRect();
      return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('a') === a;
    }, id), id).toBe(true);
  }
  expect(await problems()).toEqual([]);
  await p.close();
});

test('a tree from JSON cannot place a background outside its host, nor make one load where the table has none', async () => {
  const bg = { src: IMG, size: 'auto auto', position: 'left 0% top 0%', repeat: 'repeat repeat' };
  const huge = { ...bg, layer: { width: '5000px', height: '5000px', left: '-2000px', top: '-2000px', position: 'fixed', 'z-index': '99999' } };
  const host = (tag: Element['tag'], style: Element['style'], background: unknown, children: Parameters<typeof el>[3] = []): Element => ({ ...el(tag, {}, style, children), background } as Element);
  const tree = {
    type: 'body', style: {}, images: { origins: [] }, children: [
      // no box of its own: the layer would be placed against what is positioned outside the email
      host('div', { display: 'contents' }, { ...bg, layer: { width: '100px', height: '100px' } }, ['contents']),
      host('div', { display: 'inline' }, { ...bg, layer: { width: '100px', height: '100px' } }, ['inline']),
      host('div', { display: 'table-row' as never }, { ...bg, layer: {} }, ['row']),
      host('div', { display: 'constructor' as never }, { ...bg, layer: {} }, ['junk']),
      // not a host
      host('span', {}, { ...bg, layer: {} }, ['span']),
      // a cell outside a table
      host('td', {}, { ...bg, layer: {} }, ['orphan']),
      // not a background
      host('div', {}, 'x', ['string']), host('div', {}, { src: 5, layer: {} }, ['number']), host('div', {}, { src: 'javascript:alert(1)', layer: {} }, ['javascript']),
      // drawn, and kept in its host whatever its layer says: none (the image at its own size), or one out of bounds
      host('div', {}, { ...bg, layer: 'x' }, ['bad layer']),
      host('div', { width: '100px', height: '40px', 'margin-top': '40px', 'margin-bottom': '40px', 'margin-left': '40px' }, huge, ['huge']),
      // values of other types: what is not a string is not used, by either rendering
      host('div', { display: ['block'] as never }, { ...bg, layer: {} }, ['array display']),
      host('div', {}, { ...bg, overlay: 5, layer: {} }, ['number overlay']),
      host('div', {}, { ...bg, overlay: '', layer: {} }, ['empty overlay']),
      host('div', {}, { ...bg, layer: { width: ['10px'], height: { toString: '10px' } } }, ['array size']),
      { type: 'element', tag: 'div', attrs: {}, style: {}, darkBackground: 7, children: [] },
    ],
  };
  message = JSON.stringify(tree);
  const { p, problems } = await open();
  await expect.poll(() => p.evaluate(() => document.querySelector('#b .mail-box')?.textContent ?? '')).toContain('huge');
  await expect.poll(() => p.evaluate(() => document.querySelector('#a .mail-box')?.textContent ?? '')).toContain('huge');
  expect(await problems()).toEqual([]);
  for (const id of ['a', 'b']) {
    const r = await p.evaluate((i) => {
      // an image whose src sinter refused loads and paints nothing: the others
      const all = [...document.querySelectorAll(`#${i} img`)];
      return {
        unsafe: all.filter((x) => /^javascript:/i.test(x.getAttribute('src') ?? '')).length,
        drawn: all.filter((x) => x.hasAttribute('src')).map((img) => ({
          host: img.parentElement!.parentElement!.textContent, src: img.getAttribute('src')!.slice(0, 22), position: getComputedStyle(img).position, z: getComputedStyle(img).zIndex,
          overlays: img.parentElement!.children.length - 1, width: getComputedStyle(img).width,
        })),
      };
    }, id);
    const one = { src: 'data:image/png;base64,', position: 'absolute', z: 'auto', overlays: 0, width: '48px' };
    expect(r, id).toEqual({ unsafe: 0, drawn: [
      { host: 'bad layer', ...one }, { host: 'huge', ...one, width: '5000px' }, { host: 'number overlay', ...one }, { host: 'empty overlay', ...one }, { host: 'array size', ...one },
    ] });
    // the huge image is painted in its host and nowhere around it: the host shows its colours, a ring around it the page's white
    const ring = await p.evaluate((i) => {
      const host = [...document.querySelectorAll(`#${i} .mail-box > div`)].find((d) => d.textContent === 'huge')!;
      host.scrollIntoView({ block: 'center' });
      const r = host.getBoundingClientRect();
      return { x: r.left, y: r.top, width: r.width, height: r.height };
    }, id);
    const pad = 24;
    const shot = await p.screenshot({ clip: { x: ring.x - pad, y: ring.y - pad, width: ring.width + 2 * pad, height: ring.height + 2 * pad } });
    expect(await colours(p, shot, pad), id).toEqual({ inside: true, outside: ['15,15,15'] });
  }
  // and the same markup from both
  expect(await markup(p, 'a')).toBe(await markup(p, 'b'));
  expect(afterShots(await problems())).toEqual([]);
  await p.close();
});

test('a background the dark scheme swaps: the script draws the one of the scheme the root is shown in, the templates none', async () => {
  const html = `<meta name="color-scheme" content="light dark"><style>@media (prefers-color-scheme: dark) { .hero { background-image: url(https://example.com/dark.png) !important } }</style>
    <div class="hero" style="width:100px;height:40px;background:url(https://example.com/light.png) no-repeat">x</div>`;
  message = JSON.stringify(parse(html, { images: 'allow' }));
  // served here, before the page asks: nothing goes out
  const { p, problems } = await open({ colorScheme: 'dark' }, (q) => q.route('https://example.com/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from(IMG.split(',')[1]!, 'base64') })));
  const srcs = (id: string) => p.evaluate((i) => [...document.querySelectorAll(`#${i} img`)].map((e) => new URL(e.getAttribute('src')!).pathname), id);
  // a page that says nothing of schemes is light, on a dark system too
  await expect.poll(() => srcs('b')).toEqual(['/light.png']);
  // one that follows the system: dark
  await p.evaluate(() => { document.documentElement.style.colorScheme = 'light dark'; });
  message = JSON.stringify(parse(html + '<p>1</p>', { images: 'allow' }));
  await p.click('#again');
  await expect.poll(() => srcs('b')).toEqual(['/dark.png']);
  expect(await srcs('a')).toEqual([]);
  // and again when the system changes
  await p.emulateMedia({ colorScheme: 'light' });
  await expect.poll(() => srcs('b')).toEqual(['/light.png']);
  expect(await problems()).toEqual([]);
  await p.close();
});
