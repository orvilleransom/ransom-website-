import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));

test('Vercel publishes only the built static homepage, not repository source files', () => {
  assert.equal(config.outputDirectory, 'dist');
  assert.equal(config.buildCommand, 'mkdir -p dist && cp index.html dist/index.html');
  assert.equal(config.framework, undefined);
});
