// An email in the first paint: with `sinter({ embed: true, lazy, compute: ['mail.parse'] })` and sinter's server layer, the
// server parses the email, and <mail-view>'s early renderer (mail-view.early.ts) builds it before the page's module runs.
// The module is held back here, so what is seen before it is the early script's alone; once let go, the script keeps
// those elements, and links, the colour scheme and `fit` work as for an email it built itself.
import { createServer, type Server } from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'vite';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { Browser, Page } from 'playwright';
import { embed } from '@tiaforge-ui/sinter/server';
import sinter from '@tiaforge-ui/sinter/vite';
import { launch } from './launch.js';
import { parse } from '../sinter/parse.js';
import { app, page } from './app.js';

const CSP = "script-src 'self'; style-src 'self'; require-trusted-types-for 'script'";
const a = app({
  'index.html': page(`<sn-resource name="msg" src="/api/message" type="{ html: string }"></sn-resource>
<main><mail-body id="m" data-sn-with="{ body: mail.parse(msg.html), fit: true }"></mail-body></main>`, `<meta http-equiv="Content-Security-Policy" content="${CSP}"><link rel="stylesheet" href="/src/app.css">`),
  // a tree the API sends, which needs no `compute`, in a branch: its root is not in the page when it is drawn
  'tree.html': page(`<sn-resource name="body" src="/api/tree" type="Body"></sn-resource>
<main><template data-sn-if="body"><section><mail-body id="m" data-sn-with="{ body }"></mail-body></section></template></main>`, '<link rel="stylesheet" href="/src/app.css">'),
  'src/app.css': ':root { color-scheme: light dark } body { margin: 0 }',
});
let server: Server, url = '', browser: Browser, html = '', asked = 0;

