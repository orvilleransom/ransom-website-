import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const runtime=html.match(/<script id="ransom-microphone-runtime">([\s\S]*?)<\/script>/)[1];
const main=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].find(m=>m[1].includes("const widget = $('cat-widget')"))[1];
const tick=()=>new Promise(resolve=>setTimeout(resolve,5));
function app(t,{native=true,available='available',permission}={}){
  const dom=new JSDOM(html,{url:'https://ransommccauley.com/',runScripts:'outside-only',pretendToBeVisual:true});
  t.after(()=>dom.window.close());
  const w=dom.window,$=id=>w.document.getElementById(id),instances=[],workers=[],streams=[],processors=[],spoken=[];
  const later=w.setTimeout.bind(w);w.setTimeout=(fn,ms)=>later(fn,ms===350?0:ms);
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
  w.SpeechSynthesisUtterance=class{constructor(text){this.text=text;}};
  w.speechSynthesis={getVoices:()=>[{name:'Daniel',lang:'en-US',localService:true,voiceURI:'Daniel'}],addEventListener(){},cancel(){},speak(u){if(u.text){spoken.push(u);u.onstart?.();}}};
  class Native {
    static available=async()=>available;
    constructor(){instances.push(this);}
    start(){this.onstart?.();}
    abort(){this.aborted=true;this.onend?.();}
    result(text){const r=[{transcript:text}];r.isFinal=true;this.onresult?.({results:[r]});}
  }
  Native.prototype.processLocally=false;if(native)w.SpeechRecognition=Native;
  w.URL.createObjectURL=()=> 'blob:fake';w.URL.revokeObjectURL=()=>{};
  w.Worker=class {
    constructor(){workers.push(this);queueMicrotask(()=>this.onmessage?.({data:{ready:true}}));}
    terminate(){this.terminated=true;}
    postMessage(data){this.message=data;}
    reply(text){this.onmessage?.({data:{id:this.message.id,text}});}
  };
  function stream(){const track={stopped:false,stop(){this.stopped=true;}};const s={track,getTracks:()=>[track],getAudioTracks:()=>[track]};streams.push(s);return s;}
  Object.defineProperty(w.navigator,'mediaDevices',{value:{getUserMedia:permission||(()=>Promise.resolve(stream()))}});
  w.AudioContext=class {
    constructor(){this.state='running';this.sampleRate=48000;this.destination={};}
    resume(){this.state='running';return Promise.resolve();}
    createMediaStreamSource(){return {connect(){},disconnect(){}};}
    createGain(){return {gain:{value:1},connect(){},disconnect(){}};}
    createScriptProcessor(){const p={connect(){},disconnect(){},feed(value){this.onaudioprocess?.({inputBuffer:{getChannelData:()=>new Float32Array(2048).fill(value)}});}};processors.push(p);return p;}
  };
  w.eval(runtime);w.eval(main);
  $('cat-open').checked=true;$('cat-open').dispatchEvent(new w.Event('change'));
  return {w,$,instances,workers,streams,processors,spoken,stream};
}
test('native dictation populates input and stops capture without sending',async t=>{
 const a=app(t);a.$('cat-mic').click();await tick();
 assert.equal(a.instances[0].processLocally,true);a.instances[0].result('What is the capital of France?');
 assert.equal(a.$('cat-input').value,'What is the capital of France?');
 assert.equal(a.instances[0].aborted,true);assert.match(a.$('cat-note').textContent,/Review/);
 assert.equal(a.$('cat-log').querySelectorAll('.mine').length,0);
});
test('voice chat sends speech, waits for playback, then starts the next turn',async t=>{
 const a=app(t);a.$('cat-talk').click();await tick();
 a.instances[0].result('What is the capital of France?');await tick();
 assert.equal(a.spoken.at(-1).text,'Paris.');assert.equal(a.instances.length,1);
 assert.equal(a.$('cat-mic').getAttribute('aria-pressed'),'false');
 a.spoken.at(-1).onend();await tick();await tick();assert.equal(a.instances.length,2);
 a.instances[1].result('What is the capital of Italy?');await tick();
 assert.equal(a.$('cat-log').querySelectorAll('.mine').length,2);
 a.$('cat-talk').click();await tick();assert.equal(a.$('cat-talk').getAttribute('aria-pressed'),'false');
 assert.equal(a.instances.length,2);
});
test('closing chat discards a late recognition result',async t=>{
 const a=app(t);a.$('cat-talk').click();await tick();a.$('cat-end').click();
 a.instances[0].result('hello');await tick();
 assert.equal(a.$('cat-input').value,'');assert.equal(a.$('cat-log').querySelectorAll('.mine').length,0);
});
test('native permission denial is visible and does not restart',async t=>{
 const a=app(t);a.$('cat-talk').click();await tick();a.instances[0].onerror({error:'not-allowed'});
 assert.match(a.$('cat-note').textContent,/blocked/);assert.equal(a.$('cat-talk').getAttribute('aria-pressed'),'false');
 await tick();assert.equal(a.instances.length,1);
});
test('Safari fallback offers a local model, captures PCM and stops tracks before inference',async t=>{
 const a=app(t,{native:false});a.$('cat-mic').click();await tick();
 assert.equal(a.$('cat-mic-setup').hidden,false);assert.equal(a.streams.length,0);
 a.$('cat-mic-download').click();await tick();
 assert.equal(a.processors.length,1);assert.equal(a.$('cat-mic').getAttribute('aria-pressed'),'true');
 for(let i=0;i<10;i++)a.processors[0].feed(.08);
 for(let i=0;i<31;i++)a.processors[0].feed(0);
 assert.equal(a.streams[0].track.stopped,true);assert.ok(a.workers[0].message.pcm.length>25000&&a.workers[0].message.pcm.length<29000);
 a.workers[0].reply('Hello Drip Cat');await tick();assert.equal(a.$('cat-input').value,'Hello Drip Cat');
});
test('missing native language pack uses the local fallback',async t=>{
 const a=app(t,{available:'downloadable'});a.$('cat-mic').click();await tick();
 assert.equal(a.instances.length,0);assert.equal(a.$('cat-mic-setup').hidden,false);
});
test('late microphone permission result after cancel closes every track',async t=>{
 let resolve;const a=app(t,{native:false,permission:()=>new Promise(r=>resolve=r)});
 a.$('cat-mic').click();await tick();a.$('cat-mic-download').click();await tick();
 a.$('cat-end').click();const stream=a.stream();resolve(stream);await tick();
 assert.equal(stream.track.stopped,true);assert.equal(a.processors.length,0);
});
test('cancelled local inference cannot send a late transcript',async t=>{
 const a=app(t,{native:false});a.$('cat-mic').click();await tick();a.$('cat-mic-download').click();await tick();
 for(let i=0;i<10;i++)a.processors[0].feed(.1);for(let i=0;i<31;i++)a.processors[0].feed(0);
 a.$('cat-mic').click();a.workers[0].reply('should not send');await tick();
 assert.equal(a.$('cat-input').value,'');assert.equal(a.workers[0].terminated,true);
});
test('switching to a hidden tab stops capture and cancels voice chat',async t=>{
 const a=app(t);a.$('cat-talk').click();await tick();
 Object.defineProperty(a.w.document,'hidden',{value:true});a.w.document.dispatchEvent(new a.w.Event('visibilitychange'));
 assert.equal(a.instances[0].aborted,true);assert.equal(a.$('cat-talk').getAttribute('aria-pressed'),'false');
 assert.match(a.$('cat-note').textContent,/paused/);
});

