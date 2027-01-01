// <mail-body>'s `fit` in Chromium, under `script-src 'self'; style-src 'self'; require-trusted-types-for 'script'`: an
// email wider than its space (a phone layout held at 645 px by a fixed-width logo) is zoomed to fit it, in both
// scripted renderings, in mail.css's .mail-scroll and inside the app's padding, fixed or scaled by --mail-zoom; never
// above its own size, again when the space or the body changes, and back to its own size when `fit` goes off. Without
// `fit` it keeps its size.
import { createServer, type Server } from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'vite';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { type Browser, type Page } from 'playwright';
import { launch } from './launch.js';
import sinter from '@tiaforge-ui/sinter/vite';
import { parse } from '../sinter/parse.js';
import { app, page } from './app.js';

const CSP = "script-src 'self'; style-src 'self'; require-trusted-types-for 'script'";
const CSS = `@import '@tiavision/sinter-mail/mail.css';
body { margin: 0 }
.w { inline-size: 360px }
.pad > .mail { padding: 8px 16px }
.scaled > .mail { padding: calc(8px * var(--mail-zoom, 1)) calc(16px * var(--mail-zoom, 1)) }
`;
const a = app({
  'index.html': page(`<sn-resource name="message" src="/api/message" type="Body"></sn-resource>
<main data-sn-state="{ fit: true }">
<div class="w" id="wa"><mail-body id="a" data-sn-with="{ body: message, fit }"></mail-body></div>
<div class="w mail-scroll" id="wb"><mail-body id="b" data-sn-with="{ body: message, fit, templates: true }"></mail-body></div>
<div class="w mail-scroll" id="wc"><mail-body id="c" data-sn-with="{ body: message }"></mail-body></div>
<div class="w mail-scroll pad" id="wd"><mail-body id="d" data-sn-with="{ body: message, fit }"></mail-body></div>
<div class="w mail-scroll scaled" id="we"><mail-body id="e" data-sn-with="{ body: message, fit }"></mail-body></div>
<button id="toggle" data-sn-on-click="fit = !fit">fit</button><button id="again" data-sn-on-click="refresh(message)">again</button>
</main>`, `<meta http-equiv="Content-Security-Policy" content="${CSP}"><link rel="stylesheet" href="/src/app.css">`),
  'src/app.css': CSS,
});
let server: Server, url = '', browser: Browser, message = 'null';

// a receipt as shops write them: a 775 px shell that its phone rules make fluid, a 15 px padded card, a 615 px logo
// with no fluid rule (the card's width in its phone layout: 645 px), an item image its phone rules make fluid
const WIDE = parse(`<style>
  @media (max-width: 480px) { .shell { width: 100% !important } .col { display: block !important; width: 100% !important } .fluid img { width: 100% !important; height: auto !important } }
</style>
<body style="margin: 0; background: #ffffff">
<table width="100%" cellspacing="0" cellpadding="0" bgcolor="#ffffff"><tr><td align="center">
<table width="775" class="shell" cellspacing="0" cellpadding="0"><tr><td bgcolor="#212429" style="padding: 15px; color: #ffffff">
<img src="https://example.com/logo.png" width="615" height="88" alt="logo" style="display: block">
<table width="100%" cellspacing="0" cellpadding="0"><tr>
<th class="col fluid" width="184"><img src="https://example.com/item.png" width="184" height="69" alt="item"></th>
<th class="col" style="text-align: left">An item</th></tr></table>
<p>Thank you for your order.</p>
</td></tr></table></td></tr></table></body>`, { media: 'narrow' });
// an email no wider than any space: never zoomed
const NARROW = parse('<p style="margin: 0">A short note.</p>');

