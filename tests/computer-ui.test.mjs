import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';

const html = readFileSync(new URL('../index.html', import.meta.url),'utf8');
const runtime = html.match(/<script id="ransom-microphone-runtime">([\s\S]*?)<\/script>/)[1];
const main = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].find(m=>m[1].includes("const widget = $('cat-widget')"))[1];
const tick = () => new Promise(resolve=>setImmediate(resolve));
const source = {title:'Mars',url:'https://science.nasa.gov/mars/',read:true,excerpt:'Mars has two moons.'};
const answer = {answer:'Mars has two moons. [1]',provider:'Firecrawl',sources:[source]};
const stream = record => new Response([JSON.stringify({status:'Reading'}),JSON.stringify(record),''].join('\n'),
  {headers:{'Content-Type':'application/x-ndjson; charset=utf-8'}});

test('Browser and server share the same query and source policy',()=>{
  const policy = /\/\* Begin search policy \*\/[\s\S]*?\/\* End search policy \*\//;
  const server = readFileSync(new URL('../server/research.mjs',import.meta.url),'utf8');
  const expected = server.match(policy)[0].replaceAll('export ','');
  assert.equal(main.match(policy)?.[0],expected);
});

function app(t, respond=()=>stream({result:answer})) {
  const dom = new JSDOM(html,{url:'https://ransommccauley.com/',runScripts:'outside-only',pretendToBeVisual:true});
  t.after(()=>dom.window.close());
  const w=dom.window, $=id=>w.document.getElementById(id), calls=[];
  w.HTMLDialogElement.prototype.close=function(){this.open=false;};
  w.HTMLElement.prototype.scrollIntoView=()=>{};
  Object.assign(w,{TextDecoder,TextEncoder,ReadableStream});
  w.fetch=async (url,init={})=>{
    calls.push({url,init});
    if(init.method==='POST')return respond();
    return Response.json({pass:'a'.repeat(64),expires:Date.now()+90000});
  };
  w.eval(runtime);
  w.eval(main);
  $('cat-open').checked=true;
  $('cat-open').dispatchEvent(new w.Event('change'));
  const ask=text=>{$('cat-input').value=text;$('cat-send').click()};
  const search=text=>{$('deskQuery').value=text;$('deskGo').click()};
  return {w,$,calls,ask,search};
}

test('Computer opens from chat, respects a manual search preference and keeps site and calculator work local',async t=>{
  const {$,calls,ask,search,w}=app(t);
  ask('Open your computer');
  assert.equal($('dcDesk').hidden,false);
  $('deskAuto').click();
  assert.equal($('deskAuto').checked,false);
  assert.ok($('deskQuery').labels.length || $('deskQuery').getAttribute('aria-label'));
  assert.equal($('deskStatus').getAttribute('role'),'status');
  $('deskSite').click();
  search('Star Putt');
  await tick();
  assert.match($('deskResults').textContent,/Star Putt/);
  assert.ok($('deskResults').querySelector('a[href$="#star-putt"]'));
  $('deskCalc').click();
  $('deskMath').value='18 * 7';
  $('deskEquals').click();
  assert.match($('deskValue').textContent,/126/);
  $('deskMath').value='window.evaluated = 1';
  $('deskEquals').click();
  assert.equal(w.evaluated,undefined);
  $('dcReturn').click();
  ask('Use your computer to search the web for Mars moons');
  await tick();
  assert.equal($('dcDesk').hidden,false);
  assert.match($('deskQuery').value,/Mars moons/);
  assert.equal(calls.length,0);
});

test('Automatic search sends only the current question, shows citations and saves notes in one space',async t=>{
  const {$,calls,ask,w}=app(t);
  ask('Remember that my favorite color is violet');
  await tick();
  $('dcComputer').click();
  assert.equal($('deskAuto').checked,true);
  $('dcReturn').click();
  const question='How many moons does Mars have?';
  ask(question);
  await tick();
  assert.equal(calls.length,2);
  for(const {url,init} of calls){
    assert.match(url,/\/functions\/v1\/ransom-computer$/);
    assert.equal(init.credentials,'omit');
    assert.doesNotMatch(JSON.stringify(init),/violet/);
  }
  const payload=JSON.parse(calls[1].init.body);
  assert.deepEqual(Object.keys(payload).sort(),['expires','pass','query']);
  assert.match(payload.query,/moons does Mars have/i);
  assert.match($('deskResults').textContent,/Mars has two moons/);
  const link=$('deskResults').querySelector('.deskSource a');
  assert.equal(link.href,source.url);
  assert.ok(link.relList.contains('noreferrer'));
  $('deskSave').click();
  assert.match($('deskNotes').value,/Mars has two moons/);
  assert.ok($('deskNotes').value.includes(source.url));
  $('deskWebOn').click();
  w.document.dispatchEvent(new w.CustomEvent('drip-account',{detail:'Two'}));
  await tick();
  $('dcComputer').click();
  assert.equal($('deskAuto').checked,false);
  assert.equal($('deskNotes').value,'');
  assert.doesNotMatch($('deskResults').textContent,/Mars has two moons/);
});

