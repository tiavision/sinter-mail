// mail.checkLink: a link's host, what its text claims, and the flags, with the false positives an ordinary newsletter
// would raise kept out; mail.links carrying the check, from the text the reader sees; mail.fileRisk; bounded time and
// purity (both fold).
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { checkLink, MAX_TEXT } from '../sinter/link.js';
import { fileRisk } from '../sinter/mime/risk.js';
import { links } from '../sinter/tree.js';
import { parse } from '../sinter/parse.js';
import { plain } from '../sinter/plain.js';
import { mime } from '../sinter/mime.js';

const ch = (...cps: number[]) => String.fromCodePoint(...cps);
const ZWSP = ch(0x200b), SHY = ch(0xad), RLO = ch(0x202e), LRM = ch(0x200e), ZWJ = ch(0x200d), WJ = ch(0x2060), VS16 = ch(0xfe0f);
const flags = (href: string, text: string) => checkLink(href, text).flags;

describe('mail.checkLink', () => {
  test('the shape: href and text as given, the host as the URL parser writes it, what the text shows', () => {
    expect(checkLink('https://WWW.Example.com:443/a?b#c', 'Example.com')).toEqual({
      href: 'https://WWW.Example.com:443/a?b#c', text: 'Example.com', host: 'www.example.com', shown: 'example.com', flags: [],
    });
    expect(checkLink('https://click.mailer.example.net/t', 'Shop now')).toEqual({
      href: 'https://click.mailer.example.net/t', text: 'Shop now', host: 'click.mailer.example.net', shown: null, flags: [],
    });
    // mailto, tel, an in-email link, nothing a URL parser reads: no host
    expect(checkLink('mailto:a@b.example', 'write')).toMatchObject({ host: null, shown: null, flags: [] });
    expect(checkLink('tel:+1555', 'paypal.com')).toEqual({ href: 'tel:+1555', text: 'paypal.com', host: null, shown: null, flags: [] });
    expect(checkLink('#mail-top', 'example.com')).toMatchObject({ host: null, shown: null, flags: [] });
    expect(checkLink('not a url', 'x')).toMatchObject({ host: null, flags: [] });
    expect(checkLink(5 as never, null as never)).toEqual({ href: '', text: '', host: null, shown: null, flags: [] });
  });

  test('host-mismatch: the text names another host than the target', () => {
    expect(checkLink('https://click.mailer.example.net/x', 'example.com')).toMatchObject({ shown: 'example.com', flags: ['host-mismatch'] });
    expect(checkLink('https://paypal.com.evil.example/', 'paypal.com')).toMatchObject({ shown: 'paypal.com', flags: ['host-mismatch'] });
    expect(checkLink('https://evil.example/', 'https://paypal.com/login')).toMatchObject({ shown: 'paypal.com', flags: ['host-mismatch'] });
    expect(checkLink('https://evil.example/', 'Log in at www.PayPal.com now')).toMatchObject({ shown: 'www.paypal.com', flags: ['host-mismatch'] });
    expect(checkLink('https://evil.example/', 'PayPal.com')).toMatchObject({ shown: 'paypal.com', flags: ['host-mismatch'] });
    // an address's domain is a name the text shows, for a web link
    expect(checkLink('https://evil.example/', 'support@paypal.com')).toMatchObject({ shown: 'paypal.com', flags: ['host-mismatch'] });
    // a URL's user part, as a reader reads it
    expect(checkLink('https://evil.example/', 'https://paypal.com@evil.example/')).toMatchObject({ shown: 'paypal.com', flags: ['host-mismatch'] });
    // any one name that differs: shown is that one
    expect(checkLink('https://example.com/', 'example.com, or paypal.com')).toMatchObject({ shown: 'paypal.com', flags: ['host-mismatch'] });
    // IDNA's dots and fullwidth forms read as the host they are
    expect(checkLink('https://evil.example/', `paypal${ch(0x3002)}com`)).toMatchObject({ shown: 'paypal.com', flags: ['host-mismatch'] });
    expect(checkLink('https://evil.example/', ch(0xff50, 0xff41, 0xff59, 0xff50, 0xff41, 0xff4c, 0xff0e, 0xff43, 0xff4f, 0xff4d))).toMatchObject({ shown: 'paypal.com', flags: ['host-mismatch'] });
    // a Cyrillic TLD written as it is
    expect(checkLink('https://evil.example/', 'пример.рф')).toMatchObject({ shown: 'xn--e1afmkfd.xn--p1ai', flags: ['host-mismatch'] });
    // an IP in the text
    expect(checkLink('https://evil.example/', 'http://192.168.0.1/')).toMatchObject({ shown: '192.168.0.1', flags: ['host-mismatch'] });
  });

  test('the same site: equal after IDNA and without www., or a subdomain on a label boundary', () => {
    for (const [href, text] of [
      ['https://www.example.com/x', 'example.com'], ['https://example.com/x', 'www.example.com'], ['https://login.paypal.com/', 'paypal.com'],
      ['https://paypal.com/', 'https://login.paypal.com/x'], ['http://EXAMPLE.com./', 'example.com'], ['https://example.com/', 'https://example.com:8443/x'],
    ]) expect(flags(href!, text!), `${href} ${text}`).toEqual([]);
    // (an IDN is still one)
    expect(flags('https://xn--bcher-kva.de/', 'bücher.de')).toEqual(['idn']);
    expect(flags('https://bücher.de/', 'xn--bcher-kva.de')).toEqual(['idn']);
    // not on a label boundary, and never a lone label as the parent
    expect(flags('https://notpaypal.com/', 'paypal.com')).toEqual(['host-mismatch']);
    expect(flags('https://evil.com/', 'www.com')).toEqual([]);
  });

  test('ordinary text names no host: no flag on what newsletters write', () => {
    const href = 'https://click.mailer.example.net/t/abc';
    for (const text of [
      'Shop now', 'Read more', 'View in browser', 'Unsubscribe', 'e.g. this', 'i.e. that', 'v1.2', 'version 2.0.1', 'file.txt',
      'Hello.World', 'Done.Next time', 'README.md', 'setup.py', 'main.rs', 'run.sh', 'report.zip', 'clip.mov', 'Node.js', 'Vue.js',
      'index.html', 'U.S. only', 'Ph.D', 'a.m.', '3.5 stars', 'St.Louis', '$4.99', '20.11.2026', 'Mr.Smith', 'notes.one',
      '我们。他们。', 'и т.д.', 'т.е.', '@example', '#hashtag', 'Price: 1.000,00 €', 'invoice.pdf', 'photo.jpg',
    ]) expect(checkLink(href, text), text).toMatchObject({ shown: null, flags: [] });
    // a name all in capitals is one; a capitalized TLD is a sentence run together
    expect(checkLink(href, 'PAYPAL.COM')).toMatchObject({ shown: 'paypal.com', flags: ['host-mismatch'] });
    expect(checkLink(href, 'LOGIN.PAYPAL.CO.UK/now')).toMatchObject({ shown: 'login.paypal.co.uk', flags: ['host-mismatch'] });
    for (const text of ['Paypal.Com', 'See you soon.In the meantime', 'U.S.A', 'README.MD', 'A.M', 'NODE.JS']) expect(checkLink(href, text), text).toMatchObject({ shown: null, flags: [] });
    // a path or a query that names a host is not the host
    expect(checkLink('https://evil.example/r', 'https://evil.example/redirect?to=paypal.com/x')).toMatchObject({ shown: 'evil.example', flags: [] });
    expect(checkLink('https://evil.com/r', 'evil.com/paypal.com')).toMatchObject({ shown: 'evil.com', flags: [] });
    // a name under a TLD this does not know is not read as a host without a scheme or www.
    expect(checkLink('https://evil.example/r', 'paypal.example')).toMatchObject({ shown: null, flags: [] });
    expect(checkLink('https://evil.example/r', 'www.paypal.example')).toMatchObject({ shown: 'www.paypal.example', flags: ['host-mismatch'] });
    // the text shows the target: no flag
    expect(flags('https://www.example.com/x', 'https://www.example.com/x')).toEqual([]);
  });

  test('invisible characters do not hide a name, nor split one', () => {
    for (const text of [`pay${ZWSP}pal.com`, `paypal${SHY}.com`, `pay${ZWJ}pal${WJ}.com`, `${RLO}paypal.com`, `paypal.${LRM}com`, `paypal${VS16}.com`]) {
      expect(checkLink('https://evil.example/', text), JSON.stringify(text)).toMatchObject({ shown: 'paypal.com', flags: ['host-mismatch'] });
    }
  });

  test('userinfo, ip, idn, homograph', () => {
    expect(flags('https://paypal.com@evil.example/', 'Sign in')).toEqual(['userinfo']);
    expect(flags('https://user:pass@example.com/', 'x')).toEqual(['userinfo']);
    expect(checkLink('http://0x7f.1/', 'x')).toMatchObject({ host: '127.0.0.1', flags: ['ip'] });
    expect(checkLink('http://3232235521/', 'x')).toMatchObject({ host: '192.168.0.1', flags: ['ip'] });
    expect(checkLink('http://[::1]:8080/', 'x')).toMatchObject({ host: '[::1]', flags: ['ip'] });
    // a single-script IDN is normal in many countries: idn
    expect(checkLink('https://bücher.de/', 'x')).toMatchObject({ host: 'xn--bcher-kva.de', flags: ['idn'] });
    expect(flags('https://xn--e1afmkfd.xn--p1ai/', 'x')).toEqual(['idn']);
    expect(flags('https://例え.jp/', 'x')).toEqual(['idn']);
    expect(flags('https://ελλάδα.gr/', 'x')).toEqual(['idn']);
    // Latin mixed with Cyrillic (an а), Greek (an ο), Armenian (an օ) in one label: homograph
    expect(flags(`https://p${ch(0x430)}ypal.com/`, 'x')).toEqual(['homograph']);
    expect(flags(`https://g${ch(0x3bf)}ogle.com/`, 'x')).toEqual(['homograph']);
    expect(flags(`https://g${ch(0x585)}ogle.com/`, 'x')).toEqual(['homograph']);
    // all Cyrillic, every letter one that looks Latin, under a Latin TLD: homograph; under a Cyrillic one: idn
    expect(flags(`https://${ch(0x430, 0x440, 0x440, 0x4cf, 0x435)}.com/`, 'x')).toEqual(['homograph']);
    expect(flags(`https://${ch(0x430, 0x440, 0x440, 0x4cf, 0x435)}.${ch(0x440, 0x444)}/`, 'x')).toEqual(['idn']);
    // with the text that claims the real one
    expect(flags(`https://p${ch(0x430)}ypal.com/`, 'paypal.com')).toEqual(['host-mismatch', 'homograph']);
    // only for http(s)
    expect(flags('mailto:a@bа.example', 'x')).toEqual([]);
  });

  test('address-mismatch: a mailto link whose text is another address', () => {
    expect(checkLink('mailto:a@evil.example', 'support@paypal.com')).toMatchObject({ host: null, shown: 'support@paypal.com', flags: ['address-mismatch'] });
    expect(checkLink('mailto:Support@PayPal.COM?subject=Hi', 'support@paypal.com')).toMatchObject({ shown: 'support@paypal.com', flags: [] });
    expect(checkLink('mailto:a@x.example,b@y.example', 'Write to b@y.example')).toMatchObject({ shown: 'b@y.example', flags: [] });
    expect(checkLink('mailto:a%40x.example', 'a@x.example')).toMatchObject({ flags: [] });
    expect(checkLink('mailto:a@bücher.example', 'a@xn--bcher-kva.example')).toMatchObject({ flags: [] });
    expect(checkLink('mailto:a@x.example', 'Write to us')).toMatchObject({ shown: null, flags: [] });
    expect(checkLink('mailto:a@x.example', `a@x.example or ${ZWSP}b@evil.example`)).toMatchObject({ shown: 'b@evil.example', flags: ['address-mismatch'] });
  });

  test('bounded: a megabyte of text, of invisible characters, of names, of near-names, in well under a second', () => {
    const cases = [
      'a'.repeat(1 << 20), ZWSP.repeat(1 << 20), 'a.b '.repeat(1 << 18), 'a+'.repeat(1 << 19), 'a-'.repeat(1 << 19) + '.com',
      'x.'.repeat(1 << 19), 'a@'.repeat(1 << 19), 'https://'.repeat(1 << 17), 'paypal.com '.repeat(1 << 16), '.'.repeat(1 << 20),
    ];
    for (const text of cases) {
      const t0 = performance.now();
      checkLink('https://evil.example/', text);
      expect(performance.now() - t0, text.slice(0, 12)).toBeLessThan(500);
    }
    // the text is read up to MAX_TEXT characters
    expect(flags('https://evil.example/', ' '.repeat(MAX_TEXT) + 'paypal.com')).toEqual([]);
    expect(flags('https://evil.example/', ' '.repeat(MAX_TEXT - 20) + 'paypal.com')).toEqual(['host-mismatch']);
  });
});

