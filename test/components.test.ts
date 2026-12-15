// The components and the tag table agree: one component per tag that renders on its own, the table's parts
// inside mail-table, one dispatch (mail-node) whose map names every tag, and the `Tag` union of
// sinter.types.ts equal to the table's tags. The generated files are what scripts/build-components.mjs
// writes, and none has whitespace between tags.
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { TAGS } from '../sinter/tags.js';
import { PKG } from './app.js';

const DIR = join(PKG, 'sinter/components');
const read = (f: string) => readFileSync(f, 'utf8');
const internal = readdirSync(join(DIR, 'internal')).filter((f) => f.endsWith('.html')).sort();
const files = [...readdirSync(DIR).filter((f) => f.endsWith('.html')).map((f) => join(DIR, f)), ...internal.map((f) => join(DIR, 'internal', f))];
const tags = Object.keys(TAGS).sort();
const own = tags.filter((t) => !TAGS[t as keyof typeof TAGS].inTable);
const inTable = tags.filter((t) => TAGS[t as keyof typeof TAGS].inTable);
/** the markup of a component file, after its leading comment */
const markup = (f: string) => read(f).replace(/^<!--[\s\S]*?-->\n/, '').replace(/\n<style>[\s\S]*<\/style>\n$/, '\n');

test('the Tag union of sinter.types.ts is the table\'s tags', () => {
  const union = /export type Tag =([^;]+);/.exec(read(join(PKG, 'sinter/sinter.types.ts')))![1]!;
  expect([...union.matchAll(/'([a-z0-9]+)'/g)].map((m) => m[1]).sort()).toEqual(tags);
});

test('one component per tag that renders on its own, the dispatch and the orphan, and <mail-body>\'s three renderings: no other file', () => {
  // mail-tree, mail-live and mail-view are written by hand (build-components.mjs leaves them): <mail-body>'s templates,
  // the same with a script, and its script renderer
  expect(internal).toEqual([...own.map((t) => `mail-${t}.html`), 'mail-live.html', 'mail-node.html', 'mail-orphan.html', 'mail-tree.html', 'mail-view.html'].sort());
  // a table's parts have no component: mail-table renders them
  for (const t of inTable) expect(internal).not.toContain(`mail-${t}.html`);
});