test('Private prompts never leave the browser and result markup cannot execute or link to another origin',async t=>{
  const {$,calls,search}=app(t,()=>stream({result:{...answer,sources:[
    {...source,title:'<img src=x onerror=alert(1)>'},{...source,url:'https://science.nasa.gov.example.org/'},
    {...source,url:'javascript:alert(1)'},source
  ]}}));
  $('dcComputer').click();
  for(const q of ['my password','what is my address','where does Ransom live','https://example.org/']){
    search(q);
    await tick();
    assert.equal($('deskQuery').value,q);
  }
  assert.equal(calls.length,0);
  search('Mars');
  await tick();
  assert.equal($('deskResults').querySelector('img'),null);
  assert.ok($('deskResults').querySelector('a'));
  for(const link of $('deskResults').querySelectorAll('a'))assert.equal(link.href,source.url);
});

test('Double submits start one search, stopping rejects late results, and a new search can finish',async t=>{
  const late=Promise.withResolvers();
  let first=true;
  const {$,calls,search}=app(t,()=>{
    if(first){first=false;return late.promise}
    return stream({result:answer});
  });
  $('dcComputer').click();
  search('Mars');
  $('deskGo').click();
  await tick();
  assert.equal(calls.length,2);
  assert.equal($('deskStop').hidden,false);
  $('deskStop').click();
  assert.equal(calls[1].init.signal.aborted,true);
  assert.equal($('deskQuery').value,'Mars');
  late.resolve(stream({result:{...answer,answer:'Stale reply'}}));
  await tick();
  assert.doesNotMatch($('deskResults').textContent,/Stale reply/);
  search('Mars moons');
  await tick();
  assert.match($('deskResults').textContent,/Mars has two moons/);
  assert.equal($('deskGo').disabled,false);
  search('Moons of Mars');
  await tick();
  assert.equal(calls.filter(c=>c.init.method==='POST').length,3);
});

test('Rate limits, missing results, offline and interrupted responses keep the question editable for retry',async t=>{
  const failures=[
    ()=>Response.json({error:'limit'},{status:429}),
    ()=>stream({error:'no_results'}),
    ()=>stream({error:'unavailable'}),
    ()=>{throw Error('offline')},
    ()=>new Response('{"status":"Reading"}\n')
  ];
  const {$,search}=app(t,()=>failures.length?failures.shift()():stream({result:answer}));
  $('dcComputer').click();
  while(failures.length){
    const before=failures.length;
    search('Mars');
    await tick();
    assert.equal(failures.length,before-1);
    assert.equal($('deskQuery').value,'Mars');
    assert.equal($('deskQuery').readOnly,false);
    assert.equal($('deskGo').disabled,false);
    assert.ok($('deskStatus').textContent.trim());
    assert.equal($('deskResults').querySelector('.deskSource'),null);
  }
  search('Mars');
  await tick();
  assert.match($('deskResults').textContent,/Mars has two moons/);
});

test('Automatic mode respects local commands and can research and take notes in one step',async t=>{
  const {$,ask,calls}=app(t);
  $('dcComputer').click();assert.equal($('deskAuto').checked,true);$('dcReturn').click();
  ask('Remember that I play online');await tick();
  ask('What is 9 times 7?');await tick();
  assert.match($('cat-log').textContent,/63/);
  ask('Take a note about today');await tick();
  assert.match($('deskNotes').value,/about today/);
  assert.equal(calls.length,0);$('dcReturn').click();
  ask('Look up Mars and save it to my notes');
  await tick();
  assert.equal(JSON.parse(calls[1].init.body).query,'Mars');
  assert.match($('deskNotes').value,/about today.*Mars has two moons/s);
  assert.equal($('deskNotepad').hidden,false);
  $('dcReturn').click();ask('open the first source');
  assert.ok($('deskResults').querySelector('details[open]'));
  assert.equal(calls.length,2);
  assert.equal(Array.from($('cat-log').querySelectorAll('.mine')).at(-1).textContent,'Mars');
  $('dcReturn').click();$('deskWebOn').click();assert.equal($('deskAuto').checked,false);
});
