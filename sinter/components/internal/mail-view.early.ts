// The early renderer of <mail-view> (docs/components.md#early-renderers in sinter): where the email's tree is in the page
// (embedded data, or mail.parse run by the server: `sinter({ embed: true, compute: ['mail.parse'] })`), the early script
// builds it before the first paint, with the elements mail-view.ts would build at mount, and the instance keeps them
// (`this.early`). Bundled only into the early files of the pages that render a use of it early; it imports neither the
// component's base class nor the runtime.
//
// What the script needs of this build is on the elements, as the two have copies of build.ts of their own: each link's
// node (build.ts, linkNode) and the box's scheme (scheme.ts, BUILT).
//
// This may run before the page's stylesheets are in, and before the root is in the page (in a branch or a row), when
// neither the scheme the root is shown in nor its width is known. Both are settled in the first frame, which waits for
// the stylesheets and comes before the first paint; unless the script has taken the root over by then, and settled them.
import { build } from '../../build.js';
import { Fit } from '../../fit.js';
import { BUILT, shownScheme, type Scheme } from '../../scheme.js';
import type { Body } from '../../sinter.types.js';

export default function (root: HTMLElement, props: { body?: Body | null; fit?: boolean }): boolean {
  const box = root.firstElementChild as (Element & { [BUILT]?: Scheme | null }) | null, b = props.body ?? null;
  if (!box) return false;
  if (!b) return true;
  let all = true, scheme: Scheme = 'light';
  const draw = (at: Element) => {
    const f = build(b, document, () => (scheme = shownScheme(at)), () => { all = false; });
    // a URL attribute the early copy of the check refused (a scheme the app's configure() allows): the script builds it
    if (!all) return;
    box[BUILT] = f.dark ? scheme : null;
    box.replaceChildren(f);
  };
  draw(root.isConnected ? root : document.documentElement);
  if (all && (box[BUILT] || props.fit)) requestAnimationFrame(() => {
    if (box[BUILT] === undefined || !root.isConnected) return;
    if (box[BUILT] && shownScheme(root) !== box[BUILT]) draw(root);
    if (props.fit) new Fit(root).once();
  });
  return all;
}