test('mail-node maps every tag: its own component, or a table part to mail-orphan; it is the only choice', () => {
  const use = /<sn-component use="\{ ([^}]*) \}\[node\.tag\]" data-sn-with="\{ node \}"><\/sn-component>/.exec(read(join(DIR, 'internal/mail-node.html')))![1]!;
  const map = Object.fromEntries(use.split(', ').map((e) => e.split(': ')).map(([k, v]) => [k!.replace(/'/g, ''), v!.slice(1, -1)]));
  expect(Object.keys(map).sort()).toEqual(tags);
  for (const t of own) expect(map[t]).toBe(`mail-${t}`);
  for (const t of inTable) expect(map[t]).toBe('mail-orphan');
  const choosing = files.filter((f) => read(f).includes('<sn-component')).map((f) => f.slice(DIR.length + 1));
  expect(choosing).toEqual(['internal/mail-node.html']);
});

test('each component renders its own tag as its root (a link and an image inside their slot)', () => {
  for (const t of own) {
    const m = markup(join(DIR, 'internal', `mail-${t}.html`));
    const root = /^<template data-sn-props="\{ node: Element \}">([\s\S]*)<\/template>\n$/.exec(m)![1]!;
    const inner = t === 'a' ? /^<slot name="link" data-sn-with="\{ node \}">([\s\S]*)<\/slot>$/.exec(root)![1]! : t === 'img' ? /^<slot name="image" data-sn-with="\{ node \}">([\s\S]*)<\/slot>$/.exec(root)![1]! : root;
    // the element itself, its id bound only when it has one
    expect(inner, t).toMatch(new RegExp(`^<${t}[ >]`));
    expect(inner, t).not.toMatch(/^<template data-sn-if="node\.attrs\.id">/);
  }
  // the table's parts are literal in mail-table
  const table = read(join(DIR, 'internal/mail-table.html'));
  for (const t of [...inTable, 'table']) expect(table, t).toMatch(new RegExp(`<${t}[ >]`));
});

test('every loop over children renders text runs itself and passes every shown element to mail-node', () => {
  // the children: an element's, or the body's in <mail-body>
  const KIDS = String.raw`body \? body\.children : \[\]|\w+\.children`;
  const RUN = new RegExp(String.raw`<template data-sn-for="(\w+) in (?:${KIDS})"><template data-sn-if="\1\.type === 'text'"><template data-sn-text="\1\.value"><\/template><\/template><template data-sn-else><template data-sn-if="\1\.style\.display !== 'none'"><mail-node data-sn-with="\{ node: \1 \}"><\/mail-node><\/template><\/template><\/template>`, 'g');
  let loops = 0;
  for (const f of files) {
    const src = read(f);
    const runs = [...src.matchAll(RUN)].length;
    loops += runs;
    // no other way of reaching mail-node
    expect((src.match(/<mail-node /g) ?? []).length, f).toBe(runs);
  }
  expect(loops).toBeGreaterThan(own.length);
});

test('the generated files are up to date (build-components.mjs --check)', () => {
  const r = spawnSync(process.execPath, ['--experimental-strip-types', '--no-warnings', join(PKG, 'scripts/build-components.mjs'), '--check'], { cwd: PKG, encoding: 'utf8' });
  expect(r.stderr).toBe('');
  expect(r.status).toBe(0);
  expect(r.stdout).toMatch(/files up to date/);
});

test('no whitespace between tags in any component\'s markup', () => {
  for (const f of files) {
    const m = markup(f).replace(/\n$/, '');
    expect(m.match(/>\s+</g), f).toBe(null);
    expect(m, f).not.toMatch(/\n/);
  }
});

test('<mail-live> is <mail-tree> with its event and `fit` declared: the same markup', () => {
  const tree = markup(join(DIR, 'internal/mail-tree.html')), live = markup(join(DIR, 'internal/mail-live.html'));
  expect(live).toBe(tree.replace(' }">', '; fit?: boolean }" data-sn-emits="{ \'mail-link\': LinkInfo }">'));
  // the three renderings and <mail-body> declare the same event
  for (const f of ['internal/mail-view.html', 'mail-body.html']) expect(markup(join(DIR, f)), f).toContain(`data-sn-emits="{ 'mail-link': LinkInfo }"`);
});

test('every attribute and property of the table is bound where its tag renders, the id with its prefix', () => {
  const p = markup(join(DIR, 'internal/mail-p.html'));
  for (const prop of TAGS.p.props) expect(p).toContain(`'${prop}': node.style['${prop}']`.replace(/^'([a-z]+)': node\.style\['\1'\]$/, '$1: node.style.$1'));
  expect(p).toContain("id: node.attrs.id ? 'mail-' + node.attrs.id : null");
  expect(read(join(DIR, 'internal/mail-a.html'))).toContain(`<a target="_blank" rel="noopener noreferrer" data-mail-link data-sn-attr="{ dir: node.attrs.dir, lang: node.attrs.lang, title: node.attrs.title, id: node.attrs.id ? 'mail-' + node.attrs.id : null, href: node.attrs.href }"`);
  expect(read(join(DIR, 'internal/mail-img.html'))).toContain('srcset: null');
});

test('a background\'s host checks the tree again and holds the layer first, with every style bound on bg; no other tag has one', () => {
  for (const [file, v] of [['internal/mail-div.html', 'node'], ['internal/mail-table.html', 'd']] as const) {
    const m = markup(join(DIR, file));
    expect(m, file).toContain(`data-sn-let="{ display: ${v}.style.display ?? '', box: typeof display === 'string' && `);
    expect(m, file).toContain(`bg: box && ${v}.darkBackground === undefined && typeof ${v}.background?.src === 'string' ? ${v}.background : null }"`);
    expect(m, file).toContain('<template data-sn-if="bg"><span aria-hidden="true"');
    // the host's two
    expect(m, file).toContain("position: bg ? 'relative' : null, isolation: bg ? 'isolate' : null");
    // the layer's keys only as strings, the overlay only as a non-empty one
    expect(m, file).toContain("left: typeof bg.layer?.left === 'string' ? bg.layer?.left : null");
    expect(m, file).toContain(`data-sn-if="typeof bg.overlay === 'string' && bg.overlay !== ''"`);
    // clipped to the host (clip-path too, for engines without overflow: clip), under its content, out of reach of clicks
    expect(m, file).toMatch(/overflow: bg \? 'clip' : null, 'clip-path': bg \? 'inset\(0\)' : null.*'z-index': bg \? '-1' : null.*'pointer-events': bg \? 'none' : null/);
  }
  // the cell holds it before its content
  expect(markup(join(DIR, 'internal/mail-table.html'))).toMatch(/<td data-sn-let="[^"]*"[^>]*><template data-sn-if="bg">/);
  for (const f of ['internal/mail-span.html', 'internal/mail-a.html', 'internal/mail-img.html']) expect(markup(join(DIR, f)), f).not.toContain('data-sn-let');
});
