import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');

test('Christmas Game is linked from the homepage and navigation', () => {
  assert.match(html, /href="#christmas-game"/);
  assert.match(html, /id="christmas-game"/);
});

test('Christmas Game includes its 3D world, activities and controls', () => {
  for (const feature of ['cg-canvas', 'Luxury Lodge', 'Ice Skate', 'Ski Mountain', 'Drive Car', 'Christmas Village', 'Mansion Interior', 'Sled Run', 'GIFTS FOUND']) {
    assert.ok(html.includes(feature), 'Missing Christmas Game feature: ' + feature);
  }
  assert.match(html, /getContext\('webgl'/);
  assert.match(html, /addEventListener\('hashchange',nav\)/);
});

test('Christmas Game has accessible touch controls and a WebGL fallback', () => {
  assert.match(html, /aria-label="Touch movement controls"/);
  assert.match(html, /cg-fallback/);
  assert.match(html, /prefers-reduced-motion/);
});

test('Christmas Game WebGL runtime is valid JavaScript', () => {
  const runtime = html.match(/<script id="christmas-game-script">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(runtime, 'Missing Christmas Game runtime script');
  assert.doesNotThrow(() => new vm.Script(runtime));
});
