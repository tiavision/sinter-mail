// <mail-body>'s `mail-link` event in Chromium, from both renderings (the script builder, and the templates with
// `templates: true` or an image fill): a click, a modified click, Enter and a middle click on a link of the email report
// it checked from the tree; a handler that cancels the event keeps the link from opening; in-email links, an image
// fill's own links, and a use that fills `link` report nothing. The link's title is its target, in both renderings.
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
// each use in a wrapper whose handler cancels a link with a flag; `tag` handles it on the tag and cancels every link
const a = app({
  'index.html': page(`<sn-resource name="message" src="/api/message" type="Body"></sn-resource>
<main>
  <div data-sn-on-mail-link="$event.detail.flags.length && $event.preventDefault()"><mail-body id="view" data-sn-with="{ body: message }"></mail-body></div>
  <div data-sn-on-mail-link="$event.detail.flags.length && $event.preventDefault()"><mail-body id="live" data-sn-with="{ body: message, templates: true }"></mail-body></div>
  <div data-sn-on-mail-link="$event.detail.flags.length && $event.preventDefault()"><mail-body id="image" data-sn-with="{ body: message }"><a slot="image" class="zoom" href="https://app.example/zoom" target="_blank" data-sn-attr="{ title: $slot.node.attrs.alt }">zoom</a></mail-body></div>
  <mail-body id="tag" data-sn-with="{ body: message }" data-sn-on-mail-link="$event.preventDefault()"></mail-body>
  <mail-body id="fill" data-sn-with="{ body: message }"><a slot="link" class="own" target="_blank" data-sn-attr="{ href: $slot.node.attrs.href }"><slot></slot></a></mail-body>
</main>`, `<meta http-equiv="Content-Security-Policy" content="${CSP}">`),
});

const HTML = `<p id="top"><a href="https://www.example.com/a" title="Your account">example.com</a></p>
<p><img src="https://img.example/pic.png" alt="pic" width="20" height="20"></p>
<table><tr><td style="display:none"><a href="https://hidden.example/">hidden</a></td><td><a href="https://click.mailer.example.net/t?u=1"><span title="https://paypal.com/">www.paypal.com</span></a></td></tr></table>
<p><a href="#top">Back to top</a> <a href="https://paypal.com@evil.example/">Sign in</a> <a href="mailto:help@example.com">help@example.com</a></p>`;
const message = JSON.stringify(parse(HTML, { images: 'allow' }));

let server: Server, url = '', browser: Browser;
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

type Seen = { events: { id: string; detail: Record<string, unknown> }[]; clicks: { type: string; prevented: boolean }[] };

/** a page with the message rendered in every use; each `mail-link` and each click's outcome recorded, nothing opened */
async function open(): Promise<{ p: Page; errors: string[]; seen: () => Promise<Seen> }> {
  const p = await browser.newPage();
  const errors: string[] = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('Failed to load resource')) errors.push(m.text()); });
  await p.route('https://**', (r) => r.fulfill({ status: 404 }));
  await p.addInitScript(() => {
    const w = window as never as Seen;
    w.events = []; w.clicks = [];
    document.addEventListener('mail-link', (e) => w.events.push({ id: (e.target as Element).closest('[id]')?.id ?? '', detail: (e as CustomEvent).detail }));
    // after every handler of the page (the document's listeners run last): whether the click was cancelled, then
    // cancelled here so that nothing opens
    for (const type of ['click', 'auxclick']) document.addEventListener(type, (e) => { w.clicks.push({ type, prevented: e.defaultPrevented }); e.preventDefault(); });
  });
  await p.goto(url);
  for (const id of ['view', 'live', 'image', 'tag', 'fill']) await p.waitForSelector(`#${id} .mail-box a`);
  const seen = async () => {
    const s = await p.evaluate(() => { const w = window as never as Seen; const r = { events: w.events, clicks: w.clicks }; w.events = []; w.clicks = []; return r; });
    return JSON.parse(JSON.stringify(s)) as Seen;
  };
  return { p, errors, seen };
}

const HREF: Record<string, string> = {
  'example.com': 'https://www.example.com/a', 'www.paypal.com': 'https://click.mailer.example.net/t?u=1', 'Sign in': 'https://paypal.com@evil.example/',
  'help@example.com': 'mailto:help@example.com', 'Back to top': '#mail-top',
};
/** the email's link with this text in a use, by its href */
const link = (id: string, text: string) => `#${id} .mail-box a[href="${HREF[text]}"]`;

