import {bundleTabs} from "./bundle-tabs.mjs";
import {copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';

const address = process.env.DRIP_CAT_PUBLIC_EMAIL || '';
const placeholder = '<meta name="drip-cat-contact" content="">';
const output = new URL('../dist/', import.meta.url);
let page = readFileSync(new URL('../index.html', import.meta.url));

// The only value included in the page is the designated public contact.
if (address) {
  const validContact = address.length <= 254 &&
    /^(?=[^@]{1,64}@)[a-z0-9_+-]+(?:\.[a-z0-9_+-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(address);
  if (!validContact) throw new Error('DRIP_CAT_PUBLIC_EMAIL must be a single plain email address.');

  const parts = page.toString('utf8').split(placeholder);
  if (parts.length !== 2) throw new Error('Expected exactly one empty Drip Cat contact tag.');
  page = parts.join(`<meta name="drip-cat-contact" content="${address}">`);
}

// Replace only the known legacy icon block in the published page. Local
// standalone HTML keeps working; public browsers get the supplied RM logo.
const legacyIconBlock = /<link rel="icon" href="\/favicon\.ico"[^>]*>\s*<link rel="icon" type="image\/png"[^>]*href="\/favicon\.png">\s*<link rel="apple-touch-icon"[^>]*>\s*<link rel="icon" [^>]*href="data:image\/png;base64,[^"]+"\/?>\s*<meta property="og:image"[^>]*>/g;
const png = readFileSync(new URL('../site-icons/favicon.png', import.meta.url));
if (png.readUInt32BE(16) !== 128 || png.readUInt32BE(20) !== 128)
  throw new Error('Expected a 128x128 RM logo');
const html = page.toString('utf8');
if (Array.from(html.matchAll(legacyIconBlock)).length !== 1)
  throw new Error('Expected exactly one legacy icon block');
page = html.replace(legacyIconBlock, [
  '<link rel="icon" href="/favicon.ico?v=rm2" sizes="16x16 32x32 48x48 64x64 128x128">',
  '<link rel="icon" type="image/png" sizes="128x128" href="/favicon.png?v=rm2">',
  '<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png?v=rm2">',
  '<link rel="manifest" href="/site.webmanifest?v=rm2">',
  '<meta property="og:image" content="https://ransommccauley.com/favicon.png?v=rm2">'
].join('\n'));

rmSync(output, {force:true, recursive:true});
mkdirSync(output);
writeFileSync(new URL('index.html', output), page);
writeFileSync(new URL('Drip-Cat-Tabs.zip', output), bundleTabs());
for (const name of ['favicon.png', 'favicon.ico', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png']) {
  copyFileSync(new URL('../site-icons/' + name, import.meta.url), new URL(name, output));
}
writeFileSync(new URL('site.webmanifest', output), JSON.stringify({
  name: 'Ransom McCauley — Game Developer',
  short_name: 'Ransom McCauley',
  start_url: '/',
  display: 'browser',
  background_color: '#090909',
  theme_color: '#090909',
  icons: [128, 192, 512].map(size => ({
    src: (size === 128 ? '/favicon.png' : '/icon-' + size + '.png') + '?v=rm2',
    sizes: size + 'x' + size,
    type: 'image/png',
    purpose: 'any'
  }))
}, null, 2));
