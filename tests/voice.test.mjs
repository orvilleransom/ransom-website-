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

function photoApp(t){
 const a=app(t),{w,$}=a;
 w.MediaRecorder={isTypeSupported:()=>true};w.HTMLCanvasElement.prototype.captureStream=()=>{};
 w.HTMLElement.prototype.scrollIntoView=()=>{};
 w.HTMLImageElement.prototype.decode=async function(){this.width=640;this.height=480};
 w.HTMLCanvasElement.prototype.getContext=()=>({drawImage(){},getImageData:()=>({data:new Uint8ClampedArray(320*320*4)})});
 w.HTMLCanvasElement.prototype.toBlob=fn=>fn(new w.Blob(['image'],{type:'image/png'}));
 w.HTMLCanvasElement.prototype.toDataURL=()=> 'data:image/png;base64,aQ==';
 const upload=async(...names)=>{
   Object.defineProperty($('dcFiles'),'files',{configurable:true,value:names.map(n=>new w.File(['img'],n+'.png',{type:'image/png'}))});
   await $('dcFiles').onchange({target:$('dcFiles')});await tick();
 };
 return {...a,upload,ask:async text=>{$('cat-input').value=text;$('cat-send').click();await tick()}};
}
test('a video request uses the attached photos, with size, motion, and editable order',async t=>{
 const {ask,$,upload}=photoApp(t);
 $('dcPhoto').click();await upload('fox','tabby');
 await ask('Make a vertical 2 second video of these photos underwater');
 assert.equal($('dcMovie').hidden,false);
 assert.equal($('dcMotion').value,'sea');
 assert.equal($('dcFormat').value,'720x1280');
 assert.equal($('dcDuration').value,'2');
 assert.equal($('dcIsolate').checked,true);
 assert.equal($('dcFrames').children.length,2);
 assert.match($('dcProgress').textContent,/2 selected · 4 seconds/);
 const order=()=>Array.from($('dcTimeline').querySelectorAll('img'),el=>el.alt);
 assert.deepEqual(order(),['1. fox','2. tabby']);
 $('dcTimeline').querySelector('[aria-label="Move earlier picture 2"]').click();
 assert.deepEqual(order(),['1. tabby','2. fox']);
 $('dcTimeline').querySelector('[aria-label="Remove picture 2"]').click();
 assert.deepEqual(order(),['1. tabby']);
 $('dcReturn').click();$('dcNew').click();await ask('Animate this');
 assert.equal($('dcIsolate').checked,false);
});
test('reopening the editor before a delayed close event keeps the new source intact',async t=>{
 const {ask,$,w,upload}=photoApp(t);
 $('dcPhoto').click();await upload('tabby');
 await ask('Remove the background from this photo');
 assert.equal($('dcBackground').value,'clear');assert.equal($('dcMatte').hidden,false);
 $('dcExit').click();await ask('turn this into anime');
 $('abilities').dispatchEvent(new w.Event('close'));
 assert.equal($('dcStyle').textContent,'Anime');assert.equal($('dcSource').getAttribute('src'),'blob:fake');
 assert.equal($('instantArt').textContent,'Redraw photo');
 $('dcEditModes').querySelector('[data-mode="transfer"]').click();
 assert.equal($('instantArt').textContent,'Try colors');
 $('dcReferencePick').click();await upload('landscape');
 assert.equal($('dcReferenceReset').hidden,false);
 $('dcReferenceReset').click();assert.equal($('dcReferenceReset').hidden,true);
 $('dcEditModes').querySelector('[data-mode="effect"]').click();
 assert.equal($('instantArt').textContent,'Apply effect');
});
test('cancelling cutout during model download prevents stale saves and restores editing',async t=>{
 const {ask,$,w,upload}=photoApp(t);
 $('dcPhoto').click();await upload('puppy');
 await ask('Put this photo underwater');
 const signals=[];
 w.fetch=(_url,{signal})=>new Promise((_,reject)=>{
   signals.push(signal);signal.addEventListener('abort',()=>reject(signal.reason));
 });
 $('instantArt').click();await tick();
 assert.ok(signals.length>0);assert.equal($('artStop').hidden,false);
 $('artStop').click();await tick();
 assert.ok(signals.every(s=>s.aborted));
 assert.equal($('dcCompare').hidden,true);assert.equal($('artOptions').hidden,false);
 assert.equal($('dcPick').disabled,false);assert.equal($('artActions').hidden,true);
});
test('chat history recall respects memory settings and favorites can be updated and forgotten',async t=>{
 const {ask,$,w}=photoApp(t);
 await ask('Remember that my favorite color is blue');
 await ask('My favorite color is green');
 assert.equal($('dcNotes').querySelectorAll('.dcLine').length,1);
 await ask('12 times 9');$('dcNew').click();
 await ask('What did I ask about times?');assert.match($('cat-log').textContent,/12 times 9/);
 await ask('Forget my favorite color');assert.equal($('dcNotes').querySelectorAll('.dcLine').length,0);
 $('dcRecall').checked=false;$('dcRecall').dispatchEvent(new w.Event('change'));
 $('dcNew').click();await ask('What did I ask about times?');
 assert.match($('cat-log').textContent,/Memory is off/);
 assert.doesNotMatch($('cat-log').textContent,/12 times 9/);
});
test('a subject outside the instant illustrator stays in the AI video prompt',async t=>{
 const {ask,$}=photoApp(t);
 await ask('Make a video of a train pulling into a station');
 assert.equal($('dcScenes').value,'a train pulling into a station');
 assert.equal($('dcFromText').open,true);
 assert.match($('dcProgress').textContent,/Use local AI/);
 assert.equal($('dcTimeline').children.length,0);
});

