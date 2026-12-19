importScripts('safe.js','motion.js');
const sites = ['https://ransommccauley.com','https://www.ransommccauley.com'];
const fail = error => ({ok:false,error,tabs:[]});
const ok = {ok:true};
const connected = owner => chrome.tabs.sendMessage(owner.tab,{type:'ping'},{documentId:owner.doc}).catch(()=>false);
const notify = owner => chrome.tabs.sendMessage(owner.tab,{type:'changed'},{documentId:owner.doc}).catch(()=>{});
const scope = (owner, result) => ({
  ...result, tabs:owner.links.map(({id,origin,copy}) => copy?{id,origin,copy:true}:{id,origin})
});

// Serialize changes, including tab events. No URLs, page content or find
// terms are written to storage. Session storage is local to this browser run.
let pending = Promise.resolve();
function transaction(run) {
  const step = pending.then(async () => {
    const {owners=[]} = await chrome.storage.session.get('owners');
    const before = JSON.stringify(owners);
    for (const owner of owners) owner.links = owner.links.filter(x=>{if(x.expires>Date.now())return true;retire(x);return false});
    const result = await run(owners);
    if (JSON.stringify(owners) !== before) await chrome.storage.session.set({owners});
    return result;
  }).catch(()=>fail('unavailable'));
  pending = step;
  return step;
}

function remove(owners, tab, controller = true) {
  for (let i=owners.length-1;i>=0;i--) {
    const owner = owners[i];
    if(controller&&owner.picker===tab)delete owner.picker;
    if (controller && owner.tab === tab) {releaseOwner(owner);owners.splice(i,1)}
    else if (owner.links.some(x=>x.tab === tab)) {
      owner.links = owner.links.filter(x=>{if(x.tab!==tab)return true;retire(x);return false});
      notify(owner);
    }
  }
}
chrome.tabs.onRemoved.addListener(id => transaction(owners=>remove(owners,id)));
chrome.tabs.onReplaced.addListener((_,id) => transaction(owners=>remove(owners,id)));
chrome.tabs.onUpdated.addListener((id,info) => {
  if (info.status === 'loading' || info.url) {
    transaction(async owners=>{
      const owner = owners.find(o=>o.tab === id);
      remove(owners,id,!!owner && !(await connected(owner)));
    });
  }
});

function publicOrigin(tab) {
  if (!tab?.url || tab.incognito || tab.status !== 'complete') return '';
  const {protocol,hostname,origin,username,password,port,pathname} = new URL(tab.url);
  if (protocol !== 'https:' || username || password || port || sites.includes(origin) ||
      !/^[a-z0-9.-]+\.[a-z]{2,63}$/.test(hostname) ||
      /(?:^|\.)(?:localhost|internal|test|local|lan|intranet|localdomain|invalid|home|arpa|onion|nip\.io|sslip\.io|lvh\.me)$/.test(hostname) ||
      /(?:^|\/)(?:checkout|payment|login|sign[-_]?in|password|auth|account)(?:$|\/)/i.test(pathname)) return '';
  return origin;
}
async function activate(tab) {
  const item = await chrome.tabs.update(tab,{active:true});
  await chrome.windows.update(item.windowId,{focused:true});
}

// activeTab is granted when
// the user clicks the extension and script access is pinned to that document.
async function popup(owners, m) {
  const [current] = await chrome.tabs.query({active:true,lastFocusedWindow:true});
  const origin = publicOrigin(current);
  if (!origin) return fail('blocked');
  const tab = current.id;
  const shared = owners.some(owner=>owner.links.some(link=>link.tab===tab));
  if (m.type === 'inspect') {
    const choices = [];
    for (const owner of owners) {
      const t = await chrome.tabs.get(owner.tab).catch(()=>null);
      if (!t || !await connected(owner)) continue;
      const where = t.windowId === current.windowId ? 'this window' : 'window '+t.windowId;
      choices.push({doc:owner.doc,label:'Tab '+(t.index+1)+' · '+where+' · '+new URL(owner.origin).hostname});
    }
    return choices.length ? {ok:true,tab,origin,owners:choices,shared} : fail('missing');
  }
  if (tab !== m.tab || origin !== m.origin) return fail('expired');
  if (m.type === 'stop') { remove(owners,tab,false);return ok }
  if (m.type !== 'share' || shared) return fail('blocked');
  const owner = owners.find(o=>o.doc===m.doc);
  if (!owner || !await connected(owner)) return fail('missing');
  const [result] = await chrome.scripting.executeScript({
    target:{tabId:tab,frameIds:[0]}, func:()=>location.origin
  }).catch(()=>[]);
  if (!result?.documentId || result.result !== origin) return fail('blocked');
  owner.links.push({tab,origin,id:crypto.randomUUID(),doc:result.documentId,expires:Date.now()+1800000});
  notify(owner);
  await activate(owner.tab).catch(()=>{});
  return ok;
}

