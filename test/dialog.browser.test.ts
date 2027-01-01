// <mail-body> in a <dialog>: each opening shows the email picked for it. Before sinter 0.27.1 a component's script did
// not run as its dialog opened, so the reader was empty at first and then showed the email of the opening before.
import { createServer, type Server } from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'vite';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { Browser } from 'playwright';
import sinter from '@tiaforge-ui/sinter/vite';
import { launch } from './launch.js';
import { app, page } from './app.js';

const use = (id: string, more = '') => `<dialog id="${id}"><template data-sn-if="pick"><mail-body data-sn-with="{ body: mail.parse(pick)${more} }"></mail-body></template></dialog>`;
const a = app({ 'index.html': page(`<main data-sn-state="{ pick: '' }">
<button id="one" data-sn-on-click="pick = '<p>first</p>'">one</button><button id="two" data-sn-on-click="pick = '<p>second</p>'">two</button>
${use('view')}${use('templates', ', templates: true')}</main>`) });
let server: Server, url = '', browser: Browser;
beforeAll(async () => {
  await build({ root: a.root, logLevel: 'silent', plugins: [sinter({ libraries: ['@tiavision/sinter-mail'] }) as never], build: { outDir: join(a.root, 'dist'), emptyOutDir: true } });
  server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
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

test.each(['view', 'templates'])('each opening of the dialog shows its own email (%s)', async (id) => {
  const p = await browser.newPage();
  await p.goto(url);
  for (const [button, text] of [['one', 'first'], ['two', 'second'], ['one', 'first']] as const) {
    await p.click(`#${button}`);
    await p.evaluate((i) => (document.getElementById(i) as HTMLDialogElement).showModal(), id);
    // (polled: the dialog renders as its toggle event comes; a wrong email stays wrong)
    await expect.poll(() => p.textContent(`#${id} .mail-box`), { timeout: 3000 }).toBe(text);
    await p.evaluate((i) => (document.getElementById(i) as HTMLDialogElement).close(), id);
  }
  await p.close();
});