function imageApp(t){
 const a=photoApp(t),{w,$}=a,scripts=[];
 const Blob=w.Blob;
 w.Blob=class extends Blob{
   constructor(parts,opts){super(parts,opts);if(opts?.type==='text/javascript')scripts.push(parts[0]);}
 };
 w.ImageData=class{};
 w.HTMLCanvasElement.prototype.getContext=()=>({drawImage(){},putImageData(){}});

 const finish=async (worker,size=512)=>{
   worker.onmessage({data:{width:size,height:size,pixels:new w.Uint8ClampedArray(size*size*4)}});await tick()
 };
 const start=async()=>{$('localArt').click();$('artGo').click();await tick()};
 return {...a,scripts,finish,start};
}

test('Imager starts with one consent, one worker and one generation per request',async t=>{
 const {ask,$,workers,start,finish,scripts,w}=imageApp(t);
 w.fetch=async()=>{throw Error('offline')};
 await ask('Draw a realistic photo of an orange kitten in a blue astronaut suit on the moon');
 assert.equal($('dcModelChoices').hidden,true);
 assert.equal($('dcModelChoices').querySelectorAll('input').length,0);
 assert.equal($('artConfirm').hidden,false);
 assert.match($('dcModelSize').textContent,/2\.6 GB/);
 assert.equal(workers.length,0);
 $('dcModelCancel').click();assert.equal($('artConfirm').hidden,true);
 await start();assert.match(scripts[0],/stabilityai\/sd-turbo/);assert.match(scripts[0],/"steps":2/);
 assert.match(workers[0].message.prompt,/^a realistic photo of an orange kitten in a blue astronaut suit on the moon/);
 assert.equal($('dcLive').hidden,false);assert.equal($('dcLivePrompt').textContent,workers[0].message.prompt);
 assert.match($('dcLiveStatus').textContent,/Imager is drawing/);
 workers[0].onmessage({data:{note:'Loading',percent:37}});assert.equal($('dcLoadBar').value,37);
 await finish(workers[0]);await tick();
 assert.equal(workers.length,1);assert.equal(scripts.length,1);
 assert.match($('artMsg').textContent,/Imager/);
 assert.equal($('dcLiveDrafts'),null);assert.match($('dcLiveStatus').textContent,/Final image ready/);
 assert.equal($('artActions').hidden,false);assert.equal($('artSave').textContent,'Save PNG');
 $('artAgain').click();await tick();assert.equal($('artConfirm').hidden,true);
 assert.equal(workers.length,1);assert.equal(workers[0].terminated,undefined);
 $('artStop').click();assert.equal(workers[0].terminated,true);
 assert.equal($('artPrompt').readOnly,false);assert.match($('dcLiveStatus').textContent,/Stopped/);
 assert.match($('artPrompt').value,/orange kitten/);$('artPrompt').oninput();assert.equal($('dcLive').hidden,true);
});
test('Imager validates prompts and prevents late storage checks from starting workers',async t=>{
 const {w,$,workers,start}=imageApp(t);
 $('dcImages').click();$('dcFree').click();
 for(const [text,reason] of [[' ',/Describe a scene/],['explicit gore',/family-friendly/]]){
  $('artPrompt').value=text;$('localArt').click();assert.match($('artMsg').textContent,reason);
  assert.equal($('artConfirm').hidden,true);
 }
 $('artPrompt').value='A puppy';
 Object.defineProperty(w.navigator,'deviceMemory',{value:2,configurable:true});
 await start();assert.match($('artMsg').textContent,/4 GB of memory/);assert.equal(workers.length,0);
 Object.defineProperty(w.navigator,'deviceMemory',{value:4,configurable:true});
 let resume;
 Object.defineProperty(w.navigator,'storage',{value:{estimate:()=>new Promise(resolve=>{resume=resolve})}});
 $('localArt').click();await tick();$('artStop').click();resume({quota:16e9});await tick();
 assert.equal(workers.length,0);assert.equal($('artStop').hidden,true);
 assert.equal($('artPrompt').value,'A puppy');
});
function imagerRuntime(){
 const source=main.slice(main.indexOf('  function creativeBrief('),main.indexOf('  function pictureSubject('));
 return new Function('navigator','renderLocal',source+';return {renderCreative}')({},null);
}
test('Imager calls one fixed model once, with action and setting explicit, on every supported device',async()=>{
 const {renderCreative}=imagerRuntime(),frame={pixels:new Uint8ClampedArray(4),width:1,height:1};
 for(const memory of [4,8,16]){
  const calls=[],stages=[];
  const result=await renderCreative('a cat surfing in space',new AbortController().signal,()=>{},42,{
   memory,generate:async(key,prompt,signal,notify,seed)=>{calls.push(key);assert.equal(seed,42);assert.match(prompt,/cat surfing in space.*surfboard.*star field/);return frame},
   stage:event=>stages.push(event.type)
  });
  assert.deepEqual(calls,['turbo']);assert.equal(result,frame);assert.deepEqual(stages,['plan','drawing','complete']);
 }
});
test('Imager does not silently retry on model failure or cancellation',async()=>{
 const {renderCreative}=imagerRuntime(),calls=[];
 await assert.rejects(renderCreative('fox',new AbortController().signal,()=>{},5,{memory:4,generate:async key=>{calls.push(key);throw Error('offline')}}),/offline/);
 assert.deepEqual(calls,['turbo']);
 const ctrl=new AbortController();ctrl.abort();
 await assert.rejects(renderCreative('fox',ctrl.signal,()=>{},5,{memory:4,generate:async()=>assert.fail('generation after cancel')}),/abort/i);
});
test('video and character tools use the same Imager engine',async t=>{
 const {w,$,workers,scripts}=imageApp(t);
 const crew=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].find(m=>m[1].includes("dialog=el('crew')"))[1];
 w.eval(crew);
 assert.equal($('characterModel').value,'auto');
 assert.equal($('dcSceneModel').value,'auto');assert.equal($('dcSceneModel').hidden,true);
 assert.match($('dcSceneAI').textContent,/Imager/);
 const controller=new w.AbortController(),detail={text:'Two foxes beside a castle at night',style:'Watercolor',signal:controller.signal,notify(){}};
 w.document.dispatchEvent(new w.CustomEvent('character-render',{detail}));await tick();
 assert.match(workers[0].message.prompt,/^Two foxes beside a castle at night, Watercolor/);
 assert.doesNotMatch(workers[0].message.prompt,/solo|studio|mascot|full body/);
 assert.match(scripts[0],/stabilityai\/sd-turbo/);controller.abort();
 await assert.rejects(detail.result);
});
test('preset sketches remain separate from AI and reject missing details',async t=>{
 const {w,$,workers}=imageApp(t);
 const noop=()=>{},gradient={addColorStop:noop};let draws=0;
 w.HTMLCanvasElement.prototype.getContext=()=>new Proxy({createLinearGradient:()=>gradient,drawImage(){draws++},getImageData:()=>({data:new w.Uint8ClampedArray(4)})},{get:(obj,k)=>obj[k]??noop});
 $('dcImages').click();$('dcFree').click();
 $('artPrompt').value='a blue truck in the mountains';$('instantArt').click();await tick();
 assert.match($('artMsg').textContent,/needs an image model/);assert.equal(draws,0);
 $('artPrompt').value='snowy mountains at sunset';$('instantArt').click();await tick();
 assert.match($('artMsg').textContent,/Simple sketch/);assert.ok(draws>0);assert.equal(workers.length,0);
});

