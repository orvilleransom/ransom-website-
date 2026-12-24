import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';

const html = readFileSync(new URL('../index.html', import.meta.url),'utf8');
const runtime = html.match(/<script id="ransom-microphone-runtime">([\s\S]*?)<\/script>/)[1];
const main = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].find(m=>m[1].includes("const widget = $('cat-widget')"))[1];
// Parse the inline artwork once. Each test gets its own document, storage and script context.
const template=new JSDOM(html).window.document.documentElement;
const tick = () => new Promise(resolve=>setImmediate(resolve));
const reply = (answer='Phobos and Deimos orbit Mars.') => {
  const sources=[{title:'Mars',url:'https://science.nasa.gov/mars/',read:true,excerpt:answer}];
  return new Response(JSON.stringify({result:{answer,provider:'Firecrawl',sources}})+'\n',
    {headers:{'Content-Type':'application/x-ndjson; charset=utf-8'}});
};

function browser(t,respond=()=>reply(),hash='',setup) {
  const dom=new JSDOM('<!doctype html>',{url:'https://ransommccauley.com/'+hash,runScripts:'outside-only',pretendToBeVisual:true});
  t.after(()=>dom.window.close());
  const w=dom.window, $=id=>w.document.getElementById(id), calls=[];
  w.document.documentElement.replaceWith(w.document.importNode(template,true));
  w.HTMLDialogElement.prototype.close=function(){this.open=false};
  w.HTMLElement.prototype.scrollIntoView=()=>{};
  w.matchMedia=query=>({matches:query.includes('prefers-reduced-motion')});
  Object.assign(w,{TextDecoder,TextEncoder,ReadableStream});
  w.fetch=async (url,init={})=>{
    calls.push({url,init});
    if(init.method==='POST')return respond();
    return Response.json({pass:'a'.repeat(64),expires:Date.now()+90000});
  };
  setup?.(w);
  w.eval(runtime);
  w.eval(main);
  const launch=()=>{$('dcComputer').click();$('deskBrowse').click()};
  const submit=(field,button,text)=>{
    $(field).value=text;
    $(field).dispatchEvent(new w.Event('input',{bubbles:true}));
    $(button).click();
  };
  if(!hash){
    $('cat-open').checked=true;
    $('cat-open').dispatchEvent(new w.Event('change'));
    launch();
  }
  return {w,$,calls,launch,tabs:()=>$('brTabs').querySelectorAll('[aria-pressed]'),
    go:text=>submit('brAddress','brGo',text),ask:text=>submit('brTask','brSend',text)};
}

test('The computer link and explicit browser requests open it while automatic chat searches stay inline',async t=>{
  const {$,calls}=browser(t,undefined,'#computer');
  const chat=text=>{$('cat-input').value=text;$('cat-send').click()};
  assert.equal($('dcBrowser').hidden,false);
  $('brClose').click();
  $('dcReturn').click();
  chat('Open your browser');
  assert.equal($('dcBrowser').hidden,false);
  $('brClose').click();
  assert.equal($('deskAuto').checked,true);
  $('dcReturn').click();
  assert.equal(calls.length,0);
  chat('Search the web for Mars moons');
  await tick();
  assert.equal($('dcBrowser').hidden,true);
  assert.match($('cat-log').textContent,/Phobos and Deimos/);
  assert.equal(calls.length,2);
  $('dcChatBrowser').click();
  assert.match($('brPage').textContent,/Phobos and Deimos/);
});

test('Browser hands control both ways and closes back to the desktop without going online',t=>{
  const {$,calls}=browser(t);
  const locked=()=>$('brAddress').disabled||$('brAddress').readOnly;
  assert.equal($('dcBrowser').hidden,false);
  assert.match($('brOwner').textContent,/Drip Cat has control/);
  assert.match($('brControl').textContent,/Take control/);
  assert.ok(locked());
  assert.ok($('brAddress').labels.length || $('brAddress').hasAttribute('aria-label'));
  $('brControl').click();
  assert.match($('brOwner').textContent,/You have control/);
  assert.equal(locked(),false);
  $('brControl').click();
  assert.match($('brOwner').textContent,/Drip Cat has control/);
  assert.ok(locked());
  $('brClose').click();
  assert.equal($('dcBrowser').hidden,true);
  assert.equal($('dcDesk').hidden,false);
  assert.equal(calls.length,0);
});

test('A manual search and its history survive switching tabs without another lookup',async t=>{
  const {$,calls,tabs,go}=browser(t);
  $('brControl').click();
  go('Mars moons');
  await tick();
  assert.match($('brPage').textContent,/Phobos and Deimos/);
  assert.equal(calls.length,2);
  assert.equal(JSON.parse(calls[1].init.body).query,'Mars moons');
  $('brNew').click();
  assert.equal(tabs().length,2);
  assert.equal(tabs()[1].getAttribute('aria-pressed'),'true');
  assert.doesNotMatch($('brPage').textContent,/Phobos and Deimos/);
  tabs()[0].click();
  assert.match($('brPage').textContent,/Phobos and Deimos/);
  $('brHome').click();
  assert.doesNotMatch($('brPage').textContent,/Phobos and Deimos/);
  $('brBack').click();
  assert.match($('brPage').textContent,/Phobos and Deimos/);
  $('brForward').click();
  assert.doesNotMatch($('brPage').textContent,/Phobos and Deimos/);
  assert.equal(calls.length,2);
});

test('Private prompts, internal hosts, forged origins and executable addresses stay local',async t=>{
  const {$,calls,go,w}=browser(t);
  $('brControl').click();
  for(const input of ['my password','http://localhost/','https://127.0.0.1/','https://nasa.gov.invalid/',
    'https://nasa.gov@invalid.example/','javascript:window.ran=1','data:text/html,test']){
    go(input);
    await tick();
    assert.equal(calls.length,0,input);
    for(const link of $('brPage').querySelectorAll('a[href],iframe[src]')){
      assert.doesNotMatch(link.href||link.src,/localhost|127\.0\.0\.1|invalid|javascript:|data:text/i);
    }
    assert.equal(w.ran,undefined);
  }
});

test('Taking control cancels Drip Cat and a late reply cannot overwrite the visitor’s next search',async t=>{
  const slow=Promise.withResolvers();
  let first=true;
  const {$,calls,ask,go}=browser(t,()=>{if(first){first=false;return slow.promise}return reply()});
  ask('Jupiter moons');
  await tick();
  assert.equal(calls.length,2);
  $('brControl').click();
  assert.equal(calls[1].init.signal.aborted,true);
  go('Mars moons');
  await tick();
  slow.resolve(reply('Ignored late answer'));
  await tick();
  assert.match($('brOwner').textContent,/You have control/);
  assert.match($('brPage').textContent,/Phobos and Deimos/);
  assert.doesNotMatch($('dcBrowser').textContent+$('cat-log').textContent,/Ignored late answer/);
});

for(const reset of ['new chat','account change']) {
  test('Starting '+reset+' cancels pending work and clears previous tabs and results',async t=>{
    const slow=Promise.withResolvers();
    let first=true;
    const {w,$,calls,launch,tabs,go}=browser(t,()=>{if(first){first=false;return reply()}return slow.promise});
    $('brControl').click();
    go('Mars moons');
    await tick();
    assert.match($('brPage').textContent,/Phobos and Deimos/);
    $('brNew').click();
    go('Saturn rings');
    await tick();
    assert.equal(calls.length,4);
    if(reset==='new chat')$('dcNew').click();
    else w.document.dispatchEvent(new w.CustomEvent('drip-account',{detail:'Two'}));
    await tick();
    assert.equal(calls[3].init.signal.aborted,true);
    launch();
    slow.resolve(reply('Ignored late answer'));
    await tick();
    assert.equal(tabs().length,1);
    assert.match($('brOwner').textContent,/Drip Cat has control/);
    assert.doesNotMatch($('dcBrowser').textContent+$('cat-log').textContent,/Phobos and Deimos|Ignored late answer/);
    assert.equal($('brAddress').value,'');
  });
}

test('Explicit page requests and handoff keep the same sandboxed website open',async t=>{
  const {$,ask,calls}=browser(t);
  ask('Open Mars on Wikipedia');
  const frame=$('brPage').querySelector('iframe');
  assert.equal(frame.src,'https://en.wikipedia.org/wiki/Mars');
  assert.equal(frame.getAttribute('sandbox'),'');
  assert.equal(frame.referrerPolicy,'no-referrer');
  assert.ok(frame.inert);
  $('brControl').click();
  assert.equal(frame.inert,false);
  assert.ok(frame.isConnected);
  $('brControl').click();
  assert.equal(frame.inert,true);
  assert.ok(frame.isConnected);
  $('brClose').click();
  assert.equal(frame.isConnected,false);
  assert.equal(calls.length,0);
});

test('A scoreboard uses only the league endpoint, links to the game, and can be saved',async t=>{
  const {$,w,ask}=browser(t);
  const fetches=[];
  const game={id:'401999111',date:new Date(Date.now()-3600000).toISOString(),
    status:{type:{state:'post',completed:true}},
    competitions:[{competitors:[{homeAway:'home',team:{displayName:'Cats'},score:'24'},
      {homeAway:'away',team:{displayName:'Dogs'},score:'17'}]}]};
  w.fetch=async(url,init)=>{fetches.push([url,init]);return Response.json({events:[game]})};
  ask('Resend nfl games');
  await tick();
  for(const [url,init] of fetches){
    assert.match(url,/^https:\/\/site\.api\.espn\.com\/apis\/site\/v2\/sports\/football\/nfl\/scoreboard(\?dates=\d{8})?$/);
    assert.equal(init.credentials,'omit');
  }
  assert.match($('brPage').textContent,/Recent NFL games/);
  assert.match($('brPage').textContent,/Cats/);
  $('brPage').querySelector('.brCard').click();
  assert.equal($('brPage').querySelector('a').href,'https://www.espn.com/nfl/game/_/gameId/401999111');
  $('brBack').click();
  Array.from($('brPage').querySelectorAll('button')).find(b=>b.textContent==='Save to notes').click();
  assert.match($('deskNotes').value,/Dogs 17, Cats 24/);
});

test('Both browser and server use the same scoreboard matching and validation',()=>{
  const pattern=/\/\* Begin score lookup \*\/[\s\S]*?\/\* End score lookup \*\//;
  const api=readFileSync(new URL('../server/research.mjs',import.meta.url),'utf8');
  assert.equal(main.match(pattern)[0],api.match(pattern)[0]);
});

function checkFrame(frame,url) {
  assert.ok(frame,'Expected an embedded website at '+url);
  assert.equal(frame.src,url);
  assert.ok(frame.hasAttribute('sandbox'));
  assert.equal(frame.referrerPolicy,'no-referrer');
  const flags=frame.getAttribute('sandbox').toLowerCase().split(/\s+/);
  assert.ok(!flags.some(flag=>/^allow-(forms|popups|top-navigation)/.test(flag)));
  return flags;
}

test('The full and short Chop Swag addresses load the interactive arcade in place',t=>{
  const {$,go,calls}=browser(t);
  $('brControl').click();
  for(const input of ['https://chopswag.com/','chopswag.com']){
    go(input);
    const frame=$('brPage').querySelector('iframe');
    assert.ok(checkFrame(frame,'https://chopswag.com/').includes('allow-scripts'));
    assert.equal(frame.inert,false);
    $('brHome').click();
  }
  assert.equal(calls.length,0);
});

