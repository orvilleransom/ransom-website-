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

test('a wide tablet can hold and release directions, cancel touches and jump',()=>{
  const controls=html.slice(html.indexOf(' if(navigator.maxTouchPoints>0)root.classList'),html.indexOf(' function say(t){let el=$(\'cg-toast\')'));
  for(const PointerEvent of [true,false]){
    const events={},keys={},player={jump:0},jump={};
    const button={dataset:{dir:'left'},addEventListener(type,handler){events[type]=handler}};
    let touch=false;
    const root={classList:{add(name){touch=name==='touch'}},querySelectorAll:()=>[button]};
    vm.runInNewContext(controls,{root,navigator:{maxTouchPoints:5},window:{PointerEvent},player,keys,$:()=>jump,addEventListener(){}});
    assert.ok(touch);
    const press=button.onpointerdown||events.touchstart;
    press({preventDefault(){}});
    assert.equal(keys.a,true);
    (events.pointercancel||button.ontouchcancel)();
    assert.equal(keys.a,false);
    press({preventDefault(){}});
    (events.pointerup||button.ontouchend)();
    assert.equal(keys.a,false);
    jump.onclick();
    assert.ok(player.jump>0);
  }
});