test('style transfer preserves proportions and uses a larger working image when memory allows',async t=>{
 const {w,$,ask,upload}=photoApp(t);
 Object.defineProperty(w.navigator,'deviceMemory',{value:8});
 w.HTMLImageElement.prototype.decode=async function(){this.width=1920;this.height=1080};
 $('dcPhoto').click();await upload('landscape');await ask('Turn this into anime');
 $('dcEditModes').querySelector('[data-mode="transfer"]').click();
 const sizes=[];
 w.HTMLCanvasElement.prototype.getContext=function(){return {drawImage:()=>sizes.push([this.width,this.height])}};
 w.fetch=()=>Promise.reject(Error('Offline test'));
 w.console.warn=()=>{};
 $('instantArt').click();await tick();
 assert.deepEqual(sizes[0],[1024,576]);
 assert.equal($('artStop').hidden,true);
 assert.match($('artMsg').textContent,/Could not load photo AI/);
 assert.equal($('dcSource').getAttribute('src'),'blob:fake');
});

test('action prompts distinguish vehicles and respect a requested camera angle',async t=>{
 const {w,$,workers,start,finish}=imageApp(t);
 w.fetch=async()=>{throw Error('offline')};
 $('dcImages').click();$('dcFree').click();
 $('artPrompt').value='A blue mountain bike racing downhill';
 await start();
 assert.match(workers[0].message.prompt,/blue mountain bicycle, full side view, action photography/);
 await finish(workers[0]);await tick();assert.equal(workers.length,1);
 $('artPrompt').value='A red dirt bike jumping viewed from above';
 $('artPrompt').oninput();$('localArt').click();await tick();
 assert.doesNotMatch(workers[0].message.prompt,/side view/);
 await finish(workers[0]);await tick();assert.equal(workers.length,1);
});

