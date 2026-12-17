import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');

test('Christmas Game is linked from the homepage and navigation', () => {
  assert.match(html, /href="#christmas-game"/);
  assert.match(html, /id="christmas-game"/);
});

test('Christmas Game includes its 3D world, activities and controls', () => {
  for (const feature of ['cg-canvas', 'Luxury Lodge', 'Ice Skate', 'Ski Mountain', 'Drive Car', 'Christmas Village', 'GIFTS FOUND']) {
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