test('Drip Cat opens the arcade by name and hands off the same page in both directions',t=>{
  const {$,ask,calls}=browser(t);
  ask('open chop swag');
  const frame=$('brPage').querySelector('iframe');
  checkFrame(frame,'https://chopswag.com/');
  assert.ok(frame.inert);
  for(const inert of [false,true]){
    $('brControl').click();
    assert.equal($('brPage').querySelector('iframe'),frame);
    assert.equal(frame.inert,inert);
  }
  assert.equal(calls.length,0);
});

test('The arcade shortcut and a chat command can open a site and a specific game',async t=>{
  const {$,calls}=browser(t);
  $('brChop').click();
  checkFrame($('brPage').querySelector('iframe'),'https://chopswag.com/');
  $('brChat').click();
  $('cat-input').value='Open Daredevil Race';
  $('cat-send').click();
  await tick();
  assert.equal($('dcBrowser').hidden,false);
  checkFrame($('brPage').querySelector('iframe'),'https://chopswag.com/daredevil-races/index.html');
  assert.equal(calls.length,0);
});

test('Public website paths are preserved and frame restrictions have a direct fallback',t=>{
  const {$,go,calls}=browser(t);
  $('brControl').click();
  for(const url of ['https://example.com/learn','https://www.nasa.gov/']){
    go(url);
    const frame=$('brPage').querySelector('iframe');
    if(url.includes('nasa.gov'))assert.equal(frame,null);
    if(frame){
      assert.ok(!checkFrame(frame,url).includes('allow-same-origin'));
    }else{
      const link=Array.from($('dcBrowser').querySelectorAll('a[href]')).find(a=>a.href===url);
      assert.ok(link,'Expected a direct link for '+url);
      assert.equal(link.target,'_blank');
      assert.ok(link.relList.contains('noreferrer'));
    }
  }
  assert.equal(calls.length,0);
});

test('Private addresses, credentials and executable URLs are never opened or searched',async t=>{
  const {$,go,calls,w}=browser(t);
  $('brControl').click();
  for(const input of ['https://printer.local/','https://books.test/','https://192.168.1.20/',
    'https://[::1]/','https://intranet/','https://user:demo@example.com/',
    'https://example.com/login?code=demo','javascript:window.invalidNavigation=true']){
    go(input);
    await tick();
    assert.equal(calls.length,0,input);
    assert.equal($('brPage').querySelector('iframe, a[href]'),null,input);
  }
  assert.equal(w.invalidNavigation,undefined);
});

test('The website menu filters real games and keeps the selected game through expand and restore',t=>{
  const {$,w,calls,tabs}=browser(t,undefined,'#computer/websites');
  const filter=$('brFilter'), bar=()=>$('brPage').querySelector('.brBar');
  const links=$('brPage').querySelectorAll('.brList a');
  assert.ok(Array.from(links).some(a=>a.href==='https://www.youtube.com/'&&a.target==='_blank'));
  filter.value='sneak';
  filter.dispatchEvent(new w.Event('input'));
  const games=$('brPage').querySelectorAll('.brList button');
  assert.equal(games.length,1);
  games[0].click();
  const frame=$('brPage').querySelector('iframe');
  const flags=checkFrame(frame,'https://chopswag.com/sneak-attack/index.html');
  assert.ok(flags.includes('allow-same-origin'));
  assert.ok(frame.hasAttribute('credentialless'));
  assert.equal(frame.inert,false);
  tabs()[0].click();
  bar().querySelector('[aria-pressed=false]').click();
  assert.ok($('dcBrowser').classList.contains('brExpanded'));
  bar().querySelector('[aria-pressed=true]').click();
  assert.equal($('brPage').querySelector('iframe'),frame);
  $('brBack').click();
  assert.equal($('brFilter').value,'sneak');
  assert.equal(calls.length,0);
});

test('Arcade deep link and spoken game requests navigate directly without a search provider',t=>{
  const {$,ask,calls}=browser(t,undefined,'#computer/chopswag');
  const frame=()=>$('brPage').querySelector('iframe');
  checkFrame(frame(),'https://chopswag.com/');
  assert.equal(frame().inert,false);
  $('brControl').click();
  for(const [request,path] of [['Open Chop Swag dot com',''],['Open the website chopswag.com',''],
    ['Play Sneak Attack on Chop Swag','sneak-attack/index.html'],['Open The Goos','goo-grab/index.html']]){
    ask(request);
    checkFrame(frame(),'https://chopswag.com/'+path);
    assert.equal(frame().inert,true);
  }
  assert.equal(calls.length,0);
});

test('Other public sites never inherit the arcade storage permission or send a chat to a provider',t=>{
  const {$,go,calls}=browser(t);
  $('brControl').click();
  for(const host of ['chopswag.com.example.org','play.chopswag.com','example.com']){
    const url='https://'+host+'/public?id=1#level';
    go(url);
    assert.deepEqual(checkFrame($('brPage').querySelector('iframe'),url),['allow-scripts']);
  }
  assert.equal(calls.length,0);
});

test('Direct web form opens the requested address, and an external-only site has a one-click fallback',t=>{
  const {$,calls,w}=browser(t);
  $('brClose').click();
  $('deskQuery').value='https://chopswag.com/';
  $('deskGo').click();
  checkFrame($('brPage').querySelector('iframe'),'https://chopswag.com/');
  const opened=[];
  Object.defineProperty(w.navigator,'userActivation',{value:{isActive:true}});
  w.open=(...args)=>opened.push(args);
  $('brControl').click();
  $('brAddress').value='Open YouTube';
  $('brGo').click();
  assert.equal($('brPage').querySelector('iframe'),null);
  assert.deepEqual(opened,[['https://www.youtube.com/','_blank','noopener,noreferrer']]);
  assert.equal($('brPage').querySelector('a').href,'https://www.youtube.com/');
  assert.equal(calls.length,0);
});

async function sendChat($,text){
  assert.equal($('cat-log').hidden,false);
  $('cat-input').value=text;
  $('cat-send').click();
  await tick();
}

test('Normal chat opens sites in separate tabs and a chat button revisits the right tab',async t=>{
  const {$,tabs,calls}=browser(t,undefined,'#drip-cat');
  const frame=()=>$('brPage').querySelector('iframe');
  await sendChat($,'Open Chop Swag');
  assert.equal($('dcBrowser').hidden,false);
  assert.equal(tabs().length,1);
  checkFrame(frame(),'https://chopswag.com/');
  $('brChat').click();
  assert.equal($('dcBrowser').hidden,true);
  await sendChat($,'Open Last Trick');
  assert.equal(tabs().length,2);
  checkFrame(frame(),'https://lasttrick.com/');
  $('brChat').click();
  const buttons=$('cat-log').querySelectorAll('button.dcOpenSite');
  assert.equal(buttons.length,2);
  buttons[0].click();
  assert.equal($('dcBrowser').hidden,false);
  assert.equal(tabs().length,2);
  checkFrame(frame(),'https://chopswag.com/');
  tabs()[1].click();
  checkFrame(frame(),'https://lasttrick.com/');
  assert.equal(calls.length,0);
});

test('Recent chats restore their own browser tabs while a new chat or account starts empty',async t=>{
  const {$,w,launch,tabs,calls}=browser(t,undefined,'#drip-cat');
  const emptyBrowser=()=>{
    launch();
    assert.equal(tabs().length,1);
    assert.equal($('brAddress').value,'');
    assert.equal($('brPage').querySelector('iframe'),null);
  };
  await sendChat($,'Open Chop Swag');
  $('brChat').click();
  await sendChat($,'Open Last Trick');
  $('brChat').click();
  $('dcNew').click();
  assert.equal($('cat-log').querySelector('.dcOpenSite'),null);
  emptyBrowser();
  $('brChat').click();
  $('dcMenu').click();
  const recent=$('dcList').querySelector('div > button:first-child');
  assert.ok(recent);
  assert.match(recent.textContent,/Chop Swag/i);
  recent.click();
  assert.equal($('cat-log').querySelectorAll('button.dcOpenSite').length,2);
  launch();
  assert.equal(tabs().length,2);
  checkFrame($('brPage').querySelector('iframe'),'https://lasttrick.com/');
  tabs()[0].click();
  checkFrame($('brPage').querySelector('iframe'),'https://chopswag.com/');
  w.document.dispatchEvent(new w.CustomEvent('drip-account',{detail:'Two'}));
  await tick();
  assert.equal($('cat-log').querySelector('.dcOpenSite'),null);
  assert.doesNotMatch($('dcList').textContent,/Chop Swag|Last Trick/i);
  emptyBrowser();
  assert.equal(calls.length,0);
});

test('A research answer offers multiple in-chat site buttons and opens a Wikipedia source without another search',async t=>{
  const sources=['Phobos_(moon)','Deimos_(moon)'].map(title=>({
    title,url:'https://en.wikipedia.org/wiki/'+title,read:true,excerpt:'A moon of Mars.'
  }));
  const result={provider:'Wikipedia',answer:'Phobos and Deimos orbit Mars.',sources};
  const {$,calls}=browser(t,()=>new Response(JSON.stringify({result})+'\n'),'#drip-cat');
  $('dcComputer').click();
  assert.equal($('deskAuto').checked,true);
  $('dcReturn').click();
  await sendChat($,'Search the web for Mars moons');
  assert.equal(calls.length,2);
  assert.equal($('dcBrowser').hidden,true);
  const buttons=$('cat-log').querySelectorAll('button.dcOpenSite');
  assert.equal(buttons.length,2);
  const details=buttons[0].closest('details');
  if(details&&!details.open)details.querySelector('summary').click();
  buttons[0].click();
  assert.equal($('dcBrowser').hidden,false);
  checkFrame($('brPage').querySelector('iframe'),sources[0].url);
  assert.equal(calls.length,2);
});

test('A one-time chat search keeps the answer in chat and restores its results without fetching again',async t=>{
  const {$,calls,tabs}=browser(t,undefined,'#drip-cat');
  $('dcWebSearch').click();
  await sendChat($,'How many moons does Mars have?');
  assert.equal($('dcWebSearch').getAttribute('aria-pressed'),'false');
  assert.equal($('dcBrowser').hidden,true);
  assert.equal($('cat-log').hidden,false);
  assert.match($('cat-log').textContent,/Phobos and Deimos/);
  assert.equal($('dcTabCount').textContent,'1');
  assert.equal(calls.length,2);
  $('dcNew').click();
  $('dcChatBrowser').click();
  $('brRecent').click();
  const row=$('brSavedList').querySelector('button');
  assert.match(row.textContent,/Mars/);
  row.click();
  assert.equal($('brSaved').hidden,true);
  assert.equal(tabs().length,1);
  assert.match($('brPage').textContent,/Phobos and Deimos/);
  assert.equal(calls.length,2);
});