test('upload keeps the typed photo edit separate from captions and opens Redraw',async t=>{
 const {$,upload,workers}=photoApp(t);
 $('dcImages').click();$('dcFree').click();
 $('artPrompt').value='Give the kitten a purple space suit';
 $('dcPick').click();await upload('kitten');
 assert.equal($('dcEditor').hidden,false);
 assert.equal($('artPrompt').value,'Give the kitten a purple space suit');
 assert.equal($('dcStyle').textContent,'Auto style');
 $('dcStyle').click();
 Array.from($('dcCards').children).find(el=>el.textContent==='Anime').click();
 assert.equal($('dcEditModes').querySelector('[aria-pressed="true"]').dataset.mode,'redraw');
 assert.equal($('artPrompt').value,'Give the kitten a purple space suit');
 assert.equal($('artPrompt').getAttribute('aria-label'),'Describe the edit');
 assert.equal($('dcCaption').value,'');
 $('instantArt').click();
 assert.equal($('dcRedrawConfirm').hidden,false);
 assert.equal(workers.length,0);
 $('dcRedrawCancel').click();
 assert.equal($('dcRedrawConfirm').hidden,true);
 assert.equal($('artPrompt').value,'Give the kitten a purple space suit');
});

test('chat keeps both a photo and a custom scene request for the redraw model',async t=>{
 const {$,ask,upload}=photoApp(t);
 $('dcPhoto').click();await upload('kitten');
 const request='Make this photo into an anime scene with a castle in the background';
 await ask(request);
 assert.equal($('dcSource').getAttribute('src'),'blob:fake');
 assert.equal($('dcStyle').textContent,'Anime');
 assert.equal($('artPrompt').value,request);
 assert.equal($('dcEditModes').querySelector('[aria-pressed="true"]').dataset.mode,'redraw');
});

test('a new photo uses the chosen style even without words and respects cancel and safety checks',async t=>{
 const {w,$,upload}=photoApp(t);
 const calls=[];
 w.fetch=(url,{signal,credentials})=>new Promise((_,reject)=>{
   calls.push({url,signal,credentials});signal.addEventListener('abort',()=>reject(signal.reason))
 });
 $('dcImages').click();$('dcUpload').click();await upload('tabby');
 Array.from($('dcCards').children).find(el=>el.textContent==='Anime').click();
 assert.equal($('artPrompt').value,'');
 $('instantArt').click();
 assert.equal(calls.length,0);
 $('dcRedrawGo').click();$('dcRedrawGo').click();await tick();
 assert.equal(calls.length,1);
 assert.equal(calls[0].credentials,'omit');
 assert.equal(calls[0].url.includes('tabby'),false);
 assert.equal($('artPrompt').readOnly,true);
 assert.equal($('dcChange').disabled,true);
 $('artStop').click();await tick();
 assert.equal(calls[0].signal.aborted,true);
 assert.equal($('dcCompare').hidden,true);
 assert.equal($('artActions').hidden,true);
 assert.equal($('dcSource').getAttribute('src'),'blob:fake');
 assert.equal($('dcChange').disabled,false);
 $('artPrompt').value='nsfw';$('instantArt').click();
 assert.match($('artMsg').textContent,/family-friendly/);
 assert.equal($('dcRedrawConfirm').hidden,true);
 assert.equal(calls.length,1);
});

