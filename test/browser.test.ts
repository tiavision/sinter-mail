// The components in Chromium, over built apps served with an API (proposal, sections 4, 6, 7 and 9).
//
// - A tree from the API, rendered in the browser under `script-src 'self'; style-src 'self';
//   require-trusted-types-for 'script'`: its styles apply (sinter sets them with style.setProperty, which
//   the policy allows), and nothing is reported (no violation, no console error).
// - The same email folded at build time (a `file:` tree on a static page): its styles are inline `style=""`
//   attributes, which `style-src 'self'` blocks, and `style-src-attr 'unsafe-inline'` lets apply. The docs
//   must say so: an email from a file needs `style-src-attr 'unsafe-inline'`.
// - Measured, and printed: the time to render a generated newsletter of 2,000 elements from the API, and the
//   page's JavaScript gzipped, with the components and without them.
import { createServer, type Server } from 'node:http';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { type Browser, type Page } from 'playwright';
import { launch } from './launch.js';
import sinter from '@tiaforge-ui/sinter/vite';
import type { Body } from '../sinter/sinter.types.js';
import { app, elements, newsletter, page, PKG } from './app.js';

const CSP = "script-src 'self'; style-src 'self'; require-trusted-types-for 'script'";
const HEAD = `<meta http-equiv="Content-Security-Policy" content="${CSP}">`;
const ALL = readFileSync(join(PKG, 'fixtures/trees/all.json'), 'utf8');
const STATIC = readFileSync(join(PKG, 'fixtures/trees/static.json'), 'utf8');
const BIG = newsletter(2000);
/** a reset as apps write them, on a dark page */
const RESET = `:root { color-scheme: dark; background: #111; color: #eee; }
*, *::before, *::after { box-sizing: border-box; margin: 0; }
img { display: block; max-width: 100%; }
table { width: 100%; border-collapse: collapse; }
td, th { padding: 1rem; border: 1px solid #444; }`;
const BIG_COUNT = [...BIG.children.flatMap((c) => [...elements(c)])].length;

// the API page, the same page without the components (for the bundle's size), the static page
const apps = {
  api: app({ 'index.html': page('<sn-resource name="message" src="/api/message" type="Body"></sn-resource>\n<main><mail-body id="message" data-sn-with="{ body: message }"></mail-body></main>', HEAD) }),
  plain: app({ 'index.html': page('<sn-resource name="message" src="/api/message" type="Body"></sn-resource>\n<main><p id="message" data-sn-text="message.type"></p></main>', HEAD) }),
  static: app({ 'tree.json': STATIC, 'index.html': page('<sn-resource name="mail" src="file:./tree.json" type="Body"></sn-resource>\n<main><mail-body id="message" data-sn-with="{ body: mail }"></mail-body></main>') }),
  // an email's HTML parsed in the page for the width <mail-width> reports
  width: app({ 'index.html': page(`<sn-resource name="html" src="/api/html" type="string"></sn-resource>
<main data-sn-state="{ media: /** @type {'wide' | 'narrow' | null} */ (null) }"><mail-width data-sn-on-media="media = $event.detail"></mail-width><mail-body id="message" data-sn-with="{ body: html && media ? mail.parse(html, { images: 'allow', media }) : null }"></mail-body></main>`, HEAD) }),
  // an app with a reset on a dark page, without mail.css and with it (imported through the package's export)
  reset: app({ 'index.html': page('<sn-resource name="message" src="/api/message" type="Body"></sn-resource>\n<main><mail-body id="message" data-sn-with="{ body: message }"></mail-body></main>', `${HEAD}<link rel="stylesheet" href="/src/app.css">`), 'src/app.css': RESET }),
  mailcss: app({ 'index.html': page('<sn-resource name="message" src="/api/message" type="Body"></sn-resource>\n<main><mail-body id="message" data-sn-with="{ body: message }"></mail-body></main>', `${HEAD}<link rel="stylesheet" href="/src/app.css">`), 'src/app.css': `@import '@tiavision/sinter-mail/mail.css';\n${RESET}` }),
  // the same email parsed for a phone from the start, without <mail-width>: what waiting for it is compared with
  // <mail-warm> on a page, counting its samples
  warm: app({ 'index.html': page('<main data-sn-state="{ n: 0 }"><mail-warm data-sn-on-sample="n = n + 1"></mail-warm><p id="n" data-sn-text="n"></p></main>', HEAD) }),
  narrow: app({ 'index.html': page(`<sn-resource name="html" src="/api/html" type="string"></sn-resource>
<main><mail-body id="message" data-sn-with="{ body: html ? mail.parse(html, { images: 'allow', media: 'narrow' }) : null }"></mail-body></main>`, HEAD) }),
};
const servers: Server[] = [];
let browser: Browser;
/** what /api/message answers */
let message = ALL;
/** what /api/html answers (a JSON string), and the images requested from /img/ */
let mailHtml = '""';
const images: string[] = [];

