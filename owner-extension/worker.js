const sites = ['https://ransommccauley.com','https://www.ransommccauley.com'];
const fail = error => ({ok:false,error,tabs:[]});
const ok = {ok:true};
const connected = owner => chrome.tabs.sendMessage(owner.tab,{type:'ping'},{documentId:owner.doc}).catch(()=>false);
const notify = owner => chrome.tabs.sendMessage(owner.tab,{type:'changed'},{documentId:owner.doc}).catch(()=>{});
const scope = (owner, result) => ({
  ...result, tabs:owner.links.map(({id,origin}) => ({id,origin}))
});

// Serialize changes, including tab events. No URLs, page content or find
// terms are written to storage. Session storage is local to this browser run.
let pending = Promise.resolve();
function transaction(run) {
  const step = pending.then(async () => {
    const {owners=[]} = await chrome.storage.session.get('owners');
    const before = JSON.stringify(owners);
    for (const owner of owners) owner.links = owner.links.filter(x=>x.expires > Date.now());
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
    if (controller && owner.tab === tab) owners.splice(i,1);
    else if (owner.links.some(x=>x.tab === tab)) {
      owner.links = owner.links.filter(x=>x.tab !== tab);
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
      remove(owners,id,owner && !(await connected(owner)));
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

// Only the extension's own popup can enroll a tab. activeTab is granted when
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

// Runs in the isolated world of one explicitly shared, unchanged document.
// Find only highlights visible ordinary text and returns a yes/no result.
function operate(origin,action,text) {
  if (location.origin !== origin || window !== top) return 'expired';
  if (action === 'find') {
    const word = text.toLowerCase();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const index = node.data.toLowerCase().indexOf(word);
      if (index < 0) continue;
      const el = node.parentElement;
      if (!el || el.isContentEditable || el.closest('script,style,textarea,input,select,[hidden],[aria-hidden="true"],[role="textbox"]') ||
          !el.getClientRects().length || getComputedStyle(el).visibility !== 'visible') continue;
      const range = new Range();
      range.setStart(node,index);
      range.setEnd(node,Math.min(index+text.length,node.length));
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      el.scrollIntoView({block:'center'});
      return 'found';
    }
    return 'not_found';
  }
  if (action === 'top' || action === 'bottom') scrollTo(0,action==='top'?0:document.scrollingElement.scrollHeight);
  if (action === 'up' || action === 'down') scrollBy(0, Math.round(innerHeight*.8)*(action==='up'?-1:1));
  return 'ok';
}
async function command(owners,owner,m) {
  if (m.action === 'disconnect') {
    owner.links = [];
    return scope(owner,ok);
  }
  if (m.action === 'list') return scope(owner,ok);
  const link = owner.links.find(l=>l.id===m.id);
  if (!link) return scope(owner,fail('expired'));
  if (m.action === 'unshare') {remove(owners,link.tab,false);return scope(owner,ok)}
  if (!['focus','up','down','top','bottom','find'].includes(m.action)) return scope(owner,fail('blocked'));
  const text = m.action === 'find' ? m.text : '';
  if (m.action === 'find' && (typeof text !== 'string' || !text.trim() || text.length>80 || /[\p{C}@]|(?:\d[ -]*){6}/u.test(text))) {
    return scope(owner,fail('blocked'));
  }
  try {
    const [res] = await chrome.scripting.executeScript({
      target:{tabId:link.tab,documentIds:[link.doc]},func:operate,args:[link.origin,m.action,text]
    });
    if (!res || res.documentId !== link.doc || res.result === 'expired') throw Error();
    if (res.result === 'not_found') return scope(owner,{...fail('not_found'),found:false});
    await activate(link.tab);
    return scope(owner,res.result === 'found' ? {ok:true,found:true} : ok);
  } catch {
    remove(owners,link.tab,false);
    return scope(owner,fail('expired'));
  }
}

chrome.runtime.onMessage.addListener((m,sender,respond) => {
  if (sender.id !== chrome.runtime.id || !m) return;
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
