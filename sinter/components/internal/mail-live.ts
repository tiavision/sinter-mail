// The script of <mail-live>, <mail-body>'s template rendering of a body that arrives at run time: the elements are the
// generated components', and this reports the email's link the reader activates (a click, a middle click) as a
// `mail-link` event, checked from the tree's node. The n-th link element of the email (`a[data-mail-link]`: an image
// fill's own links are not) is the n-th link the components render (renderedLinks); should the two lists not agree
// (a tree the table does not allow), the link is checked from its element's href and text instead. With `fit`, an
// email wider than the space it is shown in is drawn smaller to fit it (../../fit.ts), measured again after each render.
import { activated, renderedLinks } from '../../activate.js';
import { Fit } from '../../fit.js';
import { checkLink } from '../../link.js';
import { linkInfo } from '../../tree.js';
import type { LinkInfo } from '../../sinter.types.js';
import { MailLiveComponent } from './mail-live.html';

export class MailLive extends MailLiveComponent {
  #click = (ev: MouseEvent) => this.#activate(ev);
  #fit: Fit | null = null;

  connected() {
    this.root.addEventListener('click', this.#click);
    this.root.addEventListener('auxclick', this.#click);
    this.#fit ??= new Fit(this.root);
    this.#fit.set(!!this.props.fit);
  }
  // after the render: the new body is in the box
  propsChanged() {
    this.#fit?.set(!!this.props.fit);
  }
  disconnected() {
    this.root.removeEventListener('click', this.#click);
    this.root.removeEventListener('auxclick', this.#click);
    this.#fit?.stop();
  }

  #activate(ev: MouseEvent) {
    const box = this.root.firstElementChild;
    const body = this.props.body;
    const a = box && body ? activated(ev, box) : null;
    if (!a || !box || !body) return;
    const all = box.querySelectorAll('a[data-mail-link]'), links = renderedLinks(body);
    let info: LinkInfo;
    const i = Array.prototype.indexOf.call(all, a);
    if (all.length === links.length && i >= 0) info = linkInfo(links[i]!);
    else info = checkLink(a.getAttribute('href') ?? '', a.textContent ?? '');
    if (!this.emit('mail-link', info)) ev.preventDefault();
  }
}
