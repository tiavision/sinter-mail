// The script of <mail-view>, <mail-body>'s renderer for a body that arrives at run time: the body's tree as
// elements, created directly (../../build.ts), about seven times faster than through the generated components. A new
// body replaces the one before, whole.
//
// An email whose dark rules change more than colours (a logo swapped, a row hidden: its elements' `dark` styles) is
// built for the scheme the root is shown in, read from the root itself (a probe coloured light-dark(black, white): the
// page's scheme, or the one an app or mail.css gives the body), and built again when the system's scheme changes.
// The scheme is read only for such an email, at its first dark style, once the body before is gone (reading a computed
// style restyles what is in the box).
//
// A link of the email the reader activates (a click, a middle click) is reported as a `mail-link` event, checked from
// the tree's node the builder made it from (linkNode): a handler that cancels the event keeps the link from opening.
//
// Where the email's tree is in the page, the early script has built it already (mail-view.early.ts, the same elements from
// the same tree): the first connect keeps those.
//
// With `fit`, an email wider than the space it is shown in is drawn smaller to fit it (../../fit.ts), measured again
// after each build.
import { activated } from '../../activate.js';
import { build, linkNode } from '../../build.js';
import { Fit } from '../../fit.js';
import { BUILT, shownScheme, type Scheme } from '../../scheme.js';
import { linkInfo } from '../../tree.js';
import type { Body } from '../../sinter.types.js';
import { MailViewComponent } from './mail-view.html';

const DARK = '(prefers-color-scheme: dark)';

export class MailView extends MailViewComponent {
  #of: Body | null | undefined = undefined;
  /** the scheme the body shown was built for, when it has dark styles; else null */
  #scheme: Scheme | null = null;
  /** the system's scheme, watched while the body shown has dark styles and the element is in the page */
  #query: MediaQueryList | null = null;
  #change = () => this.#again();
  #click = (ev: MouseEvent) => this.#activate(ev);
  #fit: Fit | null = null;

  connected() {
    this.root.addEventListener('click', this.#click);
    this.root.addEventListener('auxclick', this.#click);
    this.#fit ??= new Fit(this.root);
    if (this.#of === undefined) this.#start();
    else this.#again();
    this.#fit.set(!!this.props.fit);
  }
  propsChanged() {
    this.#render();
    this.#fit?.set(!!this.props.fit);
  }
  disconnected() {
    this.root.removeEventListener('click', this.#click);
    this.root.removeEventListener('auxclick', this.#click);
    this.#watch(false);
    this.#fit?.stop();
  }

  /** the email's link a click activates, reported; not opened when a handler cancels the event */
  #activate(ev: MouseEvent) {
    const box = this.root.firstElementChild;
    const a = box ? activated(ev, box) : null;
    const n = a && linkNode(a);
    if (n && !this.emit('mail-link', linkInfo(n))) ev.preventDefault();
  }

  /** the first body: the early renderer's, kept (built again only if the root is shown in another scheme), or built now */
  #start() {
    const box = this.root.firstElementChild as { [BUILT]?: Scheme | null } | null;
    const scheme = box?.[BUILT] ?? null;
    // the root is this script's from here on: the early renderer's frame, if still to come, leaves it alone
    if (box) delete box[BUILT];
    if (!this.early) return this.#render();
    this.#of = this.props.body ?? null;
    this.#scheme = scheme;
    this.#again();
  }

  #render() {
    const b = this.props.body ?? null;
    if (b === this.#of) return;
    this.#of = b;
    this.#build(b);
  }

  /** the body built again if the scheme it was built for is no longer the root's */
  #again() {
    if (this.#scheme === null) return;
    if (shownScheme(this.root) !== this.#scheme) this.#build(this.#of ?? null);
    else this.#watch(true);
  }

  /** the body into the root's <div class="mail-box"> (mail-view.html), which clips it */
  #build(b: Body | null) {
    const box = this.root.firstElementChild!;
    box.replaceChildren();
    this.#scheme = null;
    this.#watch(false);
    let asked: Scheme | null = null;
    const f = b ? build(b, document, () => (asked = shownScheme(this.root))) : null;
    this.#scheme = f?.dark ? asked ?? shownScheme(this.root) : null;
    this.#watch(this.#scheme !== null);
    if (f) box.replaceChildren(f);
    this.#fit?.measure();
  }

  #watch(on: boolean) {
    if (on === !!this.#query) return;
    if (on) {
      if (typeof matchMedia !== 'function') return;
      this.#query = matchMedia(DARK);
      this.#query.addEventListener('change', this.#change);
    } else {
      this.#query!.removeEventListener('change', this.#change);
      this.#query = null;
    }
  }
}
