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
  return {tabId:t.id,url,host,title:title || host,time:Number(t.lastAccessed) || 0};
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
const guest='https://chopswag.com/twisty/drip-cat.html';
let currentUrl='';
function publicSite(input) {
  const known={
    chopswag:'chopswag.com',lasttrick:'lasttrick.com',wikipedia:'en.wikipedia.org/wiki/Main_Page',
    doordash:'www.doordash.com',ubereats:'www.ubereats.com',grubhub:'www.grubhub.com',
    instacart:'www.instacart.com',safeway:'www.safeway.com',target:'www.target.com',
    costco:'www.costco.com',walmart:'www.walmart.com',wholefoods:'www.wholefoodsmarket.com',
    github:'github.com',youtube:'www.youtube.com',espn:'www.espn.com',nfl:'www.nfl.com'
  };
  const key=input.toLowerCase().replace(/ /g,'');
  const site=Object.hasOwn(known,key)?known[key]:input.replace(/^chop swag dot com$/i,'chopswag.com')
    .replace(/^([a-z0-9-]+) dot (com|org|net|io|edu)$/i,'$1.$2');
  return pickerURL(site);
}
function chopPlan(text){
  return {action:'chop',text,url:'https://chopswag.com/chopswag/index.html',
    hint:'Start Chop Swag · '+text+' level. You control the character. Try “Play Chop Swag on beach” to change the level.'};
}
function plan(){
  const address=selected||copyId?'':el('address').value.trim();
  let raw=el('task').value.trim();
  const namedSite=/^(?:(?:can|could|would|will) you )?(?:please )?(?:open|go to|visit|load|show me|go on|take me to) (.+?)(?:(?:, ?(?:(?:and )?then |and )?| (?:and then|and|then) )(.+))?$/i;
  const first=address.match(namedSite);
  let url=selected?.url||currentUrl||publicSite(first?.[1]||address);
  const context=/^https:\/\/(?:www\.)?chopswag\.com\/twisty\/(?:index\.html|drip-cat\.html)?$/.test(url)?'Twisty':'';
  if(currentUrl===guest){
    if(/^(?:take (?:over|control)|let me play)$/i.test(raw))return {url,action:'take'};
    if(/^(?:resume|continue|keep (?:going|playing)|you play)$/i.test(raw))return {url,action:'resume'};
    if(/^(?:stop|cancel|stop playing)$/i.test(raw))return {url,action:'stop'};
  }
  // Resolve short follow-ups from the chosen public game, never its page text.
  if(/^(?:please )?(?:play|start|play it|play this game|press play)[!.?]*$/i.test(raw)&&url?.startsWith('https://chopswag.com/')&&!context){
    const title=Object.entries(arcadeGames()).find(([,path])=>url==='https://chopswag.com/'+path)?.[0];
    if(title||url==='https://chopswag.com/')raw='play '+(title||'Chop Swag Game');
  }
  const race=raceIntent(raw||address,url?.startsWith('https://chopswag.com/daredevil-races/'));
  const input=raw||address;
  const level=input.trim().toLowerCase().replace(/[.!?]+$/,'').match(/^(?:(?:can|could|would) you )?(?:please )?(?:play|start|choose|pick|select|open) (?:(?:the )?(?:game )?chop ?swag(?: game)? (?:on |at |and (?:pick |choose |play )?)?)?(?:the )?(?:level )?(christmas|mine|space|jungle|forest|farm|island|beach|backyard|hogwarts|benparty|birthday)(?: level)?$/);
  if(level&&(!address||url)&&(/chop ?swag/i.test(input)||url?.startsWith('https://chopswag.com/')))
    return chopPlan(level[1]);
  const game=race?{action:'race',...race}:arcadeTask(input,context)||
    (Object.keys(arcadeGames()).some(title=>title.toLowerCase()===input.toLowerCase())&&arcadeTask('open '+input));
  if(game?.error)return game;
  if(game){
    if(raw&&address&&!url)
      return {error:'Clear the address or use a public site before launching a game.'};
    if(game.action==='race'){
      const {count,style,track,difficulty}=game;
      return {action:'race',url:'https://ransommccauley.com/#computer/race/'+[count,style,track,difficulty].join('/'),
        hint:'Watch Drip Cat drive '+count+' practice race'+(count===1?'':'s')+' in his Computer. No account or rewards.'};
    }
    if(['friends','invite'].includes(game.action)){
      const current=url?.startsWith('https://chopswag.com/')&&!url.endsWith('/drip-cat.html');
      return {url:current?url:game.url,action:game.action,hint:'Check online friends in Chop Swag. You choose the game and confirm any invitation.'};
    }
    if(game.playing&&game.name==='Chop Swag Game')return chopPlan('farm');
    if(game.action==='twisty')return {url:game.url,action:'twisty',count:game.count,
      hint:'Chop Swag · Twisty · '+game.count+' guest run'+(game.count===1?'':'s')+'. No saves or rewards.'};
    return {url:game.url,action:'focus',hint:'Open '+game.name+' on Chop Swag.'+(game.playing?' You’ll play this game yourself.':'')};
  }
  if(!raw&&first)raw=first[2]||'';
  // A user can follow a game or a shared page with a fresh site request.
  if(!address&&raw&&publicSite(raw)&&raw.includes('.')){
    url=publicSite(raw);raw='';
  }
  if(!address){
    const match=raw.match(namedSite);
    if(match&&publicSite(match[1])){
      url=publicSite(match[1]);raw=match[2]||'';
    }else if(!url&&publicSite(raw)){
      url=publicSite(raw);raw='';
    }
  }
  if(!url)return {error:'Enter a public HTTPS site without ? or #, or name a game like “Play Chopswag”.'};
  if(/^https:\/\/(?:www\.)?chopswag\.com\//.test(url)&&/^(?:please )?(?:find|look for|search for) /i.test(raw)){
    const found=arcadeTask('open chopswag.com and '+raw);
    if(found?.action==='game')return {url:found.url,action:'focus',hint:'Open '+found.name+' on Chop Swag.'};
  }
  const page=instruction(raw)?null:pageInstruction(raw);
  if(page)return {url,...page};
  // Never send an unparsed action chain as a literal search term.
  if(/\b(?:play|start)\b/i.test(raw)&&/\btwisty\b/i.test(raw))
    return {error:'Try “Play Twisty twice”. I can play the first level in guest practice.'};
  const parts=raw.replace(/find and highlight /gi,'find ').split(/\s*(?:,\s*(?:(?:and )?then )?|; ?| (?:and )?then | and (?=(?:scroll|go to|move|find|look for|highlight|search for|click|tap|press|play|open|buy|order|submit|send|pay)\b))/i);
  const steps=parts.map(s=>instruction(s.replace(/^and /i,'')));
  if(steps.length>4||steps.some((step,i)=>!step||(parts.length>1&&(!parts[i].trim()||step.action==='focus'))))
    return {error:'Try “Show controls” to choose something on this page, or “Play the game Chop Swag” to start a game.'};
  const [task,...next]=steps;
  if(!next.length)return {url,...task};
  return {url,...task,next,hint:steps.map((s,i)=>(i+1)+'. '+(s.action==='find'?'Find “'+s.text+'”':'Scroll '+s.action)).join('  ·  ')};
}
function destination() {
  const {url,hint,action}=plan();
  const practice=action==='race';
  const canUse=Number.isInteger(selected?.tabId)&&url===selected.url&&!practice;
  el('existingOption').hidden=!canUse;
  const existing=canUse&&el('existing').checked;
  el('groupOption').hidden=!!copyId||practice||existing;
  if(!copyId)el('launch').textContent=existing?'Use selected tab':practice?'Start practice race':'Open in new tab';
  el('access').hidden=!!copyId||practice;
  el('destination').textContent = url ? new URL(url).hostname : 'this site';
  const label=copyId&&url&&url!==currentUrl&&!hint?'New tab · '+new URL(url).hostname:'';
  el('plan').textContent=label||hint||'';
  el('plan').hidden=!el('plan').textContent;
  return url;
}
function choose(item,button) {
  if (busy || !ready) return;
  status();
  selected = item; last = button;el('existing').checked=true;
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

function pageInstruction(raw){
  const s=raw.trim().replace(/^(?:(?:hey )?drip ?cat[, ]+)?(?:(?:can|could|would|will) you )?(?:please )?/i,'')
    .replace(/(?: for me| please)?[.!?]*$/i,'').replace(/\s+/g,' ');
  const media=s.match(/^(play|pause|resume|mute|unmute|restart)(?: (?:the |this )?(?:video|audio|media|player))?$/i);
  if(media)return {action:'page',text:media[1].toLowerCase(),hint:'Control the visible media player.'};
  const list=s.match(/^(?:show|list|see|browse)(?: me)? (?:all |the )?(links|buttons|headings|controls)(?: on (?:this|the) page)?$/i);
  if(list)return {action:'page',text:list[1].toLowerCase(),hint:'Choose a page item to bring it into view.'};
  const item=s.match(/^(click(?: on)?|press|tap|focus|open|expand|collapse|go to|jump to) (?:the )?(.+?)(?: (?:button|link|section|heading))?$/i);
  if(!item||/[,;]/.test(item[2])||!item[2]||item[2].length>80||/[\p{C}@]|(?:\d[ -]*){6}|\b(?:then|and (?:buy|send|pay|click|open|invite))\b/iu.test(item[2]))return;
  const verb=item[1].toLowerCase();
  const op=['expand','collapse'].includes(verb)?verb:'target';
  return {action:'page',text:op+' '+item[2],hint:op==='target'?'Highlight “'+item[2]+'”. Review and activate it on the page.':'Change the matching expandable section.'};
}
function instruction(input) {
  const s = input.trim().replace(/\s+/g,' ')
    .replace(/^(?:(?:hey )?drip cat[, ]+)?(?:(?:can|could|would|will) you )?(?:please )?/i,'')
    .replace(/(?: for me| please)?[!.?]*$/i,'').trim();
  if (!s || /^(?:(?:just )?(?:open|show|focus|switch to)(?: (?:it|this|this tab|the tab))?|do nothing)$/i.test(s))
    return {action:'focus'};
  const direction = s.match(/^(?:(?:scroll|move|go|jump)(?: (?:the )?page)? )?(?:(?:all the way )?(?:to )?(?:the )?)(top|bottom|up|down)(?: (?:a bit|of (?:the )?page))?$/i);
  if (direction) return {action:direction[1].toLowerCase()};
  const match = s.match(/^(?:find(?: and highlight)?|highlight|search(?: the page)? for|look for|scroll to|show me|locate) (?:the (?:word|phrase) )?(.+?)(?: (?:on|in) (?:this|the) (?:tab|page))?$/i);
  if (!match) return;
  const text = match[1].replace(/^["'“‘](.+)["'”’]$/u,'$1').trim();
  if (!text || text.length>80 || /[\p{C}@]|(?:\d[ -]*){6}/u.test(text)) return;
  return {action:'find',text};
}
function outcome(code){
  const social={
    level_started:'Chop Swag started. You control the character.',
    active_game:'A game is already in progress. Exit the level first to choose another.',
    unavailable:'That control isn’t available right now. Check the page and try again.',
    choices:'Choose an item in the Drip Cat panel on the page.',
    highlighted:'Highlighted on the page. Review it before pressing Enter or clicking.',
    media_changed:'Media player updated.',
    section_changed:'Section updated.',
    sign_in:'Sign in to Chop Swag first, then ask again.',
    friends_unavailable:'I couldn’t check friends. Open the Chop Swag profile and try again.',
    offline:'No friends are online right now. No invitation sent.',
    online:'Online friends are marked Playing now.',
    choose_game:'Choose a multiplayer game to create a room, then select an online friend to send the invite.',
    no_eligible:'No online friend is available for a new invite. Try Refresh friends.',
    confirm_invite:'I highlighted an online friend. Select their name to send the invitation.'
  };
  if(Object.hasOwn(social,code))return social[code];
  if(code==='started')return 'Run 1 started. Watch Drip Cat play in your Chrome tab.';
  if(code==='playing')return 'Already playing. Choose Take control or Stop on the game.';
  if(code==='inactive')return 'No game is running. Say “Play again” to start.';
  if(code==='no_start')return 'Twisty didn’t confirm a start. Check the game tab or try “Play again”.';
  if(code==='stopped')return 'Twisty stopped.';
  if(code==='resumed')return 'Drip Cat is playing again.';
  if(code==='taken')return 'You have control.';
  if(code==='blocked')return 'That step isn’t available in this tab.';
  if(code==='not_found')return 'I couldn’t find that text on this page.';
  if(code==='interrupted')return 'Stopped when you took over.';
  if(code==='done')return 'Done. What should I do next?';
  return 'This connection ended. Close this window and open the picker again.';
}
chrome.runtime.onMessage?.addListener((m,sender)=>{
  if(sender.id!==chrome.runtime.id||sender.tab||m.type!=='runStatus'||!copyId||m.id!==copyId)return;
  const at='Run '+m.index+' of '+m.count;
  if(m.event==='progress')status(at+' · '+m.percent+'%');
  else if(m.event==='finish')status(m.index===m.count?
    'Finished '+m.count+(m.count===1?' run':' runs')+' · '+m.wins+' cleared. Say “Play again” for another run.':
    at+' finished at '+m.percent+'%.');
  else status(m.event==='paused'?'Paused. Say “Resume” to keep playing.':outcome(m.event));
});
function controlCopy(reply,url,hint) {
  currentUrl=url;
  copyId=reply.id;
  selected=null;snapshot=[];
  el('results').replaceChildren();
  for(const id of ['browse','enter','access','selected','back','groupOption'])el(id).hidden=true;
  el('connected').hidden=el('another').hidden=el('stop').hidden=false;
  el('close').setAttribute('aria-label','Close and stop sharing');
  document.querySelector('h1').textContent='Your Chrome tab';
  el('label').textContent=(reply.grouped?'🌈 ':'')+new URL(url).hostname;
  el('liveInfo').textContent='Use the cursor button on the page to return here. Closing this window stops sharing and leaves the tab open.';
  el('address').value='';
  if(reply.outcome!=='unavailable')el('task').value='';
  el('launch').textContent='Do it';
  setBusy(false);
  destination();
  status(hint&&reply.outcome==='done'&&hint.includes('yourself')?'Game opened. Your turn to play.':outcome(reply.outcome));
}
async function command(task){
  if(busy||!copyId)return;
  setBusy(true);
  status('Drip Cat is working…');
  try{
    const response=await chrome.runtime.sendMessage({type:'nativeAction',id:copyId,...task});
    if(task.action==='unshare'&&response?.ok){window.close();return}
    if(response?.ok&&response.outcome!=='unavailable')el('task').value='';
    destination();
    status(outcome(response?.outcome||(response?.ok?'done':response?.error)));
    if(response?.error==='expired'){
      el('command').hidden=el('stop').hidden=true;
      copyId=null;
    }
  }catch{status('Couldn’t connect to Chrome. Close the window and try again.')}
  finally{setBusy(false)}
}
async function anotherTab(){
  if(busy)return;
  setBusy(true);
  try{
    const result=await chrome.runtime.sendMessage({type:'chooseAnother'});
    if(!result?.ok){status('Reopen the picker from the toolbar.');return}
    copyId=null;currentUrl='';snapshot=[];selected=null;
    el('selected').replaceChildren();el('selected').title='';
    el('task').value=el('address').value='';
    el('setup').hidden=el('recent').hidden=el('another').hidden=el('stop').hidden=el('connected').hidden=true;
    el('start').hidden=el('browse').hidden=el('back').hidden=el('command').hidden=false;
    el('close').setAttribute('aria-label','Close picker');
    document.querySelector('h1').textContent='Open my tab';
    status('Previous tab disconnected. Choose another tab or open a new one.');
  }catch{status('Reopen the picker from the toolbar.')}
  finally{setBusy(false);el('showTabs').focus()}
}
el('another').onclick=anotherTab;
el('stop').onclick=()=>command({action:'unshare'});
async function launch(e) {
  e.preventDefault();
  if (busy || !ready) return;
  if(copyId&&/^(?:open my tabs|(?:choose|open|switch to) another tab|change tabs|switch tabs)[.!]?$/i.test(el('task').value.trim()))return anotherTab();
  const {url,hint,error,...task}=plan();
  if(error){status(error);return}
  destination();
  if(task.action==='race'){
    setBusy(true);
    try{
      const reply=await chrome.runtime.sendMessage({type:'race',url,previous:copyId});
      if(!reply?.ok){status('Reopen Drip Cat Tabs and try the race again.');return}
      el('task').value=el('address').value='';
      status('Use Take control or Stop in the race tab.');
    }catch{status('Chrome couldn’t open the race tab. Try again.')}
    finally{setBusy(false);destination()}
    return;
  }
  if(copyId&&currentUrl===url)return command(task);
  if(copyId)task.previous=copyId;
  const permission = {origins:[new URL(url).origin+'/*']};
  const existing=!el('existingOption').hidden&&el('existing').checked;
  if(existing)task.tabId=selected.tabId;
  const group=!existing&&el('rainbow').checked;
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
    status(existing?'Connecting to the selected tab…':'Opening your new tab…');
    const options={};
    if(!group)options.group=false;
    if(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)options.reduced=true;
    const reply = await chrome.runtime.sendMessage({type:'launch',url,...task,...options});
    if (reply?.ok) {
      launched = true;
      if(reply.native)controlCopy(reply,url,hint);else window.close();
    } else {
      if(reply?.error==='changed'){status('That tab changed or is already connected. Refresh your tab list or use a new copy.');return}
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
el('task').oninput = el('address').oninput = destination;
el('existing').onchange=destination;
el('back').onclick = back;
document.querySelectorAll('.chips button').forEach(button=>{
  button.onclick = () => {
    el('task').value = button.textContent==='Find text'?'Find ':button.textContent;
    destination();
    el('task').focus();
  };
});
// Suggest real destinations while typing, including games without a pilot.
for(const value of [...Object.keys(arcadeGames()).map(title=>'Play '+title),
    'Play the game Chop Swag', 'Play Chop Swag on beach', 'Show buttons', 'Show links', 'Show headings',
    'Pause video', 'Resume video', 'Mute audio', 'Unmute audio', 'Who is online?', 'Invite an online friend', 'Scroll down', 'Go to the top', 'Scroll to the bottom']){
  const option=document.createElement('option');
  option.value=value;
  el('taskIdeas').append(option);
}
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
    if(ready&&['invite','friends'].includes(reply.preset)){
      el('task').value=reply.preset==='invite'?'Invite an online friend':'Show online friends';
      choose(null,el('newTab'));
    }
    if(reply?.native)el('details').textContent='Choose an open tab or a copy. Keep this window open for follow-up tasks.';
  }
  catch { ready = false }
  if (!ready) status('Open the picker from the Drip Cat toolbar button.');
  setBusy(false);
})();