beforeAll(async () => {
  await build({ root: a.root, logLevel: 'silent', plugins: [sinter({ libraries: ['@tiavision/sinter-mail'] }) as never], build: { outDir: join(a.root, 'dist'), emptyOutDir: true } });
  server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    if (path === '/api/message') { res.setHeader('Content-Type', 'application/json'); return res.end(message); }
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

interface Shown { zoom: number; box: number; overflow: number; logo: number; var: string; pad: number }
/**
 * per mail-body: the box's zoom, its width as drawn, how far its wrapper scrolls sideways, the logo's drawn width, the
 * root's --mail-zoom and its left padding
 */
const shown = (p: Page) => p.evaluate(() => Object.fromEntries(['a', 'b', 'c', 'd', 'e'].map((id) => {
  const root = document.getElementById(id)!, box = root.firstElementChild as HTMLElement, w = root.parentElement!;
  const logo = box.querySelector('img[alt="logo"]');
  return [id, {
    zoom: Number(getComputedStyle(box).zoom), box: box.getBoundingClientRect().width,
    overflow: w.scrollWidth - w.clientWidth, logo: logo ? logo.getBoundingClientRect().width : 0,
    var: root.style.getPropertyValue('--mail-zoom'), pad: parseFloat(getComputedStyle(root).paddingLeft),
  }];
}))) as Promise<Record<'a' | 'b' | 'c' | 'd' | 'e', Shown>>;
const width = (p: Page, w: number) => p.evaluate((px) => { for (const e of document.querySelectorAll<HTMLElement>('.w')) e.style.setProperty('inline-size', `${px}px`); }, w);

test('`fit` zooms an email wider than its space to fit it, follows the space and the body, and keeps it at most its own size', async () => {
  const p = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  const errors: string[] = [];
  p.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('Failed to load resource')) errors.push(m.text()); });
  p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript(() => {
    (window as never as { __v: string[] }).__v = [];
    document.addEventListener('securitypolicyviolation', (e) => (window as never as { __v: string[] }).__v.push(`${e.violatedDirective} ${e.sample}`));
  });
  message = JSON.stringify(WIDE);
  await p.goto(url);
  await expect.poll(async () => (await shown(p)).c.box).toBe(645);

  // 360 px: 360 / 646 (the email's 645 px and one to spare), and 328 px inside the app's 16 px padding
  let s = await shown(p);
  for (const id of ['a', 'b'] as const) {
    expect(s[id].zoom, id).toBeCloseTo(360 / 646, 3);
    expect(s[id].box, id).toBeLessThanOrEqual(360);
    expect(s[id].box, id).toBeGreaterThan(357);
    expect(s[id].overflow, id).toBe(0);
    // the email drawn smaller as a whole: the logo that holds it at 645 px, at the zoom
    expect(s[id].logo, id).toBeCloseTo(615 * s[id].zoom, 0);
  }
  expect(s.d.zoom).toBeCloseTo(328 / 646, 3);
  expect(s.d.overflow).toBe(0);
  // the zoom as --mail-zoom on the root: a padding scaled by it is solved with the email, 360 / (646 + 2 × 16)
  expect(s.a.var).toBe(String(s.a.zoom));
  expect(s.e.zoom).toBeCloseTo(360 / 678, 3);
  expect(s.e.var).toBe(String(s.e.zoom));
  expect(s.e.pad).toBeCloseTo(16 * s.e.zoom, 1);
  expect(s.e.box + 2 * s.e.pad).toBeLessThanOrEqual(360.5);
  expect(s.e.box + 2 * s.e.pad).toBeGreaterThan(358);
  expect(s.e.overflow).toBe(0);
  expect(s.d.pad).toBe(16);
  // without `fit`: its own size, scrolled to sideways in .mail-scroll
  expect(s.c).toMatchObject({ zoom: 1, box: 645, overflow: 645 - 360, logo: 615, var: '' });

  // a wider space: its own size, as wide as the space
  await width(p, 1000);
  await expect.poll(async () => { const t = await shown(p); return [t.a.zoom, t.b.zoom, t.d.zoom, t.e.zoom, t.a.box, t.b.box]; }).toEqual([1, 1, 1, 1, 1000, 1000]);
  // at its own size: no --mail-zoom, the full padding
  s = await shown(p);
  expect([s.a.var, s.e.var, s.e.pad]).toEqual(['', '', 16]);
  // narrow again
  await width(p, 500);
  await expect.poll(async () => (await shown(p)).a.zoom).toBeCloseTo(500 / 646, 3);
  s = await shown(p);
  expect(s.b.zoom).toBeCloseTo(500 / 646, 3);
  expect(s.b.overflow).toBe(0);
  expect(s.e.zoom).toBeCloseTo(500 / 678, 3);
  expect(s.e.overflow).toBe(0);

  // a body that fits: no zoom; the wide one again: zoomed
  message = JSON.stringify(NARROW);
  await p.click('#again');
  await expect.poll(async () => { const t = await shown(p); return [t.a.zoom, t.b.zoom, t.d.zoom]; }).toEqual([1, 1, 1]);
  message = JSON.stringify(WIDE);
  await p.click('#again');
  await expect.poll(async () => (await shown(p)).a.zoom).toBeCloseTo(500 / 646, 3);
  await expect.poll(async () => (await shown(p)).b.zoom).toBeCloseTo(500 / 646, 3);

  // `fit` off: its own size again; on: zoomed again
  await p.click('#toggle');
  await expect.poll(async () => { const t = await shown(p); return [t.a.zoom, t.b.zoom, t.d.zoom, t.e.zoom, t.a.box, t.e.var, t.e.pad]; }).toEqual([1, 1, 1, 1, 645, '', 16]);
  await p.click('#toggle');
  await expect.poll(async () => (await shown(p)).a.zoom).toBeCloseTo(500 / 646, 3);

  expect(await p.evaluate(() => (window as never as { __v: string[] }).__v)).toEqual([]);
  expect(errors).toEqual([]);
  await p.close();
});
