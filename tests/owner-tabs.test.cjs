const test = require('node:test'), assert=require('node:assert/strict');
const fs=require('fs'), vm=require('vm'),{randomUUID}=require('node:crypto');
const path = require('node:path');
const extension=path.resolve(__dirname, '..','owner-extension');
const data = name=>fs.readFileSync(path.join(extension,name),'utf8');
function fixtures() {
 const host='https://ransommccauley.com',pop='chrome-extension://ourtest/popup.html';
 const controller={id:'ourtest',url:host+'/#computer',origin:host,tab:{id:1},documentId:'aa',frameId:0};
 const controller2={...controller,tab:{id:3},documentId:'cc'};
 const target={id:2,url:'https://www.example.org/pizza?order=sensitive',windowId:10,status:'complete',incognito:false};
 const get=async id=>({id,windowId:10,index:id-1});
 let now=0,store={},listeners={},results=[],switched=[],executions=[],doc='bb',gone=false;
 const register=k=>({addListener:f=>listeners[k]=f});
 const chrome={
  runtime:{id:'ourtest',getURL:file=>'chrome-extension://ourtest/'+file,onMessage:register('msg')},
  storage:{session:{get:async()=>structuredClone(store),set:async v=>{store=structuredClone(v)}}},
  windows:{update:async()=>{}},
  tabs:{onUpdated:register('update'),onRemoved:register('remove'),onReplaced:register('replace'),
   sendMessage:async (id,m,opt)=>m.type==='ping'?!gone:results.push([id,m,opt]),
   get,update:async id=>{switched.push(id);return get(id)},query:async()=>[target]},
  scripting:{executeScript:async options=>{
    const {target:t,func:f,args}=options; executions.push(t);
    if(t.tabId!==2 || (t.documentIds && !t.documentIds.includes(doc)))throw Error('gone');
    return [{documentId:doc,result:args?(args[2]==='pizza'?'found':args[1]==='find'?'not_found':'ok'):new URL(target.url).origin}]
  }}
 };
 const sandbox=vm.createContext({chrome,URL,crypto:{randomUUID},Date:{now:()=>now},setTimeout,clearTimeout});
 sandbox.importScripts=(...files)=>files.forEach(file=>vm.runInContext(data(file),sandbox));
 vm.runInContext(data('worker.js'),sandbox);
 const dispatch=(m,s=controller)=>new Promise(resolve=>{if(!listeners.msg(m,s,v=>resolve(structuredClone(v))))resolve(null)});
 const popup = m=>dispatch(m,{id:'ourtest',url:pop});
 const command=(action,id,text,owner)=>dispatch({type:'command',action,id,text},owner);
 const share=()=>popup({type:'share',tab:2,origin:'https://www.example.org',doc:'aa'});
 const enroll=async()=>{
    assert((await dispatch({type:'register'})).ok);
    assert((await share()).ok);
    return (await command('list')).tabs[0].id;
 };
 return {chrome,sandbox,controller,controller2,dispatch,popup,command,target,share,enroll,listeners,results,switched,executions,
   expire:()=>now=1800001,replace:()=>doc='xx',gone:()=>gone=true,storage:()=>JSON.stringify(store)};
}
test('Manifest has only minimum permissions',()=>{
 const m=JSON.parse(data('manifest.json'));
 assert.deepEqual(m.permissions,['activeTab','scripting','storage']);assert(!m.host_permissions);
 assert.deepEqual(m.optional_permissions,['tabs','tabGroups']);
 assert.deepEqual(m.optional_host_permissions,['https://*/*']);
 assert.deepEqual(m.content_scripts[0].matches,['https://ransommccauley.com/*','https://www.ransommccauley.com/*']);
});
test('Wrong host, subframe, fake sender, missing document and forged popup all fail',async()=>{
 const {dispatch,controller,command}=fixtures();
 for(const change of [{origin:'https://www.bogus.net'},{url:'https://ransommccauley.com.bogus.net/'},{id:'other'},{documentId:''},{frameId:1},{tab:{id:1,incognito:true}}])assert.equal(await dispatch({type:'register'},{...controller,...change}),null);
 assert.equal((await command('list')).error,'missing');
 await dispatch({type:'register'});
 assert.equal((await dispatch({type:'share'})).error,'blocked');
 assert.equal(await dispatch({type:'share'},{...controller,url:'chrome-extension://ourtest/popup.html'}),null);
});
test('No implicit discovery. No titles, terms, paths or browser tab IDs returned to site',async()=>{
 const {popup,dispatch,share,controller2,command,storage,switched,results}=fixtures();
 assert.equal((await popup({type:'inspect'})).error,'missing');
 await dispatch({type:'register'});await dispatch({type:'register'},controller2);
 assert.equal((await popup({type:'inspect'})).owners.length,2);
 assert.deepEqual((await command('list')).tabs,[]);assert.deepEqual(switched,[]);
 await share();
 assert.equal((await share()).error,'blocked');
 const {tabs}=await command('list');
 assert.deepEqual(tabs,[{id:tabs[0].id,origin:'https://www.example.org'}]);assert.match(tabs[0].id,/^[a-z0-9-]{36}$/);
 assert(!storage().includes('sensitive'));assert(!storage().includes('pizza'));
 assert.deepEqual((await command('list',null,null,controller2)).tabs,[]);
 assert.equal((await command('focus',tabs[0].id,null,controller2)).error,'expired');
 assert.equal(results[0][0],1);assert.equal(results[0][2].documentId,'aa');
});
test('Only approved commands on explicitly shared document',async()=>{
 const {enroll,command,switched,executions,storage}=fixtures();const id=await enroll();
 assert.equal((await command('click',id)).error,'blocked');
 assert.equal((await command('focus','other')).error,'expired');
 for(const word of ['','','1-123-456','person@sample.com','x'.repeat(81)])assert.equal((await command('find',id,word)).error,'blocked');
 for(const action of ['focus','top','bottom','up','down'])assert((await command(action,id)).ok);
 assert.equal((await command('find',id,'pizza')).found,true);
 assert.equal((await command('find',id,'nope')).error,'not_found');
 assert(!storage().includes('pizza'));assert(!storage().includes('nope'));assert.deepEqual(switched,[1,2,2,2,2,2,2,2]);
 assert(executions.slice(1).every(t=>t.documentIds[0]==='bb'&&t.tabId===2));
});
test('Reject private hosts and non-HTTPS, changed tab and missing owner',async()=>{
 const {target,dispatch,popup,share,gone}=fixtures();
 await dispatch({type:'register'});
 for(const url of ['http://www.example.org','https://192.168.1.1','https://localhost','https://dummy.local','https://sample.org/payment','https://www.ransommccauley.com','https://sample.org:8888']){
   target.url=url;assert.equal((await popup({type:'inspect'})).error,'blocked',url);
 }
 target.url='https://www.example.org/'; target.id=3;assert.equal((await share()).error,'expired');target.id=2;
 gone();assert.equal((await share()).error,'missing');
});
test('Closing, navigating, replacing, or revoking from either page invalidates the link',async()=>{
 for (const change of [f=>f.listeners.update(2,{status:'loading'}),f=>f.listeners.update(2,{url:'https://www.example.org/different'}),f=>f.listeners.remove(2),f=>f.listeners.replace(5,2),f=>f.command('unshare',f.id),f=>f.popup({type:'stop',tab:2,origin:'https://www.example.org'}),f=>f.expire(),f=>f.replace()]) {
  const f=fixtures();f.id=await f.enroll();await change(f);
  assert.equal((await f.command('down',f.id)).error,'expired');assert.deepEqual(f.switched,[1]);
 }
 for (const change of [f=>f.listeners.remove(1),f=>f.dispatch({type:'leave'}),f=>f.dispatch({type:'register'},{...f.controller,documentId:'changed'})]) {
  const f=fixtures();f.id=await f.enroll();await change(f);
  assert.equal((await f.command('focus',f.id)).error,'missing');assert.deepEqual(f.switched,[1]);
 }
});
test('Disconnect revokes this controller only. A same-document hash change keeps the controller available',async()=>{
 const {controller2,enroll,dispatch,command,listeners}=fixtures();
 const id=await enroll();
 await dispatch({type:'register'},controller2);
 await command('disconnect',null,null,controller2);
 await listeners.update(1,{url:'https://ransommccauley.com/#drip-cat',status:'loading'});
 assert.equal((await command('list')).tabs[0].id,id);
 assert.deepEqual(await command('disconnect'),{ok:true,tabs:[]});
 assert.equal((await command('focus',id)).error,'expired');
 assert.deepEqual(await command('disconnect'),{ok:true,tabs:[]});
});