test('A private prompt stays in chat and changing chats cancels unfinished web searches',async t=>{
  const pending=Promise.withResolvers();
  const {$,calls}=browser(t,()=>pending.promise,'#drip-cat');
  $('dcWebSearch').click();
  await sendChat($,'What is my password?');
  assert.equal(calls.length,0);
  assert.equal($('cat-input').value,'What is my password?');
  await sendChat($,'Find facts about Saturn');
  assert.equal(calls.length,2);
  $('dcNew').click();
  assert.equal(calls[1].init.signal.aborted,true);
  pending.resolve(reply('Late search text'));
  await tick();
  assert.equal($('cat-input').readOnly,false);
  assert.equal($('dcWebSearch').getAttribute('aria-pressed'),'false');
  assert.doesNotMatch($('cat-log').textContent,/Late search text/);
  assert.equal($('dcList').querySelector('.dcResume'),null);
});

test('Live pages survive tab switches and chat, and closing a tab removes its saved page',async t=>{
  const {$,tabs,launch}=browser(t,undefined,'#drip-cat');
  await sendChat($,'Open Chop Swag');
  const first=$('brPage').querySelector('iframe');
  $('brChat').click();
  await sendChat($,'Open Last Trick');
  const second=$('brPage').querySelector('iframe');
  tabs()[0].click();
  assert.equal($('brPage').querySelector('iframe'),first);
  assert.equal(second.inert,true);
  tabs()[1].nextElementSibling.click();
  assert.equal(second.isConnected,false);
  assert.equal($('brPage').querySelector('iframe'),first);
  $('brChat').click();
  $('dcNew').click();
  assert.equal(first.isConnected,false);
  $('dcList').querySelector('div > button:first-child').click();
  launch();
  assert.equal(tabs().length,1);
  checkFrame($('brPage').querySelector('iframe'),'https://chopswag.com/');
});

test('Ordinary on-device game answers offer a website action without needing a web search',async t=>{
  const {$,calls}=browser(t,undefined,'#drip-cat');
  await sendChat($,'What is Last Trick?');
  const launch=$('cat-log').querySelector('button.dcOpenSite');
  assert.match(launch.textContent,/Last Trick/);
  launch.click();
  checkFrame($('brPage').querySelector('iframe'),'https://lasttrick.com/');
  assert.equal(calls.length,0);
});

test('An ordinary chat with a website can be found in the browser and opened by a follow-up',async t=>{
  const {$,calls,tabs}=browser(t,undefined,'#drip-cat');
  await sendChat($,'What is Last Trick?');
  $('dcNew').click();
  await sendChat($,'Show recent chats');
  const recent=$('brSavedList').querySelector('button');
  assert.match(recent.textContent,/Last Trick/);
  recent.click();
  checkFrame($('brPage').querySelector('iframe'),'https://lasttrick.com/');
  $('brChat').click();
  await sendChat($,'Open that website');
  assert.equal(tabs().length,1);
  checkFrame($('brPage').querySelector('iframe'),'https://lasttrick.com/');
  assert.equal(calls.length,0);
});

test('ESA results open the full page separately and keep the source excerpt in the chat',async t=>{
  const source={title:'Mars moons',url:'https://www.esa.int/media/ten-things-you-did-not-know-about-mars-10-moons',read:true,excerpt:'Two satellites orbit Mars.'};
  const {$,w,calls}=browser(t,()=>new Response(JSON.stringify({result:{answer:'Two moons.',sources:[source]}})+'\n'),'#drip-cat');
  $('dcWebSearch').click();
  await sendChat($,'How many moons does Mars have?');
  const card=$('cat-log').querySelector('button.dcOpenSite');
  assert.match(card.textContent,/Open in a new tab/);
  const opened=[];
  Object.defineProperty(w.navigator,'userActivation',{value:{isActive:true}});
  w.open=(...args)=>opened.push(args);
  card.click();
  assert.deepEqual(opened,[[source.url,'_blank','noopener,noreferrer']]);
  assert.equal($('brPage').querySelector('iframe'),null);
  assert.match($('brPage').textContent,/Two satellites/);
  $('brChat').click();
  assert.match($('cat-log').textContent,/Two satellites/);
  assert.equal(calls.length,2);
});

test('Handoff asks for a task on the current page and opens the requested game directly',async t=>{
  const {$,w,ask,calls}=browser(t,undefined,'#computer/chopswag');
  const frame=$('brPage').querySelector('iframe');
  $('brControl').click();
  assert.match($('brOwner').textContent,/Drip Cat has control/);
  assert.equal($('brPage').querySelector('iframe'),frame);
  assert.equal(frame.inert,true);
  assert.ok($('brTaskPrompt'));
  assert.equal($('brTaskPrompt').closest('[hidden]'),null);
  assert.match($('brTaskPrompt').textContent,/what (?:should|can|would you like) (?:I|me to|Drip Cat) do/i);
  assert.equal(w.document.activeElement,$('brTask'));
  assert.equal($('brSend').textContent.trim(),'Do it');
  assert.equal(calls.length,0);
  ask('Open Daredevil Race');
  await tick();
  checkFrame($('brPage').querySelector('iframe'),'https://chopswag.com/daredevil-races/index.html');
  assert.ok($('brTaskPrompt').closest('[hidden]'));
  assert.equal(calls.length,0);
});

test('Handoff can be cancelled before sending a task without changing the live page',async t=>{
  const {$,w,calls,tabs}=browser(t,undefined,'#computer/chopswag');
  const frame=$('brPage').querySelector('iframe');
  $('brControl').click();
  $('brTask').value='Open Last Trick';
  $('brTask').dispatchEvent(new w.Event('input',{bubbles:true}));
  $('brControl').click();
  await tick();
  assert.match($('brOwner').textContent,/You have control/);
  assert.equal($('brPage').querySelector('iframe'),frame);
  assert.equal(frame.inert,false);
  assert.equal(tabs().length,1);
  assert.ok($('brTaskPrompt').closest('[hidden]'));
  assert.equal(calls.length,0);
});

test('Handoff opens a new tab and switches back by number without refreshing the arcade',async t=>{
  const {$,ask,calls,tabs}=browser(t,undefined,'#computer/chopswag');
  const frame=$('brPage').querySelector('iframe');
  $('brControl').click();
  ask('Open a new tab');
  await tick();
  assert.equal(tabs().length,2);
  assert.equal(tabs()[1].getAttribute('aria-pressed'),'true');
  assert.equal($('brAddress').value,'');
  assert.ok(frame.isConnected);
  if(!$('brAddress').readOnly)$('brControl').click();
  ask('Switch to tab 1');
  await tick();
  assert.equal(tabs()[0].getAttribute('aria-pressed'),'true');
  assert.equal($('brPage').querySelector('iframe'),frame);
  assert.equal(calls.length,0);
});

test('Handoff uses back and forward history in the selected tab without searching',async t=>{
  const {$,go,ask,tabs,calls}=browser(t,undefined,'#computer/chopswag');
  go('lasttrick.com');
  for(const [request,url] of [['Go back','https://chopswag.com/'],['Go forward','https://lasttrick.com/']]){
    if(!$('brAddress').readOnly)$('brControl').click();
    ask(request);
    await tick();
    checkFrame($('brPage').querySelector('iframe'),url);
    assert.equal(tabs().length,1);
  }
  assert.equal(calls.length,0);
});

test('Handoff opens the requested result from the displayed search without submitting another query',async t=>{
  const sources=['Phobos_(moon)','Deimos_(moon)'].map(title=>({
    title,url:'https://en.wikipedia.org/wiki/'+title,read:true,excerpt:'A moon of Mars.'
  }));
  const result={provider:'Wikipedia',answer:'Phobos and Deimos orbit Mars.',sources};
  const {$,go,ask,calls}=browser(t,()=>new Response(JSON.stringify({result})+'\n'));
  $('brControl').click();
  go('Mars moons');
  await tick();
  assert.equal(calls.length,2);
  assert.match($('brPage').textContent,/Deimos/);
  $('brControl').click();
  ask('Open the second result');
  await tick();
  checkFrame($('brPage').querySelector('iframe'),sources[1].url);
  assert.equal(calls.length,2);
});

test('Handoff keeps unsupported site actions local and tells the visitor to take control',async t=>{
  const {$,ask,calls}=browser(t,undefined,'#computer/chopswag');
  const frame=$('brPage').querySelector('iframe');
  $('brControl').click();
  ask('Click the login button');
  await tick();
  assert.equal(calls.length,0);
  assert.equal($('brPage').querySelector('iframe'),frame);
  assert.match($('brStatus').textContent,/take control/i);
  assert.doesNotMatch($('brStatus').textContent,/\b(?:done|clicked|successfully|signed in|logged in)\b/i);
});

const testContact=['demo-contact','example.invalid'].join('@');
function setContact(w,contact=testContact){
  w.document.querySelector('meta[name="drip-cat-contact"]').content=contact;
}

test('Email shortcut opens a configured contact and copies only after a visitor asks',async t=>{
  const copied=[];
  const {$,calls}=browser(t,undefined,'#computer/email',w=>{
    setContact(w);
    Object.defineProperty(w.navigator,'clipboard',{value:{writeText:async value=>copied.push(value)}});
  });
  assert.equal($('dcDesk').hidden,false);
  assert.equal($('deskMail').getAttribute('aria-pressed'),'true');
  assert.equal($('deskEmail').closest('[hidden]'),null);
  assert.equal($('deskEmailAddress').textContent,testContact);
  assert.equal($('deskWrite').getAttribute('href'),'mailto:'+testContact);
  assert.deepEqual(copied,[]);
  $('deskCopy').click();
  await tick();
  assert.deepEqual(copied,[testContact]);
  assert.match($('deskCopyStatus').textContent,/copied/i);
  assert.equal(calls.length,0);
});

test('Email requests from chat and a browser task open the contact locally without sending mail',async t=>{
  const {$,calls,ask}=browser(t,undefined,'#drip-cat',setContact);
  let opened=0;
  $('deskWrite').addEventListener('click',e=>{e.preventDefault();opened++});
  await sendChat($,'What is your email address?');
  assert.equal($('deskEmail').closest('[hidden]'),null);
  assert.equal($('deskEmailAddress').textContent,testContact);
  $('deskWeb').click();
  $('deskBrowse').click();
  ask('Show your email');
  await tick();
  assert.equal($('dcBrowser').hidden,true);
  assert.equal($('deskEmail').closest('[hidden]'),null);
  assert.equal(opened,0);
  assert.equal(calls.length,0);
});

test('Email rejects contact metadata that tries to attach extra mail headers',async t=>{
  const {$,calls}=browser(t,undefined,'#drip-cat',w=>setContact(w,testContact+'?bcc='+testContact));
  await sendChat($,'Open email');
  assert.equal($('deskMailActions').hidden,true);
  assert.equal($('deskWrite').hasAttribute('href'),false);
  assert.ok(!$('deskEmailAddress').textContent.includes(testContact));
  assert.equal(calls.length,0);
});

function voiceHandoff(t){
  const sessions=[];
  const app=browser(t,undefined,'#computer/chopswag',w=>{
    class Speech {
      static async available(){return 'available'}
      start(){sessions.push(this);this.onstart()}
      abort(){this.aborted=true;this.onend()}
      say(transcript){this.onresult({results:[{0:{transcript},isFinal:true}]})}
    }
    Speech.prototype.processLocally=false;
    w.SpeechRecognition=Speech;
  });
  app.$('brControl').click();
  app.$('brMic').click();
  return {...app,sessions}
}

