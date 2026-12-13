import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const runtime=[...html.matchAll(/<script>([\\s\\S]*?)<\\/script>/g)]
  .find(match=>match[1].includes('secret-santa-rooms'))?.[1];

function openInvite(url){
  const dom=new JSDOM(`
    <section id="secret-santa">
      <div id="ss-setup">
        <form id="ss-create">
          <input id="ss-host-name">
          <select id="ss-size"><option value="3">3</option><option value="4">4</option></select>
        </form>
        <form id="ss-join">
          <input id="ss-join-name">
          <input id="ss-join-code">
        </form>
      </div>
      <div id="ss-room" hidden>
        <span id="ss-code"></span><span id="ss-round"></span>
        <div id="ss-players"></div><div id="ss-stage"></div>
      </div>
      <div id="ss-status"></div>
      <button id="ss-copy"></button><button id="ss-leave"></button>
    </section>`,{url,runScripts:'outside-only'});
  dom.window.eval(runtime);
  return dom;
}

test('Ransom Games list links directly to the Secret Santa page',()=>{
  assert.match(html,/href="#secret-santa"[^>]*aria-label="Play Secret Santa"/);
  assert.match(html,/<section class="page" id="secret-santa">/);
  assert.ok(runtime,'Secret Santa browser runtime is included in the one-file site');
});

test('a valid six-digit invitation pre-fills the join code',t=>{
  const dom=openInvite('https://ransommccauley.com/?ss=483921#secret-santa');
  t.after(()=>dom.window.close());
  assert.equal(dom.window.document.getElementById('ss-join-code').value,'483921');
});

test('invalid invitation codes are not copied into the join form',t=>{
  const dom=openInvite('https://ransommccauley.com/?ss=083921#secret-santa');
  t.after(()=>dom.window.close());
  assert.equal(dom.window.document.getElementById('ss-join-code').value,'');
});