test('a click reports the link checked from the tree, in both renderings; a handler that cancels it keeps it from opening', async () => {
  const { p, errors, seen } = await open();
  for (const id of ['view', 'live', 'image']) {
    await p.click(link(id, 'example.com'));
    expect(await seen(), id).toEqual({
      events: [{ id, detail: { href: 'https://www.example.com/a', text: 'example.com', host: 'www.example.com', shown: 'example.com', flags: [] } }],
      clicks: [{ type: 'click', prevented: false }],
    });
    // the second cell's link: the hidden cell's link before it is not rendered, so the templates' n-th link is still the tree's
    await p.click(link(id, 'www.paypal.com'));
    expect(await seen(), id).toEqual({
      events: [{ id, detail: { href: 'https://click.mailer.example.net/t?u=1', text: 'www.paypal.com', host: 'click.mailer.example.net', shown: 'www.paypal.com', flags: ['host-mismatch'] } }],
      clicks: [{ type: 'click', prevented: true }],
    });
    await p.click(link(id, 'Sign in'));
    expect((await seen()).clicks, id).toEqual([{ type: 'click', prevented: true }]);
    await p.click(link(id, 'help@example.com'));
    expect(await seen(), id).toEqual({
      events: [{ id, detail: { href: 'mailto:help@example.com', text: 'help@example.com', host: null, shown: 'help@example.com', flags: [] } }],
      clicks: [{ type: 'click', prevented: false }],
    });
    // an in-email link moves within the email: no event
    await p.click(link(id, 'Back to top'));
    expect(await seen(), id).toEqual({ events: [], clicks: [{ type: 'click', prevented: false }] });
  }
  // an image fill's own link is the app's: no event
  await p.click('#image .zoom');
  expect(await seen()).toEqual({ events: [], clicks: [{ type: 'click', prevented: false }] });
  // a handler on the tag
  await p.click(link('tag', 'example.com'));
  expect(await seen()).toMatchObject({ events: [{ id: 'tag', detail: { flags: [] } }], clicks: [{ type: 'click', prevented: true }] });
  // a use that fills `link`: its links are the app's own
  await p.click('#fill .own >> nth=0');
  expect(await seen()).toEqual({ events: [], clicks: [{ type: 'click', prevented: false }] });
  expect(errors).toEqual([]);
  await p.close();
});

test('a modified click, Enter and a middle click report the link too; a right click does not', async () => {
  const { p, errors, seen } = await open();
  for (const id of ['view', 'live']) {
    await p.click(link(id, 'www.paypal.com'), { modifiers: ['ControlOrMeta'] });
    expect(await seen(), id).toMatchObject({ events: [{ id, detail: { flags: ['host-mismatch'] } }], clicks: [{ type: 'click', prevented: true }] });
    await p.click(link(id, 'example.com'), { modifiers: ['Shift'] });
    expect(await seen(), id).toMatchObject({ events: [{ id, detail: { flags: [] } }], clicks: [{ type: 'click', prevented: false }] });
    await p.focus(link(id, 'Sign in'));
    await p.keyboard.press('Enter');
    expect(await seen(), id).toMatchObject({ events: [{ id, detail: { flags: ['userinfo'] } }], clicks: [{ type: 'click', prevented: true }] });
    await p.click(link(id, 'www.paypal.com'), { button: 'middle' });
    expect(await seen(), id).toMatchObject({ events: [{ id, detail: { flags: ['host-mismatch'] } }], clicks: [{ type: 'auxclick', prevented: true }] });
    await p.click(link(id, 'example.com'), { button: 'right' });
    expect((await seen()).events, id).toEqual([]);
    await p.keyboard.press('Escape');
  }
  expect(errors).toEqual([]);
  await p.close();
});

test('without the page cancelling it, a link opens; cancelled, it does not', async () => {
  const p = await browser.newPage();
  const requested: string[] = [];
  // the pages a new tab asks for (whether the network answers or not): navigations only, since what an opened page
  // then loads is the site's own business when its answer comes from the network and not from the route below
  p.context().on('request', (r) => { if (r.isNavigationRequest() && r.url().startsWith('https:')) requested.push(r.url()); });
  await p.context().route('https://**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'opened' }));
  await p.goto(url);
  await p.waitForSelector('#view .mail-box a');
  const popup = p.context().waitForEvent('page', { timeout: 5_000 });
  await p.click(link('view', 'example.com'));
  await popup;
  await expect.poll(() => requested).toContain('https://www.example.com/a');
  let opened = false;
  p.context().on('page', () => { opened = true; });
  await p.click(link('view', 'www.paypal.com'));
  await p.click(link('live', 'Sign in'));
  await p.click(link('view', 'Sign in'), { button: 'middle' });
  await p.waitForTimeout(500);
  expect(opened).toBe(false);
  expect(requested.filter((u) => !u.startsWith('https://img.example/'))).toEqual(['https://www.example.com/a']);
  await p.close();
});

test('a link\'s title is its target, the email\'s own titles in a link left out, in both renderings', async () => {
  const { p, errors } = await open();
  for (const id of ['view', 'live']) {
    const r = await p.evaluate((i) => [...document.querySelectorAll(`#${i} .mail-box a, #${i} .mail-box a *`)].map((e) => [e.localName, e.getAttribute('title')]), id);
    expect(r, id).toEqual([
      ['a', 'https://www.example.com/a'], ['a', 'https://click.mailer.example.net/t?u=1'], ['span', null],
      ['a', null], ['a', 'https://paypal.com@evil.example/'], ['a', 'mailto:help@example.com'],
    ]);
  }
  expect(errors).toEqual([]);
  await p.close();
});
