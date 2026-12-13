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

function catalog(fetch){
  return runInNewContext(ui.split('const host=document.getElementById')[0]+
    'return {references,artistKey,appleArtists,searchCatalog,catalogStyle}})()',
    {fetch,URLSearchParams,Date,setTimeout});
}

test('match a full band before splitting, preserve non-Latin scripts and accent aliases',()=>{
  const {references,artistKey}=catalog();
  assert.equal(references('for KING & COUNTRY')[0],'for KING & COUNTRY');
  assert.equal(references('for king and country')[0],'for KING & COUNTRY');
  assert.equal(references('Beyonce')[0],'Beyoncé');
  assert.equal(references('Bruno Mars and Taylor Swift').length,2);
  assert.equal(references('Earth, Wind & Fire').length,0);
  assert.equal(artistKey('宇多田ヒカル'),'宇多田ヒカル');
  assert.notEqual(artistKey('아티스트'),artistKey('歌手'));
  assert.notEqual(artistKey('!!!'),'');
});

test('catalog matches keep different sounds for namesakes and never guess a regional genre',()=>{
  const {appleArtists,catalogStyle}=catalog();
  const results=appleArtists({results:[
    {wrapperType:'artist',artistName:'Other',primaryGenreName:'Jazz'},
    ...['Hip-Hop/Rap','Country','Hip-Hop/Rap',undefined].map(primaryGenreName=>({
      wrapperType:'artist',artistName:'Artist',primaryGenreName
    }))
  ]},'Artist');
  assert.equal(results.map(r=>r.style).join(','),'Rap,Country,Jazz');
  assert.equal(catalogStyle('Worldwide'),'');
  assert.equal(catalogStyle('R&B/Soul'),'R&B');
  assert.equal(catalogStyle('Alternative Metal'),'Metal');
});

test('an artist selected online or entered manually drives both music engines after saving',()=>{
  const draft=JSON.parse(JSON.stringify({...blank(),picks:[{name:'Local Band',style:'Trap'}],lyrics}));
  const s=recipe(draft);
  assert.equal(s.voice,'Rap');
  assert.equal(s.beat,'trap');
  assert.equal(s.bpm,142);
  const options=aiOptions(s);
  assert.match(options.prompt,/Trap/);
  assert.doesNotMatch(options.prompt,/Local Band/);
  assert.equal(options.lyrics,lyrics);
});

test('unknown genres use Wikidata, cache the result, and send only the artist in fixed requests',async()=>{
  const calls=[];
  const responses=[
    {results:[{artistName:'The Example',wrapperType:'artist',primaryGenreName:'Worldwide'}]},
    {search:[{id:'Q42',label:'The Example',description:'musical group'}]},
    {claims:{P136:[{mainsnak:{datavalue:{value:{id:'Q43'}}}}]}},
    {entities:{Q43:{labels:{en:{value:'reggaeton'}}}}}
  ];
  const {searchCatalog}=catalog(async(url,opts)=>{
    calls.push({url:new URL(url),opts});
    return {ok:true,json:()=>responses.shift()};
  });
  const search=()=>searchCatalog('The Example',new AbortController().signal,()=>{});
  const result=await search();
  assert.equal(result.results[0].style,'Reggaeton');
  assert.equal(result.results[0].source,'Wikidata');
  assert.equal((await search()).results[0].style,'Reggaeton');
  assert.equal(calls.length,4);
  assert.equal(calls[0].url.searchParams.get('term'),'The Example');
  assert.equal(calls[1].url.searchParams.get('search'),'The Example');
  for(const {url,opts} of calls){
    assert.ok(['itunes.apple.com','www.wikidata.org'].includes(url.hostname));
    assert.equal(opts.credentials,'omit');
    assert.equal(opts.referrerPolicy,'no-referrer');
    assert.equal(opts.body,undefined);
  }
});

test('outages and cancellation do not invent a profile or start a stale search',async()=>{
  let calls=0;
  const {searchCatalog}=catalog(async()=>{calls++;throw Error('offline')});
  const task=new AbortController();
  const result=await searchCatalog('Another Artist',task.signal,()=>{});
  assert.equal(result.failed,true);
  assert.equal(result.results.length,0);
  task.abort();
  await assert.rejects(searchCatalog('Cancelled',task.signal,()=>{}),{name:'AbortError'});
  assert.equal(calls,2);
});

test('a chat request becomes an editable full song, with style traits, auto lyrics and instrumental overrides',()=>{
  const {songIdea,musicRecipe}=runInNewContext(ui.split('const host=document.getElementById')[0]+
    'return {songIdea,musicRecipe}})()');
  const draft=songIdea('Make a rap song about a bicycle like Bruno Mars','suno');
  assert.equal(draft.mode,'suno');
  assert.equal(draft.title,'A bicycle');
  assert.equal(draft.styles[0],'Rap');
  assert.equal(draft.artist,'Bruno Mars');
  assert.equal(musicRecipe(draft).voice,'Rap');
  assert.doesNotMatch(aiOptions(musicRecipe(draft)).prompt,/Bruno Mars/);
  assert.equal(musicRecipe(songIdea('Make a pop song','suno')).voice,'Sing');
  assert.equal(musicRecipe(songIdea('Make an instrumental song','suno')).voice,'Instrumental');
  assert.equal(songIdea('Make a song with lyrics: These are my words').lyrics,'These are my words');
});

test('a music return is one-time, bound to the same tab and expires without sending any song request',()=>{
  const callback=page.split('<script id="music-callback">')[1].split('</script>')[0];
  function receive(state,age){
    const seen=[];
    const context={location:{search:'?state=rm-music-valid&code=example'},
      history:{replaceState:(_a,_b,path)=>seen.push(path)},
      sessionStorage:{getItem:()=>JSON.stringify({state,at:Date.now()-age}),removeItem:key=>seen.push(key)},URLSearchParams,Date};
    const [first,again]=runInNewContext(callback+';[takeMusicReturn(),takeMusicReturn()]',context);
    assert.equal(again,null);
    assert.equal(seen[0],'/#song-studio');
    if(state==='rm-music-valid')assert.equal(seen[1],'rm-music-login');
    return first;
  }
  assert.equal(receive('wrong',0).invalid,true);
  assert.equal(receive('rm-music-valid',610000).invalid,true);
  assert.equal(receive('rm-music-valid',0).code,'example');
});

test('unconnected guests can make a song from just a topic, without replacing written lyrics',()=>{
  const {songIdea,guestLines,activeLink}=runInNewContext(ui.split('const host=document.getElementById')[0]+
    'return {songIdea,guestLines,activeLink}})()');
  const draft=songIdea('Make a rap song about dirt bikes');
  assert.equal(draft.mode,'instant');
  assert.equal(draft.voice,'Rap');
  assert.match(guestLines(draft),/\[Chorus\]\nDirt bikes/);
  assert.equal(guestLines({...draft,mode:'suno'}),'');
  assert.equal(guestLines({...draft,voice:'Instrumental'}),'');
  assert.equal(guestLines({...draft,lyrics:'first line'}),'');
  assert.equal(activeLink(null),false);
  assert.equal(activeLink({expires:0,renewal:'test',until:Date.now()+60000}),true);
  assert.equal(activeLink({expires:0,renewal:'test',until:0}),false);
});