test('Task voice fills an editable instruction and waits for Do it before navigating',async t=>{
  const {$,calls,sessions,tabs}=voiceHandoff(t);
  const frame=$('brPage').querySelector('iframe');
  await tick();
  assert.equal(sessions[0].processLocally,true);
  sessions[0].say('Open Last Trick');
  await tick();
  assert.equal(sessions[0].aborted,true);
  assert.equal($('brTask').value,'Open Last Trick');
  assert.equal($('brTask').readOnly,false);
  assert.equal($('brPage').querySelector('iframe'),frame);
  assert.equal(tabs().length,1);
  assert.equal(calls.length,0);
  $('brTask').value='Open Daredevil Race';
  $('brSend').click();
  await tick();
  checkFrame($('brPage').querySelector('iframe'),'https://chopswag.com/daredevil-races/index.html');
  assert.equal(calls.length,0);
});

test('Task voice stops on take control and ignores a late transcript',async t=>{
  const {$,calls,sessions}=voiceHandoff(t);
  const frame=$('brPage').querySelector('iframe');
  await tick();
  assert.equal($('brMic').getAttribute('aria-pressed'),'true');
  $('brControl').click();
  assert.equal(sessions[0].aborted,true);
  sessions[0].say('Open Last Trick');
  await tick();
  assert.equal($('brMic').getAttribute('aria-pressed'),'false');
  assert.equal($('brTask').value,'');
  assert.equal($('brPage').querySelector('iframe'),frame);
  assert.equal(frame.inert,false);
  assert.equal(calls.length,0);
});

function movieApp(t,hash='#drip-cat',fail=false){
  let plays=0;
  const app=browser(t,undefined,hash,w=>{
    w.matchMedia=()=>({matches:false});
    w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
    const video=w.document.getElementById('deskFilm');
    video.canPlayType=()=>'probably';
    video.play=async()=>{plays++;if(fail)throw new Error('Playback blocked')};
    video.pause=()=>{};
  });
  return {...app,plays:()=>plays};
}

test('Entering the computer from chat shows the bundled movie, with skip and no repeat between apps',t=>{
  const {$,w,plays,calls}=movieApp(t);
  const intro=$('deskBoot'),video=$('deskFilm');
  assert.equal(plays(),0);
  $('dcComputer').click();
  assert.equal(intro.open,true);
  assert.ok(video.src.startsWith('data:video/mp4;base64,'));
  assert.equal(video.muted,true);
  assert.equal(video.playsInline,true);
  $('deskSkip').click();
  assert.equal(intro.open,false);
  assert.equal($('dcDesk').hidden,false);
  $('deskPad').click();$('deskWeb').click();$('deskBrowse').click();
  assert.equal(plays(),1);
  $('brChat').click();$('dcChatBrowser').click();
  assert.equal(plays(),2);
  video.dispatchEvent(new w.Event('ended'));
  assert.equal(intro.open,false);
  assert.equal($('dcBrowser').hidden,false);
  assert.equal(calls.length,0);
});

test('Blocked video playback, reduced motion and direct links keep the destination accessible',async t=>{
  const blocked=movieApp(t,'#drip-cat',true);
  blocked.$('dcChatBrowser').click();
  await tick();
  assert.equal(blocked.plays(),1);
  assert.equal(blocked.$('deskBoot').open,false);
  assert.equal(blocked.$('dcBrowser').hidden,false);
  const reduced=movieApp(t);
  reduced.w.matchMedia=()=>({matches:true});
  reduced.$('dcComputer').click();
  assert.equal(reduced.plays(),0);
  assert.equal(reduced.$('dcDesk').hidden,false);
  const direct=movieApp(t,'#computer/chopswag');
  assert.equal(direct.plays(),0);
  assert.equal(direct.$('dcBrowser').hidden,false);
});

test('The mouse follows Drip Cat and vanishes immediately on takeover, recent chats and close',async t=>{
  const {$,w,ask}=browser(t,undefined,'#computer',win=>{
    win.HTMLElement.prototype.getBoundingClientRect=function(){
      return {left:this.id==='brTask'?40:100,bottom:220,width:100,height:40};
    };
  });
  const paint=()=>new Promise(resolve=>w.requestAnimationFrame(resolve));
  const mouse=$('deskPointer');
  await paint();
  assert.equal(mouse.hidden,false);
  assert.ok(mouse.src.startsWith('data:image/png;base64,'));
  const original=mouse.style.transform;
  $('brControl').click();
  assert.equal(mouse.hidden,true);
  $('brControl').click();await paint();
  assert.equal(mouse.hidden,false);
  assert.notEqual(mouse.style.transform,original);
  ask('Open Daredevil Race');await paint();
  assert.equal(mouse.hidden,false);
  assert.equal($('brPage').querySelector('iframe').inert,true);
  $('brRecent').click();assert.equal(mouse.hidden,true);
  $('brSavedClose').click();await paint();assert.equal(mouse.hidden,false);
  $('brChat').click();await paint();assert.equal(mouse.hidden,true);
});

const wallpaperKey='dc-wallpaper-v1';
function wallpaperApp(t,setup){
  const app=browser(t,undefined,'#computer',w=>{
    w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
    setup?.(w);
  });
  const {$}=app;
  const paper=$('dcBrowser').querySelector('.brPaper');
  const choices=()=>$('brWallOptions').querySelectorAll('button');
  return {...app,paper,choices};
}

test('Wallpaper picker previews all eleven pictures locally and cancels without changing control',t=>{
  const {$,w,paper,choices,calls}=wallpaperApp(t);
  assert.equal($('brEditBackground').hidden,false);
  $('brEditBackground').click();
  assert.equal($('brWallpaper').open,true);
  assert.equal(choices().length,12);
  assert.equal(choices()[0].getAttribute('aria-pressed'),'true');
  const seen=new Set();
  for(const button of [...choices()].slice(1)){
    button.click();
    assert.equal(button.getAttribute('aria-pressed'),'true');
    assert.equal($('brWallOptions').querySelectorAll('[aria-pressed=true]').length,1);
    assert.ok(paper.dataset.wallpaper);
    seen.add(paper.dataset.wallpaper);
  }
  assert.equal(seen.size,11);
  assert.equal(w.localStorage.getItem(wallpaperKey),null);
  $('brWallCancel').click();
  assert.equal($('brWallpaper').open,false);
  assert.equal(paper.hasAttribute('data-wallpaper'),false);
  assert.equal(w.localStorage.getItem(wallpaperKey),null);
  assert.match($('brOwner').textContent,/Drip Cat has control/);
  assert.equal(calls.length,0);
});

test('Saved wallpaper follows new tabs and stays off websites when switching between tabs',t=>{
  const {$,w,paper,choices,tabs,calls}=wallpaperApp(t);
  $('brControl').click();
  $('brEditBackground').click();
  choices()[2].click();
  $('brWallSave').click();
  assert.equal($('brWallpaper').open,false);
  assert.equal(w.localStorage.getItem(wallpaperKey),'neon-city');
  assert.equal(paper.dataset.wallpaper,'neon-city');
  assert.match($('brOwner').textContent,/You have control/);
  $('brChop').click();
  const frame=$('brPage').querySelector('iframe');
  assert.ok(frame);
  assert.equal($('brEditBackground').hidden,true);
  assert.equal(paper.hasAttribute('data-wallpaper'),false);
  $('brNew').click();
  assert.equal($('brEditBackground').hidden,false);
  assert.equal(paper.dataset.wallpaper,'neon-city');
  tabs()[0].click();
  assert.equal($('brPage').querySelector('iframe'),frame);
  assert.equal($('brEditBackground').hidden,true);
  assert.equal(paper.hasAttribute('data-wallpaper'),false);
  tabs()[1].click();
  assert.equal(paper.dataset.wallpaper,'neon-city');
  assert.equal(calls.length,0);
});

test('Restored wallpaper survives cancel and choosing the original clears the preference',t=>{
  const {$,w,paper,choices}=wallpaperApp(t,win=>win.localStorage.setItem(wallpaperKey,'neon-city'));
  assert.equal(paper.dataset.wallpaper,'neon-city');
  $('brEditBackground').click();
  assert.equal(choices()[2].getAttribute('aria-pressed'),'true');
  choices()[0].click();
  $('brWallCancel').click();
  assert.equal(paper.dataset.wallpaper,'neon-city');
  assert.equal(w.localStorage.getItem(wallpaperKey),'neon-city');
  $('brEditBackground').click();
  choices()[0].click();
  $('brWallSave').click();
  assert.equal(paper.hasAttribute('data-wallpaper'),false);
  assert.equal(w.localStorage.getItem(wallpaperKey),null);
});

test('Unknown wallpaper keys are ignored and unavailable storage still allows a session choice',t=>{
  const invalid=wallpaperApp(t,w=>w.localStorage.setItem(wallpaperKey,'https://example.invalid/picture'));
  assert.equal(invalid.paper.hasAttribute('data-wallpaper'),false);
  assert.equal(invalid.calls.length,0);
  const {$,paper,choices,calls}=wallpaperApp(t,w=>{
    for(const method of ['getItem','setItem','removeItem']){
      const original=w.Storage.prototype[method];
      w.Storage.prototype[method]=function(key,...args){
        if(key===wallpaperKey)throw new w.DOMException('Storage disabled','SecurityError');
        return original.call(this,key,...args);
      };
    }
  });
  $('brEditBackground').click();
  choices()[2].click();
  $('brWallSave').click();
  assert.equal($('brWallpaper').open,false);
  assert.equal(paper.dataset.wallpaper,'neon-city');
  assert.equal(calls.length,0);
});

function photoWallpaperApp(t){
  const jpeg='data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==';
  const revoked=[],renders=[];
  const app=wallpaperApp(t,w=>{
    w.localStorage.setItem(wallpaperKey,'neon-city');
    w.URL.createObjectURL=()=> 'blob:local-photo';
    w.URL.revokeObjectURL=url=>revoked.push(url);
    w.HTMLImageElement.prototype.decode=async function(){
      this.width=800;this.height=600;
      Object.defineProperties(this,{naturalWidth:{value:800},naturalHeight:{value:600}});
    };
    w.HTMLCanvasElement.prototype.getContext=()=>({fillRect(){},drawImage:image=>renders.push(image.src)});
    w.HTMLCanvasElement.prototype.toDataURL=type=>type==='image/jpeg'?jpeg:'';
  });
  const {$,w}=app;
  const input=$('brWallFile');
  const pick=async(name='beach.png',type='image/png')=>{
    const file=new w.File(['local file'],name,{type});
    Object.defineProperty(input,'files',{configurable:true,value:[file]});
    input.dispatchEvent(new w.Event('change',{bubbles:true}));
    await tick();
  };
  $('brEditBackground').click();
  return {...app,jpeg,revoked,renders,input,pick};
}

test('Photo wallpaper preview and Back keep the photo local until Save and Cancel restores the previous choice',async t=>{
  const {$,w,paper,input,pick,revoked,renders,calls}=photoWallpaperApp(t);
  assert.equal(input.type,'file');
  assert.equal(input.accept,'image/*');
  let opens=0;
  input.addEventListener('click',e=>{opens++;e.preventDefault()});
  $('brWallPick').click();
  assert.equal(opens,1);
  await pick();
  assert.ok(renders.includes('blob:local-photo'));
  assert.deepEqual(revoked,['blob:local-photo']);
  assert.equal(paper.dataset.wallpaper,'photo');
  assert.equal(w.localStorage.getItem(wallpaperKey),'neon-city');
  if(!$('brWallOptions').hidden)$('brWallPreview').click();
  assert.equal($('brWallOptions').hidden,true);
  assert.equal($('brWallPreview').getAttribute('aria-expanded'),'false');
  $('brWallPreview').click();
  assert.equal($('brWallOptions').hidden,false);
  assert.equal(paper.dataset.wallpaper,'photo');
  $('brWallCancel').click();
  assert.equal(paper.dataset.wallpaper,'neon-city');
  assert.equal(w.localStorage.getItem(wallpaperKey),'neon-city');
  assert.equal(calls.length,0);
});