/** a build and its API; `csp`: the policy header of each page, by its query (`?attr`) */
function serve(dir: string, csp?: (q: URLSearchParams) => string): Promise<string> {
  const s = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname === '/api/message') { res.setHeader('Content-Type', 'application/json'); return res.end(message); }
    if (url.pathname === '/api/html') { res.setHeader('Content-Type', 'application/json'); return res.end(mailHtml); }
    if (url.pathname.startsWith('/img/')) { images.push(url.pathname.slice(5)); res.statusCode = 404; return res.end(); }
    const path = url.pathname === '/' ? '/index.html' : url.pathname;
    try {
      const body = readFileSync(join(dir, path));
      res.setHeader('Content-Type', path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : 'text/html');
      if (csp && path.endsWith('.html')) res.setHeader('Content-Security-Policy', csp(url.searchParams));
      res.end(body);
    } catch { res.statusCode = 404; res.end(); }
  });
  servers.push(s);
  return new Promise((r) => s.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${(s.address() as { port: number }).port}/`)));
}

/** a tab that records every policy violation and console error */
async function tab(): Promise<{ page: Page; violations: () => Promise<string[]>; errors: string[] }> {
  const p = await browser.newPage();
  const errors: string[] = [];
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript(() => {
    const w = window as unknown as { __violations: string[]; __last: number };
    w.__violations = [];
    document.addEventListener('securitypolicyviolation', (e) => w.__violations.push(`${e.violatedDirective} ${e.sample}`));
    // the time of the last change to the page, for the render time
    w.__last = 0;
    new MutationObserver(() => { w.__last = performance.now(); }).observe(document, { subtree: true, childList: true, attributes: true });
  });
  return { page: p, errors, violations: () => p.evaluate(() => (window as unknown as { __violations: string[] }).__violations) };
}

const dist = (a: keyof typeof apps) => join(apps[a].root, 'dist');
beforeAll(async () => {
  for (const name of ['api', 'plain', 'width', 'narrow', 'reset', 'mailcss', 'warm'] as const) {
    // (`as never`: sinter from a local path brings its own copy of Vite's types, which TypeScript sees as another Vite)
    await build({ root: apps[name].root, logLevel: 'silent', plugins: [sinter({ libraries: ['@tiavision/sinter-mail'] }) as never], build: { outDir: dist(name), emptyOutDir: true } });
  }
  await build({ root: apps.static.root, logLevel: 'silent', plugins: [sinter({ libraries: ['@tiavision/sinter-mail'], static: ['index.html'] }) as never], build: { outDir: dist('static'), emptyOutDir: true } });
  browser = await launch();
});
afterAll(async () => {
  await browser?.close();
  for (const s of servers) s.close();
  for (const a of Object.values(apps)) a.remove();
});

/** the computed styles the test reads, of the first element a selector finds */
const computed = (p: Page, sel: string, props: string[]) => p.$eval(sel, (e, ps) => Object.fromEntries(ps.map((x) => [x, getComputedStyle(e).getPropertyValue(x)])), props);

/** what the fixture's styles make of its elements, as the browser computes them */
async function styled(p: Page) {
  return {
    root: await computed(p, '#message', ['display', 'background-color', 'font-family', 'color']),
    table: await computed(p, '#message #mail-top', ['width', 'background-color', 'border-collapse', 'table-layout']),
    cell: await computed(p, '#message #mail-top td', ['padding-left', 'background-color', 'color', 'vertical-align']),
    quote: await computed(p, '#message .mail-quote', ['border-left-width', 'border-left-style', 'padding-left']),
    signature: await computed(p, '#message .mail-signature', ['font-size', 'color']),
    th: await computed(p, '#message th', ['text-align', 'padding-top']),
  };
}
const STYLED = {
  root: { display: 'flow-root', 'background-color': 'rgb(238, 238, 238)', 'font-family': 'Arial, sans-serif', color: 'rgb(34, 34, 34)' },
  table: { width: '600px', 'background-color': 'rgb(255, 255, 255)', 'border-collapse': 'separate', 'table-layout': 'fixed' },
  cell: { 'padding-left': '12px', 'background-color': 'rgb(0, 51, 102)', color: 'rgb(255, 255, 255)', 'vertical-align': 'top' },
  quote: { 'border-left-width': '3px', 'border-left-style': 'solid', 'padding-left': '12px' },
  signature: { 'font-size': '12px', color: 'rgb(102, 102, 102)' },
  th: { 'text-align': 'left', 'padding-top': '8px' },
};

test('a tree from the API renders under Trusted Types and style-src \'self\', its styles applied, nothing reported', async () => {
  message = ALL;
  const { page: p, violations, errors } = await tab();
  await p.goto(await serve(dist('api')));
  await p.waitForFunction(() => !!document.querySelector('#message .mail-signature'));
  expect(await styled(p)).toEqual(STYLED);
  // links open in a new tab; ids are prefixed; a blocked image keeps its box and has no src
  expect(await p.$eval('#message a[href="https://example.com/news"]', (a) => [a.getAttribute('target'), a.getAttribute('rel')])).toEqual(['_blank', 'noopener noreferrer']);
  expect(await p.$$eval('#message [id]', (es) => es.map((e) => e.id))).toEqual(['mail-top', 'mail-bottom']);
  expect(await p.$eval('#message img[alt="Acme Weekly"]', (i) => [i.getAttribute('src'), i.getAttribute('srcset'), (i as HTMLImageElement).width, (i as HTMLImageElement).height])).toEqual([null, null, 200, 50]);
  // every tag of the fixture is in the page
  const tags = new Set([...(JSON.parse(ALL) as Body).children.flatMap((c) => [...elements(c)])].map((e) => e.tag));
  expect(await p.$$eval('#message *', (es) => [...new Set(es.map((e) => e.localName))].sort())).toEqual([...tags].sort());
  expect(await violations()).toEqual([]);
  expect(errors).toEqual([]);
});

test('an email folded at build time: style-src \'self\' blocks its inline styles, style-src-attr \'unsafe-inline\' lets them apply', async () => {
  expect(existsSync(join(dist('static'), 'assets'))).toBe(false);
  expect(readFileSync(join(dist('static'), 'index.html'), 'utf8').replace(/<script type="speculationrules">[^<]*<\/script>/, '')).not.toMatch(/<script/);
  const base = await serve(dist('static'), (q) => (q.has('attr') ? "style-src 'self'; style-src-attr 'unsafe-inline'" : "style-src 'self'"));

  const blocked = await tab();
  await blocked.page.goto(base);
  await blocked.page.waitForFunction(() => !!document.querySelector('#message .mail-signature'));
  const v = await blocked.violations();
  expect(v.length).toBeGreaterThan(0);
  expect(new Set(v.map((x) => x.split(' ')[0]))).toEqual(new Set(['style-src-attr']));
  // nothing of the email's look applies: browser defaults
  expect((await computed(blocked.page, '#message', ['display'])).display).toBe('block');
  expect((await computed(blocked.page, '#message #mail-top', ['width'])).width).not.toBe('600px');
  expect((await computed(blocked.page, '#message .mail-signature', ['font-size']))['font-size']).toBe('16px');

  const allowed = await tab();
  await allowed.page.goto(`${base}?attr`);
  await allowed.page.waitForFunction(() => !!document.querySelector('#message .mail-signature'));
  expect(await styled(allowed.page)).toEqual(STYLED);
  expect(await allowed.violations()).toEqual([]);
  expect([...blocked.errors.filter((e) => !/Content[- ]Security[- ]Policy/.test(e)), ...allowed.errors]).toEqual([]);
});

test(`measured: a newsletter of ${BIG_COUNT} elements from the API, and the page's JavaScript with and without the components`, async () => {
  message = JSON.stringify(BIG);
  const base = await serve(dist('api'));
  const times: number[] = [];
  for (let i = 0; i < 5; i++) {
    const { page: p, violations, errors } = await tab();
    await p.goto(base);
    await p.waitForFunction((n) => document.querySelectorAll('#message > .mail-box *').length === n, BIG_COUNT, { polling: 50 });
    // settle, then the time from the API's answer to the last change of the page
    await p.waitForTimeout(200);
    const t = await p.evaluate(() => {
      const api = performance.getEntriesByType('resource').find((e) => e.name.endsWith('/api/message')) as PerformanceResourceTiming;
      return (window as unknown as { __last: number }).__last - api.responseEnd;
    });
    times.push(t);
    // the styles are there
    expect((await computed(p, '#message td td', ['padding-left', 'border-bottom-style']))).toEqual({ 'padding-left': '8px', 'border-bottom-style': 'solid' });
    expect(await violations()).toEqual([]);
    expect(errors).toEqual([]);
    await p.close();
  }
  times.sort((a, b) => a - b);
  const median = times[Math.floor(times.length / 2)]!;
  // the page's JavaScript: every .js file of the build (the page module and what it imports)
  const size = (a: 'api' | 'plain') => {
    const files = readdirSync(join(dist(a), 'assets')).filter((f) => f.endsWith('.js'));
    const all = files.map((f) => readFileSync(join(dist(a), 'assets', f)));
    return { raw: all.reduce((n, b) => n + b.length, 0), gzip: all.reduce((n, b) => n + gzipSync(b, { level: 9 }).length, 0) };
  };
  const withC = size('api'), without = size('plain');
  console.log([
    `render of ${BIG_COUNT} elements from the API (Chromium, API answer to last change): median ${median.toFixed(0)} ms (runs: ${times.map((t) => t.toFixed(0)).join(', ')} ms)`,
    `page JavaScript with the components: ${(withC.raw / 1024).toFixed(1)} kB, ${(withC.gzip / 1024).toFixed(1)} kB gzip`,
    `page JavaScript without them:        ${(without.raw / 1024).toFixed(1)} kB, ${(without.gzip / 1024).toFixed(1)} kB gzip`,
    `the components add ${((withC.gzip - without.gzip) / 1024).toFixed(1)} kB gzip`,
  ].join('\n'));
  expect(median).toBeLessThan(5000);
}, 180_000);