function bridge(origin='https://ransommccauley.com',subframe=false) {
 const listeners={},requests=[],replies=[];
 const window={postMessage:(m,url)=>{assert.equal(url,origin);replies.push(m)}};
 const sandbox={window,top:subframe?{}:window,location:{origin},navigator:{userActivation:{isActive:true}},
   document:{hasFocus:()=>true},addEventListener:(event,fn)=>listeners[event]=fn,
   chrome:{runtime:{sendMessage:async m=>{requests.push(m);return {ok:true,tabs:[]}},onMessage:{addListener:fn=>listeners.direct=fn}}}};
 vm.runInNewContext(data('bridge.js'),sandbox);
 const act=(action,overrides={})=>listeners.message({source:window,origin,data:{channel:'drip-tabs-v1',type:'command',requestId:'abc',action},...overrides});
 return {sandbox,listeners,requests,replies,act};
}
test('Bridge is restricted to top-level Ransom pages and same-window commands',async()=>{
 assert.equal(bridge('https://another.com').requests.length,0);
 assert.equal(bridge('https://www.ransommccauley.com',true).requests.length,0);
 const {act,requests,listeners,replies}=bridge();
 await act('list',{source:{}});await act('list',{origin:'https://other.net'});await act('list',{data:{type:'command'}});
 assert.equal(requests.length,1);assert.equal(requests[0].type,'register');
 await act('list');
 assert.equal(requests.at(-1).action,'list');assert.equal(replies.filter(x=>x.type==='reply').at(-1).requestId,'abc');
 let ping=false;listeners.direct({type:'ping'},null,value=>ping=value);assert(ping);
 listeners.pagehide();assert.equal(requests.at(-1).type,'leave');
 listeners.pageshow({persisted:true});assert.equal(requests.at(-1).type,'register');
});
test('Bridge requires a fresh trusted gesture for each operation except list and revocation',async()=>{
 const {act,requests,listeners,replies,sandbox}=bridge();
 await act('focus');assert.equal(replies.filter(x=>x.type==='reply').at(-1).error,'blocked');
 listeners.click({isTrusted:false});await act('focus');assert.equal(replies.filter(x=>x.type==='reply').at(-1).error,'blocked');
 listeners.click({isTrusted:true});await act('list');await act('focus');assert(replies.filter(x=>x.type==='reply').at(-1).ok);
 await act('find');assert.equal(replies.filter(x=>x.type==='reply').at(-1).error,'blocked');
 listeners.keydown({isTrusted:true});await act('find');assert(replies.filter(x=>x.type==='reply').at(-1).ok);
 sandbox.navigator.userActivation.isActive=false;
 listeners.click({isTrusted:true});await act('up');assert.equal(replies.filter(x=>x.type==='reply').at(-1).error,'blocked');
 sandbox.document.hasFocus=()=>false;
 await act('disconnect');assert.equal(requests.at(-1).action,'disconnect');
 await act('unshare');assert.equal(requests.at(-1).action,'unshare');
});

