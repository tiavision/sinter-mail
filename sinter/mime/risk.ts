// `mail.fileRisk(filename)`: what opening a file of this name may do, by its last extension. The reader puts the same
// value on each attachment (`risk`); the helper is for names from elsewhere (an API's attachment list). This module
// imports nothing, so the helper stays an ordinary one when an app makes the package lazy. Pure.

import type { FileRisk } from './types.js';

/**
 * Programs, scripts and what runs or mounts when opened: Windows executables, installers and their scripts, shortcuts
 * and settings files, Java, macOS and Linux applications and installers, Android and iOS packages, disk images (which
 * open as a drive whose files the mail filter never saw), compiled help.
 */
const PROGRAM = [
  'exe', 'scr', 'com', 'pif', 'bat', 'cmd', 'cpl', 'dll', 'ocx', 'sys', 'drv', 'msi', 'msp', 'mst', 'msix',
  'msixbundle', 'appx', 'appxbundle', 'appinstaller', 'application', 'appref-ms', 'gadget', 'msc', 'diagcab',
  'ps1', 'psm1', 'psd1', 'ps1xml', 'psc1', 'vb', 'vbs', 'vbe', 'js', 'jse', 'wsf', 'wsh', 'wsc', 'ws', 'hta', 'sct',
  'scf', 'shb', 'shs', 'lnk', 'inf', 'ins', 'isp', 'reg', 'settingcontent-ms', 'library-ms', 'search-ms', 'xbap',
  'jar', 'jnlp', 'chm', 'hlp', 'sh', 'bash', 'zsh', 'csh', 'ksh', 'command', 'tool', 'app', 'dmg', 'pkg', 'mpkg',
  'desktop', 'run', 'deb', 'rpm', 'appimage', 'apk', 'xapk', 'apks', 'ipa', 'iso', 'img', 'vhd', 'vhdx', 'udf',
];
/** pages that open in the browser, from a local file, where they can show a fake sign-in form; links to a site */
const PAGE = ['html', 'htm', 'xhtml', 'xht', 'shtml', 'shtm', 'mht', 'mhtml', 'svg', 'svgz', 'url', 'webloc', 'website'];
/**
 * Office files that run code: macro-enabled documents, templates and add-ins, Excel 4 macros and web queries, SYLK,
 * OneNote (whose embedded files run when clicked). Not docx, xlsx or pptx, which hold no macros.
 */
const MACRO = [
  'docm', 'dotm', 'xlsm', 'xltm', 'xlsb', 'xlam', 'xla', 'xll', 'xlm', 'pptm', 'potm', 'ppam', 'ppa', 'ppsm',
  'sldm', 'wll', 'iqy', 'slk', 'one', 'onepkg',
];

const RISK = new Map<string, FileRisk>([
  ...PROGRAM.map((e) => [e, 'program'] as const),
  ...PAGE.map((e) => [e, 'page'] as const),
  ...MACRO.map((e) => [e, 'macro'] as const),
]);

/** invisible and format characters (zero-width, bidirectional controls, soft hyphen), which hide nothing here */
const INVISIBLE = /[\p{Cf}\u034f\u115f\u1160\u3164\uffa0]/gu;

/**
 * What opening a file of this name may do, by its last extension (`invoice.pdf.exe` is a program), ignoring case,
 * invisible characters and trailing dots and whitespace (which Windows drops): `'program'`, `'page'`, `'macro'`, or
 * null for anything else and for a name without an extension. The name alone: the bytes may be something else
 * entirely, so a null is no promise that a file is harmless.
 */
export function fileRisk(filename: string | null | undefined): FileRisk | null {
  if (typeof filename !== 'string') return null;
  const s = filename.replace(INVISIBLE, '');
  // trimmed of what Windows drops at the end (a loop: a pattern anchored at the end is quadratic on a run of dots)
  let end = s.length;
  while (end > 0 && (s[end - 1] === '.' || /\s/.test(s[end - 1]!))) end--;
  const dot = s.lastIndexOf('.', end - 1);
  if (dot < 0 || end - dot > 24) return null;
  return RISK.get(s.slice(dot + 1, end).toLowerCase()) ?? null;
}
