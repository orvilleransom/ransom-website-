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
 assert.equal($('instantArt').textContent,'Try AI style');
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
 const choose=key=>$('dcModelChoices').querySelector('input[value="'+key+'"]').click();
 const finish=async worker=>{worker.onmessage({data:{pixels:new w.Uint8ClampedArray(512*512*4)}});await tick()};
 const start=async()=>{$('localArt').click();$('artGo').click();await tick()};
 return {...a,scripts,choose,finish,start};
}

test('image models wait for consent and use the selected weights without losing the prompt',async t=>{
 const {w,$,workers,choose,start,finish,scripts}=imageApp(t);
 $('dcShortImages').click();$('dcFree').click();
 assert.equal($('dcModelChoices').querySelector(':checked').value,'sdxs');
 assert.equal($('dcModelChoices').querySelectorAll('img').length,3);
 $('artPrompt').value='An orange kitten on a bicycle';
 $('localArt').click();assert.match($('dcModelSize').textContent,/1\.8 GB/);
 choose('sana');
 assert.equal($('artConfirm').hidden,true);
 $('localArt').click();assert.match($('dcModelSize').textContent,/7\.7 GB/);
 $('dcModelCancel').click();assert.equal($('artConfirm').hidden,true);
 choose('turbo');assert.match($('dcModelSize').textContent,/2\.6 GB/);
 assert.equal(workers.length,0);
 await start();const worker=workers[0];
 assert.match(worker.message,/orange kitten on a bicycle/);
 assert.match(scripts[0],/stabilityai\/sd-turbo/);
 assert.match(scripts[0],/madebyollin\/taesd/);
 assert.doesNotMatch(scripts[0],/orange kitten/);
 assert.doesNotThrow(()=>new w.Function(scripts[0]));
 worker.onmessage({data:{note:'Loading',percent:37}});
 assert.equal($('dcLoadBar').value,37);
 await finish(worker);
 assert.equal($('dcLoadBar').hidden,true);
 assert.match($('artMsg').textContent,/SD-Turbo · Available for this visit/);
 $('artAgain').click();await tick();assert.equal(workers.length,1);
 assert.equal($('artStop').hidden,false);
 await finish(worker);
 choose('sdxs');assert.equal(worker.terminated,true);
 await start();assert.match(scripts[1],/IDKiro\/sdxs-512-dreamshaper/);
 $('artStop').click();
 assert.equal(workers[1].terminated,true);assert.equal(workers[1].onmessage,null);
 assert.equal($('artPrompt').readOnly,false);
 assert.equal($('artPrompt').value,'An orange kitten on a bicycle');
 assert.equal($('artOptions').hidden,false);
});

test('image drawing checks device capacity and handles cancellation during a storage check',async t=>{
 const {w,$,workers,choose,start}=imageApp(t);
 Object.defineProperty(w.navigator,'deviceMemory',{value:4});
 $('dcShortImages').click();$('dcFree').click();$('artPrompt').value='A puppy';
 choose('sana');await start();assert.match($('artMsg').textContent,/8 GB of memory/);
 const storage={estimate:async()=>({quota:2e9})};
 Object.defineProperty(w.navigator,'storage',{value:storage});
 choose('turbo');await start();assert.match($('artMsg').textContent,/browser storage/);
 let resume;
 storage.estimate=()=>new Promise(resolve=>{resume=resolve});
 choose('sdxs');await start();$('artStop').click();resume({quota:16e9});await tick();
 assert.equal(workers.length,0);assert.equal($('artStop').hidden,true);
 assert.equal($('artPrompt').value,'A puppy');
 storage.estimate=async()=>({quota:16e9});
 await start();workers[0].onerror();await tick();
 assert.equal(workers[0].terminated,true);
 assert.match($('artMsg').textContent,/SDXS could not run/);
 assert.equal($('instantArt').disabled,false);
});

test('video scenes share one selected model and characters can use another',async t=>{
 const {w,$,workers,scripts,finish}=imageApp(t);
 $('dcVideos').click();$('dcSceneModel').value='turbo';$('dcSceneModel').onchange();
 assert.match($('dcSceneAI').textContent,/SD-Turbo/);
 assert.equal(workers.length,0);
 $('dcScenes').value='Blue mountains\nA red bicycle';$('dcSceneAI').click();await tick();
 assert.match(scripts[0],/stabilityai\/sd-turbo/);
 assert.match(workers[0].message,/Blue mountains/);
 await finish(workers[0]);
 assert.match(workers[0].message,/red bicycle/);
 await finish(workers[0]);assert.equal(workers.length,1);
 assert.equal($('dcTimeline').querySelectorAll('img').length,2);
 const detail={text:'A cat',style:'Anime',modelKey:'sana',signal:new w.AbortController().signal,notify(){}};
 w.document.dispatchEvent(new w.CustomEvent('character-render',{detail}));await tick();
 assert.equal(workers[0].terminated,true);
 assert.match(scripts[1],/Sana_Sprint/);assert.match(scripts[1],/"textQuant":"q4"/);
 assert.match(workers[1].message,/cat/);
 await finish(workers[1]);assert.match(await detail.result,/^data:image\/png/);
 w.document.dispatchEvent(new w.CustomEvent('release-creator'));assert.equal(workers[1].terminated,true);
});

test('the image editor checks descriptions before starting any model',async t=>{
 const {$,workers,choose}=imageApp(t);
 $('dcShortImages').click();$('dcFree').click();
 for(const key of ['sdxs','turbo','sana']){
   choose(key);
   for(const [value,message] of [['  ',/Describe a scene/],['explicit gore',/family-friendly/]]){
     $('artPrompt').value=value;
     $('localArt').click();
     assert.match($('artMsg').textContent,message);
     assert.equal($('artConfirm').hidden,true);
     assert.equal($('artPrompt').value,value);
     assert.equal($('artActions').hidden,true);
   }
 }
 assert.equal(workers.length,0);
});