test('redraw requires either a style or an instruction and keeps both editable after a storage failure',async t=>{
 const {w,$,upload}=photoApp(t);
 Object.defineProperty(w.navigator,'storage',{value:{estimate:async()=>({quota:5e8})}});
 $('dcImages').click();$('dcFree').click();$('dcPick').click();await upload('kitten');
 $('instantArt').click();assert.match($('artMsg').textContent,/Pick a style/);
 assert.equal(w.document.activeElement,$('artPrompt'));
 $('artPrompt').value='wearing a purple hat';$('artPrompt').oninput();
 $('instantArt').click();$('dcRedrawGo').click();await tick();
 assert.match($('artMsg').textContent,/storage/);
 assert.equal($('artPrompt').value,'wearing a purple hat');
 assert.equal($('artPrompt').readOnly,false);
 assert.equal($('dcPick').disabled,false);
 $('dcEditModes').querySelector('[data-mode="transfer"]').click();
 assert.equal($('artPrompt').hidden,true);
 assert.equal($('dcCaption').hidden,false);
 $('dcCaption').value='Look at me';
 $('dcEditModes').querySelector('[data-mode="redraw"]').click();
 assert.equal($('dcCaption').hidden,true);
 assert.equal($('artPrompt').value,'wearing a purple hat');
 $('dcRemove').click();assert.equal($('artPrompt').value,'wearing a purple hat');
 assert.equal($('dcRedrawOptions').hidden,true);
});

test('Mini me offers a lightweight scene with cutouts, and written changes enable AI redraw',async t=>{
 const {w,$,ask,upload}=photoApp(t);
 $('dcPhoto').click();await upload('tabby');await ask('Mini me');
 assert.equal($('dcStyle').textContent,'Mini me');
 assert.equal($('instantArt').textContent,'Make Mini me');
 assert.equal($('dcRedrawOptions').hidden,true);
 $('artPrompt').value='on a picnic table in the forest';$('artPrompt').dispatchEvent(new w.Event('input'));
 assert.equal($('dcRedrawOptions').hidden,false);
 $('instantArt').click();
 assert.equal($('dcRedrawConfirm').hidden,false);
 $('artPrompt').value='';$('artPrompt').dispatchEvent(new w.Event('input'));
 assert.equal($('dcRedrawConfirm').hidden,true);
 assert.equal($('instantArt').textContent,'Make Mini me');
});

test('photo diffusion uses the input pixels, style and words together, and preserves the alpha channel',async()=>{
 const extract=(start,end)=>main.slice(main.indexOf(start),main.indexOf(end,main.indexOf(start)));
 const {redrawPhoto,photoPrompt,photoTokens}=new Function(
   extract('  const styles=[','  const sheets=')+
   extract('  function photoTokens(','  function redrawWorker(')+
   extract('  function photoPrompt(','  async function redrawDraft(')+
   'return {redrawPhoto,photoPrompt,photoTokens}')();
 const prompt=photoPrompt('Turn this into a cat in a red suit',25);
 assert.match(prompt,/Anime/);assert.match(prompt,/cat in a red suit/);assert.match(prompt,/cel shading/);
 assert.doesNotMatch(prompt,/turn this/i);
 const ids=photoTokens('cat',{ 'cat</w>':2368 },'#version: 0.2\nc a\nca t</w>');
 assert.deepEqual([...ids.slice(0,4)],[49406,2368,49407,0]);assert.equal(ids.length,77);
 const pixels=new Uint8ClampedArray(64*64*4);pixels.set([255,0,128,75]);
 const stages=[];
 const result=await redrawPhoto({pixels,width:64,height:64,prompt,timesteps:[699,349]},
   {'a':11,'r':23},'#version: 0.2',async(name,feeds)=>{
     stages.push(name);
     if(name==='vae_encoder'){
       const [rgb,dims]=feeds.sample;
       assert.deepEqual(dims,[1,3,64,64]);assert.equal(rgb[0],1);assert.equal(rgb[4096],-1);
       return new Float32Array(4*64).fill(.25)
     }
     if(name==='text_encoder'){
       assert.equal(feeds.input_ids[0][1],11);
       return new Float32Array(77*1024).fill(12)
     }
     if(name==='unet'){
       assert.equal(feeds.encoder_hidden_states[0][0],12);
       assert.deepEqual(feeds.sample[1],[1,4,8,8]);
       assert.ok(feeds.sample[0].every(Number.isFinite));
       return new Float32Array(4*64)
     }
     assert.deepEqual(feeds.latent_sample[1],[1,4,8,8]);
     return new Float32Array(3*4096).fill(1)
   });
 assert.deepEqual([...result.slice(0,4)],[255,255,255,75]);
 assert.deepEqual(stages,['vae_encoder','text_encoder','unet','unet','vae_decoder']);
});

