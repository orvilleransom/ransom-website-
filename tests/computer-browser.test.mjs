import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';

const html = readFileSync(new URL('../index.html', import.meta.url),'utf8');
const runtime = html.match(/<script id="ransom-microphone-runtime">([\s\S]*?)<\/script>/)[1];
const main = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].find(m=>m[1].includes("const widget = $('cat-widget')"))[1];
const tick = () => new Promise(resolve=>setImmediate(resolve));
const reply = (answer='Phobos and Deimos orbit Mars.') => {
  const sources=[{title:'Mars',url:'https://science.nasa.gov/mars/',read:true,excerpt:answer}];
  return new Response(JSON.stringify({result:{answer,provider:'Firecrawl',sources}})+'\n',
    {headers:{'Content-Type':'application/x-ndjson; charset=utf-8'}});
};

function browser(t,respond=()=>reply(),hash='') {
  const dom=new JSDOM(html,{url:'https://ransommccauley.com/'+hash,runScripts:'outside-only',pretendToBeVisual:true});
  t.after(()=>dom.window.close());
  const w=dom.window, $=id=>w.document.getElementById(id), calls=[];
  w.HTMLDialogElement.prototype.close=function(){this.open=false};
  w.HTMLElement.prototype.scrollIntoView=()=>{};
  w.matchMedia=query=>({matches:query.includes('prefers-reduced-motion')});
  Object.assign(w,{TextDecoder,TextEncoder,ReadableStream});
  w.fetch=async (url,init={})=>{
    calls.push({url,init});
    if(init.method==='POST')return respond();
    return Response.json({pass:'a'.repeat(64),expires:Date.now()+90000});
  };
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

test('The computer link, browser command and automatic chat lookup open the browser',async t=>{
  const {$,calls}=browser(t,undefined,'#computer');
  const chat=text=>{$('cat-input').value=text;$('cat-send').click()};
  assert.equal($('dcBrowser').hidden,false);
  $('brClose').click();
  $('dcReturn').click();
  chat('Open your browser');
  assert.equal($('dcBrowser').hidden,false);
  $('brClose').click();
  $('deskAuto').click();
  $('dcReturn').click();
  assert.equal(calls.length,0);
  chat('Search the web for Mars moons');
  await tick();
  assert.equal($('dcBrowser').hidden,false);
  assert.match($('brPage').textContent,/Phobos and Deimos/);
  assert.equal(calls.length,2);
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
  $('deskAuto').click();
  $('dcReturn').click();
  await sendChat($,'Search the web for Mars moons');
  assert.equal(calls.length,2);
  $('brChat').click();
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
