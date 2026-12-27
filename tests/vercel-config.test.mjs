import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {copyFileSync, existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
const render = readFileSync(new URL('../render.yaml', import.meta.url), 'utf8');
const page = readFileSync(new URL('../index.html', import.meta.url));
const iconFiles = ['apple-touch-icon.png','favicon.ico','favicon.png','icon-192.png','icon-512.png'];
const marker = '<meta name="drip-cat-contact" content="">';

function withoutIcons(html) {
  return html.toString().replace(/<link rel="icon" href="\/favicon\.ico(?:\?v=rm2)?"[\s\S]*?<meta property="og:image"[^>]*>/, '[site-icon-metadata]');
}
function validateHead(html) {
  for (const tag of [
    '<link rel="icon" href="/favicon.ico?v=rm2"',
    '<link rel="icon" type="image/png" sizes="128x128" href="/favicon.png?v=rm2">',
    '<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png?v=rm2">',
    '<link rel="manifest" href="/site.webmanifest?v=rm2">',
    '<meta property="og:image" content="https://ransommccauley.com/favicon.png?v=rm2">'
  ]) assert.ok(html.toString().includes(tag),tag);
}
function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'ransom-vercel-'));
  t.after(() => rmSync(cwd, {recursive:true, force:true}));
  writeFileSync(join(cwd, 'index.html'), page);
  mkdirSync(join(cwd, 'scripts'));
  copyFileSync(new URL('../scripts/build-static.mjs', import.meta.url), join(cwd, 'scripts/build-static.mjs'));
  copyFileSync(new URL('../scripts/bundle-tabs.mjs', import.meta.url), join(cwd, 'scripts/bundle-tabs.mjs'));
  mkdirSync(join(cwd, 'owner-extension'));
  for(const file of ['manifest.json','popup.html','popup.js','bridge.js','worker.js','picker.html','picker.js','motion.js','safe.js','stage.js'])
    copyFileSync(new URL('../owner-extension/'+file,import.meta.url),join(cwd,'owner-extension',file));
  writeFileSync(join(cwd, 'owner-extension/unrelated.txt'), 'must-not-leak');
  mkdirSync(join(cwd, 'site-icons'));
  for(const file of iconFiles)
    copyFileSync(new URL('../site-icons/'+file,import.meta.url),join(cwd,'site-icons',file));
  writeFileSync(join(cwd,'site-icons/unrelated.txt'),'must-not-leak');
  mkdirSync(join(cwd, 'server'));
  writeFileSync(join(cwd, 'server', 'private-source.mjs'), 'must not be published');
  const dist = join(cwd, 'dist');
  const build = (address = '') => {
    execFileSync(process.execPath, ['scripts/build-static.mjs'], {
      cwd, stdio:'pipe', env:{DRIP_CAT_PUBLIC_EMAIL:address, PRIVATE_CONFIG:'must-not-leak'}
    });
    assert.deepEqual(readdirSync(dist).sort(), ['Drip-Cat-Tabs.zip', ...iconFiles, 'index.html', 'site.webmanifest'].sort());
    const png=readFileSync(join(dist,'favicon.png'));
    assert.equal(createHash('sha256').update(png).digest('hex'),'f252bf1a9f0138464ef02cae164f569477068df722e82e7c551761ae4777cb6b');
    for (const [file,size] of [['favicon.png',128],['apple-touch-icon.png',180],['icon-192.png',192],['icon-512.png',512]]) {
      const image=readFileSync(join(dist,file));
      assert.equal(image.readUInt32BE(16),size);
      assert.equal(image.readUInt32BE(20),size);
    }
    const ico=readFileSync(join(dist,'favicon.ico'));
    assert.equal(ico.readUInt16LE(2),1);
    assert.equal(ico.readUInt16LE(4),5);
    for (const [i,size] of [16,32,48,64,128].entries()) {
      const pos=6+16*i;
      assert.equal(ico[pos],size);
      assert.equal(ico[pos+1],size);
      const offset=ico.readUInt32LE(pos+12);
      assert.ok(offset+ico.readUInt32LE(pos+8)<=ico.length);
    }
    const manifest=JSON.parse(readFileSync(join(dist,'site.webmanifest'),'utf8'));
    assert.deepEqual(manifest.icons.map(icon=>icon.sizes),['128x128','192x192','512x512']);
    for (const icon of manifest.icons)
      assert.ok(existsSync(join(dist,icon.src.split('?')[0])));
    const zip=readFileSync(join(dist,'Drip-Cat-Tabs.zip'));
    assert.equal(zip.readUInt32LE(0),0x04034b50);
    assert.equal(zip.readUInt16LE(zip.length-12),10);
    assert.ok(!zip.includes('must-not-leak'));
    for(const file of ['manifest.json','popup.html','popup.js','bridge.js','worker.js','picker.html','picker.js','motion.js','safe.js','stage.js'])
      assert.ok(zip.includes(readFileSync(join(cwd,'owner-extension',file))));
    return readFileSync(join(dist, 'index.html'));
  };
  return {cwd, dist, build};
}

test('Vercel and Render publish the original homepage and isolated extension when no public contact is set', t => {
  assert.equal(config.outputDirectory, 'dist');
  assert.equal(config.buildCommand, 'node scripts/build-static.mjs');
  assert.equal(render.match(/buildCommand: (.+)/)[1], config.buildCommand);
  assert.equal(render.match(/staticPublishPath: (.+)/)[1], config.outputDirectory);
  const {dist, build} = fixture(t);
  mkdirSync(dist);
  writeFileSync(join(dist, 'stale.mjs'), 'must not be published');
  const actual=build();
  validateHead(actual);
  assert.equal(withoutIcons(actual),withoutIcons(page));
});

test('The public contact setting fills only the dedicated tag in the generated homepage', t => {
  const {cwd, build} = fixture(t);
  const address = ['robot.demo+1', 'site.invalid'].join('@');
  const expected = page.toString().replace(marker, `<meta name="drip-cat-contact" content="${address}">`);
  assert.ok(expected.includes(address));
  assert.equal(withoutIcons(build(address)), withoutIcons(expected));
  assert.deepEqual(readFileSync(join(cwd, 'index.html')), page);
  const actual=build();
  validateHead(actual);
  assert.equal(withoutIcons(actual),withoutIcons(page));
});

test('The build rejects malformed contacts and injected headers without printing them', t => {
  const {dist, build} = fixture(t);
  const domain = 'site.invalid';
  for (const address of [
    'not-an-address', ['robot', 'localhost'].join('@'), 'a..b@' + domain, 'a@' + '-bad.' + domain,
    'a@' + domain + '\r\nBcc: copied', 'a@' + domain + '?body=message',
    'a@' + domain + '"><script>', 'a'.repeat(65) + '@' + domain
  ]) {
    assert.throws(() => build(address), err =>
      err.stderr.includes('DRIP_CAT_PUBLIC_EMAIL') && !err.stderr.includes(address));
  }
  assert.equal(existsSync(dist), false);
});

test('Configured builds fail if the contact placeholder is missing or duplicated', t => {
  const {cwd, build} = fixture(t);
  for (const html of ['<html></html>', marker.repeat(2)]) {
    writeFileSync(join(cwd, 'index.html'), html);
    assert.throws(() => build(['robot', 'site.invalid'].join('@')), /exactly one empty Drip Cat contact tag/);
  }
});
