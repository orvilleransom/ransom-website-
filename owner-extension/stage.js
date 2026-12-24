// This copy runs only in the extension's isolated world on the chosen document.
// No page messages, titles, search terms or page contents go to the controller.
(() => {
  const runtime=chrome.runtime, doc=document, origin=location.origin, url=location.href;
  if (window!==top || location.protocol!=='https:' || !doc.head || typeof operate!=='function') return;
  const lifetime=30*60*1000, deadline=Date.now()+lifetime;
  const session=new AbortController(), {signal}=session;
  let busy=false, timer;
  const host=doc.createElement('div');
  host.style.cssText='all:initial!important;position:fixed!important;top:64px!important;right:8px!important;z-index:2147483646!important;pointer-events:none!important;user-select:none!important';
  const root=host.attachShadow({mode:'closed'});
  const dock=doc.createElement('div');
  dock.style.cssText='display:flex;align-items:center;border-radius:26px;box-shadow:0 3px 12px #060e2a40,0 0 8px #28deff54;border:2px solid transparent;background:linear-gradient(#111226,#111226) padding-box,linear-gradient(115deg,#00ffe6,#4cc5ff,#f93bff) border-box;pointer-events:auto';
  root.append(dock);

  // Appending a temporary icon preserves every original favicon and its order.
  const path='M6 6L40 31L27 32L35 45L28 49L19 35L10 43Z';
  const icon=doc.createElement('link');
  icon.rel='icon';icon.type='image/svg+xml';icon.sizes='any';
  icon.href='data:image/svg+xml,'+encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-3 0 54 54" stroke-linejoin="round" fill="white">'+
    '<linearGradient id="tip"><stop stop-color="#00fff6"/><stop offset="1" stop-color="#f000ff"/></linearGradient>'+
    '<path d="'+path+'" stroke="#0d0e1f" stroke-width="10"/><path d="'+path+'" stroke="url(#tip)" stroke-width="7"/>'+
    '<path d="'+path+'" stroke="#0d0e1f" stroke-width="2"/></svg>');

  function button(label,type) {
    const b=doc.createElement('button');
    b.type='button';b.title=label;b.setAttribute('aria-label',label);
    b.style.cssText='all:unset;display:flex;align-items:center;justify-content:center;gap:5px;min-width:36px;height:36px;cursor:pointer;border-radius:22px;color:white;font:650 13px/1 system-ui,sans-serif';
    b.addEventListener('focus',()=>{b.style.outline='2px solid #09f5ff'});
    b.addEventListener('blur',()=>{b.style.outline=''});
    b.addEventListener('pointerenter',()=>{b.style.background='#ffffff1f'});
    b.addEventListener('pointerleave',()=>{b.style.background=''});
    b.addEventListener('click',e=>{
      if (!e.isTrusted || busy || !active()) return;
      e.stopPropagation();
      runtime.sendMessage({type}).catch(retire);
      if (type==='unshareCopy') retire();
    },{signal});
    dock.append(b);
    return b;
  }
  const back=button('Back to Drip Cat','returnToCat');
  const cursor=doc.createElementNS('http://www.w3.org/2000/svg','svg');
  cursor.setAttribute('viewBox','-3 0 54 54');cursor.setAttribute('width','22');cursor.setAttribute('height','22');
  cursor.setAttribute('aria-hidden','true');
  const arrow=doc.createElementNS(cursor.namespaceURI,'path');
  arrow.setAttribute('d',path);arrow.setAttribute('fill','white');arrow.setAttribute('stroke','#18faff');
  arrow.setAttribute('stroke-width','4');arrow.setAttribute('stroke-linejoin','round');
  cursor.append(arrow);
  const name=doc.createElement('span');name.textContent='Drip Cat';
  back.append(cursor,name);
  const stop=button('Stop sharing this tab','unshareCopy');
  stop.style.font='400 22px/1 system-ui,sans-serif';stop.style.color='#d9dcfa';stop.textContent='×';
  function layout() {
    name.hidden=innerWidth<560;
    back.style.padding=name.hidden?'0':'0 10px';
    for (const el of [back,stop]) el.style.height=el.style.minWidth=name.hidden?'44px':'36px';
  }
  layout();
  window.addEventListener('resize',layout,{signal});
  if(url==='https://chopswag.com/twisty/drip-cat.html'){
    // Leave Pause, Stop, Jump and Take control reachable at all sizes.
    host.style.setProperty('top','auto','important');
    host.style.setProperty('bottom','4px','important');
    host.style.setProperty('right','50%','important');
    host.style.setProperty('transform','translateX(50%)','important');
  }
  doc.documentElement.append(host);

  // Only ever exchange run events with Twisty's dedicated guest document.
  const guest=url==='https://chopswag.com/twisty/drip-cat.html';
  const channel='drip-twisty-v1';
  let game=null;
  function sendGame(type){
    if(game&&location.href===url)window.postMessage({channel,type,run:game.run,count:game.count},origin);
  }
  function report(event){
    const {index,count,percent,wins,auto}=game;
    runtime.sendMessage({type:'twistyStatus',event,index,count,percent,wins,auto}).catch(()=>{});
  }
  function settle(result,end=false){
    if(!game)return;
    clearTimeout(game.timer);
    game.reply?.(result);
    game.reply=null;
    if(end){game=null;icon.remove()}
  }
  function gameAction(action,count,respond){
    if(action==='twisty'){
      if(game){respond('playing');return}
      if(!Number.isInteger(count)||count<1||count>5||doc.hidden){respond('interrupted');return}
      game={run:crypto.randomUUID(),count,index:1,percent:0,wins:0,auto:true,phase:'hello'};
      doc.head.append(icon);
    }else if(!game){respond('inactive');return}
    if(game.reply){respond('interrupted');return}
    game.reply=respond;
    game.waiting=action;
    game.timer=setTimeout(()=>{
      if(action==='twisty'){
        sendGame('stop');
        settle('no_start',true);
      }else settle('interrupted');
    },5000);
    sendGame(action==='twisty'?'hello':action);
    return true;
  }
  if(guest)window.addEventListener('message',e=>{
    const m=e.data;
    if(!e.isTrusted||e.origin!==origin||e.source!==window||!game||
       m?.channel!==channel||m.run!==game.run||!active())return;
    const {type,index,percent,won}=m;
    if(type==='error'){report('no_start');settle('no_start',true);return}
    if(type==='stopped'){report(type);settle(type,true);return}
    if(type==='ready'&&game.phase==='hello'){
      if(doc.hidden){sendGame('stop');settle('interrupted',true);return}
      game.phase='start';sendGame('start');return;
    }
    if(type==='started'&&game.phase==='start'){
      game.phase='running';settle('started');return;
    }
    if(type==='taken'||type==='resumed'||type==='paused'){
      game.auto=type==='resumed';
      if(game.auto)doc.head.append(icon);else icon.remove();
      report(type);
      if(game.waiting==='twisty'&&game.phase!=='running')game.phase='running';
      settle(type==='paused'?'interrupted':type);
      return;
    }
    if(game.phase!=='running'||index!==game.index||!Number.isInteger(percent)||
       percent<game.percent||percent>100)return;
    if(type==='progress'){
      game.percent=percent;
      if(percent%3===0)report(type);
    }else if(type==='finish'&&typeof won==='boolean'&&won===(percent===100)){
      game.percent=percent;
      if(won)game.wins++;
      report(type);
      if(index===game.count)settle('inactive',true);
      else {game.index++;game.percent=0}
    }
  },{signal});

  function retire() {
    if (signal.aborted) return;
    if(game){sendGame('stop');settle('expired',true)}
    session.abort();clearTimeout(timer);icon.remove();host.remove();
    runtime.onMessage.removeListener(listen);
  }
  function active() {
    if (signal.aborted || !host.isConnected || location.href!==url || Date.now()>=deadline) {
      retire();return false;
    }
    return true;
  }
  // Keep presence, names and room details inside Chop Swag. Only open the
  // site's own panels and focus a choice. Never activate an invitation.
  async function friends(invite){
    const waitFor=async read=>{
      const until=Date.now()+10000;
      while(active()&&!doc.hidden&&Date.now()<until){
        const value=read();
        if(value)return value;
        await new Promise(resolve=>setTimeout(resolve,100));
      }
    };
    const launcher=await waitFor(()=>doc.querySelector('.arcade-account-circle:not([hidden])'));
    if(!launcher)return 'friends_unavailable';
    if(launcher.classList.contains('arcade-account-guest')){
      launcher.focus();
      return 'sign_in';
    }
    const show=screen=>window.dispatchEvent(new CustomEvent('arcade-open-account',{detail:screen}));
    const panel=()=>doc.querySelector('dialog.social-panel[open] .social-content');
    const inRoom=doc.querySelector('.arcade-room-open')?.textContent.includes('Room ');
    if(!invite||!inRoom){
      show('friends');
      const list=await waitFor(()=>panel()?.querySelector('h3')?.textContent==='Friends'&&panel());
      if(!list)return 'friends_unavailable';
      const online=[...list.querySelectorAll('.social-card > p')].find(p=>p.textContent.includes('Playing now'));
      if(!online)return 'offline';
      if(!invite){
        online.parentElement.querySelector('button')?.focus();
        return 'online';
      }
    }
    show('invite-friends');
    return await waitFor(()=>{
      const content=panel(), heading=content?.querySelector('h3')?.textContent;
      if(heading==='Pick a game'){
        const choices=[...content.querySelectorAll('.social-game-choices button')];
        const target=choices.find(b=>/chop ?swag(?: game)?$/i.test(b.textContent))||choices[0];
        if(!target)return 'friends_unavailable';
        // A trusted game choice creates the room through Chop Swag. Once
        // the room reports ready, continue to its eligible recipient list.
        target.addEventListener('click',event=>{
          if(!event.isTrusted||!active())return;
          const ready=()=>{
            if(active()&&!doc.hidden&&doc.querySelector('dialog.arcade-room[open] [data-code]')?.textContent)
              show('invite-friends');
          };
          window.addEventListener('arcade-room-change',ready,{once:true,signal});
          setTimeout(()=>window.removeEventListener('arcade-room-change',ready),15000);
        },{once:true,signal});
        target.focus();
        return 'choose_game';
      }
      if(heading?.startsWith('Invite to ')){
        const target=content.querySelector(':scope > button.social-primary:enabled:not([aria-disabled="true"])');
        if(!target)return 'no_eligible';
        target.focus();
        return 'confirm_invite';
      }
    })||'friends_unavailable';
  }

  function listen(m,sender,respond) {
    if (sender?.id!==runtime.id || sender.tab || !m) return;
    if (m.type==='retire') {retire();respond('retired');return}
    if (m.type!=='probe' && m.type!=='pilot') return;
    if (!active() || m.origin!==origin) {respond('expired');return}
    if (m.type==='probe') {respond('ready');return}
    const {action,text}=m;
    if(guest&&['twisty','take','resume','stop'].includes(action))return gameAction(action,m.count,respond);
    if(game){respond('playing');return}
    if(['invite','friends'].includes(action)&&origin==='https://chopswag.com'&&!guest){
      if(busy||doc.hidden){respond('interrupted');return}
      busy=true;
      friends(action==='invite').catch(()=>'friends_unavailable').then(result=>{
        busy=false;
        if(!active()){respond('expired');return}
        const message={
          sign_in:'Sign in to Chop Swag, then ask again.',
          friends_unavailable:'I couldn’t check friends. Try again from your profile.',
          offline:'No friends online. No invitation sent.',
          online:'Look for Playing now next to online friends.',
          choose_game:'Choose a multiplayer game, then an online friend.',
          no_eligible:'No new invites available. Try Refresh friends.',
          confirm_invite:'Select the highlighted friend to send an invitation.'
        }[result];
        const status=doc.querySelector('dialog.social-panel[open] .social-status');
        if(status&&!status.textContent)status.textContent=message;
        else {
          const notice=doc.createElement('div');
          notice.setAttribute('role','status');
          notice.style.cssText='max-width:240px;padding:10px;background:#111226;color:white;font:14px/1.4 system-ui;border-radius:12px';
          notice.textContent=message;root.append(notice);
          setTimeout(()=>notice.remove(),7000);
        }
        respond(result);
      });
      return true;
    }
    if (!['focus','up','down','top','bottom','find'].includes(action) ||
       (action==='find' && (typeof text!=='string' || !text.trim() || text.length>80 || /[\p{C}@]|(?:\d[ -]*){6}/u.test(text)))) {
      respond('expired');return;
    }
    if (busy || doc.hidden) {respond('interrupted');return}
    busy=true;
    dock.style.display='none';
    doc.head.append(icon);
    operate(origin,action,text,signal).then(result=>{
      respond(active()?result:'expired');
    }).catch(()=>respond('expired')).finally(()=>{
      icon.remove();busy=false;
      if (active()) dock.style.display='flex';
    });
    return true;
  }
  runtime.onMessage.addListener(listen);
  window.addEventListener('pagehide',retire,{signal});
  window.addEventListener('popstate',active,{signal});
  window.addEventListener('hashchange',active,{signal});
  window.navigation?.addEventListener('currententrychange',active,{signal});
  timer=setTimeout(()=>{
    runtime.sendMessage({type:'unshareCopy'}).catch(()=>{});
    retire();
  },lifetime);
})();
