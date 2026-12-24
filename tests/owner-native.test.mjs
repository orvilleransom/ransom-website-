import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:https';
import {X509Certificate,createHash} from 'node:crypto';
import {execFileSync,spawn} from 'node:child_process';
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
const twisty='https://chopswag.com/twisty/drip-cat.html';
const chopURL='https://chopswag.com/chopswag/index.html';
const chopGame=`<!doctype html><html data-arcade-save-ready="true"><title>Chop Swag</title>
  <div id="start"><button id="startBtn">Start Game</button></div>
  <div id="picker" hidden><button class="level" data-level="farm">Sunny Farm</button></div>
  <div id="game" hidden>Playing</div><details><summary>Rules</summary>Test rules</details>
  <script>
    document.querySelector('#startBtn').onclick=()=>{document.querySelector('#start').hidden=true;document.querySelector('#picker').hidden=false};
    document.querySelector('.level').onclick=()=>{document.querySelector('#picker').hidden=true;document.querySelector('#game').hidden=false};
  </script>`;
const menu=`<!doctype html><title>Local menu</title><div style="height:2100px">Menu</div>
  <p>Pizza</p><div style="height:1100px"></div>
  <script>
    window.cursorSeen=false;
    new MutationObserver(()=>{
      if(document.querySelector('link[rel=icon][href^="data:image/svg+xml"]'))cursorSeen=true;
    }).observe(document.head,{childList:true});
  </script>`;
