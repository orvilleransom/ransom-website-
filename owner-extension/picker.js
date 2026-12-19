'use strict';
// Keep the open-tab snapshot in this extension window. Only the single
// approved URL and command go to the worker, never the site's page.
const el = id => document.getElementById(id);
const tabsPermission = {permissions:['tabs']};
let copyId;
let snapshot = [], selected = null, busy = false, ready = false, last = null;
function status(message='') {
  el('status').textContent = message;
  if (message) el('status').scrollIntoView({block:'nearest'});
}
function setBusy(value) {
  busy = value;
  el('browse').inert = el('setup').inert = value;
  el('showTabs').disabled = el('newTab').disabled = value || !ready;
  el('close').disabled = value;
}
function tabInfo(t) {
  if (t.incognito || t.pendingUrl || !/^https:\/\//i.test(t.url) || /[?#]/.test(t.url)) return;
  const url = pickerURL(t.url);
  if (!url) return;
  const host = new URL(url).hostname;
  const title = String(t.title || '').replace(/[\p{C}]/gu,'').trim().slice(0,160);
  return {url,host,title:title || host,time:Number(t.lastAccessed) || 0};
}
function tabLabel(item) {
  const tile = document.createElement('span'), copy = document.createElement('span');
  tile.className = 'tile';
  tile.textContent = item.host.replace(/^www\./,'')[0].toUpperCase();
  tile.setAttribute('aria-hidden','true');
  copy.className = 'copy';
  const label = document.createElement('b'), path = document.createElement('span');
  label.dir = 'auto';
  label.textContent = item.title;
  path.className = 'sub';
  path.textContent = item.url.slice('https://'.length);
  copy.append(label,path);
  return [tile,copy];
}
function draw() {
  const term = el('filter').value.trim().toLowerCase();
  const results = el('results');
  results.replaceChildren();
  for (const item of snapshot) {
    if (!(item.title+' '+item.url).toLowerCase().includes(term)) continue;
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'tab'; button.title = item.url;
    button.append(...tabLabel(item));
    if (item.time) {
      const badge = document.createElement('span');
      const age = Math.max(0,Math.floor((Date.now()-item.time)/60000));
      badge.className = 'arrow';
      badge.textContent = age<1?'Now':age<60?age+'m':age<1440?Math.floor(age/60)+'h':Math.floor(age/1440)+'d';
      button.append(badge);
    }
    button.onclick = () => choose(item,button);
    results.append(button);
  }
  el('empty').hidden = results.childElementCount > 0;
  el('empty').textContent = snapshot.length
    ? 'No matching tabs. Try another name.'
    : 'No public tabs to show. Open a new tab below.';
  results.hidden = !el('empty').hidden;
}
async function list() {
  if (busy || !ready) return;
  setBusy(true);
  status();
  try {
    if (!await chrome.permissions.request(tabsPermission)) {
      status('Tab access was declined. You can still enter a public website under New tab.');
      return;
    }
    let tabs;
    try {
      tabs = await chrome.tabs.query({windowType:'normal'});
    } finally {
      await chrome.permissions.remove(tabsPermission);
    }
    snapshot = tabs.map(tabInfo).filter(Boolean).sort((a,b)=>b.time-a.time);
    el('start').hidden = true;
    el('recent').hidden = false;
    el('filter').value = '';
    draw();
  } catch {
    status('Couldn’t load your tabs. Try again or enter a website under New tab.');
  } finally {
    setBusy(false);
    if (!el('recent').hidden) el('filter').focus();
  }
}
function destination() {
  const url = selected?.url || pickerURL(el('address').value.trim());
  el('destination').textContent = url ? new URL(url).hostname : 'this site';
  return url;
}
function choose(item,button) {
  if (busy || !ready) return;
  status();
  selected = item; last = button;
  el('browse').hidden = true;
  el('setup').hidden = false;
  el('enter').hidden = !!item;
  el('selected').hidden = !item;
  el('selected').replaceChildren(...(item ? tabLabel(item) : []));
  el('selected').title = item?.url || '';
  destination();
  el(item?'task':'address').focus();
}
function back() {
  if (busy) return;
  status();
  selected = null;
  el('setup').hidden = true;
  el('browse').hidden = false;
  last?.focus();
}

function instruction(input) {
  const s = input.trim().replace(/\s+/g,' ')
    .replace(/^(?:(?:hey )?drip cat[, ]+)?(?:(?:can|could|would|will) you )?(?:please )?/i,'')
    .replace(/(?: for me| please)?[!.?]*$/i,'').trim();
  if (!s || /^(?:(?:just )?(?:open|show|focus|switch to)(?: (?:it|this|this tab|the tab))?|do nothing)$/i.test(s))
    return {action:'focus'};
  const direction = s.match(/^(?:(?:scroll|move|go|jump)(?: (?:the )?page)? )?(?:(?:all the way )?(?:to )?(?:the )?)(top|bottom|up|down)(?: (?:a bit|of (?:the )?page))?$/i);
  if (direction) return {action:direction[1].toLowerCase()};
  const match = s.match(/^(?:find|highlight|search for|look for|scroll to) (?:the (?:word|phrase) )?(.+?)(?: (?:on|in) (?:this|the) (?:tab|page))?$/i);
  if (!match) return;
  const text = match[1].replace(/^["'“‘](.+)["'”’]$/u,'$1').trim();
  if (!text || text.length>80 || /[\p{C}@]|(?:\d[ -]*){6}/u.test(text)) return;
  return {action:'find',text};
}
function outcome(code){
  if(code==='not_found')return 'I couldn’t find that text on this page.';
  if(code==='interrupted')return 'Stopped when you took over.';
  if(code==='done')return 'Done. What should I do next?';
  return 'This connection ended. Close this window and open the picker again.';
}
function controlCopy(reply,url) {
  copyId=reply.id;
  selected=null;snapshot=[];
  el('results').replaceChildren();
  for(const id of ['browse','enter','access','selected','back','groupOption'])el(id).hidden=true;
  el('connected').hidden=el('stop').hidden=false;
  el('close').setAttribute('aria-label','Close and stop sharing');
  document.querySelector('h1').textContent='Your Chrome tab';
  el('label').textContent=(reply.grouped?'🌈 ':'')+new URL(url).hostname;
  el('liveInfo').textContent='Use the cursor button on the page to return here. Closing this window stops sharing and leaves the tab open.';
  el('address').value=el('task').value='';
  el('launch').textContent='Do it';
  setBusy(false);
  status(outcome(reply.outcome));
}
async function command(task){
  if(busy||!copyId)return;
  setBusy(true);
  status('Drip Cat is working…');
  try{
    const response=await chrome.runtime.sendMessage({type:'nativeAction',id:copyId,...task});
    if(task.action==='unshare'&&response?.ok){window.close();return}
    if(response?.ok)el('task').value='';
    status(outcome(response?.ok?'done':response?.error));
    if(response?.error==='expired'){
      el('command').hidden=el('stop').hidden=true;
      copyId=null;
    }
  }catch{status('Couldn’t connect to Chrome. Close the window and try again.')}
  finally{setBusy(false)}
}
el('stop').onclick=()=>command({action:'unshare'});
async function launch(e) {
  e.preventDefault();
  if (busy || !ready) return;
  const url = copyId?'':destination();
  if (!copyId&&!url) {
    el('address').focus();
    status('Use a public HTTPS address without private pages, ? or #.');
    return;
  }
  const task = instruction(el('task').value);
  if (!task) {
    el('task').focus();
    status('Try “Scroll down” or “Find pizza”. Use a short public phrase, or leave the task blank to open the page.');
    return;
  }
  if(copyId)return command(task);
  const permission = {origins:[new URL(url).origin+'/*']};
  const group=el('rainbow').checked;
  const request=group?{...permission,permissions:['tabGroups']}:permission;
  let granted = false, launched = false;
  setBusy(true);
  status();
  try {
    granted = await chrome.permissions.request(request);
    if (!granted) {
      status(group?'Access was declined. Uncheck the rainbow group to request only site access, or try again.':'Site access was declined. Choose another site or try again.');
      return;
    }
    status('Opening your new tab…');
    const options={};
    if(!group)options.group=false;
    if(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)options.reduced=true;
    const reply = await chrome.runtime.sendMessage({type:'launch',url,...task,...options});
    if (reply?.ok) {
      launched = true;
      if(reply.native)controlCopy(reply,url);else window.close();
    } else {
      status(reply?.error==='expired'||reply?.error==='missing'
        ? 'The connection ended. Reopen the picker from the Drip Cat toolbar button.'
        : 'Drip Cat couldn’t connect to that page. Try a different public website.');
    }
  } catch {
    status('Couldn’t connect. Reopen the picker from the Drip Cat toolbar button and try again.');
  } finally {
    if (!launched) {
      if (granted) await chrome.permissions.remove(permission).catch(()=>{});
      setBusy(false);
    }
  }
}
el('close').onclick = () => window.close();
el('showTabs').onclick = el('refresh').onclick = list;
el('filter').oninput = draw;
el('newTab').onclick = () => choose(null,el('newTab'));
el('address').oninput = destination;
el('back').onclick = back;
document.querySelectorAll('.chips button').forEach(button=>{
  button.onclick = () => {
    el('task').value = button.textContent==='Find text'?'Find ':button.textContent;
    el('task').focus();
  };
});
el('command').onsubmit = launch;
document.addEventListener('keydown',e=>{
  if (busy || e.key!=='Escape') return;
  if(copyId)window.close();
  else if (!el('setup').hidden) back();
  else if (!el('filter').value) window.close();
});
(async()=>{
  try {
    const reply=await chrome.runtime.sendMessage({type:'pickerReady'});
    ready=!!reply?.ok;
    if(reply?.native)el('details').textContent='Your original stays open. Keep this window open to give Drip Cat more tasks.';
  }
  catch { ready = false }
  if (!ready) status('Open the picker from the Drip Cat toolbar button.');
  setBusy(false);
})();