test('video defaults to subject motion and routes riding and dialogue into the editor',async t=>{
 const {ask,$,upload}=photoApp(t);
 $('dcVideos').click();
 assert.equal($('dcMotion').value,'auto');
 assert.match($('dcClipFile').accept,/video/);
 assert.equal($('dcClipStyle').value,'comic');
 $('dcReturn').click();$('dcPhoto').click();await upload('desert');
 await ask('Make a video of this dirt bike riding and the rider says “Go for it!”');
 assert.equal($('dcMotion').value,'ride');
 assert.equal($('dcTimeline').children.length,1);
 assert.equal($('dcVoiceLine').value,'Go for it!');
 assert.equal($('dcVoiceBox').open,true);
 $('dcExport').click();
 assert.match($('dcVoiceStatus').textContent,/record/i);
 $('dcReset').click();
 assert.equal($('dcVoiceLine').value,'');
 assert.equal($('dcTimeline').children.length,0);
});
test('the movie microphone waits for a tap and closes a late permission grant',async t=>{
 let allow,calls=0;
 const a=app(t,{permission:()=>{calls++;return new Promise(resolve=>{allow=resolve})}});
 const {$,w}=a;
 w.MediaRecorder=class {static isTypeSupported(){return true}};
 $('dcVideos').click();$('dcVoiceBox').open=true;
 assert.equal(calls,0);
 $('dcRecordVoice').click();await tick();
 assert.equal(calls,1);
 $('dcReturn').click();
 const late=a.stream();allow(late);await tick();
 assert.equal(late.track.stopped,true);
});