// The guest page and the extension's isolated world share a window, not JS
// variables. Complete each run from the test so it can check intermediate states.
const game=`<!doctype html><title>Twisty guest practice</title><script>
  const channel='drip-twisty-v1';
  let run;
  window.starts=[];
  window.stops=[];
  window.report=(type,details={})=>postMessage({channel,run,type,...details},location.origin);
  window.confirmStarted=()=>{
    report('started');
    report('progress',{index:1,percent:0});
  };
  addEventListener('message',e=>{
    const m=e.data;
    if(e.source!==window||e.origin!==location.origin||m?.channel!==channel||
       typeof m.run!=='string'||stops.includes(m.run))return;
    if(m.type==='hello'){
      run=m.run;
      report('ready');
    }else if(run&&m.run===run&&m.type==='start'){
      starts.push({run,count:m.count??1});
      if(starts.length>1)confirmStarted();
    }else if(run&&m.run===run&&m.type==='stop'){
      stops.push(run);
      report('stopped');
      run=undefined;
    }
  });
</script>`;
// Serve the fixtures to Chrome locally. Pin this ephemeral certificate only in
// the test profile. Block DNS for all other destinations.
async function server(t,dir) {
  const key=join(dir,'menu.key'),cert=join(dir,'menu.pem');
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1',
    '-subj','/CN=drip.example.org','-addext','subjectAltName=DNS:drip.example.org,DNS:chopswag.com',
    '-keyout',key,'-out',cert],{stdio:'ignore'});
  const certificate=readFileSync(cert);
  const publicKey=new X509Certificate(certificate).publicKey.export({type:'spki',format:'der'});
  const pin=createHash('sha256').update(publicKey).digest('base64');
  const local=createServer({cert:certificate,key:readFileSync(key)},(req,res)=>{
    const url='https://'+req.headers.host+req.url;
    if(url===chopURL)res.writeHead(200,{'Content-Type':'text/html'}).end(chopGame);
    else if(url===sample||url===twisty)res.writeHead(200,{'Content-Type':'text/html'}).end(url===sample?menu:game);
    else res.writeHead(204).end();
  });
  await new Promise((resolve,reject)=>local.once('error',reject).listen(0,'127.0.0.1',resolve));
  t.after(()=>{local.closeAllConnections();local.close()});
  const endpoint='127.0.0.1:'+local.address().port;
  return ['--ignore-certificate-errors-spki-list='+pin,
    '--host-resolver-rules=MAP drip.example.org '+endpoint+', MAP chopswag.com '+endpoint+', MAP * ~NOTFOUND'];
}
function launch(t,flags=['--host-resolver-rules=MAP * ~NOTFOUND']){
  const profile=mkdtempSync(join(tmpdir(),'drip-tabs-'));
  const child=spawn(chrome,['--headless=new','--disable-gpu','--no-first-run','--disable-background-networking',
    '--no-proxy-server',...flags,'--user-data-dir='+profile,'--remote-debugging-pipe',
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
        const page=resourceType!=='Document'?'':request.url==='https://ransommccauley.com/'?fixture:'';
        send('Fetch.fulfillRequest',{requestId,responseCode:page?200:204,
          responseHeaders:[{name:'Content-Type',value:'text/html'}],
          body:Buffer.from(page).toString('base64')},m.sessionId).catch(fail);
      }
    }
  });
  async function send(method,params={},sessionId){
    if(failure)throw failure;
    const n=++id,task=Promise.withResolvers();
    const timer=setTimeout(()=>task.reject(Error('Chrome timed out on '+method)),30000);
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
const options={skip:chrome?false:'Desktop Chrome unavailable',timeout:81000};
async function openPicker(t,path=extension,flags){
    const send=launch(t,flags);
    await until(async()=>(await send('Target.getTargets')).targetInfos.some(
      item=>item.type==='page'&&item.url==='about:blank'),'the first browser window');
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
    return {send,id,attach,page,win,picker,webId:targetId,pickerId:target.targetId};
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

// Chrome cannot remove required manifest grants. Pre-grant tabGroups and one
// fixture origin in an isolated copy, record the release request at the exact
// API boundary and keep the actual tab creation, injection and messaging native.
// This test cannot verify the OS permission prompt or browser revocation itself.
async function fixturePicker(t,url){
  const dir=mkdtempSync(join(tmpdir(),'drip-extension-'));
  cpSync(extension,dir,{recursive:true});
  t.after(()=>rmSync(dir,{force:true,recursive:true,maxRetries:5}));
  const mask=new URL(url).origin+'/*';
  const manifest=JSON.parse(readFileSync(join(dir,'manifest.json')));
  if(!manifest.permissions.includes('tabGroups'))manifest.permissions.push('tabGroups');
  if(manifest.optional_permissions)
    manifest.optional_permissions=manifest.optional_permissions.filter(name=>name!=='tabGroups');
  manifest.host_permissions=[mask];
  delete manifest.optional_host_permissions;
  writeFileSync(join(dir,'manifest.json'),JSON.stringify(manifest));
  const worker=join(dir,'worker.js');
  const source=readFileSync(worker,'utf8');
  const remove='chrome.permissions.remove(permission)';
  assert.ok(source.includes(remove));
  writeFileSync(worker,source.replace(remove,'chrome.storage.session.set({releaseRequested:permission})')
    .replace("catch{incident=fail('unavailable')}","catch(error){incident=fail(error.stack)}"));

  const tls=mkdtempSync(join(tmpdir(),'drip-menu-'));
  t.after(()=>rmSync(tls,{force:true,recursive:true,maxRetries:5}));
  return openPicker(t,dir,await server(t,tls));
}

async function toolbarPicker(session){
  const {send,attach}=session;
  const targets=async()=> (await send('Target.getTargets')).targetInfos;
  const find=async path=>(await targets()).find(t=>t.url==='chrome-extension://'+session.id+'/'+path);
  await until(async()=>!(await find('picker.html')),'closing the website picker');
  const service=await attach((await until(()=>find('worker.js'),'the extension service worker')).targetId);
  assert.ok(!(await targets()).some(t=>t.url.includes('ransommccauley.com')));
  await service.read('chrome.action.openPopup()',true);
  const toolbar=await attach((await until(()=>find('popup.html'),'the native toolbar action')).targetId);
  const point=await until(()=>toolbar.read(`(()=>{
    const rect=document.querySelector('#nativePicker:enabled')?.getBoundingClientRect();
    return rect?.width && {x:rect.x+rect.width/2,y:rect.y+rect.height/2};
  })()`),'the toolbar button');
  for(const type of ['mousePressed','mouseReleased'])
    await toolbar.call('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1}).catch(async error=>{
      if(type!=='mouseReleased'||!await find('picker.html'))throw error;
    });
  const independent=await attach((await until(()=>find('picker.html'),'standalone picker')).targetId);
  await until(()=>independent.read('document.querySelector("#newTab:enabled")?.offsetWidth'),'new native tab');
  return {targets,find,independent};
}

test('Chrome groups a working copy, finds text, disconnects and runs from the toolbar with the site closed',options,async t=>{
  const session=await fixturePicker(t,sample);
  if(!session)return;
  const mask=new URL(sample).origin+'/*';
  const {send,attach,page,win}=session;
  // Observe the actual browser strip from the extension window. Record events
  // before launch so fast motion does not depend on the timing of a screenshot.
  await win.read(`window.groupChanges=[];
    chrome.tabGroups.onUpdated.addListener(({id,title,color})=>{
      if(title?.includes('Drip Cat'))groupChanges.push({id,color});
    })`);
  const result=await win.read(`chrome.runtime.sendMessage({type:'launch',url:'${sample}',action:'find',text:'Pizza'})`,true);
  assert.ok(result.ok,result.error+' '+JSON.stringify(
    (await send('Target.getTargets')).targetInfos.filter(item=>item.type==='page').map(item=>[item.url,item.title])));
  assert.deepEqual(await win.read('chrome.storage.session.get("releaseRequested")'),
    {releaseRequested:{origins:[mask]}});
  const target=(await send('Target.getTargets')).targetInfos.find(item=>item.url===sample);
  assert.ok(target,'The new menu tab must stay open');
  const copy=await attach(target.targetId);
  assert.equal(await copy.read('document.title'),'Local menu');
  assert.ok(await copy.read('cursorSeen && scrollY>1000'));
  assert.equal(await copy.read('getSelection().toString()'),'Pizza');
  const menuTabs=await win.read(`chrome.tabs.query({url:'${sample}'})`);
  assert.equal(menuTabs.length,1);
  const {id:tabId,groupId}=menuTabs[0];
  assert.ok(groupId>=0,'The working copy must belong to a native Chrome group');
  const group=await until(()=>win.read(`chrome.tabGroups.get(${groupId}).then(g=>g.color==='cyan'&&g)`),
    'idle cyan Chrome group');
  assert.match(group.title,/Drip Cat/);
  assert.match(group.title,/🌈/u);
  const colors=await win.read(`groupChanges.filter(g=>g.id===${groupId}).map(g=>g.color)`);
  assert.ok(colors.some(color=>color!=='cyan'),'Expected a working color before idle cyan, got '+colors);
  assert.deepEqual(await win.read(`chrome.tabs.query({groupId:${groupId}}).then(tabs=>tabs.map(t=>t.id))`),[tabId]);
  await page.read('delete replies.list;ask("list")');
  const {tabs}=await until(()=>page.read('replies.list'),'copy registration');
  assert.equal(tabs.length,1);
  assert.deepEqual(tabs[0],{id:tabs[0].id,origin:new URL(sample).origin,copy:true});
  await page.read('ask("unshare",replies.list.tabs[0].id)');
  const stop=await until(()=>page.read('replies.unshare'),'sharing stopped');
  assert.ok(stop.ok);assert.deepEqual(stop.tabs,[]);
  await until(()=>copy.read('!document.querySelector("html > div")'),'Drip Cat overlay cleanup');
  await until(()=>win.read(`chrome.tabs.get(${tabId}).then(t=>t.groupId===chrome.tabGroups.TAB_GROUP_ID_NONE)`),
    'the same Chrome tab to leave the group');
  assert.equal(await copy.read('document.title'),'Local menu');
  // Close both the website and its picker. Invoke the actual Chrome action
  // from the extension service worker in this isolated test profile.
  await send('Target.closeTarget',{targetId:session.webId});
  await send('Target.closeTarget',{targetId:session.pickerId});
  await copy.call('Page.bringToFront');
  const {targets,find,independent}=await toolbarPicker(session);
  await independent.read(`document.querySelector('#newTab').click();
    document.querySelector('#address').value='${sample}';
    document.querySelector('#task').value='Find pizza';
    document.querySelector('#launch').click()`,true);
  const opened=await until(()=>independent.read(`document.querySelector('#connected').offsetWidth?'connected':
    !document.querySelector('#setup').inert&&document.querySelector('#status').textContent`),'standalone result');
  assert.equal(opened,'connected');
  const another=(await targets()).find(t=>t.url===sample&&t.targetId!==target.targetId);
  assert.ok(another,'A new copy must exist alongside the original');
  const second=await attach(another.targetId);
  assert.equal(await second.read('getSelection().toString()'),'Pizza');
  await independent.call('Page.bringToFront');
  await independent.read(`document.querySelector('#task').value='Scroll to top';
    document.querySelector('#launch').click()`,true);
  await until(()=>independent.read("!document.querySelector('#setup').inert"),'second task');
  assert.equal(await second.read('scrollY'),0);
  assert.ok(await copy.read('scrollY>1000'),'Other tabs are untouched');
  await independent.read("setTimeout(()=>document.querySelector('#stop').click(),0)");
  await until(async()=>!await find('picker.html'),'standalone stop');
  await until(()=>second.read('!document.querySelector("html > div")'),'standalone disconnect');
  assert.equal(await second.read('document.title'),'Local menu');
});

test('Chrome toolbar plays Twisty twice from a task alone, replays once and stops on disconnect',options,async t=>{
  const session=await fixturePicker(t,twisty);
  if(!session)return;
  const {send,attach}=session;
  await send('Target.closeTarget',{targetId:session.webId});
  await send('Target.closeTarget',{targetId:session.pickerId});
  const {targets,find,independent:picker}=await toolbarPicker(session);
  const games=async()=> (await targets()).filter(t=>t.url===twisty);
  const status=()=>picker.read('document.querySelector("#status").textContent');
  const showing=pattern=>until(async()=>pattern.test(await status()),'toolbar status '+pattern);
  const submit=()=>picker.read('document.querySelector("#launch").click()',true);
  const typeTask=async text=>{
    await picker.call('Page.bringToFront');
    await picker.read('document.querySelector("#task").focus()');
    await picker.call('Input.insertText',{text});
  };
  await picker.read(`(()=>{
    window.grants=[];
    const request=chrome.permissions.request.bind(chrome.permissions);
    chrome.permissions.request=permission=>{grants.push(permission);return request(permission)};
    document.querySelector('#newTab').click();
  })()`);
  assert.equal(await picker.read('document.querySelector("#address").value'),'');
  await typeTask('play chopswag.com and play twisty twice');
  assert.match(await picker.read('document.querySelector("#plan").innerText'),/Twisty.*2 guest runs/i);
  assert.equal(await picker.read('document.querySelector("#destination").textContent'),'chopswag.com');
  assert.deepEqual(await picker.read('grants'),[],'Typing must not request site access');
  assert.deepEqual(await games(),[],'Wait for the user to submit before opening a game');
  await submit();
  const tab=await until(async()=>(await games())[0],'the exact Twisty guest URL');
  const practice=await attach(tab.targetId);
  await until(()=>practice.read('window.starts?.length'),'Twisty ready and start messages');
  assert.doesNotMatch(await status(),/Run 1|Done/i,'Wait for the game to confirm a start');
  await practice.read('confirmStarted()');
  await showing(/Run 1/i);
  const mask=new URL(twisty).origin+'/*';
  assert.deepEqual(await picker.read('grants'),[{origins:[mask],permissions:['tabGroups']}]);
  assert.deepEqual(await picker.read('chrome.storage.session.get("releaseRequested")'),
    {releaseRequested:{origins:[mask]}});
  assert.equal((await games()).length,1);
  const first=await practice.read('starts');
  assert.equal(first.length,1);
  assert.equal(first[0].count,2);
  assert.match(first[0].run,/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i);

  await practice.read(`report('progress',{index:1,percent:100});
    report('finish',{index:1,percent:100,won:true});
    report('progress',{index:2,percent:45})`);
  await showing(/Run 2 of 2/i);
  await practice.read(`report('progress',{index:2,percent:100});
    report('finish',{index:2,percent:100,won:true})`);
  await showing(/2 runs.*2 cleared/i);
  await typeTask('play again');
  await submit();
  await showing(/Run 1/i);
  const runs=await practice.read('starts');
  assert.deepEqual(runs.map(r=>r.count),[2,1]);
  assert.notEqual(runs[0].run,runs[1].run,'Replay needs a fresh session');
  assert.equal((await games()).length,1,'Replay must reuse the approved copy');
  assert.equal(await picker.read('grants.length'),1,'Replay must not request broader access');
  await picker.read("setTimeout(()=>document.querySelector('#stop').click(),0)");
  await until(async()=>!await find('picker.html'),'closing the standalone picker');
  await until(()=>practice.read('stops.includes(starts[1].run)'),'stopping the active replay');
  await until(()=>practice.read('!document.querySelector("html > div")'),'Twisty overlay cleanup');
  assert.equal(await practice.read('document.title'),'Twisty guest practice','Keep the game tab open');
});

test('Chrome starts the screenshot command, then expands the named section on that same tab',options,async t=>{
  const session=await fixturePicker(t,chopURL);
  if(!session)return;
  const {send,attach}=session;
  await send('Target.closeTarget',{targetId:session.webId});
  await send('Target.closeTarget',{targetId:session.pickerId});
  const {targets,independent}=await toolbarPicker(session);
  await independent.read(`document.querySelector('#newTab').click();
    document.querySelector('#address').value='chopswag.com';
    document.querySelector('#task').value='play the game chop swag';
    document.querySelector('#launch').click()`,true);
  const games=async()=> (await targets()).filter(x=>x.url===chopURL);
  const target=await until(async()=>(await games())[0],'Chop Swag game tab');
  const tab=await attach(target.targetId);
  await until(()=>tab.read('document.querySelector("#game")?.offsetWidth'),'Sunny Farm');
  await until(()=>independent.read('document.querySelector("#status").textContent.includes("Chop Swag started")'),'game confirmation');
  await independent.call('Page.bringToFront');
  await independent.read(`document.querySelector('#task').value='expand Rules';
    document.querySelector('#launch').click()`,true);
  await until(()=>tab.read('document.querySelector("details").open'),'named section');
  await independent.call('Page.bringToFront');
  await independent.read("document.querySelector('#another').click()",true);
  await until(()=>independent.read("document.querySelector('#showTabs:enabled')?.offsetWidth"),'picker reset');
  await until(()=>tab.read('!document.querySelector("html > div")'),'retiring the previous stage');
  const response=await independent.read(`(async()=>{
    const [chosen]=await chrome.tabs.query({url:'${chopURL}'});
    return chrome.runtime.sendMessage({type:'launch',url:'${chopURL}',tabId:chosen.id,action:'page',text:'collapse Rules'});
  })()`,true);
  assert.equal(response.outcome,'section_changed',JSON.stringify(response));
  assert.equal(await tab.read('document.querySelector("details").open'),false);
  assert.equal((await games()).length,1);
});
