import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const page=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const worker=page.split('id="song-engine">')[1].split('</script>')[0];
const ui=page.split('<script id="song-runtime">')[1].split('</script>')[0];
const {styles,artists,blank,recipe,aiOptions}=runInNewContext(
  ui.split('const host=document.getElementById')[0]+'return {styles,artists,blank,recipe,aiOptions}})()'
);
const {compose,grooves,vocal,arrange,wavBytes}=runInNewContext(
  worker+';({compose,grooves,vocal,arrange,wavBytes})',{Math,Float32Array,Uint8Array,DataView}
);
const mix=options=>({...recipe({...blank(),...options}),seed:32});
const lyrics='[Verse]\nTake a ride with me\n[Chorus]\nRace into the morning';

test('home, projects, socials and Drip Cat open the studio before the home fallback',()=>{
  assert.equal(page.split('href="#song-studio"').length-1,3);
  assert.match(page,/id="dcMusic"/);
  assert.ok(page.indexOf('id="song-studio"')<page.indexOf('id="home"'));
  assert.match(page,/id="song-ui"/);
});

test('the whole catalog resolves to playable instruments, tempos and beats',()=>{
  assert.ok(Object.keys(styles).length>=100);
  assert.ok(Object.keys(artists).length>=100);
  const instruments=['keys','bell','pad','guitar','pluck','chip','drive','brass'];
  for(const style of Object.keys(styles)){
    const s=mix({styles:[style]});
    assert.ok(s.bpm>=60&&s.bpm<=180,style);
    assert.ok(grooves[s.beat],style);
    assert.ok(instruments.includes(s.lead)&&instruments.includes(s.pad),style);
    assert.equal(s.voice,'Instrumental');
  }
  for(const artist of Object.values(artists))assert.ok(styles[artist.style]);
});

test('voice follows lyrics and styles, and tempo and instrumental overrides win',()=>{
  assert.equal(mix({styles:['Rap'],lyrics}).voice,'Rap');
  assert.equal(mix({styles:['Pop'],lyrics}).voice,'Sing');
  const s=mix({styles:['Rap','Country','Jazz'],lyrics,tempo:143,voice:'Instrumental'});
  assert.equal(s.bpm,143);
  assert.equal(s.pad,'guitar');
  assert.equal(s.lead,'brass');
  assert.equal(aiOptions(s).lyrics,'[Instrumental]');
  assert.equal(arrange(s).cues.length,0);
});

test('artist references affect the sound while model inputs use traits and original lyrics',()=>{
  const s=mix({styles:['Pop'],lyrics,artist:'Sound like Bruno Mars and Taylor Swift',description:'fast guitar'});
  assert.equal(s.beat,'funk');
  assert.equal(s.pad,'guitar');
  assert.equal(s.traits.length,2);
  const options=aiOptions(s);
  assert.doesNotMatch(options.prompt,/Bruno Mars|Taylor Swift/i);
  assert.match(options.prompt,/syncopated guitar/);
  assert.match(options.prompt,/singing vocals/);
  assert.equal(options.lyrics,lyrics);
  assert.equal(mix({artist:'not in the catalog'}).traits.length,0);
});

test('mix renders stereo audio with a consistent 16-bit WAV header and different remixes',()=>{
  const fast=mix({styles:['EDM'],tempo:180,seconds:8});
  const {l,r}=compose(fast,null,()=>{});
  assert.ok(l.length>32000*7&&l.length===r.length);
  assert.ok(l.every(x=>Number.isFinite(x)&&Math.abs(x)<=1));
  assert.ok(l.some((x,i)=>Math.abs(x-r[i])>.02));
  assert.ok(l.some(x=>Math.abs(x)>.25));
  const bytes=wavBytes(l,r), header=new DataView(bytes);
  assert.equal(Buffer.from(bytes).toString('ascii',0,4),'RIFF');
  assert.equal(header.getUint32(24,true),32000);
  assert.equal(header.getUint16(22,true),2);
  assert.equal(header.getUint16(34,true),16);
  assert.equal(header.getUint32(40,true)+44,bytes.byteLength);
  const other=compose({...fast,seed:777},null,()=>{});
  assert.ok(l.some((x,i)=>Math.abs(x-other.l[i])>.2));
});

test('the same phonemes can be time-aligned as distinct rap and sung takes',()=>{
  const line={phones:[{id:'aa',end:3200},{id:'iy',end:6400}],
    pcm:Float32Array.from({length:6400},(_,i)=>.5*Math.sin(2*Math.PI*170*i/16000))};
  const sing=vocal(line,1,true,false,i=>i?64:60);
  const rap=vocal(line,1,true,true,i=>i?64:60);
  assert.equal(sing.length,32000);
  assert.ok(sing.every(Number.isFinite));
  assert.ok(rap.every(Number.isFinite));
  assert.ok(sing.some((x,i)=>Math.abs(x-rap[i])>.2));
});