test('Picker keeps tab data local, releases the list grant and only launches the selected public page',async t=>{
  const {JSDOM}=require('jsdom');
  const {window:w}=new JSDOM(data('picker.html'),{runScripts:'outside-only'});
  t.after(()=>w.close());
  const $=id=>w.document.getElementById(id),tick=()=>new Promise(r=>setImmediate(r));
  const calls=[],grants=[],released=[];
  let allow=false,queries=0,failQuery=false;
  w.HTMLElement.prototype.scrollIntoView=()=>{};
  w.chrome={
    runtime:{sendMessage:async m=>{calls.push(structuredClone(m));return m.type==='pickerReady'?{ok:true}:{ok:false,error:'expired'}}},
    permissions:{request:async p=>{grants.push(structuredClone(p));return allow},remove:async p=>{released.push(structuredClone(p));return true}},
    tabs:{query:async()=>{queries++;if(failQuery)throw Error();return [
      {url:'https://en.wikipedia.org/wiki/Mars',lastAccessed:1,title:'Mars'},
      {url:'https://fortnite.com/news',lastAccessed:2,title:'<img src=x> News'},
      {url:'https://en.wikipedia.org/wiki/Mars?token=private'},
      {url:'https://en.wikipedia.org/wiki/Secret',incognito:true},
      {url:'https://shop.org/checkout'},{url:'chrome://settings'}
    ]}}
  };
  w.eval(data('safe.js')+'\n'+data('picker.js'));await tick();
  assert.equal(grants.length,0);
  $('showTabs').click();await tick();
  assert.equal(queries,0);
  allow=failQuery=true;
  $('showTabs').click();await tick();
  assert.deepEqual(released,[{permissions:['tabs']}]);
  failQuery=false;
  $('showTabs').click();await tick();
  assert.equal(queries,2);
  assert.equal(released.length,2);
  assert.equal($('results').childElementCount,2);
  assert.equal($('results').querySelector('img'),null);
  assert.match($('results').firstChild.textContent,/News/);
  $('filter').value='fortnite';$('filter').oninput();
  assert.equal($('results').childElementCount,1);
  $('results').firstChild.click();
  $('task').value='buy a bike';$('launch').click();await tick();
  assert.deepEqual(calls,[{type:'pickerReady'}]);
  $('task').value='Please find “game news” on this page';
  $('launch').click();$('launch').click();await tick();
  assert.deepEqual(grants.at(-1),{origins:['https://fortnite.com/*'],permissions:['tabGroups']});
  assert.deepEqual(released.at(-1),{origins:['https://fortnite.com/*']});
  assert.deepEqual(calls.slice(1),[{type:'launch',url:'https://fortnite.com/news',action:'find',text:'game news'}]);
  assert.match($('status').textContent,/connection ended/);
  assert.match($('task').value,/game news/);
});

test('New tab opens from a typed address without any Chrome tab listing permission',async t=>{
  const {JSDOM}=require('jsdom');
  const {window:w}=new JSDOM(data('picker.html'),{runScripts:'outside-only'});
  const close=w.close.bind(w),$=id=>w.document.getElementById(id),tick=()=>new Promise(r=>setImmediate(r));
  t.after(close);
  const launched=[],grants=[];
  let closed=false,allow=false;
  w.close=()=>{closed=true};
  w.HTMLElement.prototype.scrollIntoView=()=>{};
  w.chrome={
    runtime:{sendMessage:async m=>{if(m.type==='launch')launched.push(structuredClone(m));return {ok:true}}},
    permissions:{request:async p=>{grants.push(structuredClone(p));return allow}}
  };
  w.eval(data('safe.js')+'\n'+data('picker.js'));await tick();
  $('newTab').click();
  $('address').value='https://shop.org/?secret=1';$('launch').click();await tick();
  assert.equal(grants.length,0);
  $('address').value='en.wikipedia.org/wiki/Mars';$('address').oninput();
  assert.equal($('destination').textContent,'en.wikipedia.org');
  $('task').value='Could you scroll to the bottom please?';
  $('launch').click();await tick();
  assert.equal(closed,false);
  assert.equal(launched.length,0);
  assert.match($('status').textContent,/declined/);
  allow=true;$('rainbow').checked=false;
  $('launch').click();await tick();
  assert.deepEqual(grants,[{origins:['https://en.wikipedia.org/*'],permissions:['tabGroups']},{origins:['https://en.wikipedia.org/*']}]);
  assert.deepEqual(launched,[{type:'launch',url:'https://en.wikipedia.org/wiki/Mars',action:'bottom',group:false}]);
  assert.equal(closed,true);
});

test('Picker URL policy excludes local, private, credential, action and token links',()=>{
  const {sandbox}=fixtures();
  assert.equal(sandbox.pickerURL('wikipedia.org/wiki/Volcano'),'https://wikipedia.org/wiki/Volcano');
  for(const v of ['http://example.org','https://user:secret@example.org','example.org/?access_token=abc',
    'https://localhost','192.168.0.1','https://127.1','ftp://example.org','example.org:4000','chrome://history',
    'example.org/checkout','example.org/%61ccount','example.org/profiles','example.org/login',
    'example.org/unsubscribe','example.org/settings','example.org/invite','example.org/payments',
    'example.org/foo.pdf','mail.google.com','example.org/#secret','ransommccauley.com']){
    assert.equal(sandbox.pickerURL(v),'',v);
  }
});
test('Only the picker Chrome opened for a registered controller can request a working copy',async()=>{
  const {chrome,dispatch,command,controller,storage}=fixtures();
  await dispatch({type:'register'});
  const source={id:'ourtest',url:'chrome-extension://ourtest/picker.html',tab:{id:73},frameId:0};
  const ready=()=>dispatch({type:'pickerReady'},source);
  const url='https://example.org/menu';
  const m={type:'launch',url,action:'find',text:'pancakes'};
  let released=[],created=0;
  chrome.permissions={contains:async()=>true,remove:async p=>released.push(p.origins[0])};
  chrome.windows.create=async p=>{assert.equal(p.type,'popup');assert.equal(p.url,source.url);return {tabs:[{id:73}]}};
  chrome.tabs.create=async()=>{created++;throw Error('simulated unavailable page')};
  assert.equal((await ready()).ok,false);
  assert.equal((await command('pick')).ok,true);
  assert.equal((await ready()).ok,true);
  assert.equal((await dispatch(m,controller)).error,'blocked');
  assert.equal((await dispatch(m,{...source,tab:{id:74}})).error,'expired');
  assert.equal((await dispatch({...m,action:'click'},source)).error,'blocked');
  assert.equal(created,0);
  assert.equal((await dispatch(m,source)).error,'unavailable');
  assert.equal(created,1);
  assert.deepEqual(released,['https://example.org/*','https://example.org/*','https://example.org/*']);
  assert.doesNotMatch(storage(),/pancakes|menu|example/);
  await command('disconnect');
  assert.equal((await ready()).ok,false);
});