// These exercise the same local chat runtime as voice dictation, with no model download.
test('Images exposes the template and trend galleries and filters across them',t=>{
 const {$,w}=app(t);
 $('dcImages').click();
 assert.equal($('dcCards').children.length,16);
 const labels=()=>Array.from($('dcCards').children,b=>b.textContent);
 assert.ok(labels().includes('Interior design'));
 $('dcTabs').children[1].click();
 assert.equal(new Set(labels()).size,42);
 for(const style of ['Anime','Blueprint poster','Underwater','3D toy','Anime reaction GIF','16-bit arcade'])assert.ok(labels().includes(style));
 $('dcFilter').value='blueprints';$('dcFilter').dispatchEvent(new w.Event('input'));
 assert.deepEqual(labels(),['Blueprint poster']);
 $('dcCards').firstChild.click();
 assert.equal($('dcStyle').textContent,'Blueprint poster');
 assert.equal($('dcEditor').hidden,false);
 $('dcExit').click();
 $('cat-input').value='Draw an anime cat';$('cat-send').click();
 assert.equal($('dcStyle').textContent,'Anime');
 assert.equal($('artPrompt').value,'Draw an anime cat');
});
test('saved preferences follow new chats and can be forgotten, and search reads full turns',async t=>{
 const {$,w}=app(t);
 const ask=async text=>{$('cat-input').value=text;$('cat-send').click();await tick()};
 await ask('Remember that my favorite color is violet');
 await ask('11 times 7');
 $('dcNew').click();assert.doesNotMatch($('cat-log').textContent,/violet/);
 await ask('What is my favorite color?');
 assert.match($('cat-log').textContent,/violet/);
 assert.equal($('dcList').children.length,2);
 $('dcFind').value='77';$('dcFind').dispatchEvent(new w.Event('input'));
 assert.equal($('dcList').children.length,1);
 $('dcList').querySelector('button').click();
 assert.match($('cat-log').textContent,/11 times 7/);
 $('dcMemory').click();$('dcNotes').querySelector('button:last-child').click();$('dcNew').click();
 await ask('What do you remember?');
 assert.match($('cat-log').textContent,/No saved notes/);
});
test('direct images link and blocked storage still allow temporary chats',async t=>{
 const {$,w}=app(t);
 w.location.hash='#images';await tick();
 assert.equal($('abilities').open,true);$('dcExit').click();
 const change=async user=>{w.document.dispatchEvent(new w.CustomEvent('drip-account',{detail:user}));await tick()};
 await change('One');assert.match($('dcWarning').textContent,/Storage unavailable/);
 $('cat-input').value='Remember that I like otters';$('cat-send').click();await tick();
 assert.match($('cat-log').textContent,/otters/);
 await change('Two');
 assert.doesNotMatch($('cat-log').textContent,/otters/);assert.doesNotMatch($('dcList').textContent,/otters/);
 $('dcMemory').click();assert.doesNotMatch($('dcNotes').textContent,/otters/);
});