test('<mail-width>: a reader that narrows gets the email\'s phone layout, parsed again, and only then its mobile image', async () => {
  const url = await serve(dist('width'));
  const img = (name: string) => `${url}img/${name}`;
  mailHtml = JSON.stringify(`<style>.m { display: none } @media (max-width: 480px) { .m { display: block !important } .d { display: none !important } }</style>
<div class="d"><img src="${img('desktop.jpg')}" alt="desktop" width="600"><p>Desktop layout</p></div>
<div class="m"><img src="${img('mobile.jpg')}" alt="mobile" width="320"><p>Mobile layout</p></div>`);
  images.length = 0;
  const { page: p, violations, errors } = await tab();
  await p.setViewportSize({ width: 1000, height: 700 });
  await p.goto(url);
  await p.waitForFunction(() => document.querySelector('#message')?.textContent?.includes('layout'));
  expect((await p.textContent('#message'))?.trim()).toBe('Desktop layout');
  await p.waitForTimeout(200);
  expect(images).toEqual(['desktop.jpg']);
  // narrower than the breakpoint: the event, a new parse for 375 px, the mobile block rendered and its image requested
  await p.setViewportSize({ width: 400, height: 700 });
  await p.waitForFunction(() => document.querySelector('#message')?.textContent?.trim() === 'Mobile layout');
  await p.waitForTimeout(200);
  expect(images).toEqual(['desktop.jpg', 'mobile.jpg']);
  expect(await p.$$eval('#message img', (is) => is.map((i) => i.getAttribute('alt')))).toEqual(['mobile']);
  // and back
  await p.setViewportSize({ width: 1000, height: 700 });
  await p.waitForFunction(() => document.querySelector('#message')?.textContent?.trim() === 'Desktop layout');
  // it measures and shows nothing
  expect(await p.$eval('.mail-width', (e) => [e.getAttribute('aria-hidden'), e.getBoundingClientRect().height])).toEqual(['true', 0]);
  expect(await violations()).toEqual([]);
  expect(errors.filter((e) => !e.includes('404'))).toEqual([]);
});