function standaloneFixture(){
  const fx=fixtures(),{chrome,dispatch,popup}=fx;
  const picker={id:'ourtest',url:'chrome-extension://ourtest/picker.html',tab:{id:73},frameId:0,documentId:'picker-document'};
  const source={id:2,windowId:10,index:1,groupId:27,status:'complete',url:'https://www.example.org/menu'};
  const copy={...source,id:74,groupId:-1};
  const state={granted:true,members:[copy],requests:[],actions:[],colors:[],remove:[]};
  const controller={id:73,windowId:11};
  chrome.windows.create=async()=>({id:11,tabs:[controller]});
  chrome.permissions={contains:async p=>!p.permissions||state.granted,remove:async()=>true};
  chrome.tabs.onUpdated.removeListener=chrome.tabs.onRemoved.removeListener=()=>{};
  chrome.tabs.query=async q=>q.groupId!==undefined?state.members:[source];
  chrome.tabs.get=async id=>id===73?controller:id===74?copy:source;
  chrome.tabs.create=async t=>{state.requests.push(t);return copy};
  chrome.scripting.executeScript=async()=>[{documentId:'work',result:true}];
  chrome.tabs.sendMessage=async (id,m)=>{
    if(m.type==='pilot'){state.actions.push([id,m.action]);return 'ok'}
    return m.type==='probe'?'ready':true;
  };
  chrome.tabs.group=async o=>{state.grouped=structuredClone(o);return copy.groupId=56};
  chrome.tabGroups={get:async()=>state.group,update:async(id,details)=>{
    state.group={id,...details};state.colors.push(details.color);
  }};
  chrome.tabs.ungroup=async id=>{state.remove.push(id);copy.groupId=-1};
  const start=async(extra={})=>{
    assert.ok((await popup({type:'nativePicker'})).ok);
    assert.ok((await dispatch({type:'pickerReady'},picker)).native);
    return dispatch({type:'launch',url:copy.url,action:'down',...extra},picker);
  };
  return {...fx,state,picker,start,copy,source};
}
test('Chrome toolbar opens a grouped working copy without a website controller and keeps commands local',async()=>{
  const {start,source,copy,dispatch,picker,state,storage,controller,command}=standaloneFixture();
  assert.equal((await dispatch({type:'nativePicker'},controller)).error,'missing');
  const result=await start();
  assert.equal(result.native,true);
  assert.equal(result.grouped,true);
  assert.equal(state.requests[0].windowId,10);
  assert.deepEqual(state.grouped,{tabIds:[copy.id],createProperties:{windowId:10}});
  assert.equal(source.groupId,27);
  assert.equal(state.group.color,'cyan');
  assert.match(state.group.title,/🌈 Drip Cat/);
  assert.ok(state.colors.includes('purple'));
  await dispatch({type:'register'});
  assert.deepEqual((await command('list')).tabs,[]);
  const move={type:'nativeAction',id:result.id,action:'top'};
  assert.equal((await dispatch(move,{...picker,documentId:'different'})).ok,false);
  assert.equal((await dispatch({...move,action:'buy'},picker)).ok,false);
  assert.ok((await dispatch(move,picker)).ok);
  assert.deepEqual(state.actions,[[74,'down'],[74,'top']]);
  assert.ok((await dispatch({...move,action:'unshare'},picker)).ok);
  await new Promise(r=>setImmediate(r));
  assert.deepEqual(state.remove,[74]);
  assert.equal(copy.groupId,-1);
  assert.doesNotMatch(storage(),/menu|pizza|example\.org/);
});
test('Declined groups, pinned tabs and a visitor’s own groups are left alone',async()=>{
  for(const kind of ['declined','off','pinned','grouped','locked','renamed','expanded']){
    const {state,source,copy,start,chrome,picker,listeners}=standaloneFixture();
    if(kind==='declined')state.granted=false;
    if(kind==='pinned')copy.pinned=true;
    if(kind==='grouped')copy.groupId=45;
    if(kind==='locked')chrome.tabs.group=async()=>{throw Error('busy')};
    const result=await start({group:kind!=='off'});
    assert.ok(result.ok);
    assert.equal(result.grouped,['renamed','expanded'].includes(kind));
    if(kind==='renamed')state.group.title='My own group';
    if(kind==='expanded')state.members.push(source);
    await listeners.remove(picker.tab.id);
    await new Promise(r=>setImmediate(r));
    assert.deepEqual(state.remove,[]);
    assert.equal(source.groupId,27);
    assert.deepEqual(state.actions,[[74,'down']]);
  }
});
test('Standalone picker keeps controls for follow-ups and offers stop sharing',async t=>{
  const {JSDOM}=require('jsdom');
  const {window:w}=new JSDOM(data('picker.html'),{runScripts:'outside-only'});
  const close=w.close.bind(w),$=id=>w.document.getElementById(id);
  t.after(close);
  const tick=()=>new Promise(r=>setImmediate(r)),calls=[];
  let closed=false;
  w.close=()=>{closed=true};
  w.HTMLElement.prototype.scrollIntoView=()=>{};
  w.chrome={permissions:{request:async()=>true},runtime:{sendMessage:async m=>{
    calls.push(structuredClone(m));
    return {ok:true,native:true,id:'copy',grouped:true,outcome:'done'};
  }}};
  w.eval(data('safe.js')+'\n'+data('picker.js'));await tick();
  $('newTab').click();$('address').value='example.org';$('launch').click();await tick();
  assert.equal(closed,false);
  assert.match($('label').textContent,/🌈 example.org/);
  assert.equal($('stop').hidden,false);
  $('task').value='Find pizza';$('launch').click();await tick();
  assert.deepEqual(calls.at(-1),{type:'nativeAction',id:'copy',action:'find',text:'pizza'});
  $('stop').click();await tick();
  assert.equal(calls.at(-1).action,'unshare');
  assert.equal(closed,true);
});

