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
// The zoom is also the root's `--mail-zoom` (unset at the email's own size), for an app whose padding around the email
// should shrink with it: `padding: calc(1rem * var(--mail-zoom, 1))`, so a fitted email is not framed by a gutter
// made for one at its own size. Such a padding depends on the zoom it decides, so the zoom is solved for both at
// once: the root's padding is read at --mail-zoom 1 and 0, taken as linear in it between (a fixed padding is the same
// at both), and the zoom is the one where the email at that zoom and the padding at that zoom fill the space.
//
export class Fit {
  readonly #root: HTMLElement;
  #observer: ResizeObserver | null = null;
  #frame = 0;
  /** the zoom set on the box, 1 for none */
  #zoom = 1;

  constructor(root: HTMLElement) {
    this.#root = root;
    // the early renderer may have fitted the email already (mail-view.early.ts)
    this.#zoom = parseFloat(this.#box()?.style.getPropertyValue('zoom') ?? '') || 1;
  }

  /** the email measured and fitted once, without watching its size: for the first paint */
  once(): void {
    this.#measure();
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
    if (this.#observer) this.#measure();
  }

  #measure(): void {
    const box = this.#box();
    if (!box) return;
    // the email's own width, beside the padding for its own size: without a zoom
    this.#set(1);
    const [room, pad1] = this.#room();
    // not laid out (a hidden reader): measured again once it is (the observer reports the new size)
    if (!(room - pad1 > 0)) return;
    // a pixel to spare: offsetWidth and clientWidth are whole pixels, and an email a fraction wider than the space
    // would scroll by that fraction
    const need = box.offsetWidth + 1;
    if (need - 1 <= room - pad1) return;
    // the padding at --mail-zoom 0: with pad1, the padding at any zoom z is pad0 + (pad1 - pad0) z, and the email
    // fits where need z = room - pad0 - (pad1 - pad0) z
    this.#root.style.setProperty('--mail-zoom', '0');
    const pad0 = this.#pad(getComputedStyle(this.#root));
    const z = Math.floor(((room - pad0) / (need + pad1 - pad0)) * 1e4) / 1e4;
    this.#root.style.removeProperty('--mail-zoom');
    if (z > 0) this.#set(z);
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
    if (zoom === 1) {
      s.removeProperty('zoom');
      this.#root.style.removeProperty('--mail-zoom');
    } else {
      s.setProperty('zoom', String(zoom));
      this.#root.style.setProperty('--mail-zoom', String(zoom));
    }
  }

  #pad(cs: CSSStyleDeclaration): number {
    return px(cs.paddingLeft) + px(cs.paddingRight);
  }

  /**
   * The width the root's padding and the email may take, and the root's padding in it (at the email's own size):
   * the root's padding box, or its parent's content box less the root's margins and borders where less
   */
  #room(): [number, number] {
    const root = this.#root, cs = getComputedStyle(root);
    let room = root.clientWidth;
    const parent = root.parentElement;
    if (parent) {
      const ps = getComputedStyle(parent);
      const inner = parent.clientWidth - px(ps.paddingLeft) - px(ps.paddingRight);
      const edges = px(cs.marginLeft) + px(cs.marginRight) + px(cs.borderLeftWidth) + px(cs.borderRightWidth);
      // (a parent with no box of its own, display: contents, has no width to go by)
      if (inner > 0) room = Math.min(room, inner - edges);
    }
    return [room, this.#pad(cs)];
  }
}

const px = (v: string) => parseFloat(v) || 0;
