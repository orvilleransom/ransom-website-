import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {existsSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';

// No personal profile, browser port, network dependency or permission grants.
// The pipe belongs only to this test process. Chrome supplies every extension API.
const chrome=['/usr/bin/google-chrome','/usr/lib/chromium/chromium'].find(path=>existsSync(path));
const extension=fileURLToPath(new URL('../owner-extension/',import.meta.url));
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
      }else if(m.method==='Fetch.requestPaused'){
        const {requestId,request,resourceType}=m.params;
        const page=request.url==='https://ransommccauley.com/'&&resourceType==='Document';
        send('Fetch.fulfillRequest',{requestId,responseCode:page?200:204,
          responseHeaders:[{name:'Content-Type',value:'text/html'}],
          body:Buffer.from(page?fixture:'').toString('base64')},m.sessionId).catch(fail);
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
  window.ask=action=>{
    const requestId=crypto.randomUUID();
    sent.set(requestId,action);
    postMessage({channel,type:'command',action,requestId},location.origin);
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
test('Desktop Chrome opens its private tab picker only on request and closes without sharing',
  {skip:chrome?false:'Desktop Chrome unavailable',timeout:45000},async t=>{
    const send=launch(t);
    let id;
    try{({id}=await send('Extensions.loadUnpacked',{path:extension}))}
    catch(error){
      if(error.code===-32601||/extension debugging is (?:not enabled|disabled|unavailable)/i.test(error.message))
        return t.skip('Chrome lacks extension automation support: '+error.message);
      throw error;
    }
    assert.match(id,/^[a-p]{32}$/);
    const attach=async targetId=>{
      const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true});
      const call=(method,params)=>send(method,params,sessionId);
      const read=async expression=>{
        const out=await call('Runtime.evaluate',{expression,returnByValue:true});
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
    await win.read('document.querySelector("#back").click()');
    assert.ok(await win.read('document.querySelector("#showTabs").offsetWidth'));
    await win.read('setTimeout(()=>document.querySelector("#close").click(),0)');
    await until(async()=>!await picker(),'picker closure');
    await page.read('delete replies.list;ask("list")');
    const after=await until(()=>page.read('replies.list'),'the post-cancel tab list');
    assert.ok(after.ok);assert.deepEqual(after.tabs,[]);
  });