test('Spoken requests identify the game, distinguish opening from playing, and bound replays',()=>{
  const {sandbox:{arcadeTask:parse}}=fixtures();
  for(const [input,count] of [
    ['play chopswag.com and play twisty',1],
    ['Hey Drip Cat, could you please go to Chop Swag dot com, find the game Twisty, and then play it for me?',1],
    ['open https://www.chopswag.com/ and click on Twisty then hit play twice',2],
    ['Play the game Twisty five times on Chop Swag.',5],
    ['start twistie on chopswag.com',1],
    ['play Twisty 3x',3]
  ]){
    const task=parse(input);
    assert.equal(task?.action,'twisty',input);
    assert.equal(task.count,count);
    assert.equal(task.url,'https://chopswag.com/twisty/drip-cat.html');
  }
  assert.equal(parse('play it','Twisty').count,1);
  assert.equal(parse('do it two more times','Twisty').count,2);
  assert.match(parse('play Twisty 6 times').error,/five|5/);
  assert.equal(parse('open Twisty').url,'https://chopswag.com/twisty/index.html');
  assert.equal(parse('go to Chop Swag and open the game Zoo Escape').url,'https://chopswag.com/zoo-escape/index.html');
  for(const input of ['play again','what is Twisty?','open email then play Twisty','buy Twisty','never play Twisty','play Twisty then place my order','play Twisty at chopswag.com.evil.net'])
    assert.equal(parse(input),null,input);
});

test('Find retries late and replaced results, highlights a literal phrase across spans and never clicks',async t=>{
  const {JSDOM}=require('jsdom');
  const {window:w}=new JSDOM(`<!doctype html><style>span,mark,em{display:inline}</style>
    <p hidden>Twisty (2.0)</p><div aria-hidden="true">Twisty (2.0)</div>
    <textarea>Twisty (2.0)</textarea><p role="textbox">Twisty (2.0)</p>
    <div>Twisty</div><div>(2.0)</div><p>Twisty (2x0)</p><main></main>`,
    {url:'https://drip.example.org/menu',runScripts:'outside-only',pretendToBeVisual:true});
  t.after(()=>w.close());
  const doc=w.document, target=doc.querySelector('main');
  let now=0, frame, clicks=0;
  Object.defineProperty(doc,'scrollingElement',{value:doc.documentElement});
  w.matchMedia=()=>({matches:true});
  w.performance.now=()=>now;
  w.requestAnimationFrame=fn=>{frame=fn;return 1};
  w.cancelAnimationFrame=()=>{frame=null};
  w.Element.prototype.getClientRects=()=>[{}];
  w.Range.prototype.getBoundingClientRect=()=>({left:25,top:150,right:110,bottom:170,width:85,height:20});
  doc.addEventListener('click',()=>clicks++);
  const operate=w.eval(data('motion.js')+'\noperate');
  function tick(ms){now+=ms;frame()}
  const find=signal=>operate(w.location.origin,'find','  twIsTy   (2.0) ',signal);
  const first=find();
  tick(1400);
  assert.equal(w.getSelection().toString(),'');
  target.innerHTML='Play <mark>Tw</mark>is<span>TY</span>&nbsp;  <em>(2.0)</em> now';
  tick(700);
  assert.equal(w.getSelection().toString(),'TwisTY\u00a0  (2.0)');
  target.innerHTML='Play Twi<span>sty</span> (2.0)';
  tick(350);tick(500);
  assert.equal(await first,'found');
  assert.equal(w.getSelection().toString(),'Twisty (2.0)');
  target.remove();
  const missing=find();tick(2500);tick(500);
  assert.equal(await missing,'not_found');
  const interrupted=find();tick(300);w.dispatchEvent(new w.Event('pointerdown'));
  assert.equal(await interrupted,'interrupted');
  const session=new w.AbortController(), stopped=find(session.signal);
  session.abort();
  assert.equal(await stopped,'expired');
  assert.equal(clicks,0);assert.equal(frame,null);
  assert.equal(doc.querySelector('html > div'),null);
});

test('Shared game vocabulary stays identical in Computer and Chrome, including dictated steps',()=>{
  const {sandbox:{arcadeTask:parse}}=fixtures();
  const page=fs.readFileSync(path.resolve(__dirname,'..','index.html'),'utf8');
  assert.ok(page.includes(parse.toString()));
  for(const prefix of ['Go on Chop Swag, ','Open chopswag.com then ','Go to www.chopswag.com and then ','Open up Chop Swag dot com and ','']){
    for(const goal of ['search for Twisty, click on it and then press play','open Twisty and play the game','go to Twisty and hit play','play the first level of Twisty','start playing Twisty','play the game called Twisty','play Twisty and beat the level']){
      assert.equal(parse(prefix+goal)?.action,'twisty',prefix+goal);
    }
  }
  for(const goal of ['press play','play this game','try again','play it again','click the play button']){
    assert.equal(parse(goal,'Twisty')?.action,'twisty',goal);
    assert.equal(parse(goal),null);
  }
  for(const goal of ['play twisty twice in a row','play twisty for two rounds','open twisty on chopswag.com then play it twice']){
    assert.equal(parse(goal)?.count,2,goal);
  }
  for(const goal of ['play twisty zero times','play Twisty 999 times','play twisty x8'])assert.ok(parse(goal).error);
});

