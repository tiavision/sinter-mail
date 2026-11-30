// A link of the email activated in <mail-body>, for its `mail-link` event: <mail-view>'s script (the builder) and
// <mail-live>'s (the templates) listen on their root for clicks and middle clicks, find the email's link the click is
// on, and report it, checked (tree.ts, linkInfo) from the tree's node, never from the page's elements. Browser code,
// for the components' scripts only: not a helper.
import type { Body, Element as El, Node as TreeNode } from './sinter.types.js';
import { TAGS } from './tags.js';

const has = Object.prototype.hasOwnProperty;

/**
 * The email's link (`a[data-mail-link]` with an href, inside `box`) that `ev` activates, or null: a click (with any
 * modifier: Ctrl or Cmd for a new tab, Shift for a window; Enter on a focused link is a click too) or a middle click
 * (`auxclick` of button 1). Not one a handler already cancelled, and not an in-email `#mail-…` link, which moves
 * within the email.
 */
export function activated(ev: MouseEvent, box: Element): HTMLAnchorElement | null {
  if (ev.defaultPrevented || (ev.type === 'auxclick' ? ev.button !== 1 : ev.button !== 0)) return null;
  const t = ev.target as { closest?: (s: string) => Element | null } | null;
  const a = typeof t?.closest === 'function' ? t.closest('a[data-mail-link]') : null;
  if (!a || !box.contains(a)) return null;
  const href = a.getAttribute('href');
  return href && !href.startsWith('#') ? a as HTMLAnchorElement : null;
}

const shown = (n: TreeNode): n is El => n.type === 'element' && n.style.display !== 'none';

/** the links each tree renders as, through the generated components, by tree */
const linksOf = new WeakMap<Body, El[]>();

/**
 * The `a` elements of `body` the generated components render, in document order: what mail-node, mail-table and
 * mail-orphan render (shown elements of a known tag; in a table only its caption, its sections' shown rows and their
 * shown cells; nothing inside a void element or a column), so the n-th `a[data-mail-link]` of a template rendering is
 * the n-th of these. Without recursion.
 */
export function renderedLinks(body: Body): El[] {
  let out = linksOf.get(body);
  if (out) return out;
  out = [];
  const stack: (readonly TreeNode[])[] = [];
  const queue = (nodes: readonly TreeNode[]) => { if (nodes.length) stack.push(nodes.slice().reverse()); };
  queue(body.children);
  while (stack.length) {
    const list = stack[stack.length - 1] as TreeNode[];
    const n = list.pop();
    if (list.length === 0) stack.pop();
    if (!n || !shown(n) || !has.call(TAGS, n.tag)) continue;
    const info = TAGS[n.tag];
    // a table's part outside a table: its content, in a span (mail-orphan), whatever the part
    if (info.inTable) { queue(n.children); continue; }
    if (info.void) continue;
    if (n.tag === 'a') out.push(n);
    if (n.tag !== 'table') { queue(n.children); continue; }
    // a table's structure, as mail-table renders it: a shown caption's content, then each shown section's shown rows'
    // shown cells' content, in order; a column group renders no content
    const content: TreeNode[] = [];
    for (const s of n.children) {
      if (!shown(s) || s.tag === 'colgroup') continue;
      if (s.tag === 'caption') { for (const c of s.children) content.push(c); continue; }
      for (const r of s.children) if (shown(r)) for (const d of r.children) if (shown(d)) for (const c of d.children) content.push(c);
    }
    queue(content);
  }
  linksOf.set(body, out);
  return out;
}