// The extension page owns the list of recent open tabs. The HTTPS site can
// open the picker with a gesture but cannot submit a choice, title or URL.
const pickerPage=chrome.runtime.getURL('picker.html');
function retire(link){
  if(link.copy)chrome.tabs.sendMessage(link.tab,{type:'retire'},{documentId:link.doc}).catch(()=>{});
}
function releaseOwner(owner){
  owner.links.forEach(retire);
  owner.links=[];
  delete owner.picker;
}
async function pick(owner){
  if(owner.picker){
    const existing=await chrome.tabs.get(owner.picker).catch(()=>null);
    if(existing&&existing.url===pickerPage){
      await chrome.windows.update(existing.windowId,{focused:true});return ok
    }
  }
  const popup=await chrome.windows.create({type:'popup',focused:true,url:pickerPage,width:416,height:656});
  const [tab]=popup.tabs?.length?popup.tabs:await chrome.tabs.query({windowId:popup.id});
  if(!tab||tab.incognito)return fail('blocked');
  owner.picker=tab.id;
  return ok
}
const pilot=(link,type,extra={})=>chrome.tabs.sendMessage(link.tab,{type,origin:link.origin,...extra},{documentId:link.doc});
function allowed(action,text) {
  if(!['focus','find','up','down','top','bottom'].includes(action))return false;
  return action!=='find'||(typeof text==='string'&&!!text.trim()&&text.length<=80&&!/[\p{C}@]|(?:\d[ -]*){6}/u.test(text))
}
async function moved(link,action,text,first=false){
  if(!allowed(action,text))return fail('blocked');
  const target={tabId:link.tab,documentIds:[link.doc]};
  if(link.copy){
    if(await pilot(link,'probe')!=='ready')throw Error('expired');
  }else{
    const [check]=await chrome.scripting.executeScript({target,func:()=>location.origin});
    if(check?.documentId!==link.doc||check.result!==link.origin)throw Error('expired');
  }
  if(!first)await activate(link.tab);
  let result;
  if(link.copy)result=await pilot(link,'pilot',{action,text});
  else{
    const [res]=await chrome.scripting.executeScript({target,func:operate,args:[link.origin,action,text]});
    if(res?.documentId===link.doc)result=res.result;
  }
  if(result==='not_found')return {...fail('not_found'),found:false};
  if(result==='interrupted')return fail('interrupted');
  if(result==='found')return {ok:true,found:true};
  if(result==='ok')return ok;
  throw Error('expired');
}
function loaded(tab,url){
  return new Promise((resolve,reject)=>{
    const finish=success=>{
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(change);
      chrome.tabs.onRemoved.removeListener(closed);
      if(success)resolve();else reject(Error('unavailable'));
    };
    const change=(id,info,current)=>{
      if(id===tab&&info.status==='complete')finish(!current.incognito&&current.url===url);
    };
    const closed=id=>{if(id===tab)finish(false)};
    const timer=setTimeout(()=>finish(false),16000);
    chrome.tabs.onUpdated.addListener(change);
    chrome.tabs.onRemoved.addListener(closed);
    chrome.tabs.get(tab).then(t=>{
      if(t.status==='complete'&&t.url===url)finish(!t.incognito)
    },()=>finish(false))
  })
}
async function launch(m,picker){
  const url=pickerURL(m.url);
  if(!url)return fail('blocked');
  const origin=new URL(url).origin, permission={origins:[origin+'/*']};
  // Never hold the state queue while a merchant page loads. Recheck the
  // controlling document before enrollment and again when work begins.
  let grant,link,owner,incident;
  try{
    grant=await chrome.permissions.contains(permission);
    if(!grant||!allowed(m.action,m.text))return fail('blocked');
    owner=await transaction(async owners=>{
      const found=owners.find(o=>o.picker===picker);
      if(!found||!await connected(found))return null;
      const t=await chrome.tabs.get(found.tab);
      return {doc:found.doc,windowId:t.windowId,index:t.index};
    });
    if(!owner?.doc)return fail('expired');
    const tab=await chrome.tabs.create({windowId:owner.windowId,index:owner.index+1,url,active:true});
    await chrome.windows.update(owner.windowId,{focused:true});
    await loaded(tab.id,url);
    const target={tabId:tab.id,frameIds:[0]};
    const [doc]=await chrome.scripting.executeScript({target,func:expected=>location.href===expected,args:[url]});
    if(!doc?.documentId||doc.result!==true)return fail('expired');
    link={tab:tab.id,origin,id:crypto.randomUUID(),doc:doc.documentId,copy:true,expires:Date.now()+1800000};
    await chrome.scripting.executeScript({target:{tabId:tab.id,documentIds:[doc.documentId]},files:['motion.js','stage.js']});
  }catch{incident=fail('unavailable')}
  finally{
    // All later commands use messages pinned to one document, never a
    // persistent host grant. Never leave an origin permission on failure.
    if(grant)await chrome.permissions.remove(permission);
  }
  if(incident){if(link)retire(link);return incident}
  const enrolled=await transaction(async owners=>{
    const entry=owners.find(o=>o.doc===owner.doc&&o.picker===picker);
    if(!entry||!await connected(entry))return fail('expired');
    if(await pilot(link,'probe')!=='ready')return fail('expired');
    delete entry.picker;
    entry.links.push(link);
    return {ok:true,tab:entry.tab};
  });
  if(!enrolled.ok){retire(link);return enrolled}
  // Allow the controller to list the new copy during its first movement.
  // Closing the tab or revoking access can interrupt that movement.
  const inform=(working,outcome)=>chrome.tabs.sendMessage(enrolled.tab,
    {type:'copy',id:link.id,working,outcome},{documentId:owner.doc}).catch(()=>{});
  await inform(true);
  try{
    const result=await moved(link,m.action,m.action==='find'?m.text:'',true);
    await inform(false,result.error||'done');
    return ok;
  }catch{
    await transaction(owners=>remove(owners,link.tab,false));
    return fail('expired');
  }
}
async function command(owners,owner,m) {
  if (m.action === 'disconnect') {
    releaseOwner(owner);
    return scope(owner,ok);
  }
  if (m.action === 'pick')return pick(owner);
  if (m.action === 'list') return scope(owner,{...ok,picker:true});
  const link = owner.links.find(l=>l.id===m.id);
  if (!link) return scope(owner,fail('expired'));
  if (m.action === 'unshare') {remove(owners,link.tab,false);return scope(owner,ok)}
  const text=m.action==='find'?m.text:'';
  try {
    return scope(owner,await moved(link,m.action,text));
  } catch {
    remove(owners,link.tab,false);
    return scope(owner,fail('expired'));
  }
}