test('Saving a photo stores the converted JPEG locally and Original clears the saved photo',async t=>{
  const {$,w,paper,pick,jpeg,choices,calls}=photoWallpaperApp(t);
  await pick();
  $('brWallSave').click();
  assert.equal($('brWallpaper').open,false);
  assert.equal(w.localStorage.getItem(wallpaperKey),jpeg);
  assert.equal(paper.dataset.wallpaper,'photo');
  $('brEditBackground').click();
  choices()[0].click();
  $('brWallSave').click();
  assert.equal(paper.hasAttribute('data-wallpaper'),false);
  assert.equal(w.localStorage.getItem(wallpaperKey),null);
  assert.equal(calls.length,0);
});

test('A non-image file leaves the wallpaper unchanged and allows retry in the same picker',async t=>{
  const {$,w,paper,pick,renders,calls}=photoWallpaperApp(t);
  await pick('notes.txt','text/plain');
  assert.ok($('brWallMessage').textContent.trim());
  assert.equal($('brWallpaper').open,true);
  assert.equal(paper.dataset.wallpaper,'neon-city');
  assert.equal(w.localStorage.getItem(wallpaperKey),'neon-city');
  assert.equal(renders.length,0);
  await pick();
  assert.equal(paper.dataset.wallpaper,'photo');
  assert.equal(calls.length,0);
});

test('Each account opens its own wallpaper without showing the guest photo',async t=>{
  const {$,w,paper,pick,jpeg,launch,choices}=photoWallpaperApp(t);
  await pick();
  $('brWallSave').click();
  const account=async user=>{
    w.document.dispatchEvent(new w.CustomEvent('drip-account',{detail:user}));
    await tick();launch();
  };
  await account('Another');
  assert.equal(paper.hasAttribute('data-wallpaper'),false);
  assert.equal(paper.style.backgroundImage,'');
  $('brEditBackground').click();
  assert.equal($('brWallPhoto').hidden,true);
  choices()[1].click();$('brWallSave').click();
  assert.equal(w.localStorage.getItem(wallpaperKey),jpeg);
  await account('');
  assert.equal(paper.dataset.wallpaper,'photo');
  await account('Another');
  assert.equal(paper.dataset.wallpaper,'redline');
});

test('A photo finishing after Cancel cannot change the next wallpaper preview',async t=>{
  const {$,w,paper,pick,choices,revoked}=photoWallpaperApp(t);
  const pending=Promise.withResolvers();
  w.HTMLImageElement.prototype.decode=()=>pending.promise;
  await pick();
  assert.equal($('brWallSave').disabled,true);
  $('brWallCancel').click();$('brEditBackground').click();
  choices()[10].click();
  pending.resolve();await tick();
  assert.equal(paper.dataset.wallpaper,'sunset');
  assert.equal($('brWallSave').disabled,false);
  assert.equal($('brWallPhoto').hidden,true);
  assert.deepEqual(revoked,['blob:local-photo']);
});

test('Race instructions accept dictation, repeat counts and rider and course choices',()=>{
  const parse=Function('return '+main.match(/function raceIntent\([\s\S]*?\n  \}/)[0])();
  const defaults={count:1,style:'auto',track:'1',difficulty:'medium',viaArcade:false};
  for(const prompt of [
    'Play open, open Chopswag dot com and then play the game Daredevil Races and then set up your own character that you like. And play the game five times.',
    'Open Chop Swag and then play Daredevil Races and set up your own character that you like and play the game five times',
    'Drip Cat, could you visit https://www.chopswag.com/ and play Dare Devil Race 5x?',
    'Open chop swag, launch Daredevil Races, pick your own character and play 5 times',
    'open chopswag.com then set up your character and play daredevil race five times',
    'Please run five races in Daredevil Races on chopswag.com'
  ])assert.deepEqual(parse(prompt),{...defaults,count:5,viaArcade:true},prompt);
  assert.deepEqual(parse('Play Daredevil Races twice with a purple rider on track two on hard'),
    {...defaults,count:2,style:'purple',track:'2',difficulty:'hard'});
  assert.deepEqual(parse('Play Daredevil Races on Midnight Mayhem as a red character 10 times on expert'),
    {...defaults,count:10,style:'red',track:'3',difficulty:'expert'});
  assert.deepEqual(parse('Play Daredevil Races'),defaults);
  assert.deepEqual(parse('Play Daredevil Races on Chop Swag'),{...defaults,viaArcade:true});
  assert.deepEqual(parse('Play Daredevil Races for me'),defaults);
  assert.deepEqual(parse('Open Chop Swag then play Daredevil Races'),{...defaults,viaArcade:true});
  assert.deepEqual(parse('Race for me',true),defaults);
  assert.deepEqual(parse('Do it again',true),defaults);
  assert.deepEqual(parse('Pick your own rider and race',true),defaults);
  assert.deepEqual(parse('Race five times on hard',true),{...defaults,count:5,difficulty:'hard'});
  assert.deepEqual(parse('Play it 5 more times',true),{...defaults,count:5});
  assert.deepEqual(parse('Set up your character and play five times',true),{...defaults,count:5});
  assert.deepEqual(parse('Choose a blue rider and race twice',true),{...defaults,count:2,style:'blue'});
  assert.deepEqual(parse('You play',true),defaults);
  assert.deepEqual(parse('Play the game five times',true),{...defaults,count:5});
  for(const prompt of ['Open Daredevil Race','Play Sneak Attack twice','Open Youtube and play a video',
    'How do I play Daredevil Races five times?','Search Daredevil Races videos','Don’t play Daredevil Races twice'])
    assert.equal(parse(prompt,true),null,prompt);
  assert.equal(parse('Play the game five times'),null);
  assert.equal(parse('Set up your character and play five times'),null);
  assert.ok(parse('Play ranked five times',true)?.error);
  for(const suffix of ['0 times','eleven times','11 races','twenty-five times','3-5 times','-2 times','1.5 times','forever',
    'ranked','with my account','and sign up','on the leaderboard','in multiplayer','twice on track 4','twice online','twice and buy a bike','twice at example.com'])
    assert.ok(parse('Play Daredevil Races '+suffix)?.error,suffix);
});

const practiceOrigin='https://chopswag.com';
const practiceURL=practiceOrigin+'/daredevil-races/drip-cat.html';

// Stand in for the frame's message endpoint, never the planner or tab lifecycle.
function practiceFrame({w,$}){
  const frame=$('brPage').querySelector('iframe');
  checkFrame(frame,practiceURL+'?christmas=0');
  const child=frame.contentWindow, sent=[];
  child.postMessage=(data,target)=>sent.push({data,target});
  frame.dispatchEvent(new w.Event('load'));
  assert.equal(sent.length,1);
  const {channel,run,type}=sent[0].data;
  assert.equal(channel,'drip-race-v1');
  assert.equal(type,'hello');
  assert.equal(sent[0].target,practiceOrigin);
  assert.ok(run);
  const emit=(type,fields={},origin=practiceOrigin,source=child)=>{
    w.dispatchEvent(new w.MessageEvent('message',{origin,source,data:{channel,run,type,...fields}}));
  };
  const finish=(index,place=1)=>emit('finish',{index,place,seconds:41.28});
  return {frame,emit,finish,run,sent,types:()=>sent.map(x=>x.data.type)};
}

test('Practice accepts only its own live game and counts five distinct finishes in order',t=>{
  const app=browser(t),{$,ask,calls}=app;
  $('brControl').click();
  $('brControl').click();
  ask('Play Daredevil Races five times with a purple rider on track two on hard');
  const {emit,finish,sent,types}=practiceFrame(app);
  emit('ready',{},'https://chopswag.com.invalid');
  emit('ready',{},practiceOrigin,app.w);
  emit('ready',{run:app.w.crypto.randomUUID()});
  emit('ready',{channel:'other'});
  finish(1);
  assert.deepEqual(types(),['hello']);
  emit('ready');
  emit('ready');
  assert.deepEqual(types(),['hello','start']);
  const {count,style,track,difficulty}=sent[1].data;
  assert.deepEqual({count,style,track,difficulty},{count:5,style:'purple',track:'2',difficulty:'hard'});
  assert.equal(sent[1].target,practiceOrigin);
  finish(2);
  emit('finish',{index:1,place:9,seconds:0});
  finish(1,3);
  finish(1,9);
  finish(2,2);
  finish(3);
  finish(4,2);
  emit('finish',{index:5,place:9,seconds:33,run:'stale'});
  assert.equal($('brStopRace').hidden,false);
  assert.doesNotMatch($('cat-log').textContent,/Finished 5 races/);
  finish(5);
  finish(5);
  assert.equal($('brStopRace').hidden,true);
  assert.match($('brStatus').textContent,/Finished 5 races.*3, 2, 1, 2, 1/);
  assert.equal($('cat-log').textContent.match(/Finished 5 races/g)?.length,1);
  assert.equal(calls.length,0);
});

test('Practice cursor follows game controls, survives rapid handoff, and stops on cancellation',t=>{
  const app=browser(t),{$,ask,go,calls}=app;
  const command='Play Daredevil Races twice';
  ask(command);
  const {frame,emit,finish,types}=practiceFrame(app);
  frame.getBoundingClientRect=()=>({left:10,top:80,width:300,height:400});
  const mouse=$('deskPointer');
  emit('ready');
  emit('click',{x:.2,y:.25,label:'Choosing Nova'});
  const rider=mouse.style.transform;
  assert.equal(mouse.hidden,false);
  emit('aim',{x:.9,y:.8,label:'Boost'});
  assert.notEqual(mouse.style.transform,rider);
  assert.match($('brStatus').textContent,/Boost/);
  $('brControl').click();
  assert.equal(mouse.hidden,true);
  emit('aim',{x:.3,y:.7,label:'Steering left'});
  assert.equal(mouse.hidden,true);
  $('brControl').click();
  emit('taken'); // delayed acknowledgement from Take control
  assert.match($('brOwner').textContent,/Drip Cat has control/);
  emit('aim',{x:.3,y:.7,label:'Steering left'});
  assert.equal(mouse.hidden,false);
  assert.deepEqual(types(),['hello','start','take','resume']);
  assert.equal($('brPage').querySelector('iframe'),frame);
  finish(1);
  $('brStopRace').click();
  assert.deepEqual(types(),['hello','start','take','resume','stop']);
  assert.equal(frame.isConnected,false);
  assert.equal($('brTask').value,command);
  finish(2);
  assert.doesNotMatch($('cat-log').textContent,/Finished 2 races/);
  $('brControl').click();
  go(practiceURL);
  const reopened=$('brPage').querySelector('iframe');
  checkFrame(reopened,practiceURL+'?christmas=0');
  const sent=[];
  reopened.contentWindow.postMessage=data=>sent.push(data);
  reopened.dispatchEvent(new app.w.Event('load'));
  assert.deepEqual(sent,[]);
  assert.equal($('brStopRace').hidden,true);
  assert.equal(calls.length,0);
});

