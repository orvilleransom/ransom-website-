import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';

// No personal profile, debugging port, external pages or real account needed.
// Each local test controls only its own throwaway browser child via a pipe.
const chrome=['/usr/bin/google-chrome','/usr/lib/chromium/chromium'].find(path=>existsSync(path));
const extension=fileURLToPath(new URL('../owner-extension/',import.meta.url));
const sample='https://drip.example.org/menu';
const menu=`<!doctype html><title>Local menu</title><div style="height:2100px">Menu</div>
  <p>Pizza</p><div style="height:1100px"></div>
  <script>
    window.cursorSeen=false;
    new MutationObserver(()=>{
      if(document.querySelector('link[rel=icon][href^="data:image/svg+xml"]'))cursorSeen=true;
    }).observe(document.head,{childList:true});
  </script>`;
function launch(t){
  const profile=mkdtempSync(join(tmpdir(),'drip-tabs-'));
  const child=spawn(chrome,['--headless=new','--disable-gpu','--no-first-run','--disable-background-networking',
    '--host-resolver-rules=MAP * ~NOTFOUND','--user-data-dir='+profile,'--remote-debugging-pipe',
    '--enable-unsafe-extension-debugging','about:blank'],{stdio:['ignore','ignore','ignore','pipe','pipe']});
  let id=0,buffer='',failure;
  const pending=new Map();
  const fail=error=>{
    failure=error;
    for(const item of pending.values())item.reject(error);
    pending.clear();
  };
  child.once('error',fail);
  child.once('exit',code=>fail(Error('Test Chrome closed ('+code+')')));
  child.stdio[3].on('error',fail);
  child.stdio[4].setEncoding('utf8').on('error',fail).on('data',chunk=>{
    const lines=(buffer+chunk).split('\0');buffer=lines.pop();
    for(const line of lines){
      const m=JSON.parse(line),item=pending.get(m.id);
      if(item){
        pending.delete(m.id);
        if(m.error)item.reject(Object.assign(new Error(m.error.message),{code:m.error.code}));
        else item.resolve(m.result);
      }else if(m.method==='Target.attachedToTarget'&&m.params.waitingForDebugger){
        // Intercept the extension-created tab *before* its first navigation.
        const {sessionId}=m.params;
        send('Fetch.enable',{patterns:[{urlPattern:sample}]},sessionId)
          .then(()=>send('Runtime.runIfWaitingForDebugger',{},sessionId)).catch(fail);
      }else if(m.method==='Fetch.requestPaused'){
        const {requestId,request,resourceType}=m.params;
        const page=resourceType!=='Document'?'':request.url===sample?menu:request.url==='https://ransommccauley.com/'?fixture:'';
        send('Fetch.fulfillRequest',{requestId,responseCode:page?200:204,
          responseHeaders:[{name:'Content-Type',value:'text/html'}],
          body:Buffer.from(page).toString('base64')},m.sessionId).catch(fail);
      }
    }
  });
  async function send(method,params={},sessionId){
    if(failure)throw failure;
    const n=++id,task=Promise.withResolvers();
    const timer=setTimeout(()=>task.reject(Error('Chrome timed out on '+method)),7500);
    pending.set(n,task);
    child.stdio[3].write(JSON.stringify({id:n,method,params,sessionId})+'\0');
    try{return await task.promise}finally{clearTimeout(timer);pending.delete(n)}
  }
  t.after(async()=>{
    if(child.exitCode===null&&child.signalCode===null&&child.pid){
      const closed=new Promise(resolve=>child.once('exit',resolve));
      child.kill();
      await closed;
    }
    rmSync(profile,{force:true,recursive:true,maxRetries:5});
  });
  return send;
}

