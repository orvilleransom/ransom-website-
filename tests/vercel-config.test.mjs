import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {copyFileSync, existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
const render = readFileSync(new URL('../render.yaml', import.meta.url), 'utf8');
const page = readFileSync(new URL('../index.html', import.meta.url));
const marker = '<meta name="drip-cat-contact" content="">';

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
  mkdirSync(join(cwd, 'server'));
  writeFileSync(join(cwd, 'server', 'private-source.mjs'), 'must not be published');
  const dist = join(cwd, 'dist');
  const build = (address = '') => {
    execFileSync(process.execPath, ['scripts/build-static.mjs'], {
      cwd, stdio:'pipe', env:{DRIP_CAT_PUBLIC_EMAIL:address, PRIVATE_CONFIG:'must-not-leak'}
    });
    assert.deepEqual(readdirSync(dist).sort(), ['Drip-Cat-Tabs.zip','favicon.ico','favicon.png','index.html']);
    const png=readFileSync(join(dist,'favicon.png'));
    assert.equal(png.readUInt32BE(16),64);
    assert.deepEqual(readFileSync(join(dist,'favicon.ico')).subarray(22),png);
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
  assert.deepEqual(build(), page);
});

test('The public contact setting fills only the dedicated tag in the generated homepage', t => {
  const {cwd, build} = fixture(t);
  const address = ['robot.demo+1', 'site.invalid'].join('@');
  const expected = page.toString().replace(marker, `<meta name="drip-cat-contact" content="${address}">`);
  assert.ok(expected.includes(address));
  assert.equal(build(address).toString(), expected);
  assert.deepEqual(readFileSync(join(cwd, 'index.html')), page);
  assert.deepEqual(build(), page);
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
