// The colour scheme an email is shown in, for <mail-view>'s script and its early renderer.
export type Scheme = 'light' | 'dark';

/**
 * The colour scheme `root` is shown in, read from a probe in it coloured light-dark(black, white): the page's scheme, or
 * the one an app or mail.css gives the body. Reading it restyles the page, so it is asked only for an email with dark
 * styles.
 */
export function shownScheme(root: Element): Scheme {
  const probe = document.createElement('span');
  probe.style.setProperty('color', 'light-dark(rgb(0, 0, 0), rgb(255, 255, 255))');
  // (forced colours would replace the colour with the system's)
  probe.style.setProperty('forced-color-adjust', 'none');
  probe.hidden = true;
  root.appendChild(probe);
  const dark = getComputedStyle(probe).color === 'rgb(255, 255, 255)';
  probe.remove();
  return dark ? 'dark' : 'light';
}

/**
 * On a <div class="mail-box"> the early renderer filled, until <mail-view>'s script takes it over: the scheme it built the
 * email for, or null for an email without dark styles.
 */
export const BUILT = Symbol.for('@tiavision/sinter-mail scheme');