describe('mail.links: each link checked, from the text the reader sees', () => {
  test('the check per link, its text as mail.text gives it', () => {
    const b = parse('<a href="https://click.example.net/1">example.com</a> <a href="https://www.example.com/">example.com</a> <a href="mailto:x@evil.example">help@example.com</a>');
    expect(links(b)).toEqual([
      { href: 'https://click.example.net/1', text: 'example.com', host: 'click.example.net', shown: 'example.com', flags: ['host-mismatch'] },
      { href: 'https://www.example.com/', text: 'example.com', host: 'www.example.com', shown: 'example.com', flags: [] },
      { href: 'mailto:x@evil.example', text: 'help@example.com', host: null, shown: 'help@example.com', flags: ['address-mismatch'] },
    ]);
    expect(links(plain('see https://paypal.com/x'))).toMatchObject([{ host: 'paypal.com', shown: 'paypal.com', flags: [] }]);
  });

  test('what the email\'s styles hide is not read: a zero font size, a transparent colour, no opacity', () => {
    const check = (inner: string, href = 'https://pay-xpal.com/') => links(parse(`<a href="${href}">${inner}</a>`))[0]!;
    // the hidden separator: mail.text reads the target's name, the reader sees another
    for (const hide of ['font-size:0', 'font-size:0px', 'color:transparent', 'color:rgba(0,0,0,0)', 'opacity:0']) {
      const l = check(`pay<span style="${hide}">-x</span>pal.com`);
      expect(l, hide).toMatchObject({ text: 'pay-xpal.com', shown: 'paypal.com', flags: ['host-mismatch'] });
    }
    // inside a hidden one, a size or colour of its own shows again; a relative size of zero stays zero
    expect(check('<span style="font-size:0">pay-x<b style="font-size:14px">paypal.com</b></span>')).toMatchObject({ shown: 'paypal.com', flags: ['host-mismatch'] });
    expect(check('<span style="font-size:0">paypal.com<b style="font-size:2em">x</b></span>', 'https://evil.example/')).toMatchObject({ shown: null, flags: [] });
    expect(check('<span style="color:transparent">x<b style="color:#000">paypal.com</b></span>', 'https://evil.example/')).toMatchObject({ shown: 'paypal.com', flags: ['host-mismatch'] });
    // a hidden name that would raise a flag does not either
    expect(check('Shop now<span style="font-size:0"> paypal.com</span>', 'https://evil.example/')).toMatchObject({ text: 'Shop now paypal.com', shown: null, flags: [] });
    // a colour that shows is not hidden: rgb with a zero blue
    expect(check('<span style="color:rgb(255,0,0)">paypal.com</span>', 'https://evil.example/')).toMatchObject({ flags: ['host-mismatch'] });
  });
});

