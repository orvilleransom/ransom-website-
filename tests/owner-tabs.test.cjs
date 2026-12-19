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
 assert.deepEqual(m.optional_permissions,['tabs']);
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
