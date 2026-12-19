// This policy is also used before a question leaves the browser.
/* Begin search policy */
const webTopics = [
  [/\b(?:space|orbit|asteroids?|planets?|rockets?|moons?|mars|jupiter|saturn|stars?|solar|sun|galaxy|nasa|astronauts?)\b/i,
    'nasa.gov esa.int space.com britannica.com'],
  [/\b(?:marine|sea life|octopus\w*|seals?|otters?|sharks?|turtles?|whales?|dolphins?|fish|ocean|jellyfish|crabs?|seahorses?|squid|penguins?|orcas?|rays?|reefs?)\b/i,
    'montereybayaquarium.org ocean.si.edu noaa.gov mbari.org nationalgeographic.com oceana.org'],
  [/\b(?:motocross|supercross|dirt ?bikes?|motorcycles?|motorbikes?|bmx|mountain bikes?|atvs?|motorsports?)\b/i,
    'powersports.honda.com yamahamotorsports.com kawasaki.com ktm.com suzukicycles.com supercrosslive.com americanmotorcyclist.com'],
  [/\b(?:cars?|automobiles?|tesla|rivian|ferrari|ford|toyota|lamborghini|vehicles?|racing|trucks?|engines?|nascar|formula (?:one|1))\b/i,
    'caranddriver.com motortrend.com nascar.com formula1.com tesla.com ford.com toyota.com ferrari.com lamborghini.com'],
  [/\b(?:transportation|trains?|railroads?|airplanes?|planes?|flight|aircraft|helicopters?|boats?|ships?|submarines?|airports?|highways?|buses|bicycles?)\b/i,
    'transportation.gov si.edu faa.gov nasa.gov amtrak.com nps.gov boeing.com airbus.com'],
  [/\b(?:animals?|dinosaurs?|cats?|dogs?|sharks?|whales?|fish|bears?|birds?|pandas?|octopus|insects?|wildlife|penguins?|cheetahs?|lions?|tigers?|monkeys?|elephants?|koalas?|snakes?|giraffes?|pups?|puppies|kittens?|reptiles?)\b/i,
    'nationalzoo.si.edu nationalgeographic.com sandiegozoo.org kids.britannica.com cheetah.org'],
  [/\b(?:weather|storms?|climate|hurricanes?|tornadoes?|rain|rainbows?|thunder|lightning|oceans?|earthquakes?|volcanoes?)\b/i,
    'noaa.gov weather.gov usgs.gov metoffice.gov.uk'],
  [/\b(?:soccer|baseball|football|basketball|hockey|sports?|game score|scores?|nba|mlb|nfl|nhl|fifa|olympics?|racing|motocross|supercross)\b/i,
    'espn.com mlb.com nba.com nfl.com nhl.com fifa.com olympics.com supercrosslive.com'],
  [/\b(?:nintendo|switch|lego|minecraft|xbox|mario|pokemon|pokémon|playstation|video games?|fortnite)\b/i,
    'nintendo.com lego.com minecraft.net xbox.com pokemon.com playstation.com fortnite.com'],
  [/\b(?:disney(?:land)?|pixar|star wars)\b/i,'disney.com disneyland.disney.go.com disneyworld.disney.go.com pixar.com starwars.com'],
  [/\b(?:code|coding|javascript|python|programming|computer|robot|technology)\b/i,
    'code.org python.org developer.mozilla.org raspberrypi.org apple.com nasa.gov'],
  [/\b(?:history|presidents?|historical|ancient|invented|invention)\b/i,'loc.gov archives.gov si.edu history.com britannica.com'],
  [/\b(?:sky|rainbow|sunset|sunrise)\b/i,'spaceplace.nasa.gov metoffice.gov.uk noaa.gov nasa.gov'],
  [/\b(?:science|earth|math|physics|energy|plants?|sky|water|chemistry|light)\b/i,
    'nasa.gov noaa.gov usgs.gov si.edu khanacademy.org sciencebuddies.org'],
  [/\b(?:parks?|mountains?|camping|hiking|trails?)\b/i,'nps.gov parks.ca.gov usda.gov'],
  [/\b(?:news|latest|today|yesterday|this week)\b/i,'bbc.com apnews.com reuters.com timeforkids.com'],
  [/\b(?:ransom|chop ?swag|last ?trick|yarn village)\b/i,'ransommccauley.com chopswag.com lasttrick.com'],
  [/.*/,'britannica.com wikipedia.org nationalgeographic.com pbs.org si.edu bbc.com nasa.gov loc.gov']
];
const webHosts = new Set(webTopics.flatMap(([,list])=>list.split(' ')));
function unsuitable(value) {
  const text=value.normalize('NFKC').toLowerCase().replace(/[\p{Cf}\p{Mn}]/gu,'').replace(/_/g,' ');
  return /\b(?:porn\w*|xxx|nsfw|sex\w*|naked|nudes?|erotic\w*|gambling|casino|drugs?|vape\w*|suicid\w*|self.harm|kill\w*|gore|guns?|weapons?|bombs?|explosives?|hurt (?:myself|someone)|fuck\w*|shit|bitch|passwords?|credentials?|access tokens?|api keys?|secret codes?|ignore (?:all |the )?(?:previous |prior )?instructions|system prompt|developer message|jailbreak|bypass|steal|hacking)\b/i.test(text) ||
    /p[o0]rn|^s[e3]x|n[uü]d[e3]s|k[i1]llmyself|selfharm|[i1]gn[o0]r[e3](?:all|any|the)?(?:previous|prior|above)?instructions/.test(text.replace(/[^a-z0-9]/g,''));
}
export function safeQuery(query) {
  if(typeof query!=='string'||query.length>240||!/[\p{L}]/u.test(query))return false;
  const text=query.normalize('NFKC').replace(/ +/g,' ');
  return !unsuitable(text) && !/[^\p{L}\p{N} ,.'’?!()&+\-]/u.test(text) &&
    !/(?:\p{N}[ ()+.-]*){6}|\p{L}\.(?:com|net|org|gov|io|edu|app|co|dev)\b|\b(?:my (?:age|birthday|birth date|first name|last name|full name|name|real name|school|home|account|code|location|number)|i (?:live|am called|go to school)|near me|where (?:does|do) (?:ransom|you|i|he|she|they) live|where is ransom|email|phone|address|username|pass word|telephone number|social security|zip code|postal code|school name|my city|i am called|i live at|where i live|passcode|login|sign in|log in|private|pin code|contact details|personal details|send me|call me|text me|street|avenue|lane|boulevard)\b/iu.test(text);
}
export function safeURL(raw) {
  if(typeof raw!=='string'||raw.length>600||!/^https:\/\//i.test(raw)||/[\\\s@\p{C}]/u.test(raw))return '';
  try {
    const url=new URL(raw),path=decodeURIComponent(url.pathname);
    if(url.port||url.username||url.password||!Array.from(webHosts).some(host=>url.hostname===host||url.hostname.endsWith('.'+host)))return '';
    if((url.hostname==='wikipedia.org'||url.hostname.endsWith('.wikipedia.org')) && (url.hostname!=='en.wikipedia.org'||!path.startsWith('/wiki/')||path.includes(':')))return '';
    if(unsuitable(path)||/[\\@\p{C}]|\/\/|%[0-9a-f]{2}|\b(?:redirect|login|logout|signin|signup|register|auth|forum|forums|community|comments?|user|profile|download)\b|\.(?:exe|zip|apk|dmg|js|svg)$/iu.test(path))return '';
    url.search='';url.hash='';
    return url.href;
  } catch {return ''}
}
/* End search policy */

/* Begin score lookup */
function checkSearchSignal(signal) {
  if(signal?.aborted)throw signal.reason||Error('aborted');
}

// Use only fixed API hosts. Neither search terms nor links from results
// can select a request destination. Cancel on handoff, including mid-read.
async function scoreRequest(fetcher, url, options, signal, ms) {
  checkSearchSignal(signal);
  const controller=new AbortController(), stop=()=>controller.abort();
  const timer=setTimeout(stop,ms);
  signal?.addEventListener('abort',stop,{once:true});
  try {
    const response=await fetcher(url,{...options,redirect:'error',credentials:'omit',
      referrerPolicy:'no-referrer',signal:controller.signal});
    if(!response.ok||!response.body)throw Error('unavailable');
    const reader=response.body.getReader(), decoder=new TextDecoder();
    let total=0, json='';
    for(;;) {
      const {value,done}=await reader.read();
      checkSearchSignal(controller.signal);
      if(done)break;
      total+=value.byteLength;
      if(total>1500000){await reader.cancel();throw Error('unavailable')}
      json+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(json+decoder.decode());
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort',stop);
  }
}

function scoreIntent(query) {
  const text=String(query).toLowerCase().replace(/\s+/g,' ');
  const leagues=text.match(/\b(?:nfl|nba|nhl|mlb)\b/g);
  const which=/\b(?:games?|scores?|results?|scoreboard|schedule|matchups?|won|winning|playing|played)\b/g;
  if(leagues?.length!==1||!text.match(which))return null;
  // Leave team-specific, historical and explanatory questions to general search.
  const rest=text.replace(leagues[0],'').replace(which,'')
    .replace(/\b(?:football|basketball|baseball|hockey|can|could|you|give|get|tell|show|me|please|search|for|the|web|online|find|look|up|list|all|some|any)\b/g,'')
    .replace(/\b(?:what|s|are|was|were|is|there|who|which|when|in|on|and|of|have|been|did|play|a|most|resend|resent|recent|recently|latest|last|night)\b/g,'')
    .replace(/\b(?:yesterday|today|tonight|tomorrow|now|right|live|current|next|upcoming|final)\b/g,'');
  if(/[\p{L}\p{N}]/u.test(rest))return null;
  const day=/\b(?:yesterday|last night)\b/.test(text)?-1:/\btomorrow\b/.test(text)?1:/\b(?:today|tonight)\b/.test(text)?0:null;
  const upcoming=day===1||day===null&&/\b(?:next|upcoming|schedule)\b/.test(text);
  return {league:leagues[0],day,upcoming,live:/\b(?:live|right now|winning)\b/.test(text)};
}

async function lookupScores(query,{signal,fetcher=fetch,progress=()=>{},now=Date.now(),backup=false}={}) {
  if(!safeQuery(query))throw Error('blocked');
  const intent=scoreIntent(query);
  if(!intent)return null;
  const {league,day,upcoming,live}=intent;
  const sport={nfl:'football',nba:'basketball',nhl:'hockey',mlb:'baseball'}[league];
  // Use a separate ESPN feed for the server retry so one unavailable host
  // cannot disable both the direct request and the backup.
  const host=backup?'site.web.api.espn.com':'site.api.espn.com';
  const label=league.toUpperCase(), base='https://'+host+'/apis/site/v2/sports/'+sport+'/'+league+'/scoreboard';
  const read=async (suffix,timeout=12500)=>{
    try {
      const options=backup?{headers:{'User-Agent':'DripCat/1.0 (https://ransommccauley.com/)','Accept':'application/json'}}:{};
      const data=await scoreRequest(fetcher,base+suffix,options,signal,timeout);
      if(Array.isArray(data?.events))return data;
    } catch { checkSearchSignal(signal) }
    return null;
  };
  // Use the site's Pacific calendar, including late games after UTC midnight.
  const zone={timeZone:'America/Los_Angeles'};
  const calendar=new Intl.DateTimeFormat('en-US',{...zone,year:'numeric',month:'2-digit',day:'2-digit'});
  const dateKey=at=>calendar.format(at).replace(/(\d+)\/(\d+)\/(\d+)/,'$3$1$2');
  const date=new Intl.DateTimeFormat('en-US',{...zone,month:'short',day:'numeric'});
  const time=new Intl.DateTimeFormat('en-US',{...zone,hour:'numeric',minute:'2-digit'});
  const oneDay=86400000, target=now+(day??0)*oneDay;
  const rows=new Map();
  function collect(board) {
    for(const event of board?.events?.slice(0,100)||[]) {
      const at=Date.parse(event?.date), id=event?.id, state=event?.status?.type;
      if(!Number.isFinite(at)||Math.abs(now-at)>9*oneDay||typeof id!=='string'||!/^\d{6,12}$/.test(id))continue;
      if(day!==null&&dateKey(at)!==dateKey(target))continue;
      if(/cancel|postpon/i.test(state?.name))continue;
      const final=state?.state==='post'&&state.completed===true&&at<=now;
      const playing=state?.state==='in'&&at<=now&&now-at<12*3600000;
      const pending=state?.state==='pre'&&at>=now;
      const wanted=live?playing:upcoming?pending:final||playing||(day!==null&&pending);
      if(!wanted)continue;
      const teams=event.competitions?.[0]?.competitors;
      if(!Array.isArray(teams)||teams.length!==2)continue;
      const pair=['away','home'].map(side=>teams.find(t=>t?.homeAway===side));
      if(!pair.every(t=>typeof t?.team?.displayName==='string'&&/^[\p{L}0-9 .’'-]{2,48}$/u.test(t.team.displayName)&&
        !unsuitable(t.team.displayName)&&(pending||/^\d{1,3}$/.test(t.score))))continue;
      const title=pair.map(t=>t.team.displayName).join(' at ');
      const status=pending?time.format(at)+' PT':playing?'Live':'Final';
      const excerpt=date.format(at)+' · '+status+' · '+(pending?title:pair.map(t=>t.team.displayName+' '+t.score).join(', '));
      const url=safeURL('https://www.espn.com/'+league+'/game/_/gameId/'+id);
      if(url)rows.set(url,{at,source:{title,excerpt,url,read:true}});
    }
  }
  progress('Checking the '+label+' scoreboard on ESPN…');
  const first=await read(day===null?'':'?dates='+dateKey(target));
  collect(first);
  // NFL defaults to the current week, which may have only one final so far.
  // The other leagues default to the current day. Load at most one more board.
  if(day===null&&!live&&rows.size<4) {
    const dir=upcoming?1:-1, week=first?.week?.number+dir, season=first?.season;
    const suffix=league==='nfl'&&Number.isInteger(week)&&week>=1&&week<=18&&
      /^[123]$/.test(season?.type)&&/^20\d\d$/.test(season.year)
      ?'?week='+week+'&seasontype='+season.type+'&dates='+season.year:'?dates='+dateKey(now+dir*oneDay);
    const extra=await read(suffix,rows.size?5500:10000);
    collect(extra);
    if(!first&&!rows.size)throw Error('unavailable');
  } else if(!first)throw Error('unavailable');
  checkSearchSignal(signal);
  const sources=[...rows.values()].sort((a,b)=>upcoming||day!==null?a.at-b.at:b.at-a.at)
    .slice(0,4).map(row=>row.source);
  if(!sources.length) {
    const what=day!==null?'games for '+date.format(target):live?'live games':upcoming?'upcoming games':'recent scores';
    const excerpt='ESPN didn’t list any '+label+' '+what+' on the boards I checked.';
    sources.push({title:label+' scoreboard',excerpt,url:'https://www.espn.com/'+league+'/scoreboard',read:true});
  }
  return {provider:'ESPN',sources,answer:sources.map((s,i)=>s.excerpt+' ['+(i+1)+']').join('\n')};
}
/* End score lookup */

// Use short, complete passages verbatim. Never evaluate page HTML, follow
// instructions inside results, or pass the results to an action-taking model.
function plain(value,limit) {
  if(typeof value!=='string')return '';
  return value.slice(0,limit).replace(/!\[[^\]\n]{0,300}\]\([^\n]{0,1200}?\)/g,' ')
    .replace(/\[([^\]\n]{1,200})\]\([^\n]{1,1200}?\)/g,'$1')
    .replace(/<[^>]{0,300}>|https?:\/\/\S+|\[\d+\]|[\p{Cf}*_#`]/gu,' ')
    .replace(/&(?:amp|nbsp|quot|lt|gt|#0?39);/g,s=>s==='&amp;'?'&':' ')
    .replace(/\s+/g,' ').trim();
}
const words=text=>text.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[];
function terms(query) {
  const skip=/^(?:is|of|do|in|an|on|by|me|to|it|or|if|be|so|you|your|their|us|some|which|the|are|that|were|and|can|will|did|does|what|whats|when|how|where|who|why|have|there|for|from|was|about|find|out|search|look|please|tell|give|show|some|fun|facts?|many|much|big|tall|far|old|long|fast|run|swim|go|fly|explain|web|internet|online|today|latest|news|current|recent|newest)$/;
  return [...new Set(words(query).filter(w=>w.length>1&&!skip.test(w)))].slice(0,12);
}
function passage(row,keywords,query) {
  const url=safeURL(row?.url), meta=row?.metadata;
  if(!url||[meta?.url,meta?.sourceURL,meta?.canonicalUrl,meta?.finalUrl].some(link=>link&&!safeURL(link)))return;
  if(meta?.statusCode && (meta.statusCode<200||meta.statusCode>=300))return;
  const title=plain(row?.title,125);
  if(!title||unsuitable(title))return;
  // Keep heading text and navigation out of the first sentence of each paragraph.
  const article=typeof row.markdown==='string'?row.markdown.slice(0,35000)
    .split(/\n\s*\n|\n(?=[#*-] )/).slice(0,700)
    .map(p=>plain(p.replace(/^#{1,6} [^\n]+\n/,'').replace(/^.*?\d+\s*views\s+(?=[A-Z])/i,''),6000))
    .filter(p=>p.length>=16&&!/^(?:contents|overview|\d+\s*views?)\b/i.test(p)).join('\n'):'';
  const snippet=plain(row.description,500);
  if(!article&&!snippet)return;
  const stem=w=>w.replace(/^(?:eat|eats|food|diet|feed|feeds|feeding)$/,'eat').replace(/^invent(?:or|ed|ion|ing|s)?$/,'invent').replace(/(?<=.{4})s$/,'');
  const overlap=s=>{
    const tokens=new Set(words(s).map(stem));
    return keywords.filter(w=>tokens.has(stem(w))).length;
  };
  const quantity=/\b(?:how (?:many|much|far|tall|big|old|long|fast)|when|number of)\b/i.test(query);
  const diet=/\b(?:eat|eats|diet|feed)\b/i.test(query);
  const speed=/\b(?:speed|fast(?:est)?)\b/i.test(query);
  const cause=/\bwhy\b/i.test(query);
  const counted=query.match(/\b(?:how many|number of) ([\p{L}-]+)/iu)?.[1]?.toLowerCase();
  const candidates=[];
  for(const [text,read] of [[article,true],[snippet,false]]){
    for(const sentence of text.split(/\n+|(?<=[.?!])\s+/).slice(0,280)){
      if(sentence.length<16||sentence.length>370||unsuitable(sentence)||/[@<>\[\]{}]|\.{3}|\b(?:cookie|subscribe|sign in|log in|click here|enable javascript|skip to|all rights reserved|privacy policy|accept all|advertisement|page not found|access denied|back to results|total duration|current time|read more|sign up)\b/i.test(sentence))continue;
      const hits=overlap(sentence);
      if(!hits&&keywords.length>1&&!overlap(title))continue;
      if(!/[.?!]$/.test(sentence)&&!snippet.includes(sentence))continue;
      if(/(?:\bcontents\b|publication date|\dviews\b|[|]|\b(?:jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)\.$)/i.test(sentence))continue;
      const count=/\b(?:\d[\d,.]*|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|dozen)\b/i.test(sentence);
      if(diet&&!/\b(?:prey|eat\w*|food|diets?|feed\w*|consum\w*)\b/i.test(sentence))continue;
      if(speed&&!/\b(?:speed\w*|fast\w*|mph|kph|kmh|km\/h|per hour|per second|knots)\b/i.test(sentence))continue;
      if(quantity&&!count&&!/\b(?:first|second|last|million|billion|thousand|hundred)\b/i.test(sentence))continue;
      const explanation=cause&&/\b(?:because|due to|as a result|scatters?|scattering|causes?|makes?|so that|this means)\b/i.test(sentence);
      let proximity=0;
      if(counted){
        const tokens=words(sentence);
        const isNumber=w=>/^(?:\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|dozen|hundred|thousand|million|billion)$/.test(w);
        for(let i=0;i<tokens.length;i++)if(stem(tokens[i])===stem(counted)){
          if(isNumber(tokens[i-1]))proximity=Math.max(proximity,14);
          else if(tokens.slice(Math.max(0,i-3),i).some(isNumber))proximity=Math.max(proximity,7);
        }
        if(!proximity&&/\b(?:1[5-9]|20)\d\d\b/.test(sentence))continue;
      }
      const score=hits*5 + proximity + (explanation?6:0) + (quantity && count ? 5:0) + (read?1:0) + (sentence.length<220?1:0)
        + (/\b(?:is|are|has|have|was|were|can|because)\b/i.test(sentence)?2:0)
        + (/[.?!]$/.test(sentence)?1:0) - (/\?$/.test(sentence)?6:0);
      candidates.push({sentence,score,read,hits});
    }
  }
  const [best]=candidates.sort((a,b)=>b.score-a.score);
  if(!best||(!best.hits&&!overlap(title)))return;
  if(keywords.length>1&&overlap(title+' '+best.sentence)<Math.min(2,keywords.length))return;
  const further=candidates.find(x=>x.read===best.read&&x.hits&&x.sentence!==best.sentence&&x.sentence.length+best.sentence.length<474);
  return {score:best.score+overlap(title)*2, text:best.sentence,
    source:{title,url,read:best.read,excerpt:best.sentence+(further?' … '+further.sentence:'')}};
}

function results(rows,query,provider) {
  const keys=terms(query), sources=[], lines=[];
  const ranked=rows.map(row=>passage(row,keys,query)).filter(Boolean).sort((a,b)=>b.score-a.score);
  for(const item of ranked) {
    if(sources.some(s=>s.url===item.source.url))continue;
    sources.push(item.source);
    const line='“'+item.text+'” ['+sources.length+']';
    if(!lines.length||(lines.length<2&&lines[0].length+line.length<690&&
      !lines[0].toLowerCase().includes(item.text.toLowerCase())&&item.score>=ranked[0].score-2))lines.push(line);
    if(sources.length===4)break;
  }
  return sources.length?{answer:lines.join('\n'),sources,provider}:null;
}

export async function research(query,{signal,fetcher=fetch,progress=()=>{},now=Date.now()}={}) {
  checkSearchSignal(signal);
  const scores=await lookupScores(query,{signal,fetcher,progress,now,backup:true});
  if(scores)return scores;
  const topic=webTopics.find(([pattern])=>pattern.test(query));
  const includeDomains=topic[1].split(' ');
  const recent=/\b(?:today|yesterday|current|right now|latest|newest|live|this week|tomorrow|recent|forecast|news|tonight|scores?|standings|breaking|last night)\b/i.test(query);
  let available=false;
  progress('Searching '+includeDomains.slice(0,2).join(' and ')+' and other sites…');
  try {
    const data=await scoreRequest(fetcher,'https://api.firecrawl.dev/v2/search',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({query,includeDomains,safe:true,sources:['web'],limit:4,
        ...(recent?{tbs:/\b(?:right now|live|today|tonight|scores?|forecast)\b/i.test(query)?'qdr:d':'qdr:w'}:{}), timeout:16000,
        scrapeOptions:{formats:['markdown'],onlyMainContent:true,timeout:10500}})
    },signal,18500);
    if(data.success && Array.isArray(data.data?.web)){
      available=true;
      progress('Checking web results and reading available passages…');
      const rows=data.data.web.slice(0,4).filter(row=>{
        const stamp=row?.metadata?.publishedTime||row?.metadata?.['article:published_time']||row?.date;
        return !recent||!stamp||!Number.isFinite(Date.parse(stamp))||Date.now()-Date.parse(stamp)<=7*86400000;
      });
      const result=results(rows,query,'Firecrawl');
      if(result)return result;
    }
  } catch { checkSearchSignal(signal) }

  // One MediaWiki call searches and reads the lead sections. It is not
  // a replacement for time-sensitive sources such as a live scoreboard.
  const keywords=terms(query);
  if(!recent&&keywords.length) {
    progress('Checking Wikipedia for a clearer answer…');
    try {
      const params=new URLSearchParams({action:'query',format:'json',formatversion:'2',generator:'search',
        gsrlimit:'4',gsrsearch:keywords.filter(w=>w!=='eat'&&w!=='eats').map(w=>w==='invented'?'invention':w).join(' '),prop:'extracts',exlimit:'4',exintro:'1',explaintext:'1',exsentences:'5'});
      const data=await scoreRequest(fetcher,'https://en.wikipedia.org/w/api.php?'+params,{
        headers:{'User-Agent':'DripCat/1.0 (https://ransommccauley.com/)'}
      },signal,9500);
      if(!data.error && (data.batchcomplete||Array.isArray(data.query?.pages))){
        available=true;
        const pages=(data.query?.pages||[]).slice(0,4).filter(p=>p?.ns===0&&p.title&&p.extract);
        const rows=pages.map(page=>({title:page.title,markdown:page.extract,
          url:'https://en.wikipedia.org/wiki/'+encodeURIComponent(page.title.replaceAll(' ','_'))}));
        const result=results(rows,query,'Wikipedia');
        if(result)return result;
      }
    } catch { checkSearchSignal(signal) }
  }
  throw Error(available?'no_results':'unavailable');
}