const fixture=`<!doctype html><button style="position:fixed;inset:0">Choose tab</button><script>
  const channel='drip-tabs-v1';
  window.replies={};
  const sent=new Map();
  window.ask=(action,id)=>{
    const requestId=crypto.randomUUID();
    sent.set(requestId,action);
    postMessage({channel,type:'command',action,id,requestId},location.origin);
  };
  addEventListener('message',e=>{
    if(e.source===window&&e.data?.channel===channel&&e.data.type==='reply')
      replies[sent.get(e.data.requestId)]=e.data;
  });
  document.querySelector('button').onclick=e=>{if(e.isTrusted)ask('pick')};
</script>`;
async function until(read,what){
  for(let i=0;i<100;i++){
    const value=await read();
    if(value)return value;
    await delay(60);
  }
  assert.fail('Timed out waiting for '+what);
}
const options={skip:chrome?false:'Desktop Chrome unavailable',timeout:45000};
async function openPicker(t,path=extension){
    const send=launch(t);
    let id;
    try{({id}=await send('Extensions.loadUnpacked',{path}))}
    catch(error){
      if(error.code===-32601||/extension debugging is (?:not enabled|disabled|unavailable)/i.test(error.message))
        return t.skip('Chrome lacks extension automation support: '+error.message);
      throw error;
    }
    assert.match(id,/^[a-p]{32}$/);
    const attach=async targetId=>{
      const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true});
      const call=(method,params)=>send(method,params,sessionId);
      const read=async (expression,userGesture=false)=>{
        const out=await call('Runtime.evaluate',{expression,returnByValue:true,userGesture,awaitPromise:true});
        assert.ok(!out.exceptionDetails,out.exceptionDetails?.exception?.description);
        return out.result.value;
      };
      return {call,read};
    };
    const {targetId}=await send('Target.createTarget',{url:'about:blank'});
    const page=await attach(targetId);
    await page.call('Fetch.enable');
    await page.call('Page.navigate',{url:'https://ransommccauley.com/'});
    await until(()=>page.read('typeof window.ask==="function"'),'the local fixture');
    await page.call('Page.bringToFront');
    await page.read('ask("list")');
    const list=await until(()=>page.read('replies.list'),'the registered content script');
    assert.ok(list.ok);assert.deepEqual(list.tabs,[]);
    const picker=async()=> (await send('Target.getTargets')).targetInfos.find(
      item=>item.url.startsWith('chrome-extension://'+id+'/picker.html'));
    assert.equal(await picker(),undefined);
    for(const type of ['mousePressed','mouseReleased'])
      await page.call('Input.dispatchMouseEvent',{type,x:25,y:25,button:'left',clickCount:1});
    const opened=await until(()=>page.read('replies.pick'),'picker response');
    assert.ok(opened.ok,opened.error);
    const target=await until(picker,'the Chrome picker window');
    const win=await attach(target.targetId);
    await until(()=>win.read('document.querySelector("#newTab:enabled")?.offsetWidth'),'picker controls');
    assert.equal(await win.read('document.querySelector("#results").childElementCount'),0);
    await win.read('document.querySelector("#newTab").click()');
    assert.ok(await win.read('document.querySelector("#address").offsetWidth'));
    return {send,id,attach,page,win,picker};
}
test('Desktop Chrome opens its private tab picker only on request and closes without sharing',
  options,async t=>{
    const session=await openPicker(t);
    if(!session)return;
    const {page,win,picker}=session;
    await win.read('document.querySelector("#back").click()');
    assert.ok(await win.read('document.querySelector("#showTabs").offsetWidth'));
    await win.read('setTimeout(()=>document.querySelector("#close").click(),0)');
    await until(async()=>!await picker(),'picker closure');
    await page.read('delete replies.list;ask("list")');
    const after=await until(()=>page.read('replies.list'),'the post-cancel tab list');
    assert.ok(after.ok);assert.deepEqual(after.tabs,[]);
  });

// Chrome cannot remove required manifest grants. Pre-grant one intercepted
// fixture origin in an isolated copy, record the release request at the exact
// API boundary and keep the actual tab creation, injection and messaging native.
// This test cannot verify the OS permission prompt or browser revocation itself.
test('Chrome opens a working copy, requests access release, finds text and disconnects',options,async t=>{
  const dir=mkdtempSync(join(tmpdir(),'drip-extension-'));
  cpSync(extension,dir,{recursive:true});
  t.after(()=>rmSync(dir,{force:true,recursive:true,maxRetries:5}));
  const mask=new URL(sample).origin+'/*';
  const manifest=JSON.parse(readFileSync(join(dir,'manifest.json')));
  manifest.host_permissions=[mask];
  delete manifest.optional_host_permissions;
  writeFileSync(join(dir,'manifest.json'),JSON.stringify(manifest));
  const worker=join(dir,'worker.js');
  const source=readFileSync(worker,'utf8');
  const remove='chrome.permissions.remove(permission)';
  assert.ok(source.includes(remove));
  writeFileSync(worker,source.replace(remove,'chrome.storage.session.set({releaseRequested:permission})'));

  const session=await openPicker(t,dir);
  if(!session)return;
  const {send,attach,page,win}=session;
  await send('Target.setAutoAttach',{autoAttach:true,flatten:true,waitForDebuggerOnStart:true,filter:[{type:'page'}]});
  const result=await win.read(`chrome.runtime.sendMessage({type:'launch',url:'${sample}',action:'find',text:'Pizza'})`,true);
  assert.ok(result.ok,result.error);
  assert.deepEqual(await win.read('chrome.storage.session.get("releaseRequested")'),
    {releaseRequested:{origins:[mask]}});
  const target=(await send('Target.getTargets')).targetInfos.find(item=>item.url===sample);
  assert.ok(target,'The new menu tab must stay open');
  const copy=await attach(target.targetId);
  assert.equal(await copy.read('document.title'),'Local menu');
  assert.ok(await copy.read('cursorSeen && scrollY>1000'));
  assert.equal(await copy.read('getSelection().toString()'),'Pizza');
  await page.read('delete replies.list;ask("list")');
  const {tabs}=await until(()=>page.read('replies.list'),'copy registration');
  assert.equal(tabs.length,1);
  assert.deepEqual(tabs[0],{id:tabs[0].id,origin:new URL(sample).origin,copy:true});
  await page.read('ask("unshare",replies.list.tabs[0].id)');
  const stop=await until(()=>page.read('replies.unshare'),'sharing stopped');
  assert.ok(stop.ok);assert.deepEqual(stop.tabs,[]);
  await until(()=>copy.read('!document.querySelector("html > div")'),'Drip Cat overlay cleanup');
  assert.equal(await copy.read('document.title'),'Local menu');
});
