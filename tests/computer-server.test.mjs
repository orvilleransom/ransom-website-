import test from 'node:test';
import assert from 'node:assert/strict';
import {computer} from '../server/computer.mjs';

const origin = 'https://ransommccauley.com';
function setup(overrides={}) {
  let time = Date.now();
  const calls=[], buckets=[];
  const handler=computer({secret:crypto.randomUUID(), now:()=>time,
    take:async (key,max)=>{ buckets.push([key,max]); return true; },
    safeQuery:q=>!q.includes('blocked'),
    research:async(q,{progress})=>{ calls.push(q); progress('Reading'); return {answer:'A fact'}; },
    ...overrides});
  const request=(method='GET',body,from=origin)=>handler(new Request('https://example.org/',{method,
    body:body===undefined?undefined:JSON.stringify(body),headers:{origin:from,'content-type':'application/json'}}));
  const pass=()=>request().then(r=>r.json());
  return {request,pass,calls,buckets,expire:()=>time+=91000};
}
test('Computer requires a site guest pass, checks origins and bounds input before searching',async()=>{
  const a=setup(), guest=await a.pass();
  assert.equal((await a.request('OPTIONS')).status,204);
  assert.equal((await a.request('GET',undefined,origin+'.example.org')).status,403);
  assert.equal((await a.request('DELETE')).status,405);
  for(const [data,code] of [[{query:'Mars'},401],[{...guest,query:'Mars',pass:'a'.repeat(64)},401],
    [{...guest,query:'blocked'},422],[{...guest,query:'A'.repeat(241)},400],[{...guest,query:'two',padding:'0'.repeat(2048)},400]]){
    assert.equal((await a.request('POST',data)).status,code);
  }
  assert.equal((await a.request('POST',{...guest,query:'Mars'},'https://www.ransommccauley.com')).status,401);
  a.expire();
  assert.equal((await a.request('POST',{...guest,query:'Mars'})).status,401);
  assert.deepEqual(a.buckets,[]);assert.deepEqual(a.calls,[]);
});
test('Computer streams only search updates and the result, enforces independent quotas',async()=>{
  const a=setup();
  const r=await a.request('POST',{...await a.pass(),query:' Mars ',history:'never forward'});
  assert.equal(r.headers.get('access-control-allow-origin'),origin);
  assert.equal(r.headers.get('cache-control'),'no-store');
  assert.deepEqual((await r.text()).trim().split('\n').map(line=>JSON.parse(line)),[{status:'Reading'},{result:{answer:'A fact'}}]);
  assert.deepEqual(a.calls,['Mars']);assert.deepEqual(a.buckets.map(e=>e[1]),[24,180]);
  assert.notEqual(a.buckets[0][0],a.buckets[1][0]);
  for(const [take,code] of [[()=>false,429],[(_,max)=>max===24,429],[()=>{throw Error()},503]]){
    const b=setup({take});
    assert.equal((await b.request('POST',{...await b.pass(),query:'Mars'})).status,code);
    assert.deepEqual(b.calls,[]);
  }
});
test('Computer sanitizes provider errors and cancels downstream work',async()=>{
  for(const code of ['no_results','blocked','limit','provider error']){
    const a=setup({research:()=>{throw Error(code)}});
    const r=await a.request('POST',{...await a.pass(),query:'Mars'});
    assert.deepEqual(await r.json(),{error:code==='provider error'?'unavailable':code});
  }
  let stopped=false;
  const b=setup({research:(_, {signal})=>new Promise(resolve=>signal.addEventListener('abort',()=>{stopped=true;resolve()}))});
  const r=await b.request('POST',{...await b.pass(),query:'Mars'});
  await r.body.cancel();
  assert.ok(stopped);
});
