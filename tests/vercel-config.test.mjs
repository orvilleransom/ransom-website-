import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
const page = readFileSync(new URL('../index.html', import.meta.url));

test('Vercel publishes only the built static homepage, not repository source files', () => {
  assert.equal(config.outputDirectory, 'dist');
  assert.equal(config.buildCommand, 'mkdir -p dist && cp index.html dist/index.html');

  const temp = mkdtempSync(join(tmpdir(), 'ransom-vercel-'));
  try {
    writeFileSync(join(temp, 'index.html'), page);
    mkdirSync(join(temp, 'server'));
    writeFileSync(join(temp, 'server', 'private-source.mjs'), 'must not be published');

    execFileSync('sh', ['-c', config.buildCommand], {cwd: temp});

    assert.deepEqual(readdirSync(join(temp, 'dist')), ['index.html']);
    assert.deepEqual(readFileSync(join(temp, 'dist', 'index.html')), page);
  } finally {
    rmSync(temp, {recursive: true, force: true});
  }
});