chrome.runtime.onMessage.addListener((m,sender,respond) => {
  if (sender.id !== chrome.runtime.id || !m) return;
  if(sender.url===pickerPage&&sender.tab&&!sender.tab.incognito&&sender.frameId===0){
    if(m.type==='pickerReady'){
      transaction(owners=>owners.some(o=>o.picker===sender.tab.id)?ok:fail('expired')).then(respond);
    }else if(m.type==='launch')launch(m,sender.tab.id).then(respond,()=>respond(fail('unavailable')));
    else return;
    return true;
  }
  if((m.type==='returnToCat'||m.type==='unshareCopy')&&sender.tab&&sender.frameId===0){
    transaction(async owners=>{
      const owner=owners.find(o=>o.links.some(l=>l.copy&&l.tab===sender.tab.id&&l.doc===sender.documentId&&l.origin===sender.origin));
      if(!owner)return fail('expired');
      if(m.type==='unshareCopy')remove(owners,sender.tab.id,false);
      else await activate(owner.tab);
      return ok;
    }).then(respond);
    return true;
  }
  if (sender.url === chrome.runtime.getURL('popup.html') && !sender.tab) {
    transaction(owners=>popup(owners,m)).then(respond);
    return true;
  }
  const {origin,documentId:doc,frameId,tab} = sender;
  if (!sites.includes(origin) || !doc || frameId !== 0 || !tab || tab.incognito ||
      !sender.url?.startsWith(origin+'/')) return;
  transaction(owners=>{
    const owner = owners.find(o=>o.doc===doc && o.tab===tab.id && o.origin===origin);
    if (m.type === 'register') {
      if (!owner) {remove(owners,tab.id);owners.push({doc,tab:tab.id,origin,links:[]})}
      return ok;
    }
    if (!owner) return fail('missing');
    if (m.type === 'leave') {remove(owners,tab.id);return ok}
    return m.type === 'command' ? command(owners,owner,m) : fail('blocked');
  }).then(respond);
  return true;
});