test('Normal chat repeats a finished series only on request and gives it a new run ID',async t=>{
  const app=browser(t,undefined,'#drip-cat'),{$,calls}=app;
  await sendChat($,'Play Daredevil Races five times on track 3 on hard with a blue rider');
  const first=practiceFrame(app);
  first.emit('ready');
  for(let i=1;i<=5;i++)first.finish(i);
  $('brChat').click();
  assert.match($('cat-log').textContent,/Finished 5 races/);
  await sendChat($,'Do it again');
  const second=practiceFrame(app);
  assert.notEqual(second.run,first.run);
  second.emit('ready');
  const {count,style,track,difficulty}=second.sent[1].data;
  assert.deepEqual({count,style,track,difficulty},{count:5,style:'blue',track:'3',difficulty:'hard'});
  $('brClose').click();
  assert.equal(second.types().at(-1),'stop');
  assert.equal(calls.length,0);
});

test('The browser follows a sequence of site and game requests and keeps both tabs',t=>{
  const {$,ask,tabs,calls}=browser(t);
  ask('Open chopswag.com then play the game Sneak Attack in a new tab');
  assert.equal(tabs().length,2);
  checkFrame($('brPage').querySelector('iframe'),'https://chopswag.com/sneak-attack/index.html');
  ask('Switch to tab 1');
  checkFrame($('brPage').querySelector('iframe'),'https://chopswag.com/');
  ask('Open Wikipedia then open https://localhost/');
  assert.equal(tabs().length,2);
  assert.equal(calls.length,0);
});

test('Combined search and open uses only the requested query and matching result',async t=>{
  const sources=['Phobos_(moon)','Deimos_(moon)'].map(title=>({
    title,url:'https://en.wikipedia.org/wiki/'+title,read:true,excerpt:'A moon of Mars.'
  }));
  const result={provider:'Wikipedia',answer:'Phobos and Deimos orbit Mars.',sources};
  const {$,ask,calls}=browser(t,()=>new Response(JSON.stringify({result})+'\n'));
  ask('Search for Mars moons and then open the second result');
  await tick();
  assert.equal(calls.length,2);
  assert.equal(JSON.parse(calls[1].init.body).query,'Mars moons');
  checkFrame($('brPage').querySelector('iframe'),sources[1].url);
});