/** the page opened at a phone's width: every text the email's box held, the images requested, and how long after its
 * HTML arrived the email was in the page */
async function phone(name: keyof typeof apps) {
  const url = await serve(dist(name));
  const img = (n: string) => `${url}img/${n}`;
  mailHtml = JSON.stringify(`<style>.m { display: none } @media (max-width: 480px) { .m { display: block !important } .d { display: none !important } }</style>
<div class="d"><img src="${img('desktop.jpg')}" alt="desktop" width="600"><p>Desktop layout</p></div>
<div class="m"><img src="${img('mobile.jpg')}" alt="mobile" width="320"><p>Mobile layout</p></div>`);
  images.length = 0;
  const { page: p, errors } = await tab();
  await p.addInitScript(() => {
    const w = window as unknown as { __seen: Set<string>; __shown: number };
    w.__seen = new Set(); w.__shown = 0;
    new MutationObserver(() => {
      const t = document.querySelector('#message')?.textContent?.trim();
      if (t) { w.__seen.add(t); w.__shown ||= performance.now(); }
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
  await p.setViewportSize({ width: 400, height: 700 });
  await p.goto(url);
  await p.waitForFunction(() => document.querySelector('#message')?.textContent?.trim() === 'Mobile layout');
  await p.waitForTimeout(200);
  const seen = await p.evaluate(() => [...(window as unknown as { __seen: Set<string> }).__seen]);
  const gap = await p.evaluate(() => (window as unknown as { __shown: number }).__shown - (performance.getEntriesByType('resource') as PerformanceResourceTiming[]).find((e) => e.name.endsWith('/api/html'))!.responseEnd);
  await p.close();
  return { seen, images: [...images], gap, errors: errors.filter((e) => !e.includes('404')) };
}

test('<mail-width>: opened on a phone, the email is parsed once, for the phone: its desktop layout and image never come', async () => {
  const runs: Array<Record<'width' | 'narrow', Awaited<ReturnType<typeof phone>>>> = [];
  for (let i = 0; i < 5; i++) runs.push({ width: await phone('width'), narrow: await phone('narrow') });
  for (const r of runs) {
    expect(r.width.seen).toEqual(['Mobile layout']);
    expect(r.width.images).toEqual(['mobile.jpg']);
    expect(r.width.errors).toEqual([]);
  }
  // waiting for <mail-width> costs no frame: the email is in the page as soon after its HTML as with a fixed width
  const med = (k: 'width' | 'narrow') => runs.map((r) => r[k].gap).sort((a, b) => a - b)[2]!;
  console.log(`<mail-width>: the email in the page ${med('width').toFixed(1)} ms after its HTML arrived (${med('narrow').toFixed(1)} ms parsed for a phone from the start)`);
  expect(med('width') - med('narrow')).toBeLessThan(16);
});

test('mail.css gives an email back what an app\'s reset takes, and a light canvas on a dark page to one written for white', async () => {
  const { parse } = await import('../sinter/parse.js');
  const tree = parse('<table><tr><td><p style="color:#333">Hello <img src="data:image/png;base64,iVBORw0KGgo=" alt="" width="20" height="20"> there</p><p>Second</p></td></tr></table>');
  expect(tree.light).toBe(true);
  message = JSON.stringify(tree);
  const look = async (name: keyof typeof apps) => {
    const { page: p, violations } = await tab();
    await p.setViewportSize({ width: 1000, height: 700 });
    await p.goto(await serve(dist(name)));
    await p.waitForFunction(() => document.querySelector('#message p'));
    const out = {
      root: await computed(p, '#message', ['color-scheme', 'background-color', 'color']),
      cls: await p.$eval('#message', (e) => e.className),
      table: await p.$eval('#message table', (t) => [t.getBoundingClientRect().width < 900, getComputedStyle(t).borderCollapse]),
      td: await computed(p, '#message td', ['padding-top', 'border-top-style']),
      p: await computed(p, '#message p', ['margin-top', 'box-sizing']),
      img: await computed(p, '#message img', ['display']),
      violations: await violations(),
    };
    await p.close();
    return out;
  };
  const without = await look('reset'), withCss = await look('mailcss');
  // <mail-body> marks it either way; without mail.css the reset reaches the email
  expect(without.cls).toBe('mail mail-light');
  expect(without).toMatchObject({ table: [false, 'collapse'], td: { 'padding-top': '16px', 'border-top-style': 'solid' }, p: { 'margin-top': '0px', 'box-sizing': 'border-box' }, img: { display: 'block' } });
  // with it: the browser's tables and inline images, the spacing, content-box, and the light canvas
  expect(withCss).toMatchObject({
    cls: 'mail mail-light',
    root: { 'color-scheme': 'light', 'background-color': 'rgb(255, 255, 255)', color: 'rgb(0, 0, 0)' },
    table: [true, 'separate'], td: { 'border-top-style': 'none' },
    p: { 'margin-top': '16px', 'box-sizing': 'content-box' }, img: { display: 'inline' }, violations: [],
  });
  // the cell's padding is the browser's own again, not the reset's
  expect(withCss.td['padding-top']).not.toBe('16px');
});

test('mail.css keeps an image in a table cell at its size, beside a cell of long text (an order\'s product list)', async () => {
  // a shop's order confirmation, made up: a product picture floated in an auto-width cell, its description beside
  // it. A percentage max-width makes the picture's cell give way to the text, and the picture narrow to it.
  const { parse } = await import('../sinter/parse.js');
  const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const text = 'A product with a long description that wraps over several lines in its cell. '.repeat(4);
  message = JSON.stringify(parse(`<table style="width: 560px"><tr><td><table><tr>
<td><img id="product" src="${pixel}" alt="" align="left" width="60" height="60" style="margin-right: 15px; border: 1px solid #e5e5e5"></td>
<td style="width: 100%">${text}</td></tr></table></td></tr></table>`));
  for (const name of ['api', 'mailcss'] as const) {
    const { page: p } = await tab();
    await p.setViewportSize({ width: 1000, height: 700 });
    await p.goto(await serve(dist(name)));
    await p.waitForFunction(() => document.querySelector('#message img'));
    const box = await p.$eval('#message img', (e) => { const r = e.getBoundingClientRect(); return [r.width, r.height]; });
    expect(box, name).toEqual([62, 62]);
    await p.close();
  }
});

test('a small negative margin-bottom on an image puts it where the browser does, by vertical-align (a card logo on its line)', async () => {
  // a shop's order confirmation, made up: a logo lowered onto the middle of its line of text by margin-bottom: -6px
  const { parse } = await import('../sinter/parse.js');
  const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const html = `<p style="font-family: Arial, sans-serif; line-height: 150%; font-size: 16px; margin: 0;">
<img src="${pixel}" height="24" alt="" style="height: 24px; width: 38px; display: inline-block; margin-right: 10px; margin-top: 5px; margin-bottom: -6px;">
<span style="font-size: 16px;">ends with 1234</span><br></p>`;
  // where the image's top is from the text's, as written
  const offset = () => {
    const img = document.querySelector('#message img, body > p img')!.getBoundingClientRect();
    const span = document.querySelector('#message span, body > p span')!.getBoundingClientRect();
    return img.top - span.top;
  };
  const { page: native } = await tab();
  await native.setContent(`<!doctype html><body>${html}</body>`);
  const expected = await native.evaluate(offset);
  await native.close();
  message = JSON.stringify(parse(html, { images: 'allow' }));
  const { page: p } = await tab();
  await p.goto(await serve(dist('api')));
  await p.waitForFunction(() => document.querySelector('#message img'));
  expect(await p.evaluate(offset)).toBeCloseTo(expected, 0);
  await p.close();
});

test('nothing of an email paints outside its mail-box; a wide one widens the mail-box, not the root', async () => {
  // what still overflows once negative margins and positions are gone, each painted red on a white page
  const CASES: Record<string, string> = {
    'height: 0 box': '<div style="height:0"><div style="height:300px;background:red">x</div></div>',
    'line-height: 0, huge glyph': '<div style="font-size:300px;line-height:0;color:red">X</div>',
    'right float wider than its box': '<div style="width:100px"><div style="float:right;width:800px;height:20px;background:red"></div></div>',
    'table align=right wider than its box': '<div style="width:100px"><table align=right width=800 bgcolor=red><tr><td>x</td></tr></table></div>',
    'dir=rtl wider than its box': '<div dir=rtl style="width:100px"><table width=800 bgcolor=red><tr><td>x</td></tr></table></div>',
    'centred wider than its box': '<center style="width:100px"><table width=800 bgcolor=red><tr><td>x</td></tr></table></center>',
    'outside list marker': '<ul style="margin:0;padding:0;font-size:200px;color:red"><li>x</li></ul>',
    'negative letter-spacing': `<p style="letter-spacing:-16px;font-size:4px;color:red;white-space:nowrap">${'x'.repeat(400)}</p>`,
    'negative word-spacing': `<p style="word-spacing:-16px;font-size:4px;color:red;white-space:nowrap">${'x '.repeat(400)}</p>`,
    'right-aligned overflowing text': `<p style="text-align:right;width:100px;color:red;font-size:40px">${'W'.repeat(40)}</p>`,
    'wide table': '<table width=800 bgcolor=red><tr><td>x</td></tr></table>',
  };
  const { parse } = await import('../sinter/parse.js');
  const sharp = (await import('sharp')).default;
  for (const [name, html] of Object.entries(CASES)) {
    message = JSON.stringify(parse(html));
    const { page: p } = await tab();
    await p.setViewportSize({ width: 1800, height: 1200 });
    await p.goto(await serve(dist('api')));
    await p.waitForFunction(() => document.querySelector('#message')?.firstElementChild);
    // the email's box: 300 px wide, far from the page's edges (styles set through the CSSOM, which the CSP allows)
    const root = await p.evaluate(() => {
      document.body.style.setProperty('background', '#fff');
      document.body.style.setProperty('margin', '0');
      const box = document.querySelector('main')!;
      for (const [k, v] of [['position', 'absolute'], ['left', '800px'], ['top', '500px'], ['width', '300px']]) box.style.setProperty(k, v);
      const r = document.querySelector('#message > .mail-box')!.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height, root: document.querySelector('#message')!.getBoundingClientRect().width };
    });
    const { data, info } = await sharp(await p.screenshot()).raw().toBuffer({ resolveWithObject: true });
    let outside = 0;
    for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
      if (x >= root.x && x < root.x + root.w && y >= root.y && y < root.y + root.h) continue;
      const i = (y * info.width + x) * info.channels;
      if (data[i] < 240 || data[i + 1] < 240 || data[i + 2] < 240) outside++;
    }
    expect(outside, name).toBe(0);
    // the wide table widens the mail-box rather than being cut; the root keeps its width
    expect(root.w, name).toBe(name === 'wide table' ? 800 : 300);
    expect(root.root, name).toBe(300);
    await p.close();
  }
});

test('the app\'s rules for the root (.mail) lay it out as without the mail-box, with a narrow or a wide email', async () => {
  const { parse } = await import('../sinter/parse.js');
  // the app's layout around the email, as rules for .mail and its parent; the root's expected left and width
  const LAYOUTS: { name: string; css: string; left: number; width: number }[] = [
    { name: 'margins', css: '.mail { margin: 0 16px }', left: 16, width: 343 },
    { name: 'width', css: '.mail { width: 200px }', left: 0, width: 200 },
    { name: 'max-width', css: '.mail { max-width: 200px }', left: 0, width: 200 },
    { name: 'flex row beside a sidebar', css: 'main { display: flex } main::before { content: ""; flex: 0 0 100px } .mail { flex: 1; min-width: 0 }', left: 100, width: 275 },
    { name: 'padding', css: '.mail { padding: 0 20px }', left: 0, width: 375 },
    { name: 'a reset capping widths', css: '* { max-width: 100% }', left: 0, width: 375 },
  ];
  for (const html of ['<p>A short email.</p>', '<table width=600><tr><td>A wide one</td></tr></table>']) {
    message = JSON.stringify(parse(html));
    for (const l of LAYOUTS) {
      const { page: p } = await tab();
      await p.setViewportSize({ width: 375, height: 600 });
      await p.goto(await serve(dist('api')));
      await p.waitForFunction(() => document.querySelector('#message > .mail-box')?.firstElementChild);
      const box = await p.evaluate((css) => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(`body { margin: 0 } main { width: 375px } ${css}`);
        document.adoptedStyleSheets = [sheet];
        const r = document.querySelector('#message')!.getBoundingClientRect();
        return { left: r.left, width: r.width, box: document.querySelector('#message > .mail-box')!.getBoundingClientRect().width };
      }, l.css);
      expect({ left: box.left, width: box.width }, `${l.name}, ${html}`).toEqual({ left: l.left, width: l.width });
      // the mail-box is as wide as the email: a wide one is not cut, whatever caps the app sets
      if (html.includes('600')) expect(box.box, `${l.name}, ${html}`).toBeGreaterThanOrEqual(600);
      await p.close();
    }
  }
});

test('<mail-warm> requests nothing: its samples\' images, pixel and fonts stay unloaded (proxied, they would be the app\'s own URLs)', async () => {
  const base = await serve(dist('warm'));
  const { page: p, errors } = await tab();
  const requested: string[] = [];
  p.on('request', (r) => requested.push(r.url()));
  await p.goto(base);
  await p.waitForFunction(() => document.querySelector('#n')?.textContent === '24', undefined, { timeout: 30_000 });
  await p.waitForTimeout(300);
  expect(requested.filter((u) => !/\.(js|css)$/.test(new URL(u).pathname) && u !== base)).toEqual([]);
  expect(errors).toEqual([]);
  await p.close();
});