test('Picker resolves a spoken game request before asking for the exact origin and supports follow-ups',async t=>{
  const {JSDOM}=require('jsdom');
  const {window:w}=new JSDOM(data('picker.html'),{runScripts:'outside-only'});
  const $=id=>w.document.getElementById(id),tick=()=>new Promise(r=>setImmediate(r)),calls=[],requests=[];
  t.after(()=>w.close());w.HTMLElement.prototype.scrollIntoView=()=>{};
  w.chrome={permissions:{request:async r=>{requests.push(structuredClone(r));return true}},runtime:{
    sendMessage:async m=>{calls.push(structuredClone(m));return {ok:true,native:true,id:'copy',outcome:m.action==='twisty'?'started':'done'}}
  }};
  w.eval(data('safe.js')+'\n'+data('picker.js'));await tick();
  $('newTab').click();
  async function submit(text){$('task').value=text;$('task').oninput();$('launch').click();await tick()}
  $('address').value='chopswag.com';
  await submit('Play Twisty 9 times');assert.equal(requests.length,0);
  await submit('open Twisty');assert.equal(calls.at(-1).url,'https://chopswag.com/twisty/index.html');
  await submit('press play');
  assert.deepEqual(calls.at(-1),{type:'launch',url:'https://chopswag.com/twisty/drip-cat.html',previous:'copy',action:'twisty',count:1});
  await submit('do it twice');
  assert.deepEqual(calls.at(-1),{type:'nativeAction',id:'copy',action:'twisty',count:2});
  assert.deepEqual(requests.map(r=>r.origins),[['https://chopswag.com/*'],['https://chopswag.com/*']]);
  await submit('take control');assert.equal(calls.at(-1).action,'take');
  await submit('resume');assert.equal(calls.at(-1).action,'resume');
  await submit('stop');assert.equal(calls.at(-1).action,'stop');
});
test('Only the exact guest copy can start a run, with explicit bounded counts and verified start',async()=>{
  for (const [url,count] of [['https://chopswag.com/',1],['https://chopswag.com/twisty/drip-cat.html',6],['https://chopswag.com/twisty/drip-cat.html','2'],['https://example.org/twisty/drip-cat.html',1]]){
    const {start,state}=standaloneFixture();
    assert.equal((await start({url,action:'twisty',count})).error,'blocked');
    assert.equal(state.requests.length,0);
  }
  const {copy,start,dispatch,picker,chrome}=standaloneFixture();
  copy.url='https://chopswag.com/twisty/drip-cat.html';
  const result=await start({action:'twisty',count:2});
  assert.equal(result.outcome,'no_start','generic operation success is insufficient');
  chrome.tabs.sendMessage=async (_,m)=>m.type==='probe'?'ready':'started';
  assert.equal((await dispatch({type:'nativeAction',action:'twisty',count:1,id:result.id},picker)).outcome,'started');
  const forged={type:'twistyStatus',event:'finish',wins:1,index:1,count:1,percent:100};
  assert.equal((await dispatch(forged,{...picker,url:copy.url,origin:'https://chopswag.com',tab:copy})).ok,false);
});
test('A multi-step task is checked in full and stops on interruption or missing text',async()=>{
  for(const error of ['interrupted','not_found','ok']){
    const {start,chrome,storage}=standaloneFixture(),actions=[];
    chrome.tabs.sendMessage=async(_,m)=>{
      if(m.type!=='pilot')return 'ready';
      actions.push(m.action);return m.action==='find'?error:'ok';
    };
    const result=await start({action:'bottom',next:[{action:'find',text:'pizza'},{action:'top'}]});
    assert.equal(result.outcome,error==='ok'?'done':error);
    assert.deepEqual(actions,error==='ok'?['bottom','find','top']:['bottom','find']);
    assert.doesNotMatch(storage(),/pizza/);
  }
  for(const next of [[{action:'buy'}],[{action:'twisty',count:1}],Array(4).fill({action:'bottom'}),[null]]){
    const {start,state}=standaloneFixture();
    assert.equal((await start({action:'down',next})).error,'blocked');
    assert.equal(state.actions.length,0);
  }
});
test('Picker understands a site name followed by ordered page instructions without listing any tabs',async t=>{
  const {JSDOM}=require('jsdom');
  const {window:w}=new JSDOM(data('picker.html'),{runScripts:'outside-only'});
  const $=id=>w.document.getElementById(id),tick=()=>new Promise(r=>setImmediate(r)),calls=[],permissions=[];
  t.after(()=>w.close());w.HTMLElement.prototype.scrollIntoView=()=>{};
  w.chrome={permissions:{request:async r=>{permissions.push(structuredClone(r));return true}},
    runtime:{sendMessage:async m=>{calls.push(structuredClone(m));return {ok:true,native:true,id:'q',outcome:'done'}}}};
  w.eval(data('safe.js')+'\n'+data('picker.js'));await tick();
  $('newTab').click();
  async function submit(text){$('task').value=text;$('task').oninput();$('launch').click();await tick()}
  await submit('Open DoorDash and find pizza then place my order');
  assert.equal(permissions.length,0);
  await submit('Open DoorDash, scroll down and then find pizza');
  assert.deepEqual(calls.at(-1),{type:'launch',url:'https://www.doordash.com/',action:'down',next:[{action:'find',text:'pizza'}]});
  await submit('Go to the top then find and highlight the word Pizza');
  assert.deepEqual(calls.at(-1),{type:'nativeAction',id:'q',action:'top',next:[{action:'find',text:'Pizza'}]});
  await submit('Open example dot org then scroll all the way to the bottom');
  assert.deepEqual(calls.at(-1),{type:'launch',previous:'q',url:'https://example.org/',action:'bottom'});
  assert.deepEqual(permissions.map(p=>p.origins),[['https://www.doordash.com/*'],['https://example.org/*']]);
});

test('Arcade shortcuts only point to games shipped on public Chop Swag',()=>{
  const {sandbox:{arcadeGames,arcadeTask}}=fixtures();
  // Public and proxied routes from Chop Swag’s public-site/manifest.json.
  const publicGames=new Set([
    'animal-adventure','animal-kingdom','backgammon','classic-cards','chopswag',
    'cook-the-meal','daredevil-races','dinosaur-survivor','education-pro','elfz',
    'escape-the-orphanage','gideons-hide-and-seek','go-build','goo-grab','jewelry',
    'm-n','mountains','park-hopper','recorder-jam','rise-of-civilization',
    'rover-club','sneak-attack','squishy-trading','star-eater','take-me-out',
    'twisty','walkie-talkie','zoo-escape','big-family-big-house','yarn',
    'gymnastics','cards'
  ]);
  for(const [name,route] of Object.entries(arcadeGames())){
    assert.ok(publicGames.has(route.split('/')[0]),name);
  }
  assert.equal(arcadeTask('go to Chop Swag and open the game Pool Dive'),null);
  assert.equal(arcadeTask('play chopswag.com and play twisty').action,'twisty');
});