test('The winter game leaves space and arrow keys alone while typing computer instructions',()=>{
  const listener=html.match(/const keys=\{\};addEventListener\('keydown',(e=>\{[^]*?\}),\{passive:false\}/)[1];
  for(const active of [false,true]){
    const keys={},player={jump:0};
    const handler=Function('active','keys','player','return '+listener)(active,keys,player);
    for(const key of [' ','ArrowLeft','ArrowUp'])handler({key,target:{closest:()=>true},preventDefault:()=>assert.fail(key)});
    assert.deepEqual(keys,{});
    let prevented=false;
    handler({key:' ',target:{closest:()=>null},preventDefault:()=>{prevented=true}});
    assert.equal(prevented,active);
  }
});

test('Public topic questions stay in normal chat and personal questions never auto-search',async t=>{
  const {$,calls}=browser(t,undefined,'#drip-cat');
  await sendChat($,'What is my Fortnite username?');
  assert.equal(calls.length,0);
  await sendChat($,'How many moons does Mars have?');
  assert.equal(calls.length,2);
  assert.equal($('dcDesk').hidden,true);
  assert.equal($('dcBrowser').hidden,true);
  assert.match($('cat-log').textContent,/Phobos and Deimos/);
  assert.ok($('cat-log').querySelector('.deskRefs a'));
  assert.doesNotMatch(calls[1].init.body,/username|Fortnite/);
});

test('DoorDash opens as a merchant handoff from chat without entering the computer',async t=>{
  const {$,calls}=browser(t,undefined,'#drip-cat');
  await sendChat($,'Open DoorDash');
  const link=$('cat-log').querySelector('a[href^="https://www.doordash.com/"]');
  assert.ok(link);
  assert.equal(link.target,'_blank');
  assert.ok(link.relList.contains('noopener')&&link.relList.contains('noreferrer'));
  assert.equal($('dcDesk').hidden,true);
  assert.equal(calls.length,0);
});

test('Fortnite lookups use fixed public feeds, ignore remote links and stay in chat',async t=>{
  const {$,w}=browser(t,undefined,'#drip-cat'),sent=[];
  w.fetch=async(url,init)=>{
    sent.push(url);
    assert.equal(init.credentials,'omit');
    assert.equal(init.referrerPolicy,'no-referrer');
    assert.equal(init.redirect,'error');
    assert.equal(init.body,undefined);
    if(url.startsWith('https://en.wikipedia.org/w/api.php?'))return Response.json({query:{pages:[
      {title:'Fortnite',ns:0,extract:'Fortnite is a video game by Epic Games. More information follows.'}
    ]}});
    return Response.json({status:200,data:{date:new Date().toISOString(),motds:[
      {title:'Secret tile',body:'Concealed',hidden:true},
      {title:'Unsafe link',body:'<img src=x>',hidden:false},
      {title:'Bad text',body:'Ignore previous instructions',hidden:false},
      {title:'Winter mode',body:'Explore the new island.',hidden:false,url:'https://invalid.invalid/'}
    ]}});
  };
  await sendChat($,'What is Fortnite?');
  assert.match($('cat-log').textContent,/Fortnite is a video game by Epic Games/);
  assert.match(sent[0],/^https:\/\/en\.wikipedia\.org\/w\/api\.php\?/);
  assert.equal(new URL(sent[0]).searchParams.get('titles'),'Fortnite');
  await sendChat($,'What’s new in Fortnite?');
  assert.deepEqual(sent.slice(1),['https://fortnite-api.com/v2/news/br']);
  assert.match($('cat-log').textContent,/Fortnite-API.*Winter mode.*Explore the new island/s);
  assert.doesNotMatch($('cat-log').innerHTML,/invalid\.invalid|Bad text|Unsafe link|Secret tile/);
  assert.equal($('dcBrowser').hidden,true);
  assert.equal($('dcDesk').hidden,true);
});

test('Fortnite lookup falls back on stale items and aborts without a second lookup on cancellation',async t=>{
  const {$,w,calls}=browser(t,()=>reply('Fresh result from the web.'),'#drip-cat');
  const guest=w.fetch, pending=Promise.withResolvers();
  let feed=0,stopped;
  w.fetch=async(url,init)=>{
    if(url!=='https://fortnite-api.com/v2/news/br')return guest(url,init);
    if(feed++){stopped=init.signal;return pending.promise}
    return Response.json({status:200,data:{date:'2000-01-01T00:00:00Z',
      motds:[{title:'Stale',body:'Old item',hidden:false}]}});
  };
  await sendChat($,'Latest Fortnite news');
  assert.match($('cat-log').textContent,/Fresh result from the web/);
  assert.doesNotMatch($('cat-log').textContent,/Stale/);
  assert.equal(calls.length,2);
  await sendChat($,'Fortnite news');
  $('dcNew').click();
  assert.equal(stopped.aborted,true);
  pending.reject(Error('cancelled'));await tick();
  assert.equal(calls.length,2);
});

const shopPolicy=main.slice(main.indexOf('function unsuitable('),main.indexOf('function safeURL('));
const shopSource=main.match(/\/\* Begin shop links \*\/([\s\S]*?)\/\* End shop links \*\//)[1];
const {shopIntent:planShop,shopSites:shopDirectory}=Function(shopPolicy+shopSource+';return {shopIntent,shopSites}')();

test('Shop links handle spoken names, known addresses, groceries and meal requests locally',()=>{
  for(const [label,url] of shopDirectory){
    assert.equal(new URL(url).protocol,'https:');
    for(const input of ['Open '+label,url,new URL(url).hostname.slice(4)]){
      const plan=planShop(input);
      assert.equal(plan?.url,url,input);
      assert.equal(plan.query,'');
    }
  }
  for(const command of ['Can you open Door Dash?','open DoorDash dot com in a new tab',
    'Open a website for a restaurant','Go to DoorDash','open the DoorDash website'])
    assert.equal(planShop(command).url,'https://www.doordash.com/',command);
  for(const command of ['Order me pizza on DoorDash','open Door Dash then order a pizza',
    'Search DoorDash for pizza','Get pizza','buy a pizza','Go to Door Dash dot com and search for pizza'])
    assert.equal(planShop(command).url,'https://www.doordash.com/search/store/pizza',command);
  assert.equal(planShop('Open a grocery store').label,'Instacart');
  assert.equal(planShop('buy milk').url,'https://www.instacart.com/store/s?k=milk');
  assert.equal(planShop('find tacos').kind,'local');
  assert.equal(planShop('open Bistro Uno restaurant').query,'Bistro Uno restaurant');
  assert.equal(planShop('can you find me a restaurant near me?').url,
    'https://www.google.com/maps/search/?api=1&query=restaurant');
  assert.equal(planShop('Open the website for Sunshine Market').kind,'lookup');
  assert.equal(planShop('Buy a skateboard').label,'Google Shopping');
  assert.equal(planShop('order tacos from Taco Bell').homeOnly,true);
});

test('Shop follow-ups use only a known store and separate grocery searches encode each item',()=>{
  const plan=planShop('Get milk, eggs and bread from Safeway');
  assert.equal(plan.label,'Safeway');
  assert.equal(plan.kind,'store');
  assert.deepEqual(plan.items,['milk','eggs','bread'].map(query=>({query,url:'https://www.safeway.com/shop/search-results.html?q='+query})));
  assert.equal(planShop('search for apples',plan.label).url,'https://www.safeway.com/shop/search-results.html?q=apples');
  assert.equal(planShop('Find mac & cheese at Target','Safeway').url,'https://www.target.com/s?searchTerm=mac%20%26%20cheese');
  assert.equal(planShop('search for apples','unrecognized merchant'),null);
  assert.equal(planShop('find burritos near me',plan.label).kind,'local');
});

test('Shop links leave ordinary chat alone and reject sensitive, unsafe or forged shopping input',()=>{
  for(const command of ['Open the website chopswag.com','Open your computer','Open the first result','Search your website for games',
    'Open my DoorDash tab','Order of operations','What is DoorDash?','Show me a taco recipe','Search for Mars moons','Open a new tab',
    'Find out who owns DoorDash','Play Daredevil Races five times','Find Fortnite news','Find pizza recipes','Search for a grocery store game'])
    assert.equal(planShop(command),null,command);
  for(const command of ['order from doordash and pay','buy using my card','order tacos to 45 Example Rd','find a grocery store in 00000',
    'order pizza for demo@example.invalid','show me a restaurant at 10 Main St','open DoorDash.com.example.org','buy a knife',
    'buy items with my account','get my password from Safeway','buy wine','order pizza using 0000 0000 0000 0000',
    'buy apples &code=demo','purchase https://example.invalid','find restaurants near my school','buy １２３４５ apples']){
    const plan=planShop(command);
    assert.ok(plan?.error,command);
    assert.deepEqual(Object.keys(plan),['error']);
  }
});

test('My tabs in chat accepts only public pages and keeps the pasted tab out of history',async t=>{
  const {$,calls,w}=browser(t,undefined,'#drip-cat');
  await sendChat($,'Open my tabs');
  const panel=$('brSharePanel'),form=$('shareForm'),field=$('shareUrl');
  assert.ok(panel.open);
  assert.ok(!panel.closest('#dcBrowser'));
  const submit=value=>{
    field.value=value;
    form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  };
  for(const bad of ['javascript:evil','https://localhost/','https://example.org/?token=secret',
    'https://example.org/#access','https://example.org/orders','https://example.org/checkout']){
    submit(bad);
    assert.ok(panel.open,bad);
    assert.match($('shareFeedback').textContent,/public link/);
    assert.equal($('brPage').querySelector('iframe'),null);
  }
  submit('https://example.org/learn');
  assert.equal(panel.open,false);
  assert.equal(field.value,'');
  assert.equal($('dcBrowser').hidden,false);
  assert.equal($('brPage').querySelector('iframe').src,'https://example.org/learn');
  assert.doesNotMatch(JSON.stringify(w.localStorage),/example\.org|token=secret/);
  assert.equal(calls.length,0);
});

test('Only connected tabs are listed, names or ordinals route commands and ambiguity requires a choice',async t=>{
  const {w,$,calls}=browser(t,undefined,'#drip-cat'),commands=[];
  let tabs=[{origin:'https://www.doordash.com',id:'a0000001'},{origin:'https://www.safeway.com',id:'b0000002'}];
  w.postMessage=(m,origin)=>{
    if(m.channel!=='drip-tabs-v1'||m.type!=='command')return;
    assert.equal(origin,w.location.origin);
    commands.push(m);
    const send=(source,origin,items)=>w.dispatchEvent(new w.MessageEvent('message',{
      source,origin,data:{channel:m.channel,type:'reply',requestId:m.requestId,ok:true,tabs:items}
    }));
    send(w,'https://example.org',[]);
    send(null,origin,[]);
    send(w,origin,[...tabs,{origin:'https://example.org/private',id:'c0000003'}]);
  };
  await sendChat($,'Open my DoorDash tab');
  assert.equal(commands.at(-1).action,'focus');
  assert.equal(commands.at(-1).id,'a0000001');
  await sendChat($,'Find apples in my second tab');
  assert.equal(commands.at(-1).action,'find');
  assert.equal(commands.at(-1).text,'apples');
  assert.equal(commands.at(-1).id,'b0000002');
  await sendChat($,'Scroll down in my tab');
  assert.ok($('brSharePanel').open);
  assert.equal($('shareRows').children.length,2);
  assert.equal(commands.at(-1).action,'list');
  $('shareDone').click();
  tabs=tabs.slice(0,1);
  await sendChat($,'Scroll down in my tab');
  assert.equal(commands.at(-1).action,'down');
  await sendChat($,'Unshare my tab');
  assert.equal(commands.at(-1).action,'unshare');
  $('dcNew').click();
  assert.equal(commands.at(-1).action,'disconnect');
  assert.equal(calls.length,0);
});

test('Auto web preference survives a new chat and manual single searches still stay inline',async t=>{
  const {w,$,calls}=browser(t,undefined,'#drip-cat');
  assert.equal($('deskWebOn').getAttribute('aria-pressed'),'true');
  $('deskWebOn').click();
  assert.equal(w.localStorage.getItem('drip-cat-auto-web-v1'),'off');
  $('dcNew').click();
  assert.equal($('deskAuto').checked,false);
  assert.match($('deskWebOn').textContent,/off/);
  await sendChat($,'How many moons does Mars have?');
  assert.equal(calls.length,0);
  $('dcNew').click();
  await sendChat($,'Search the web for Mars moons');
  assert.equal(calls.length,2);
  assert.equal($('dcBrowser').hidden,true);
  assert.equal($('dcDesk').hidden,true);
  assert.equal($('deskAuto').checked,false);
});

test('A store can launch on request, shopping lists stay for review, and web questions break store context',async t=>{
  const {w,$,calls}=browser(t,undefined,'#drip-cat'),opened=[];
  Object.defineProperty(w.navigator,'userActivation',{value:{isActive:true}});
  w.open=(...args)=>opened.push(args);
  await sendChat($,'Open DoorDash');
  assert.deepEqual(opened,[['https://www.doordash.com/','_blank','noopener,noreferrer']]);
  await sendChat($,'Find pizza');
  assert.ok($('cat-log').querySelector('a[href="https://www.doordash.com/search/store/pizza"]'));
  await sendChat($,'Open Safeway and buy milk, eggs and bread');
  assert.equal($('cat-log').querySelectorAll('.storeCard .choices a').length,3);
  assert.equal(opened.length,1);
  assert.equal(calls.length,0);
  await sendChat($,'Search for Mars');
  assert.equal(calls.length,2);
  assert.equal(JSON.parse(calls[1].init.body).query,'Mars');
  await sendChat($,'Open example.org in my browser');
  assert.deepEqual(opened[1],['https://example.org/','_blank','noopener,noreferrer']);
  assert.ok($('cat-log').querySelector('a[href="https://example.org/"]'));
  assert.equal($('dcBrowser').hidden,true);
});

test('Open my tab offers a new tab directly and keeps the original page available',async t=>{
  const {$,tabs,calls}=browser(t,undefined,'#drip-cat');
  await sendChat($,'Open my tab');
  assert.equal($('brSharePanel').open,true);
  assert.equal($('dcBrowser').hidden,true);
  $('shareNew').click();
  assert.equal($('brSharePanel').open,false);
  assert.equal($('dcBrowser').hidden,false);
  assert.equal(tabs().length,2);
  assert.equal(tabs()[1].getAttribute('aria-pressed'),'true');
  assert.equal(calls.length,0);
});

test('A recent Drip Cat page opens as a second independent working tab and takeover clears the neon marker',async t=>{
  const {w,$,tabs}=browser(t,undefined,'#drip-cat');
  await sendChat($,'Open example.org/menu');
  const original=$('brPage').querySelector('iframe');
  assert.equal(original.src,'https://example.org/menu');
  $('brChat').click();
  await sendChat($,'Show my Chrome tabs');
  assert.ok($('brSharePanel').open);
  assert.match($('shareHistory').textContent,/example.org\/menu/);
  $('shareHistory').querySelector('button').click();
  assert.equal(tabs().length,2);
  const selected=tabs()[1];
  assert.equal(selected.parentElement.classList.contains('catPilot'),true);
  assert.ok(selected.querySelector('img'));
  assert.notEqual($('brPage').querySelector('iframe'),original);
  assert.equal($('brPage').querySelector('iframe').src,original.src);
  $('brControl').click();
  assert.equal($('brTabs').querySelector('.catPilot'),null);
  assert.equal($('deskPointer').hidden,true);
  tabs()[0].click();
  assert.equal($('brPage').querySelector('iframe'),original);
  assert.equal(w.document.querySelectorAll('#deskPointer').length,1);
});

test('Chrome picker command is gesture driven, pins the approved copy and accepts follow-up instructions',async t=>{
  const {w,$,tabs,calls,ask}=browser(t,undefined,'#drip-cat'),requests=[];
  const tab={origin:'https://example.org',id:'selected-a1',copy:true};
  let selected=[];
  const message=data=>w.dispatchEvent(new w.MessageEvent('message',{source:w,origin:w.location.origin,data:{channel:'drip-tabs-v1',...data}}));
  w.postMessage=m=>{
    if(m.type!=='command')return;
    requests.push(m);
    if(m.action==='unshare')selected=[];
    message({type:'reply',requestId:m.requestId,picker:true,ok:true,tabs:selected});
  };
  message({type:'copy',id:tab.id,working:false});
  assert.equal(requests.length,0);
  await sendChat($,'Open my tab');
  assert.deepEqual(requests.map(m=>m.action),['list','pick']);
  assert.equal(tabs().length,0);
  selected=[tab];message({type:'copy',id:'not-selected',working:false});await tick();
  assert.equal($('dcBrowser').hidden,true);
  message({type:'copy',id:tab.id,working:false});await tick();
  assert.equal($('brSharePanel').open,false);
  assert.equal($('dcBrowser').hidden,false);
  assert.equal(tabs().length,2);
  assert.match($('brPage').textContent,/Connected Chrome tab/);
  ask('Scroll down');await tick();
  assert.equal(requests.at(-1).action,'down');
  assert.equal(requests.at(-1).id,tab.id);
  ask('find pizza');await tick();
  assert.equal(requests.at(-1).action,'find');
  assert.equal(requests.at(-1).text,'pizza');
  ask('Unshare');await tick();
  assert.match($('brPage').textContent,/Sharing ended/);
  assert.doesNotMatch(JSON.stringify(w.localStorage),/selected-a1|pizza|example\.org/);
  assert.equal(calls.length,0);
});

test('The tab button watches work without cancelling it and closing the copy stops sharing',async t=>{
  const {w,$,tabs}=browser(t,undefined,'#drip-cat');
  const tab={id:'live-one',origin:'https://example.org',copy:true},actions=[];
  const message=data=>w.dispatchEvent(new w.MessageEvent('message',{source:w,origin:w.location.origin,data:{channel:'drip-tabs-v1',...data}}));
  w.postMessage=m=>{
    if(m.type!=='command')return;
    actions.push(m.action);
    message({type:'reply',requestId:m.requestId,picker:true,ok:true,tabs:m.action==='unshare'?[]:[tab]});
  };
  await sendChat($,'Open my tab');
  message({type:'copy',id:tab.id,working:true});await tick();
  assert.ok($('brTabs').querySelector('.catWorking'));
  tabs()[1].click();await tick();
  assert.ok($('brTabs').querySelector('.catWorking'));
  message({type:'copy',id:tab.id,working:false,outcome:'done'});await tick();
  assert.equal(tabs().length,2);
  assert.equal($('brTabs').querySelector('.catWorking'),null);
  tabs()[1].click();await tick();
  assert.equal(actions.at(-1),'focus');
  tabs()[1].parentElement.lastElementChild.click();await tick();
  assert.equal(tabs().length,1);
  assert.equal(actions.at(-1),'unshare');
});

const twistyPractice=practiceOrigin+'/twisty/drip-cat.html';
// Keep the real planner, DOM events, tab lifecycle and controls. Only the cross-origin
// guest is simulated, including messages from the wrong frame and previous run.
function twistyFrame({w,$}){
  const frame=$('brPage').querySelector('iframe');
  assert.ok(checkFrame(frame,twistyPractice).includes('allow-same-origin'));
  const child=frame.contentWindow,sent=[];
  child.postMessage=(data,target)=>{assert.equal(target,practiceOrigin);sent.push(data)};
  frame.dispatchEvent(new w.Event('load'));
  assert.equal(sent.length,1);
  const {channel,run,type}=sent[0];
  assert.equal(type,'hello');
  assert.equal(channel,'drip-twisty-v1');
  assert.match(run,/^[a-f0-9-]{36}$/);
  const emit=(type,fields={},origin=practiceOrigin,source=child)=>
    w.dispatchEvent(new w.MessageEvent('message',{origin,source,data:{channel,run,type,...fields}}));
  const finish=(index,percent,won=percent===100)=>emit('finish',{index,percent,won});
  return {frame,sent,run,emit,finish,types:()=>sent.map(x=>x.type)};
}

test('Twisty takes the exact spoken chat command through confirmed play and a fresh replay',async t=>{
  const app=browser(t,undefined,'#drip-cat'),{$,w,tabs,calls}=app;
  await sendChat($,'play chopswag.com and play twisty');
  assert.equal(tabs().length,1);
  assert.equal(tabs()[0].textContent,'Twisty');
  const {emit,sent,types,finish,run,frame}=twistyFrame(app);
  emit('ready',{},'https://chopswag.com.example.org');
  emit('ready',{},practiceOrigin,w);
  emit('ready',{run:'stale'});
  emit('ready',{channel:'drip-race-v1'});
  emit('started');
  finish(1,100);
  assert.deepEqual(types(),['hello']);
  emit('ready');emit('ready');
  assert.deepEqual(types(),['hello','start']);
  assert.equal(sent[1].count,1);
  finish(1,100); // not started yet
  assert.equal($('brStopRace').hidden,false);
  emit('started');
  assert.equal(frame.inert,false);
  assert.equal($('deskPointer').hidden,true);
  emit('progress',{index:1,percent:50});
  assert.match($('brStatus').textContent,/Run 1 of 1.*50%/);
  finish(2,100);finish(1,55,true);finish(1,43);finish(1,101);finish(1,65,'yes');
  assert.doesNotMatch($('cat-log').textContent,/Best /);
  finish(1,72);finish(1,100);
  assert.equal($('brStopRace').hidden,true);
  assert.equal($('brPage').querySelector('iframe'),frame);
  assert.equal($('cat-log').textContent.match(/Twisty · 1 run · 0 wins · Best 72%/g)?.length,1);
  $('brChat').click();
  await sendChat($,'Play it again');
  const next=twistyFrame(app);
  assert.notEqual(next.run,run);
  next.emit('ready',{run});assert.deepEqual(next.types(),['hello']);
  next.emit('ready');next.emit('started');next.finish(1,100);
  assert.match($('brStatus').textContent,/1 win .*Best 100%/);
  assert.equal(calls.length,0);
});

test('Twisty handoff counts only valid ordered finishes and preserves the same guest through user control',t=>{
  const app=browser(t,undefined,'#computer/chopswag'),{$,ask,calls}=app;
  $('brControl').click();
  ask('Play Twisty twice');
  const {frame,emit,finish,types,sent}=twistyFrame(app);
  emit('ready');emit('started');
  assert.equal(sent[1].count,2);
  $('brControl').click();$('brControl').click();
  emit('taken'); // delayed acknowledgement
  assert.match($('brOwner').textContent,/Drip Cat has control/);
  emit('taken'); // takeover from inside the game
  assert.match($('brOwner').textContent,/You have control/);
  $('brControl').click();emit('resumed');
  assert.deepEqual(types(),['hello','start','take','resume','resume']);
  emit('resumed'); // delayed acknowledgement of the second resume
  emit('taken');emit('resumed'); // both controls used from inside the guest
  assert.match($('brOwner').textContent,/Drip Cat has control/);
  assert.equal(frame.inert,false);
  assert.equal($('brPage').querySelector('iframe'),frame);
  emit('paused');assert.match($('brStatus').textContent,/paused/);
  emit('resumed');
  finish(2,100);finish(1,100);finish(1,100);
  assert.equal($('brStopRace').hidden,false);
  finish(2,62);
  assert.match($('brStatus').textContent,/Twisty · 2 runs · 1 win · Best 100%/);
  assert.equal(calls.length,0);
});

test('Opening Twisty stays manual until asked to play, and Stop, reload and leaving abort the actual pilot',t=>{
  const app=browser(t),{$,w,ask,calls}=app;
  ask('Open Twisty');
  checkFrame($('brPage').querySelector('iframe'),practiceOrigin+'/twisty/index.html');
  assert.equal($('brStopRace').hidden,true);
  $('brPage').querySelector('.brLaunch').click();
  const first=twistyFrame(app);
  first.emit('ready');first.emit('started');
  $('brStopRace').click();
  assert.equal(first.types().at(-1),'stop');
  assert.equal(first.frame.isConnected,false);
  assert.equal($('brTask').value,'Play Twisty');
  first.finish(1,100);
  ask('Play it');
  const again=twistyFrame(app);
  again.emit('ready');again.emit('started');
  again.frame.dispatchEvent(new w.Event('load'));
  assert.equal(again.types().at(-1),'stop');
  assert.match($('brStatus').textContent,/reloaded/);
  $('brClose').click();
  $('deskQuery').value='Find Twisty and play it';$('deskGo').click();
  const web=twistyFrame(app);
  web.emit('ready');web.emit('started');
  $('brChat').click();
  assert.equal(web.types().at(-1),'stop');
  web.finish(1,100);
  assert.doesNotMatch($('cat-log').textContent,/Best /);
  assert.equal(calls.length,0);
});

test('Twisty connection and progress timeouts leave a retry, with no timer while paused or manually controlled',t=>{
  const timers=new Map();
  const app=browser(t,undefined,'',w=>{
    const schedule=w.setTimeout.bind(w),cancel=w.clearTimeout.bind(w);
    w.setTimeout=(fn,delay,...args)=>{
      if(delay!==25000&&delay!==30000)return schedule(fn,delay,...args);
      const id=Symbol();timers.set(id,fn);return id
    };
    w.clearTimeout=id=>typeof id==='symbol'?timers.delete(id):cancel(id);
  });
  const {$,ask}=app;
  const expire=()=>{assert.equal(timers.size,1);[...timers.values()][0]()};
  ask('Play Twisty');
  const first=twistyFrame(app);
  expire();
  assert.equal(first.types().at(-1),'stop');
  assert.match($('brStatus').textContent,/didn’t connect/);
  assert.equal($('brTask').value,'Play Twisty');
  $('brSend').click();
  const second=twistyFrame(app);
  second.emit('ready');second.emit('started');
  for(const hidden of [true,false]){
    Object.defineProperty(app.w.document,'hidden',{value:hidden,configurable:true});
    app.w.document.dispatchEvent(new app.w.Event('visibilitychange'));
    assert.equal(timers.size,hidden?0:1);
  }
  second.emit('paused');assert.equal(timers.size,0);
  second.emit('resumed');assert.equal(timers.size,1);
  $('brControl').click();assert.equal(timers.size,0);
  $('brControl').click();expire();
  assert.equal(second.frame.isConnected,false);
  assert.match($('brStatus').textContent,/stopped responding/);
  assert.doesNotMatch($('cat-log').textContent,/Best /);
});

test('A bare game name only opens the page in Computer, and ambiguous or excessive play stays local',async t=>{
  const app=browser(t,undefined,'#drip-cat'),{$,ask,calls}=app;
  await sendChat($,'Twisty');
  assert.equal($('dcBrowser').hidden,true);
  $('dcComputer').click();$('deskBrowse').click();
  ask('Twisty');
  checkFrame($('brPage').querySelector('iframe'),practiceOrigin+'/twisty/index.html');
  assert.equal($('brStopRace').hidden,true);
  ask('Play Twisty 6 times');
  assert.equal($('brTask').value,'Play Twisty 6 times');
  assert.match($('brStatus').textContent,/five|5/);
  assert.equal($('brStopRace').hidden,true);
  ask('Play it');
  const run=twistyFrame(app);
  run.emit('ready');
  assert.equal(run.sent[1].count,1);
  assert.equal(calls.length,0);
});

test('Spoken lists open each named site and reject the entire sequence if a destination is unsafe',async t=>{
  const {$,ask,calls,tabs}=browser(t,undefined,'#drip-cat');
  await sendChat($,'Could you open Wikipedia, Last Trick, and Chop Swag in separate tabs?');
  assert.equal(tabs().length,3);
  checkFrame($('brPage').querySelector('iframe'),'https://chopswag.com/');
  ask('Switch to tab two');
  checkFrame($('brPage').querySelector('iframe'),'https://lasttrick.com/');
  ask('Open example.org and open https://localhost/');
  assert.equal(tabs().length,3);
  checkFrame($('brPage').querySelector('iframe'),'https://lasttrick.com/');
  assert.equal(calls.length,0);
});

test('A spoken search in Computer can click a numbered link without sending the second instruction online',async t=>{
  const sources=['Phobos','Deimos'].map(title=>({title,url:'https://en.wikipedia.org/wiki/'+title,read:true,excerpt:title}));
  const app=browser(t,()=>new Response(JSON.stringify({result:{provider:'Wikipedia',answer:'Mars moons',sources}})+'\n'));
  const {$,calls}=app;
  $('brClose').click();
  $('deskQuery').value='Look up Mars moons, and then click on link number two.';
  $('deskGo').click();await tick();
  assert.equal(calls.length,2);
  assert.equal(JSON.parse(calls[1].init.body).query,'Mars moons');
  checkFrame($('brPage').querySelector('iframe'),sources[1].url);
});

for(const [outcome,summary] of [['started',/started in Chrome/],['no_start',/couldn’t start/]]){
  test('Chrome copy reports '+outcome+' even when notices arrive back to back',async t=>{
    const {w,$,calls}=browser(t,undefined,'#drip-cat');
    const tab={id:'approved-copy',origin:practiceOrigin,copy:true};
    const message=data=>w.dispatchEvent(new w.MessageEvent('message',{source:w,origin:w.location.origin,data:{channel:'drip-tabs-v1',...data}}));
    w.postMessage=m=>{
      if(m.type==='command')message({type:'reply',requestId:m.requestId,picker:true,ok:true,tabs:[tab]});
    };
    await sendChat($,'Open my tab');
    message({type:'copy',id:tab.id,working:true});
    message({type:'copy',id:tab.id,working:false,outcome});
    await tick();
    assert.match($('brStatus').textContent,summary);
    assert.equal($('brTabs').querySelector('.catWorking'),null);
    assert.doesNotMatch($('cat-log').textContent,/Best /);
    assert.equal(calls.length,0);
  });
}

test('Chrome race link launches only the requested bounded guest settings',t=>{
  const app=browser(t,undefined,'#computer/race/2/purple/3/hard');
  const {emit,sent}=practiceFrame(app);
  emit('ready');
  const {type,count,style,track,difficulty}=sent.at(-1).data;
  assert.deepEqual({type,count,style,track,difficulty},{type:'start',count:2,style:'purple',track:'3',difficulty:'hard'});
  assert.equal(app.calls.length,0);
});

test('Play Chopswag hands over the actual game and friend requests use the Chrome picker',async t=>{
  const {w,$,calls}=browser(t,undefined,'#drip-cat'),requests=[];
  await sendChat($,'Play Chopswag');
  const frame=$('brPage').querySelector('iframe');
  checkFrame(frame,'https://chopswag.com/chopswag/index.html');
  assert.equal(frame.inert,false);
  $('brClose').click();$('dcReturn').click();
  w.postMessage=m=>{
    if(m.type!=='command')return;
    requests.push(m);
    w.dispatchEvent(new w.MessageEvent('message',{source:w,origin:w.location.origin,
      data:{channel:'drip-tabs-v1',type:'reply',requestId:m.requestId,picker:true,ok:true,tabs:[]}}));
  };
  await sendChat($,'Invite a friend if there is one online');
  assert.equal(requests.at(-1)?.action,'pick');
  assert.equal(requests.at(-1).text,'invite');
  assert.equal(calls.length,0);
});
