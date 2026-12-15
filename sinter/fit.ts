// <mail-body>'s `fit`: an email wider than the space it is shown in is drawn smaller until it fits, as the mail apps
// of phones show a 600 px newsletter (or a phone layout held wide by a fixed-width logo) whole on a 360 px screen,
// instead of at its own size with the rest to scroll to sideways. Never larger than its own size.
//
// The scale is CSS `zoom` on the root's <div class="mail-box">, so the email lays out smaller (its height too: no
// gap under it, as a transform would leave) while the root, its padding and its background stay the app's. The space
// is the root's content box, or less where the root grows with the email (mail.css's .mail-scroll makes it as wide as
// the email): the root's parent's content box less the root's margins, borders and padding. The email's width is
// measured without the zoom (under a zoom the box's `min-inline-size: 100%` scales too, so a box zoomed for a narrow
// reader would stay that small in a wider one).
//
// Measured when the renderer has put a body in (sync, before the paint), and again a frame after the root or the box
// changes size (the reader resized, an image loaded): in a frame, not in the ResizeObserver's callback, since a new
// zoom changes the root's height, which the observer would report in the same frame as a loop error.

export class Fit {
  readonly #root: HTMLElement;
  #observer: ResizeObserver | null = null;
  #frame = 0;
  /** the zoom set on the box, 1 for none */
  #zoom = 1;

  constructor(root: HTMLElement) {
    this.#root = root;
  }

  /** fitting on or off: on, the email is measured now and whenever its size or its box's changes; off, its own size */
  set(on: boolean): void {
    if (on && !this.#observer && typeof ResizeObserver === 'function') {
      this.#observer = new ResizeObserver(() => this.#later());
      this.#observer.observe(this.#root);
      const box = this.#box();
      if (box) this.#observer.observe(box);
    } else if (!on && this.#observer) {
      this.stop();
      this.#set(1);
      return;
    }
    this.measure();
  }

  /** the observer and a pending measure stopped (the renderer left the page); the zoom stays as it is */
  stop(): void {
    this.#observer?.disconnect();
    this.#observer = null;
    if (this.#frame) cancelAnimationFrame(this.#frame);
    this.#frame = 0;
  }

  /** the zoom that fits the email shown now, set: after the renderer changed what is in the box */
  measure(): void {
    if (!this.#observer) return;
    const box = this.#box();
    if (!box) return;
    // the email's own width: without a zoom
    this.#set(1);
    const space = this.#space();
    // not laid out (a hidden reader): measured again once it is (the observer reports the new size)
    if (!(space > 0)) return;
    // a pixel to spare: offsetWidth and clientWidth are whole pixels, and an email a fraction wider than the space
    // would scroll by that fraction
    const need = box.offsetWidth + 1;
    if (need - 1 > space) this.#set(Math.floor((space / need) * 1e4) / 1e4);
  }

  #later(): void {
    if (this.#frame) return;
    this.#frame = requestAnimationFrame(() => {
      this.#frame = 0;
      this.measure();
    });
  }

  #box(): HTMLElement | null {
    const b = this.#root.firstElementChild;
    return b instanceof HTMLElement ? b : null;
  }

  #set(zoom: number): void {
    if (zoom === this.#zoom) return;
    this.#zoom = zoom;
    const s = this.#box()?.style;
    if (!s) return;
    if (zoom === 1) s.removeProperty('zoom');
    else s.setProperty('zoom', String(zoom));
  }

  /** the width the email may take: the root's content box, or its parent's less the root's own edges where less */
  #space(): number {
    const root = this.#root, cs = getComputedStyle(root);
    const px = (v: string) => parseFloat(v) || 0;
    const pad = px(cs.paddingLeft) + px(cs.paddingRight);
    let space = root.clientWidth - pad;
    const parent = root.parentElement;
    if (parent) {
      const ps = getComputedStyle(parent);
      const inner = parent.clientWidth - px(ps.paddingLeft) - px(ps.paddingRight);
      const edges = px(cs.marginLeft) + px(cs.marginRight) + px(cs.borderLeftWidth) + px(cs.borderRightWidth) + pad;
      // (a parent with no box of its own, display: contents, has no width to go by)
      if (inner > 0) space = Math.min(space, inner - edges);
    }
    return space;
  }
}