test('Site and picker share game and race grammars, with separate play and menu intents',()=>{
  const {sandbox:{arcadeTask:parse}}=fixtures();
  const html=fs.readFileSync(path.join(extension,'../index.html'),'utf8');
  assert.ok(html.includes(data('safe.js').slice(data('safe.js').indexOf('function arcadeTask')).trim().split('\n\n  function raceIntent')[0]));
  assert.ok(html.includes(data('safe.js').slice(data('safe.js').indexOf('function raceIntent')).trim()));
  assert.equal(parse('play Daredevil Races five times').action,'race');
  assert.equal(parse('Open Dare Devil Race').url,'https://chopswag.com/daredevil-races/index.html');
  for(const prompt of ['Play Chopswag','Can we play Chop Swag?','Fire up Chopswag','Start playing Chop Swag'])
    assert.equal(parse(prompt)?.url,'https://chopswag.com/chopswag/index.html',prompt);
  for(const prompt of ['Invite a friend if there is one online','Play Chopswag, invite a friend if there is one online','Invite an online friend','Ask a friend to join me'])
    assert.equal(parse(prompt)?.action,'invite',prompt);
  assert.equal(parse('Who’s online?').action,'friends');
  for(const prompt of ['never invite a friend','invite everyone','invite a friend and buy tokens','do not play Chopswag'])
    assert.equal(parse(prompt),null,prompt);
});

test('Toolbar handles race settings, Chopswag and an online invitation follow-up',async t=>{
  const {JSDOM}=require('jsdom');
  const {window:w}=new JSDOM(data('picker.html'),{runScripts:'outside-only'});
  t.after(()=>w.close());w.HTMLElement.prototype.scrollIntoView=()=>{};
  const $=id=>w.document.getElementById(id),tick=()=>new Promise(r=>setImmediate(r)),calls=[],tabs=[];
  w.chrome={permissions:{request:async()=>true},runtime:{
    sendMessage:async m=>{if(m.type==='race')tabs.push(m.url);calls.push(structuredClone(m));return {ok:true,native:true,id:'copy',outcome:m.action==='invite'?'offline':'done'}}
  }};
  w.eval(data('safe.js')+'\n'+data('picker.js'));await tick();
  $('newTab').click();
  async function submit(text){$('task').value=text;$('task').oninput();$('launch').click();await tick()}
  await submit('Play Daredevil Races');
  await submit('Play Daredevil Races twice with a purple rider on track two on hard');
  assert.deepEqual(tabs,['https://ransommccauley.com/#computer/race/1/auto/1/medium','https://ransommccauley.com/#computer/race/2/purple/2/hard']);
  await submit('Play Chopswag');
  assert.equal(calls.at(-1).url,'https://chopswag.com/chopswag/index.html');
  await submit('Invite a friend if there is one online');
  assert.deepEqual(calls.at(-1),{type:'nativeAction',id:'copy',action:'invite'});
  assert.match($('status').textContent,/No friends are online/);
});

test('Chop Swag checks availability locally, focuses eligible choices and never sends by itself',async t=>{
  const {JSDOM}=require('jsdom');
  const {window:w}=new JSDOM('<button class="arcade-account-circle"></button><dialog class="social-panel" open><div class="social-content"></div></dialog>',
    {url:'https://chopswag.com/chopswag/index.html',runScripts:'outside-only',pretendToBeVisual:true});
  t.after(()=>w.close());
  let listen,clicks=0,online=false,eligible=true;
  const d=w.document,content=d.querySelector('.social-content'),launcher=d.querySelector('button');
  d.addEventListener('click',()=>clicks++);
  w.chrome={runtime:{id:'test',onMessage:{addListener:fn=>listen=fn,removeListener(){}},sendMessage:async()=>{}}};
  w.addEventListener('arcade-open-account',e=>{
    content.innerHTML=e.detail==='friends'?'<h3>Friends</h3><article class="social-card"><button>Friend</button><p>'+(online?'🟢 Playing now':'Offline')+'</p></article>':
      !d.querySelector('.arcade-room-open')?'<h3>Pick a game</h3><div class="social-game-choices"><button>Chop Swag</button></div>':
      '<h3>Invite to Chop Swag</h3><button class="social-primary" disabled>Offline</button><button class="social-primary" aria-disabled="true">Invited</button>'+(eligible?'<button class="social-primary">Online</button>':'');
  });
  w.eval(data('motion.js')+'\n'+data('stage.js'));
  const act=(action='invite')=>new Promise(resolve=>listen({type:'pilot',origin:w.location.origin,action},{id:'test'},resolve));
  launcher.classList.add('arcade-account-guest');
  assert.equal(await act(),'sign_in');
  launcher.classList.remove('arcade-account-guest');
  assert.equal(await act(),'offline');
  online=true;
  assert.equal(await act('friends'),'online');
  assert.equal(await act(),'choose_game');
  const room=d.createElement('button');room.className='arcade-room-open';room.textContent='Room active';d.body.append(room);
  assert.equal(await act(),'confirm_invite');
  assert.equal(d.activeElement.textContent,'Online');
  eligible=false;
  assert.equal(await act(),'no_eligible');
  assert.equal(clicks,0);
});

test('Friend actions are limited to exact Chop Swag copies and cannot run in a chain',async()=>{
  for(const url of ['https://www.example.org/menu','https://chopswag.com.example.org/','https://chopswag.com/twisty/drip-cat.html']){
    const {start,copy,state}=standaloneFixture();
    copy.url=url;
    assert.equal((await start({action:'invite'})).error,'blocked');
    assert.equal(state.actions.length,0);
  }
  const {start,copy,chrome,dispatch,picker}=standaloneFixture();
  copy.url='https://chopswag.com/chopswag/index.html';
  chrome.tabs.sendMessage=async(_,m)=>m.type==='probe'?'ready':'offline';
  const result=await start({action:'invite'});
  assert.equal(result.outcome,'offline');
  const command={type:'nativeAction',id:result.id,action:'friends'};
  assert.equal((await dispatch({...command,next:[{action:'invite'}]},picker)).error,'blocked');
  assert.equal((await dispatch(command,picker)).outcome,'offline');
});

test('Race handoff uses the source window and rejects non-practice destinations',async()=>{
  const {start,state,picker,dispatch}=standaloneFixture();
  const result=await start();
  const url='https://ransommccauley.com/#computer/race/2/blue/3/hard';
  const race={type:'race',url,previous:result.id};
  for(const invalid of [url+'?redirect=x',url.replace('/2/','/20/'),url.replace('.com/','.com.example.org/')])
    assert.equal((await dispatch({...race,url:invalid},picker)).error,'blocked');
  assert.equal((await dispatch(race,{...picker,documentId:'another'})).error,'expired');
  assert.equal((await dispatch(race,picker)).ok,true);
  assert.equal(state.requests.length,2);
  assert.equal(state.requests[1].windowId,10);
  assert.equal(state.requests[1].url,url);
});

