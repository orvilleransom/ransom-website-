importScripts('safe.js','motion.js');
const sites = ['https://ransommccauley.com','https://www.ransommccauley.com'];
const fail = error => ({ok:false,error,tabs:[]});
const ok = {ok:true};
const connected = owner => owner.native
  ? chrome.tabs.get(owner.tab).then(t=>!t.incognito&&t.windowId===owner.controlWindow).catch(()=>false)
  : chrome.tabs.sendMessage(owner.tab,{type:'ping'},{documentId:owner.doc}).catch(()=>false);
const notify = owner => !owner.native && chrome.tabs.sendMessage(owner.tab,{type:'changed'},{documentId:owner.doc}).catch(()=>{});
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
      const left=owner?.native?!!owner.doc&&info.status==='loading':!!owner&&!await connected(owner);
      remove(owners,id,left);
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
  if(m.type==='nativePicker'){
    // This message is accepted only from our toolbar popup. The extension
    // window itself owns the session and never registers it with a website.
    if(!current||current.incognito||!Number.isInteger(current.windowId))return fail('blocked');
    const owner={native:true,windowId:current.windowId,links:[]};
    const opened=await pick(owner);
    if(!opened.ok)return opened;
    owner.tab=owner.picker;
    owners.push(owner);
    return ok;
  }
  const origin = publicOrigin(current);
  if (!origin) return fail('blocked');
  const tab = current.id;
  const shared = owners.some(owner=>owner.links.some(link=>link.tab===tab));
  if (m.type === 'inspect') {
    const choices = [];
    for (const owner of owners) {
      if(owner.native)continue;
      const t = await chrome.tabs.get(owner.tab).catch(()=>null);
      if (!t || !await connected(owner)) continue;
      const where = t.windowId === current.windowId ? 'this window' : 'window '+t.windowId;
      choices.push({doc:owner.doc,label:'Tab '+(t.index+1)+' · '+where+' · '+new URL(owner.origin).hostname});
    }
    return choices.length || shared ? {ok:true,tab,origin,owners:choices,shared} : fail('missing');
  }
  if (tab !== m.tab || origin !== m.origin) return fail('expired');
  if (m.type === 'stop') { remove(owners,tab,false);return ok }
  if (m.type !== 'share' || shared) return fail('blocked');
  const owner = owners.find(o=>!o.native&&o.doc===m.doc);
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
// Chrome draws the chip in the tab strip. Attach it only to the newly
// created copy. If the user edits the group, it belongs to them from then on.
const chipTitle='🌈 Drip Cat', workingTitle=chipTitle+' ↖';
const hues=['purple','pink','red','yellow','green','cyan','blue'];
async function groupCopy(link,enabled){
  if(!enabled||!chrome.tabGroups||!chrome.tabs.group)return;
  let id;
  try{
    if(!await chrome.permissions.contains({permissions:['tabGroups']}))return;
    const tab=await chrome.tabs.get(link.tab);
    if(tab.pinned||tab.incognito||tab.groupId!==-1)return;
    id=await chrome.tabs.group({tabIds:[link.tab],createProperties:{windowId:tab.windowId}});
    await chrome.tabGroups.update(id,{title:chipTitle,color:'cyan'});
    link.group=id;
  }catch{
    // A locked tab strip or a declined permission must not prevent browsing.
    if(id!==undefined&&await soleMember(link.tab,id))await chrome.tabs.ungroup(link.tab).catch(()=>{});
  }
}
async function soleMember(tab,id){
  try{
    const members=await chrome.tabs.query({groupId:id});
    return members.length===1&&members[0].id===tab;
  }catch{return false}
}
async function ownedGroup(link){
  if(!Number.isInteger(link.group)||!await soleMember(link.tab,link.group))return;
  const g=await chrome.tabGroups.get(link.group);
  if(g.title===chipTitle||g.title===workingTitle)return g;
}
async function releaseGroup(link){
  try{if(await ownedGroup(link))await chrome.tabs.ungroup(link.tab)}catch{}
}
async function inGroup(link,run){
  if(!Number.isInteger(link.group))return run();
  let timer,pending,stopped=false,index=0;
  let title=chipTitle,color='cyan';
  async function paint(done){
    try{
      const g=await ownedGroup(link);
      if(!g||g.title!==title||g.color!==color)return;
      title=done?chipTitle:workingTitle;
      color=done?'cyan':hues[index++%hues.length];
      await chrome.tabGroups.update(link.group,{title,color});
      if(!done&&!stopped&&!link.reduced)
        timer=setTimeout(()=>{pending=paint(false)},270);
    }catch{} // Group deletion or a user drag ends the effect.
  }
  await paint(false);
  try{return await run()}
  finally{
    stopped=true;
    clearTimeout(timer);
    await pending;
    await paint(true);
  }
}
function retire(link){
  if(link.group!==undefined)releaseGroup(link);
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
  if(owner.native)owner.controlWindow=popup.id;
  return ok
}
const pilot=(link,type,extra={})=>chrome.tabs.sendMessage(link.tab,{type,origin:link.origin,...extra},{documentId:link.doc});
function allowed(action,text) {
  if(!['focus','find','up','down','top','bottom'].includes(action))return false;
  return action!=='find'||(typeof text==='string'&&!!text.trim()&&text.length<=80&&!/[\p{C}@]|(?:\d[ -]*){6}/u.test(text))
}
const guestUrl='https://chopswag.com/twisty/drip-cat.html';
const guestActions=['twisty','take','resume','stop'];
const socialAction=action=>action==='friends'||action==='invite';
const interactive=action=>action==='page'||action==='chop';
const chopURL='https://chopswag.com/chopswag/index.html';
function validTask(m,guest,launching=false,social=false,chop=false){
  if(interactive(m.action)){
    if(m.next!==undefined||typeof m.text!=='string')return false;
    if(m.action==='chop')return chop&&/^(christmas|mine|space|jungle|forest|farm|island|beach|backyard|hogwarts|benparty|birthday)$/.test(m.text);
    return /^(play|pause|resume|mute|unmute|restart|links|buttons|headings|controls|(?:target|expand|collapse) [^@\p{C}]{1,80})$/u.test(m.text)&&!/(?:\d[ -]*){6}/.test(m.text);
  }
  if(socialAction(m.action))return social&&!guest&&m.next===undefined;
  if(guest&&guestActions.includes(m.action)&&m.next===undefined){
    return m.action==='twisty'?Number.isInteger(m.count)&&m.count>=1&&m.count<=5:!launching;
  }
  return allowed(m.action,m.text)&&(m.next===undefined||
    (Array.isArray(m.next)&&m.next.length<=3&&m.next.every(s=>s&&allowed(s.action,s.text))));
}
async function execute(link,m,first=false){
  const steps=[m,...(m.next||[])];
  let result;
  for(const step of steps){
    // After the first step never pull the user back to a hidden tab.
    result=await moved(link,step.action,step.action==='find'||interactive(step.action)?step.text:'',first,step.count);
    if(!result.ok)break;
    first=true;
  }
  return result;
}
async function moved(link,action,text,first,count){
  const game=link.copy&&link.guest&&guestActions.includes(action);
  const social=link.copy&&link.origin==='https://chopswag.com'&&socialAction(action);
  if(!(link.copy&&interactive(action))&&!social&&!game&&!allowed(action,text))return fail('blocked');
  const target={tabId:link.tab,documentIds:[link.doc]};
  if(link.copy){
    if(await pilot(link,'probe')!=='ready')throw Error('expired');
  }else{
    const [check]=await chrome.scripting.executeScript({target,func:()=>location.origin});
    if(check?.documentId!==link.doc||check.result!==link.origin)throw Error('expired');
  }
  if(!first)await activate(link.tab);
  let result;
  if(link.copy)result=await inGroup(link,()=>pilot(link,'pilot',{action,text,count}));
  else{
    const [res]=await chrome.scripting.executeScript({target,func:operate,args:[link.origin,action,text]});
    if(res?.documentId===link.doc)result=res.result;
  }
  if(game){
    if(['started','stopped','taken','resumed'].includes(result))return {ok:true,outcome:result};
    if(['no_start','playing','inactive'].includes(result))return fail(result);
    if(result==='ok')return fail('no_start');
  }
  if(social&&['friends_unavailable','sign_in','offline','online','choose_game','no_eligible','confirm_invite'].includes(result))
    return {ok:true,outcome:result};
  if(interactive(action)&&['level_started','active_game','unavailable','choices','highlighted','media_changed','section_changed'].includes(result))
    return {ok:true,outcome:result};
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
function pickerOwner(o,picker,docId,previous){
  if(previous===undefined)return o.picker===picker;
  return o.native&&o.tab===picker&&o.doc===docId&&o.links.some(l=>l.id===previous&&l.copy);
}
async function launch(m,picker,docId){
  const url=pickerURL(m.url);
  if(!url)return fail('blocked');
  const origin=new URL(url).origin, permission={origins:[origin+'/*']};
  // Never hold the state queue while a merchant page loads. Recheck the
  // controlling document before enrollment and again when work begins.
  let grant,link,owner,incident;
  try{
    grant=await chrome.permissions.contains(permission);
    if(!grant||!validTask(m,url===guestUrl,true,origin==='https://chopswag.com',url===chopURL))return fail('blocked');
    owner=await transaction(async owners=>{
      const found=owners.find(o=>pickerOwner(o,picker,docId,m.previous));
      if(!found||!await connected(found))return null;
      if(found.native){
        if(!docId||found.doc!==docId)return null;
        return {doc:docId,windowId:found.windowId,native:true};
      }
      const t=await chrome.tabs.get(found.tab);
      return {doc:found.doc,windowId:t.windowId,index:t.groupId>=0?undefined:t.index};
    });
    if(!owner?.doc)return fail('expired');
    let tab;
    if(m.tabId!==undefined){
      if(!Number.isInteger(m.tabId)||m.tabId<0||m.previous!==undefined)return fail('blocked');
      tab=await chrome.tabs.get(m.tabId).catch(()=>null);
      if(!tab||tab.incognito||tab.pendingUrl||tab.url!==url||tab.status!=='complete'||
         await transaction(owners=>owners.some(o=>o.links.some(l=>l.tab===tab.id))))return fail('changed');
      await activate(tab.id);
    }else{
      tab=await chrome.tabs.create({windowId:owner.windowId,...(owner.index===undefined?{}:{index:owner.index+1}),url,active:true});
      await chrome.windows.update(owner.windowId,{focused:true});
      await loaded(tab.id,url);
    }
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
    const entry=owners.find(o=>o.doc===owner.doc&&pickerOwner(o,picker,docId,m.previous));
    if(!entry||!await connected(entry))return fail('expired');
    if(await pilot(link,'probe')!=='ready')return fail('expired');
    if(url===guestUrl)link.guest=true;
    if(url===chopURL)link.chop=true;
    if(m.previous!==undefined)releaseOwner(entry);
    if(m.reduced)link.reduced=true;
    if(m.tabId===undefined)await groupCopy(link,m.group!==false);
    delete entry.picker;
    entry.links.push(link);
    return {ok:true,tab:entry.tab};
  });
  if(!enrolled.ok){retire(link);return enrolled}
  // Allow the controller to list the new copy during its first movement.
  // Closing the tab or revoking access can interrupt that movement.
  const inform=(working,outcome)=>!owner.native&&chrome.tabs.sendMessage(enrolled.tab,
    {type:'copy',id:link.id,working,outcome},{documentId:owner.doc}).catch(()=>{});
  await inform(true);
  try{
    const result=await execute(link,m,true);
    if(owner.native)return {ok:true,native:true,id:link.id,grouped:link.group!==undefined,outcome:result.error||result.outcome||'done'};
    await inform(false,socialAction(m.action)?'friends_panel':interactive(m.action)?'page_action':result.error||result.outcome||'done');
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
  if (m.action === 'pick'){
    if(!owner.picker)owner.preset=['invite','friends'].includes(m.text)?m.text:undefined;
    return pick(owner);
  }
  if (m.action === 'list') return scope(owner,{...ok,picker:true,pageControls:true});
  const link = owner.links.find(l=>l.id===m.id);
  if (!link) return scope(owner,fail('expired'));
  if (m.action === 'unshare') {remove(owners,link.tab,false);return scope(owner,ok)}
  // Site follow-ups may request lists or media controls, never custom
  // labels, game clicks or information about the selected page.
  if(interactive(m.action)&&(!link.copy||(!owner.native&&(m.action!=='page'||!/^(links|buttons|headings|controls|pause|mute|unmute|resume)$/.test(m.text)))))
    return scope(owner,fail('blocked'));
  if(!validTask(m,link.guest,false,link.copy&&link.origin==='https://chopswag.com',link.chop)||(!owner.native&&guestActions.includes(m.action)))return scope(owner,fail('blocked'));
  try {
    const result=await execute(link,m);
    // Keep presence and sign-in status local to the extension.
    if(!owner.native&&m.action==='page')return scope(owner,{ok:true,outcome:'page_action'});
    if(!owner.native&&socialAction(m.action)&&result.ok)return scope(owner,{ok:true,outcome:'friends_panel'});
    return scope(owner,result);
  } catch {
    remove(owners,link.tab,false);
    return scope(owner,fail('expired'));
  }
}

chrome.runtime.onMessage.addListener((m,sender,respond) => {
  if (sender.id !== chrome.runtime.id || !m) return;
  if(sender.url===pickerPage&&sender.tab&&!sender.tab.incognito&&sender.frameId===0){
    if(m.type==='pickerReady'){
      transaction(owners=>{
        const owner=owners.find(o=>o.picker===sender.tab.id);
        if(!owner)return fail('expired');
        if(!owner.native){
          const preset=owner.preset;delete owner.preset;
          return preset?{ok:true,preset}:ok;
        }
        if(!sender.documentId||owner.doc&&owner.doc!==sender.documentId)return fail('expired');
        owner.doc=sender.documentId;
        return {ok:true,native:true};
      }).then(respond);
    }else if(m.type==='race'){
      // The race bridge accepts only a Ransom parent. Open its practice
      // route in the originating browser window, never in the picker popup.
      transaction(async owners=>{
        const owner=owners.find(o=>pickerOwner(o,sender.tab.id,sender.documentId,m.previous));
        if(!owner||!await connected(owner))return fail('expired');
        if(typeof m.url!=='string'||!/^https:\/\/ransommccauley\.com\/#computer\/race\/(10|[1-9])\/(auto|red|orange|yellow|gold|green|blue|purple|pink|white|black)\/([123])\/(easy|medium|hard|expert)$/.test(m.url))
          return fail('blocked');
        const windowId=owner.native?owner.windowId:(await chrome.tabs.get(owner.tab)).windowId;
        await chrome.tabs.create({windowId,url:m.url,active:true});
        await chrome.windows.update(windowId,{focused:true});
        return ok;
      }).then(respond);
    }else if(m.type==='chooseAnother'){
      transaction(owners=>{
        const owner=owners.find(o=>o.native&&o.tab===sender.tab.id&&o.doc&&o.doc===sender.documentId);
        if(!owner)return fail('expired');
        releaseOwner(owner);
        owner.picker=owner.tab;
        return ok;
      }).then(respond);
    }else if(m.type==='nativeAction'){
      transaction(owners=>{
        const owner=owners.find(o=>o.native&&o.tab===sender.tab.id&&o.doc&&o.doc===sender.documentId);
        if(!owner||!owner.links.some(link=>link.id===m.id))return fail('expired');
        return command(owners,owner,m);
      }).then(respond);
    }else if(m.type==='launch')launch(m,sender.tab.id,sender.documentId).then(respond,()=>respond(fail('unavailable')));
    else return;
    return true;
  }
  if(m.type==='twistyStatus'&&sender.tab&&sender.frameId===0&&sender.url===guestUrl&&sender.origin==='https://chopswag.com'){
    transaction(async owners=>{
      const owner=owners.find(o=>o.links.some(l=>l.guest&&l.copy&&l.tab===sender.tab.id&&l.doc===sender.documentId));
      if(!owner)return fail('expired');
      const link=owner.links.find(l=>l.tab===sender.tab.id);
      const {event,index,count,percent,wins,auto}=m;
      if(!['progress','finish','paused','stopped','no_start','taken','resumed'].includes(event)||
        ![index,count,percent,wins].every(Number.isInteger)||count<1||count>5||index<1||index>count||
        percent<0||percent>100||wins<0||wins>count)return fail('blocked');
      if(owner.native)chrome.runtime.sendMessage({type:'runStatus',id:link.id,event,index,count,percent,wins}).catch(()=>{});
      // Drive the label from confirmed progress. Respect a manually edited group.
      if(Number.isInteger(link.group)){
        try{
          const g=await ownedGroup(link);
          if(g&&g.color===(link.hue||'cyan')){
            const playing=auto===true&&(event==='progress'||event==='resumed'||(event==='finish'&&index<count));
            const color=playing?hues[(link.reduced?0:Math.floor(percent/3))%hues.length]:'cyan';
            await chrome.tabGroups.update(link.group,{color,title:playing?workingTitle:chipTitle});
            link.hue=color;
          }
        }catch{}
      }
      return ok;
    }).then(respond);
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
// The pinned Chrome button uses the same arrow as the on-page pointer.
function toolbarIcon(){
  if(!chrome.action?.setIcon || typeof OffscreenCanvas==='undefined')return;
  const imageData={};
  for(const size of [16,24,32,48]){
    const ctx=new OffscreenCanvas(size,size).getContext('2d');
    if(!ctx)return;
    ctx.scale(size/56,size/56);
    ctx.translate(4,0);
    const edge=ctx.createLinearGradient(8,36,38,10);
    ['#16ffdb','#0defff','#647aff','#fb47ff','#ff6f80'].forEach((color,i)=>edge.addColorStop(i/4,color));
    ctx.lineJoin='round';
    const tip=new Path2D('M6 6L40 31L27 32L35 45L28 49L19 35L10 43Z');
    for(const [width,stroke] of [[11,'#111325'],[8,edge],[3,'#111325']]){
      ctx.lineWidth=width;ctx.strokeStyle=stroke;ctx.stroke(tip);
    }
    ctx.fillStyle='white';ctx.fill(tip);
    imageData[size]=ctx.getImageData(0,0,size,size);
  }
  chrome.action.setIcon({imageData}).catch(()=>{});
}
chrome.runtime.onInstalled?.addListener(toolbarIcon);
chrome.runtime.onStartup?.addListener(toolbarIcon);