describe('mail.fileRisk', () => {
  test('by the last extension, ignoring case, invisible characters, trailing dots and spaces', () => {
    const cases: [string, string | null][] = [
      ['invoice.pdf.exe', 'program'], ['INVOICE.EXE', 'program'], ['setup.msi', 'program'], ['x.scr', 'program'], ['a.js', 'program'],
      ['a.vbs', 'program'], ['a.ps1', 'program'], ['a.lnk', 'program'], ['a.iso', 'program'], ['a.img', 'program'], ['a.jar', 'program'],
      ['a.hta', 'program'], ['a.cmd', 'program'], ['a.bat', 'program'], ['a.apk', 'program'], ['a.dmg', 'program'], ['a.pkg', 'program'],
      ['a.app', 'program'], ['a.command', 'program'], ['a.sh', 'program'], ['a.chm', 'program'], ['a.vhdx', 'program'], ['a.appx', 'program'],
      ['login.html', 'page'], ['a.htm', 'page'], ['a.svg', 'page'], ['a.SHTML', 'page'], ['a.mht', 'page'], ['a.url', 'page'], ['a.webloc', 'page'],
      ['a.docm', 'macro'], ['a.xlsm', 'macro'], ['a.xlam', 'macro'], ['a.xll', 'macro'], ['a.pptm', 'macro'], ['a.ppsm', 'macro'],
      ['a.one', 'macro'], ['a.iqy', 'macro'],
      ['a.exe.', 'program'], ['a.exe . . ', 'program'], [`a.e${ZWSP}xe`, 'program'], [`invoice${RLO}fdp.exe`, 'program'],
      ['a.pdf', null], ['a.docx', null], ['a.xlsx', null], ['a.pptx', null], ['a.zip', null], ['a.png', null], ['a.jpg', null],
      ['a.txt', null], ['a.ics', null], ['a.eml', null], ['exe', null], ['', null], ['a.', null], ['.exe', 'program'],
    ];
    for (const [name, risk] of cases) expect(fileRisk(name), JSON.stringify(name)).toBe(risk);
    expect(fileRisk(null)).toBe(null);
    expect(fileRisk(5 as never)).toBe(null);
    const t0 = performance.now();
    fileRisk('.'.repeat(1 << 20) + 'x');
    fileRisk('a' + ' .'.repeat(1 << 19));
    expect(performance.now() - t0).toBeLessThan(500);
  });

  test('mail.mime puts it on each attachment', () => {
    const eml = ['From: a@b.example', 'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary=b', '', '--b', 'Content-Type: text/plain', '', 'hi',
      '--b', 'Content-Type: application/octet-stream', 'Content-Disposition: attachment; filename="Invoice.pdf.js"', '', 'x',
      '--b', 'Content-Type: application/pdf', 'Content-Disposition: attachment; filename="Invoice.pdf"', '', 'x', '--b--', ''].join('\r\n');
    expect(mime(eml).attachments.map((a) => [a.filename, a.risk])).toEqual([['Invoice.pdf.js', 'program'], ['Invoice.pdf', null]]);
  });
});

test('mail.checkLink and mail.fileRisk fold: sinter\'s own check finds only the allowed globals', async () => {
  const check = new URL('../node_modules/@tiaforge-ui/sinter/dist/fold-check.js', import.meta.url).href;
  const { foldVerdict } = (await import(check)) as { foldVerdict: (file: string, name: string, root: string) => { fold: boolean } };
  const root = fileURLToPath(new URL('..', import.meta.url));
  const at = (f: string) => fileURLToPath(new URL(`../sinter/${f}`, import.meta.url));
  expect(foldVerdict(at('link.ts'), 'checkLink', root)).toEqual({ fold: true });
  expect(foldVerdict(at('mime/risk.ts'), 'fileRisk', root)).toEqual({ fold: true });
  expect(foldVerdict(at('tree.ts'), 'links', root)).toEqual({ fold: true });
});