test('Game Arcade selection understands the screenshot and works on the selected tab without grouping it',async t=>{
  const {window:w}=new (require('jsdom').JSDOM)(data('picker.html'),{runScripts:'outside-only'});
  t.after(()=>w.close());
  const $=id=>w.document.getElementById(id),tick=()=>new Promise(r=>setImmediate(r)),calls=[];
  w.HTMLElement.prototype.scrollIntoView=()=>{};
  w.chrome={tabs:{query:async()=>[{id:31,title:'Game Arcade',url:'https://chopswag.com/'}]},
    permissions:{request:async()=>true,remove:async()=>true},runtime:{sendMessage:async m=>{
      calls.push(structuredClone(m));return m.type==='pickerReady'?{ok:true,native:true}:{ok:false,error:'changed'}
    }}};
  w.eval(data('safe.js')+'\n'+data('picker.js'));await tick();
  $('showTabs').click();await tick();$('results').firstChild.click();
  async function submit(text){$('task').value=text;$('task').oninput();$('launch').click();await tick();return calls.at(-1)}
  for(const prompt of ['play the game chop swag','Can you please play the game called Chopswag?', 'Open Chop Swag then play the game Chop Swag']){
    const m=await submit(prompt);
    assert.equal(m.url,'https://chopswag.com/chopswag/index.html',prompt);
    assert.equal(m.action,'chop');assert.equal(m.text,'farm');assert.equal(m.tabId,undefined);
  }
  assert.equal((await submit('Play Chop Swag on beach')).text,'beach');
  assert.equal((await submit('open the game chop swag')).action,'focus');
  for(const [prompt,text] of [['show links','links'],['list the headings','headings'],['pause the video','pause'],['click the Help button','target Help'],['expand Rules','expand Rules']]){
    const m=await submit(prompt);
    assert.equal(m.tabId,31);assert.equal(m.group,false);assert.equal(m.action,'page');assert.equal(m.text,text);
  }
  $('existing').checked=false;
  assert.equal((await submit('show controls')).tabId,undefined);
});

test('Selected tab IDs are rechecked and stale selections never launch a substitute',async()=>{
  for(const change of [null,{url:'https://other.org/'},{incognito:true},{pendingUrl:'https://other.org/'}]){
    const {start,source,copy,state,chrome}=standaloneFixture();
    const url=source.url,get=chrome.tabs.get;
    chrome.tabs.get=async id=>id===source.id?{...source,...change}:get(id);
    const result=await start({url,tabId:source.id});
    assert.equal(state.requests.length,0);
    assert.equal(state.grouped,undefined);
    if(change)assert.equal(result.error,'changed');
    else{assert.ok(result.ok);assert.deepEqual(state.actions,[[source.id,'down']]);assert.notEqual(source.id,copy.id)}
  }
  for(const input of [{action:'chop',text:'farm'},{action:'page',text:'buy now'},{action:'page',text:'mute',next:[{action:'top'}]}]){
    const {start,state}=standaloneFixture();
    assert.equal((await start(input)).error,'blocked');assert.equal(state.requests.length,0);
  }
});

test('Game launcher waits for the real controls and page actions keep activation with the person',async t=>{
  const {window:w}=new (require('jsdom').JSDOM)(`<style>.hidden{display:none}</style>
    <div id="start"><button id="startBtn">Start Game</button></div>
    <div id="picker" class="hidden"><button class="level" data-level="farm">Sunny Farm</button></div>
    <div id="game" class="hidden"></div><button aria-label="Help"></button>
    <details><summary aria-label="Rules">Rules</summary></details><video></video>`,
    {url:'https://chopswag.com/chopswag/index.html',runScripts:'outside-only',pretendToBeVisual:true});
  t.after(()=>w.close());
  const d=w.document,q=s=>d.querySelector(s);
  let listen,clicks=0;
  w.HTMLElement.prototype.getClientRects=function(){return this.closest('.hidden')?[]:[{}]};
  w.HTMLElement.prototype.scrollIntoView=()=>{};
  d.documentElement.dataset.arcadeSaveReady='true';
  q('#startBtn').onclick=()=>{clicks++;q('#start').className='hidden';q('#picker').className=''};
  q('.level').onclick=()=>{clicks++;q('#picker').className='hidden';q('#game').className=''};
  q('[aria-label="Help"]').onclick=()=>clicks++;
  w.chrome={runtime:{id:'test',onMessage:{addListener:fn=>listen=fn,removeListener(){}},sendMessage:async()=>{}}};
  w.eval(data('motion.js')+'\n'+data('stage.js'));
  const act=(action,text)=>new Promise(resolve=>listen({type:'pilot',origin:w.location.origin,action,text},{id:'test'},resolve));
  assert.equal(await act('chop','farm'),'level_started');
  assert.equal(await act('chop','farm'),'active_game');
  assert.equal(await act('page','target Help'),'highlighted');
  assert.equal(d.activeElement,q('[aria-label="Help"]'));
  assert.equal(await act('page','expand Rules'),'section_changed');assert.ok(q('details').open);
  assert.equal(await act('page','mute'),'media_changed');assert.ok(q('video').muted);
  assert.equal(await act('page','buttons'),'choices');
  assert.equal(await act('page','target Missing'),'unavailable');
  assert.equal(clicks,2);
});

test('Switching tabs releases the previous document and keeps the same native picker',async()=>{
  const {start,dispatch,picker,state,source}=standaloneFixture();
  const first=await start();
  assert.equal((await dispatch({type:'chooseAnother'},{...picker,documentId:'stale'})).error,'expired');
  assert.ok((await dispatch({type:'chooseAnother'},picker)).ok);
  assert.equal((await dispatch({type:'nativeAction',id:first.id,action:'down'},picker)).error,'expired');
  const second=await dispatch({type:'launch',tabId:source.id,url:source.url,action:'up'},picker);
  assert.equal(second.native,true);
  assert.notEqual(second.id,first.id);
  assert.equal(state.requests.length,1);
  assert.deepEqual(state.actions.at(-1),[source.id,'up']);
});