// Exercise the real media pipeline when a local Chrome binary is available
// (including on the Ubuntu CI runner). No microphone permission or network
// downloads are needed. Use an oscillator as a synthetic voice source.
import {existsSync,mkdtempSync,rmSync} from 'node:fs';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const chrome=['/usr/bin/google-chrome','/usr/lib/chromium/chromium'].find(p=>existsSync(p));
test('browser exports a moving bike and restyles the result with its sound', {skip:!chrome,timeout:65000},async t=>{
 const dir=mkdtempSync(join(tmpdir(),'drip-video-'));
 const run=async()=>{
  const $=id=>document.getElementById(id),sleep=ms=>new Promise(r=>setTimeout(r,ms));
  const check=(v,msg)=>{if(!v)throw Error(msg)};
  const until=async(fn,msg)=>{
   for(let i=0;i<180;i++){if(fn())return;await sleep(75)}
   throw Error(msg+' / '+$('dcProgress').textContent+' / '+$('dcVoiceStatus').textContent)
  };
  function put(id,file){
   const files=new DataTransfer();files.items.add(file);
   $(id).files=files.files;$(id).dispatchEvent(new Event('change'))
  }
  await sleep(300);
  $('cat-launch').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
  check($('cat-open').checked,'Enter did not open the chat');
  if($('dcMenu').clientWidth)$('dcMenu').click();
  $('dcVideos').click();
  check($('dcMovie').clientWidth>0,'Editor hidden');
  check($('dcMovie').scrollWidth<=$('dcMovie').clientWidth+2,'Editor horizontal overflow');
  const layout=document.createElement('iframe');
  layout.style.cssText='position:absolute;top:0;left:0;border:0;width:1280px;height:800px';
  await new Promise(resolve=>{layout.onload=resolve;layout.src='/layout#videos-studio';document.body.append(layout)});
  const control=id=>layout.contentDocument.getElementById(id);
  await until(()=>control('dcMovie')?.clientWidth>0,'Direct video link');
  for(const width of [1280,390,320]){
   layout.style.width=width+'px';
   control('dcVoiceBox').open=true;
   const editor=control('dcMovie');
   check(editor.scrollWidth<=editor.clientWidth+2,'Layout overflow at '+width);
   for(const id of ['dcImportClip','dcRecordVoice','dcMotion','dcExport']){
    const button=control(id);
    check(button.getBoundingClientRect().height>=42,'Small touch target '+id);
    if(!button.disabled){button.focus();check(layout.contentDocument.activeElement===button,'Focus '+id)}
   }
  }
  layout.remove();
  const card=document.createElement('canvas');card.width=420;card.height=280;
  const g=card.getContext('2d');
  g.strokeStyle='#191923';g.lineWidth=12;
  for(const x of [95,325]){g.beginPath();g.arc(x,200,47,0,2*Math.PI);g.stroke()}
  g.fillStyle='#0266fd';g.fillRect(90,88,226,60);
  const blob=await new Promise(r=>card.toBlob(r));
  $('dcImportMovie').click();put('dcFiles',new File([blob],'ride.png',{type:'image/png'}));
  await until(()=>$('dcTimeline').children.length===1,'Photo import');
  $('dcDuration').value='2';
  $('dcPreview').click();await until(()=>$('dcProgress').textContent.startsWith('Preview ·'),'Preview');
  $('dcStop').click();check(!$('dcExport').disabled&&$('dcFilm').hidden,'Cancel preview');
  $('dcVoiceBox').open=true;
  const source=new AudioContext(),out=source.createMediaStreamDestination(),tone=source.createOscillator();
  tone.connect(out);tone.start();await source.resume();
  Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>out.stream});
  $('dcRecordVoice').click();await until(()=>!$('dcEndVoice').disabled,'Microphone start');
  await sleep(1400);$('dcEndVoice').click();await until(()=>!$('dcTake').hidden,'Voice saved');
  check(out.stream.getAudioTracks()[0].readyState==='ended','Microphone still open');
  await source.close();
  for(let i=0;i<2;i++){
   $('dcExport').click();
   await until(()=>$('dcViewer').open&&$('dcDownload').href,'Video '+(i+1));
   const result=await (await fetch($('dcDownload').href)).blob();
   check(result.size>5000,'Empty video');
   const player=$('dcStage').querySelector('video');
   const audio=new AudioContext(),meter=audio.createAnalyser();
   audio.createMediaElementSource(player).connect(meter);meter.connect(audio.destination);await audio.resume();
   const sample=new Uint8Array(meter.fftSize);
   let peak=0,positions=[];
   await player.play();
   for(let j=0;j<70&&!player.ended;j++){
    await sleep(50);meter.getByteTimeDomainData(sample);peak=Math.max(peak,Math.max(...sample));
    g.drawImage(player,0,0,420,280);
    const pixels=g.getImageData(0,0,420,280).data;
    let sum=0,count=0;
    for(let p=0;p<pixels.length;p+=4)if(pixels[p+2]>180&&pixels[p]<70){
      sum+=p/4%420;count++
    }
    if(count>120)positions.push(sum/count)
   }
   check(peak>145,'Silent export '+i);
   check(positions.length>4&&Math.max(...positions)-Math.min(...positions)>55,'Motion missing '+i);
   check(player.currentTime>1.6&&player.currentTime<2.6,'Unexpected duration '+player.currentTime);
   await audio.close();$('dcViewer').close();
   if(i===0){
    $('dcReset').click();put('dcClipFile',new File([result],'source.'+result.type.split('/')[1],{type:result.type}));
    await until(()=>!$('dcClipPanel').hidden,'Clip import');
    check($('dcMotion').closest('#dcMovieSettings').hidden,'Photo options still visible')
   }
  }
 };
 const outcome=Promise.withResolvers();
 const server=createServer((req,res)=>{
  if(req.url==='/'||req.url==='/layout'){
   res.setHeader('Content-Type','text/html; charset=utf-8');
   res.setHeader('Content-Security-Policy',"default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:");
   if(req.url==='/layout'){res.end(html);return}
   res.end(html.replace('</body>','<script>('+run.toString()+')().then(()=>report("ok")).catch(e=>report(String(e)));function report(message){fetch("/result",{method:"POST",body:message})}</script></body>'))
  }else if(req.url==='/result'&&req.method==='POST'){
   let data='';req.on('data',d=>data+=d);req.on('end',()=>{res.end();outcome.resolve(data)})
  }else{res.writeHead(404);res.end()}
 });
 await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
 const child=spawn(chrome,['--headless','--disable-gpu','--no-first-run','--disable-background-networking','--autoplay-policy=no-user-gesture-required','--window-size=390,844','--user-data-dir='+dir,'http://127.0.0.1:'+server.address().port],{stdio:'ignore'});
 child.on('error',outcome.reject);child.once('exit',code=>outcome.reject(Error('Chrome exited '+code)));
 const timer=setTimeout(()=>outcome.reject(Error('Browser export timed out')),55000);
 t.after(async()=>{
  clearTimeout(timer);server.close();server.closeAllConnections();
  if(child.exitCode===null&&child.signalCode===null)await new Promise(resolve=>{child.once('exit',resolve);child.kill()});
  rmSync(dir,{force:true,recursive:true,maxRetries:3})
 });
 assert.equal(await outcome.promise,'ok')
});

