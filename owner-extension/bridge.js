// Only the top-level site can use this bridge. The worker also checks the
// exact sender, document and tab. A frame cannot act as the user's computer.
if (window === top && ['https://ransommccauley.com','https://www.ransommccauley.com'].includes(location.origin)) {
  const channel = 'drip-tabs-v1';
  const post = data => window.postMessage({channel, ...data}, location.origin);
  const changed = () => post({type:'changed'});
  const register = () => chrome.runtime.sendMessage({type:'register'}).then(changed).catch(()=>{});
  chrome.runtime.onMessage.addListener((message,_sender,respond) => {
    if (message?.type === 'ping') respond(true);
    if (message?.type === 'changed') changed();
    if(message?.type==='copy')post({type:'copy',id:message.id,working:message.working,outcome:message.outcome});
  });
  register();
  addEventListener('pageshow', e => { if (e.persisted) register() });
  addEventListener('pagehide', () => chrome.runtime.sendMessage({type:'leave'}).catch(()=>{}));
  let gesture = false;
  const mark = e => { if (e.isTrusted) gesture = true };
  addEventListener('click',mark,true);
  addEventListener('keydown',mark,true);
  addEventListener('message', async event => {
    const m = event.data;
    if (event.source !== window || event.origin !== location.origin ||
        m?.channel !== channel || m.type !== 'command' ||
        typeof m.requestId !== 'string' || !m.requestId || m.requestId.length > 64) return;
    const reply = data => post({type:'reply',requestId:m.requestId,...data});
    const passive = ['list','disconnect','unshare'].includes(m.action);
    if (!passive && (!gesture || !document.hasFocus() || !navigator.userActivation.isActive)) {
      return reply({ok:false,error:'blocked',tabs:[]});
    }
    if (!passive) gesture = false;
    try {
      const {action,id,text} = m;
      reply(await chrome.runtime.sendMessage({type:'command',action,id,text}));
    } catch {
      reply({ok:false,error:'unavailable',tabs:[]});
    }
  });
}