beforeAll(async () => {
  const dist = join(a.root, 'dist'), name = '@tiavision/sinter-mail';
  await build({ root: a.root, logLevel: 'silent', plugins: [sinter({ libraries: [name], embed: true, lazy: [name], compute: ['mail.parse'] }) as never], build: { outDir: dist, emptyOutDir: true } });
  const layer = await embed({ dir: dist });
  const handle = layer.wrap(async (req: Request) => {
    const path = new URL(req.url).pathname;
    if (path === '/api/message') { asked++; return Response.json({ html }); }
    if (path === '/api/tree') { asked++; return Response.json(parse(html)); }
    try {
      return new Response(new Uint8Array(readFileSync(join(dist, path))), { headers: { 'Content-Type': path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : 'text/html' } });
    } catch { return new Response(null, { status: 404 }); }
  });
  server = createServer(async (req, res) => {
    const r = await handle(new Request(new URL(req.url ?? '/', url), { headers: req.headers as Record<string, string> }));
    res.writeHead(r.status, Object.fromEntries(r.headers));
    res.end(Buffer.from(await r.arrayBuffer()));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
  browser = await launch();
});
afterAll(async () => { await browser?.close(); server?.close(); a.remove(); });

/** the page with its module held until `go()`; `frame` what its first frame showed, `scripts` the files requested */
async function held(email: string, options: Parameters<Browser['newPage']>[0] = {}, at = url): Promise<{ p: Page; frame: { text: string; zoom: number }; go: () => Promise<void>; errors: string[]; scripts: string[] }> {
  html = email; asked = 0;
  const p = await browser.newPage(options);
  const errors: string[] = [], scripts: string[] = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  p.on('request', (r) => { if (r.url().endsWith('.js')) scripts.push(r.url()); });
  await p.addInitScript(() => {
    const w = window as never as { links: unknown[]; frame: unknown };
    w.links = [];
    // what the first frame that has the email shows: read in a task after that frame's callbacks
    const look = () => {
      const box = document.querySelector<HTMLElement>('#m .mail-box');
      if (box?.firstChild) w.frame = { text: box.textContent, zoom: Number(box.style.getPropertyValue('zoom') || 1) };
      else requestAnimationFrame(() => setTimeout(look));
    };
    requestAnimationFrame(() => setTimeout(look));
    document.addEventListener('mail-link', (e) => { w.links.push((e as CustomEvent).detail); e.preventDefault(); });
  });
  const source = await (await fetch(at)).text();
  const modules = [...source.matchAll(/<script\b[^>]*>/g)].map((m) => m[0]).filter((t) => /type="?module/.test(t)).map((t) => /src="([^"]+)"/.exec(t)?.[1]).filter((s) => s !== undefined);
  expect(modules.length).toBeGreaterThan(0);
  let release = () => {};
  const gate = new Promise<void>((r) => { release = r; });
  for (const m of modules) await p.route((u) => u.pathname === m, async (r) => { await gate; await r.continue(); });
  asked = 0;
  await p.goto(at, { waitUntil: 'commit' });
  const frame = await (await p.waitForFunction(() => (window as never as { frame?: { text: string; zoom: number } }).frame, undefined, { timeout: 10_000 })).jsonValue() as { text: string; zoom: number };
  return {
    p, frame, errors, scripts,
    go: async () => {
      // what is there now, marked, to tell whether it is kept
      await p.evaluate(() => { (document.querySelector('#m .mail-box')!.firstElementChild as never as { kept: boolean }).kept = true; });
      release();
      await p.waitForLoadState('load');
      await p.waitForTimeout(300);
    },
  };
}
const kept = (p: Page) => p.evaluate(() => (document.querySelector('#m .mail-box')!.firstElementChild as never as { kept?: boolean }).kept === true);

test('the email is there before the page\'s module, and the module keeps it: nothing parsed or requested again, links reported', async () => {
  const { p, frame, go, errors, scripts } = await held('<p style="color:#cc0000">Hello <a href="https://evil.example/">www.paypal.com</a></p>');
  expect(frame.text).toBe('Hello www.paypal.com');
  expect(await p.$eval('#m p', (e) => getComputedStyle(e).color)).toBe('rgb(204, 0, 0)');
  await go();
  expect(await kept(p)).toBe(true);
  // the server asked the API for the page; the browser did not
  expect(asked).toBe(1);
  // and the parser was not downloaded
  expect(scripts.map((s) => s.replace(/.*\//, '')).filter((s) => /engine|parser/.test(s))).toEqual([]);
  await p.click('#m a');
  expect(await p.evaluate(() => (window as never as { links: unknown[] }).links)).toEqual([
    { href: 'https://evil.example/', text: 'www.paypal.com', host: 'evil.example', shown: 'www.paypal.com', flags: ['host-mismatch'] },
  ]);
  expect(errors).toEqual([]);
  await p.close();
});

const DARK = '<style>.d { display: none } @media (prefers-color-scheme: dark) { .d { display: block } .l { display: none } }</style><div><p class="l">light logo</p><p class="d">dark logo</p></div>';
test('dark rules: built for the page\'s scheme before the module, kept, and built again when the scheme changes', async () => {
  for (const scheme of ['light', 'dark'] as const) {
    const { p, frame, go, errors } = await held(DARK, { colorScheme: scheme });
    expect(frame.text, scheme).toBe(`${scheme} logo`);
    await go();
    expect(await kept(p), scheme).toBe(true);
    const other = scheme === 'light' ? 'dark' : 'light';
    await p.emulateMedia({ colorScheme: other });
    await expect.poll(() => p.textContent('#m')).toBe(`${other} logo`);
    expect(errors).toEqual([]);
    await p.close();
  }
});

test('fit: a wide email is drawn to fit before the module, at the zoom it keeps, and follows the reader\'s width after', async () => {
  const { p, frame, go, errors } = await held('<table width="600"><tr><td>wide</td></tr></table>', { viewport: { width: 360, height: 600 } });
  const zoom = () => p.$eval('#m .mail-box', (e) => Number((e as HTMLElement).style.getPropertyValue('zoom') || 1));
  // 360 px of space, the email's 600 and a pixel to spare
  expect(frame.zoom).toBeCloseTo(360 / 601, 2);
  await go();
  expect(await kept(p)).toBe(true);
  expect(await zoom()).toBe(frame.zoom);
  await p.setViewportSize({ width: 800, height: 600 });
  await expect.poll(zoom).toBe(1);
  expect(errors).toEqual([]);
  await p.close();
});

test('a tree the API sends is drawn before the module too, in a branch, in the page\'s scheme', async () => {
  for (const scheme of ['light', 'dark'] as const) {
    const { p, frame, go, errors } = await held(DARK, { colorScheme: scheme }, url + 'tree.html');
    expect(frame.text, scheme).toBe(`${scheme} logo`);
    await go();
    expect(await kept(p), scheme).toBe(true);
    expect(asked).toBe(1);
    expect(errors).toEqual([]);
    await p.close();
  }
});
