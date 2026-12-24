import {bundleTabs} from "./bundle-tabs.mjs";
import {mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';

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

rmSync(output, {force:true, recursive:true});
mkdirSync(output);
writeFileSync(new URL('index.html', output), page);
writeFileSync(new URL('Drip-Cat-Tabs.zip', output), bundleTabs());

// Give launchers real URLs while keeping the standalone HTML icon as the source.
const icon = page.toString().match(/<link rel="icon" [^>]*href="data:image\/png;base64,([^"]+)"/);
if (!icon) throw new Error('Missing embedded site icon');
const png = Buffer.from(icon[1], 'base64');
writeFileSync(new URL('favicon.png', output), png);
// Single 64px PNG entry in an ICO container.
const header = Buffer.from([0,0,1,0,1,0,64,64,0,0,1,0,32,0,0,0,0,0,22,0,0,0]);
header.writeUInt32LE(png.length, 14);
writeFileSync(new URL('favicon.ico', output), Buffer.concat([header,png]));
