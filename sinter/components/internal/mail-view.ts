// The script of <mail-view>, <mail-body>'s renderer for a body that arrives at run time: the body's tree as
// elements, created directly (../../build.ts), about seven times faster than through the generated components. A new
// body replaces the one before, whole.
//
// An email whose dark rules change more than colours (a logo swapped, a row hidden: its elements' `dark` styles) is
// built for the scheme the root is shown in, read from the root itself (a probe coloured light-dark(black, white): the
// page's scheme, or the one an app or mail.css gives the body), and built again when the system's scheme changes.
import { build } from '../../build.js';
import type { Body } from '../../sinter.types.js';
import { MailViewComponent } from './mail-view.html';

const DARK = '(prefers-color-scheme: dark)';

export class MailView extends MailViewComponent {
  #of: Body | null | undefined = undefined;
  #scheme: 'light' | 'dark' = 'light';
  /** the system's scheme, watched while the body shown has dark styles */
  #query: MediaQueryList | null = null;
  #change = () => this.#build(this.#of ?? null, true);

  connected() { this.#render(); }
  propsChanged() { this.#render(); }
  disconnected() { this.#watch(false); this.#of = undefined; }

  #render() {
    const b = this.props.body ?? null;
    if (b === this.#of) return;
    this.#of = b;
    this.#build(b, false);
  }

  /** the body into the root's <div class="mail-box"> (mail-view.html), which clips it; `again`: only if the scheme changed */
  #build(b: Body | null, again: boolean) {
    const box = this.root.firstElementChild!;
    if (!b) { this.#watch(false); box.replaceChildren(); return; }
    const scheme = this.#shown();
    if (again && scheme === this.#scheme) return;
    this.#scheme = scheme;
    const f = build(b, document, scheme);
    this.#watch(!!f.dark);
    box.replaceChildren(f);
  }

  /** the colour scheme the root is shown in */
  #shown(): 'light' | 'dark' {
    const probe = document.createElement('span');
    probe.style.setProperty('color', 'light-dark(rgb(0, 0, 0), rgb(255, 255, 255))');
    probe.hidden = true;
    this.root.appendChild(probe);
    const dark = getComputedStyle(probe).color === 'rgb(255, 255, 255)';
    probe.remove();
    return dark ? 'dark' : 'light';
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