test('Add menu keeps drafts, routes camera photos and launches existing tools',async t=>{
  const {w,$}=photoApp(t);
  $('cat-input').value='My caption';
  for(const [action,field] of [['dcCamera','dcCapture'],['dcPhoto','dcFiles'],['dcBrowseFiles','dcDocuments']]){
    let picked=false;$(field).onclick=e=>{e.preventDefault();picked=true};
    $('dcAdd').click();
    assert.ok($('dcAddMenu').open);
    assert.equal($('dcAdd').getAttribute('aria-expanded'),'true');
    $(action).click();
    assert.ok(picked);
    assert.equal($('dcAdd').getAttribute('aria-expanded'),'false');
  }
  assert.equal($('dcCapture').getAttribute('capture'),'environment');
  const files=[new w.File(['x'],'camera.png',{type:'image/png'})];
  await $('dcCapture').onchange({target:{files}});
  assert.match($('cat-log').textContent,/camera/);
  assert.equal($('cat-input').value,'My caption');
  $('dcAdd').click();$('dcAddMenu').querySelector('[data-open="dcVideos"]').click();
  assert.equal($('dcMovie').hidden,false);
});

test('Local file cards survive reopening, preview literal text and download the original',async t=>{
  const {w,$}=app(t);
  let downloaded,network=0;
  w.fetch=()=>{network++;throw Error('unexpected network')};
  w.HTMLAnchorElement.prototype.click=function(){downloaded=this.download};
  const files=[new w.File(['<b>test</b>'],'note.txt',{type:'text/plain'}),new w.File(['pdf'],'<img>.pdf',{type:'application/pdf'})];
  await $('dcDocuments').onchange({target:{files}});
  assert.equal($('cat-log').querySelectorAll('.dcFileCard').length,2);
  $('dcNew').click();
  assert.equal($('cat-log').querySelector('.dcFileCard'),null);
  $('dcList').querySelector('button').click();
  const cards=$('cat-log').querySelectorAll('.dcFileCard');
  assert.equal(cards.length,2);
  assert.equal(cards[1].querySelector('strong').textContent,'<img>.pdf');
  assert.equal(cards[1].querySelector('img'),null);
  cards[1].querySelector('button').click();
  assert.equal(downloaded,'<img>.pdf');
  const details=cards[0].querySelector('details');
  details.open=true;
  for(let i=0;i<30&&!details.querySelector('pre').textContent;i++)await tick();
  assert.equal(details.querySelector('pre').textContent,'<b>test</b>');
  assert.equal(details.querySelector('b'),null);
  assert.equal(network,0);
});

test('Paste and drop accept files and skip oversized attachments',async t=>{
  const {w,$}=photoApp(t);
  let warning='';w.alert=message=>warning=message;
  for(const mode of ['paste','drop']){
    const event=new w.Event(mode,{bubbles:true,cancelable:true});
    const files=[new w.File(['x'],mode+'.txt'),{size:33*1024*1024,name:'large.bin'}];
    Object.defineProperty(event,mode==='paste'?'clipboardData':'dataTransfer',{value:{types:['Files'],files}});
    $('cat-input').dispatchEvent(event);
    assert.ok(event.defaultPrevented);
    assert.match($('cat-log').textContent,new RegExp(mode+'.txt'));
  }
  assert.match(warning,/32 MB/);
  assert.doesNotMatch($('cat-log').textContent,/large.bin/);
});

test('Silk skips capture and voice setup without losing the draft',async t=>{
 const a=app(t);
 Object.defineProperty(a.w.navigator,'userAgent',{value:'Android KFTRWI Silk/125'});
 a.$('cat-input').value='Draft';
 for(const id of ['cat-mic','cat-talk']){
   a.$(id).click();await tick();
   assert.match(a.$('cat-note').textContent,/Fire/);
   assert.equal(a.$('cat-input').value,'Draft');
 }
 assert.equal(a.instances.length+a.workers.length+a.streams.length,0);
});

test('touch keyboard edits the actual input, respects limits and masks secret codes',t=>{
 const {w,$}=app(t);
 Object.defineProperty(w.navigator,'maxTouchPoints',{value:5});
 w.eval($('tap-keyboard').textContent);
 const key=k=>Array.from($('tap-keys').querySelectorAll('button')).find(b=>b.textContent===k).click();
 for(const id of ['account-user','account-code','cat-input']){
   const field=$(id);
   field.maxLength=3;
   let changes=0;
   field.oninput=()=>changes++;
   w.document.querySelector('[data-keys="'+id+'"]').click();
   for(const k of ['Shift','A','b','1','2','Erase','_'])key(k);
   assert.equal(field.value,'Ab_');
   assert.equal(changes,5);
   assert.equal($('tap-keys').querySelector('output').textContent,id==='account-code'?'•••':'Ab_');
   key('Done');
   assert.equal($('tap-keys').open,false);
 }
});
