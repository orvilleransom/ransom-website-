// The picker copies public pages only. A URL never travels back to Drip Cat.
// A new GET intentionally leaves behind query parameters, forms and POST bodies
// by rejecting those pages, rather than duplicating browser navigation history.
function pickerURL(raw) {
  if(typeof raw!=='string')return '';
  const value=raw.trim();
  if(!value||value.length>600||/[?#@\\\s\p{C}]/u.test(value))return '';
  try {
    const url=new URL(/^https:\/\//i.test(value)?value:'https://'+value);
    const {hostname,protocol,port,pathname,username,password}=url;
    if(protocol!=='https:'||port||username||password||!/^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(hostname))return '';
    if(/(?:^|\.)(?:ransommccauley\.com|localhost|example|internal|test|local|intranet|home|localdomain|invalid|arpa|onion|lan|nip\.io|sslip\.io|lvh\.me|googleusercontent\.com|docs\.google\.com|drive\.google\.com|mail\.google\.com|mail|bank|gov|health)$/i.test(hostname))return '';
    const path=decodeURIComponent(pathname);
    if(/[?%#@\\\p{C}]|\/\/|[a-z0-9_-]{36,}|\d{8}|\.(?:apk|dmg|pdf|zip|js|exe|svg|msi|docx?)$/iu.test(path))return '';
    if(/(?:^|[.\/_-])(?:accounts?|billing|banking|payments?|checkout|login|log[-_]?out|sign[-_]?(?:in|up|out)|orders?|private|cart|bag|inbox|password|auth|oauth|sso|profiles?|settings|messages?|otp|invite|session|register|token|logout|delete|remove|unsubscribe|action|reset|admin|wallet|download|callback|redirect|verify|secure)(?:$|[.\/_-])/i.test(hostname+path))return '';
    return url.href;
  } catch {return ''}
}
// The same bounded grammar runs in the extension and the static page.
// Consume the full instruction so unrelated requests cannot start a game.
function arcadeTask(raw,context='') {
  if(typeof raw!=='string'||raw.length>500||/[\p{C}@#]/u.test(raw))return null;
  const games=arcadeGames();
  const aliases={'twistie':'twisty','twistee':'twisty','twisty game':'twisty','the twisty game':'twisty','twisty level one':'twisty','twisty level 1':'twisty','twisty checking':'twisty','goo grab':'the goos','the goos':'the goos','star eater':'safe eater','walkie talkie':'the walkie talkie','goos':'the goos'};
  const key=s=>s.toLowerCase().replace(/['’!]/g,'').replace(/&/g,' and ').replace(/[\s-]+/g,' ').trim();
  const words=['zero','one','two','three','four','five','six','seven','eight','nine','ten'];
  let s=raw.normalize('NFKC').trim().toLowerCase().replace(/[,;:.](?=\s)|["“”]/g,' ').replace(/\s+/g,' ')
    .replace(/^(?:(?:hey |ok |okay )?(?:drip ?cat )?)?(?:can you |could you |would you |will you |i want you to |i need you to )?(?:please )?/,'')
    .replace(/[?!.]+$/,'').replace(/(?: for me| please| in a new tab| in your browser| on your computer| in a row| in a new chrome tab)+$/,'').trim()
    .replace(/(?:^| )(?:https?:\/\/)?(?:www\.)?chopswag\.com\/twisty\/?(?:index\.html)?(?= |$)/g,' twisty on @arcade ')
    .replace(/(?:^| )(?:(?:https?:\/\/)?(?:www\.)?chop ?swag(?:\.com| dot com)?\/?)(?= |$)/g,' @arcade ').replace(/\s+/g,' ').trim();
  s=s.replace(/^(?:i(?:'d| would) like to|i want to|let me|let['’]?s|can we|could we) /,'')
    .replace(/^(?:fire up|boot up|get me into|take me to) /,'launch ')
    .replace(/^(?:go to|open|visit) @arcade (?:and (?:then )?|then )?(?=(?:play|start) (?:the )?(?:game )?@arcade$)/,'')
    .replace(/^(?:play|start|launch|start playing|play a (?:game|round) of) (?:(?:the )?game (?:called |named )?|the |some )?@arcade(?: game)?(?: (?:on|at) @arcade)?$/,'play chop swag game')
    .replace(/^(?:open|go to|show me) (?:the )?game (?:called |named )?@arcade$/,'open chop swag game');
  const viaArcade=s.includes('@arcade')||/chop ?swag/i.test(raw);
  const social=s.replace(/^(?:(?:play|open|go to|start) )?@arcade (?:and (?:then )?|then )?/,'')
    .replace(/ (?:on|in|to|to play) @arcade$/,'');
  const invite=/^(?:if (?:there is one|someone|anyone|a friend) online )?(?:invite|ask) (?:an? |one of my |my )?(?:online )?(?:friends?|someone|somebody|anyone)(?: online| who(?: is|['’]s) online)?(?: to (?:play|join)(?: me)?)?(?: if (?:there(?: is|['’]s) (?:one|anyone|someone)|anyone is|someone is|one is|they are|they['’]re) online)?$/.test(social);
  if(invite||/^(?:who(?: is|['’]s) online|(?:show|check|list|see|open)(?: me)? (?:my )?(?:online )?friends(?: online)?|(?:are )?any (?:of my )?friends online)$/.test(social))
    return {action:invite?'invite':'friends',viaArcade,url:'https://chopswag.com/'+games['Chop Swag Game']};
  // Avoid interpreting "Chop Swag Cards" or "Chop Swag Game" as a site prefix.
  s=s.replace(/(twisty|twistie|twistee) (?:on|at|from|in) @arcade (?=(?:and |then |to )?(?:then )?(?:play|start|click|press|hit|tap)\b)/,'$1 ')
    .replace(/ (?:and (?:then )?)?(?:try to )?(?:win(?: it)?|beat (?:it|the level|the game))$/,'')
    .replace(/@arcade (cards|game)$/,'chop swag $1').replace(/@arcade (?:and (?:then )?)?last trick$/,'@arcade chop swag cards');
  s=s.replace(/ (?:on|at|from|in) @arcade$/,'');
  const suffix=s.match(/ (once|twice|thrice|(?:(?:for )?(?:another )?(\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|hundred)(?: more)?(?: (?:times?|runs?|rounds?|games?)|x)|x ?(\d+)))$/);
  let count=1;
  if(suffix){
    const number=suffix[2]||suffix[3];
    count=number?(/^\d+$/.test(number)?Number(number):words.indexOf(number)):['','once','twice','thrice'].indexOf(suffix[1]);
    s=s.slice(0,-suffix[0].length);
  }
  s=s.replace(/ (?:on|at|from|in) @arcade$/,'').replace(/ (?:again|for me|please)$/,'');
  const prefix=s.match(/^(?:(?:open up|open|go (?:to|on|on to|onto|into)|visit|load|launch|play(?: on)?|get on|head (?:to|over to)|browse to) )?@arcade(?: (?:(?:and )?then|and|to))? /);
  if(prefix)s=s.slice(prefix[0].length);
  s=s
    .replace(/^(?:play|beat|complete|win) (?:the )?(?:first level|level (?:1|one)) (?:of|in|on) twisty$/,'play twisty')
    .replace(/^(?:beat|complete|win) twisty$/,'play twisty');
  const playEnd=/ (?:and then |and |then |to )?(?:(?:hit|click(?: on)?|press|tap) (?:the )?(?:play|start)(?: button)?|(?:start(?: playing)?|play)(?: it| that| the game| this game| a round)?(?: again)?)(?: for me)?$/;
  if(context==='Twisty' && /^(?:(?:hit|click(?: on)?|press|tap) (?:the )?(?:play|start)(?: button)?|play this game|play another|one more|go|try again)$/.test(s))s='play twisty';
  const trailing=playEnd.test(s);
  if(trailing)s=s.replace(playEnd,'').replace(/ (?:and then |then |and )?(?:open|click(?: on)?|tap|select) (?:it|that|the game)$/,'');
  if(context==='Twisty' && /^(?:play|do it|try|retry|replay|start|restart|run|play it|play the game|start it|play that|press play|click play|hit play|play another round|go again|one more time)$/.test(s))s='play twisty';
  s=s.replace(/^go ahead and /,'');
  const verb=s.match(/^(start playing|play(?: a (?:round|game) of)?|start|open(?: up)?|go to|visit|load|launch|find|search for|click(?: on)?|select|choose|pick|tap(?: on)?|pull up|look for) /)?.[1];
  const playing=trailing||/^(?:play|start)/.test(verb||'');
  if(!viaArcade&&!playing&&/^(?:find|look for|search for)$/.test(verb||''))return null;
  const title=key(s.slice(verb?verb.length+1:0)
    .replace(/^(?:(?:the )?game (?:called |named )?|some )/,'')).replace(/^dare ?devil races?$/,'daredevil races');
  const name=Object.keys(games).find(k=>key(k)===(Object.hasOwn(aliases,title)?aliases[title]:title));
  if(!name||(!verb&&!trailing&&!viaArcade&&name!=='Twisty'))return null;
  if(suffix&&(!playing||count<1||count>5))return {error:'Ask me to play between one and five times.'};
  if(playing&&name==='Daredevil Races')return {action:'race',name,viaArcade,count,style:'auto',track:'1',difficulty:'medium'};
  const pilot=playing&&name==='Twisty';
  return {action:pilot?'twisty':'game',name,viaArcade,count,playing,
    url:'https://chopswag.com/'+(pilot?'twisty/drip-cat.html':games[name])};
}
function arcadeGames(){
  return {
    "Animal Adventure":"animal-adventure/index.html",
    "Animal Kingdom":"animal-kingdom/index.html",
    "Backgammon":"backgammon/index.html",
    "Big Family Big House":"big-family-big-house/index.html",
    "Chop Swag Cards":"cards/",
    "Chop Swag Game":"chopswag/index.html",
    "Classic Cards":"classic-cards/index.html",
    "Cook the Meal":"cook-the-meal/index.html",
    "Daredevil Races":"daredevil-races/index.html",
    "Dinosaur Survivor":"dinosaur-survivor/index.html",
    "Education Pro":"education-pro/index.html",
    "Elfz Wuz Here!":"elfz/index.html",
    "Escape the Orphanage":"escape-the-orphanage/index.html",
    "Gideon's Hide & Seek":"gideons-hide-and-seek/index.html",
    "Go Build":"go-build/index.html",
    "Gymnastics OK":"gymnastics/index.html",
    "Jewelry":"jewelry/index.html",
    "Mountains":"mountains/index.html",
    "Park Hopper":"park-hopper/index.html",
    "Recorder Jam":"recorder-jam/index.html",
    "Rise of Civilization":"rise-of-civilization/index.html",
    "SS Shapeshift":"m-n/index.html",
    "Safe Eater":"star-eater/index.html",
    "Sneak Attack":"sneak-attack/index.html",
    "Squishy Trading":"squishy-trading/index.html",
    "Take Me Out":"take-me-out/index.html",
    "The Goos":"goo-grab/index.html",
    "The Walkie-Talkie":"walkie-talkie/index.html",
    "Twisty":"twisty/index.html",
    "Yarn Village":"yarn/village-play.html",
    "Zoo Escape":"zoo-escape/index.html"
  };
}

  function raceIntent(raw,inDaredevil=false){
    // "Open" goes to the game menu. "Play" delegates one practice race.
    const title=/\bdare[\s-]*devil[\s-]*races?\b/gi;
    const named=title.test(raw);
    if(!named&&!inDaredevil)return null;
    const request=String(raw).toLowerCase().replace(/['’]/g,'')
      .replace(/\b(?:https?:\/\/)?(?:www\.)?chop\s*swag(?:\s*(?:\.|dot)\s*com)?\b/g,'chopswag')
      .replace(title,'daredevil');
    const numbers='zero one two three four five six seven eight nine ten'.split(' ');
    const text=request.replace(/[^a-z0-9]+/g,' ').trim()
      .replace(/\b(?:um+|uh+|please|drip cat|hey|okay)\b */g,'')
      .replace(/\b(once|twice|thrice)\b/g,(_,word)=>({once:1,twice:2,thrice:3})[word]+' times')
      .replace(/\b[a-z]+\b/g,word=>numbers.includes(word)?numbers.indexOf(word):word)
      .replace(/\b(\d+) more /g,'$1 ')
      .replace(/^(?:(?:like|so|now|and|then) )+/,'')
      .replace(/ (?:and )?then stop$/,'')
      .replace(/^(?:(?:can|could|will|would) you |i want you to |use your (?:computer|browser) to )/,'').trim();
    if(!/^(?:open|visit|go|launch|load|start|play|race|drive|do|run|complete|win|finish|you|pick|choose|make|set|customize|daredevil|chopswag|on chopswag)\b/.test(text))return null;
    if(/\b(?:dont|not|never|stop|cancel|how|why|where|when|who|do you|do i|can i|let me|video|tutorial|movie|trailer|song|search)\b/.test(text))return null;
    const action=/\b(?:play|race|drive|run|do|complete|finish|win|start)\b/.test(text);
    if(!named&&(!action||/^(?:open|visit|go|launch|load|chopswag)\b/.test(text)))return null;
    if(/@|:\/\/|[a-z0-9]\.[a-z]{2,}\b|\bdot [a-z]+\b/.test(request)||
       /\b(?:buy|pay|spend|purchase|shop|bet|unlock|sign ?(?:in|up)|log ?in|accounts?|password|online|multi ?player|ranked|leaderboards?|share|post|send|youtube|roblox)\b/.test(text))
      return {error:'I can only drive solo races on Chop Swag using free gear.'};
    const difficulty=text.match(/\b(easy|medium|hard|expert)\b/)?.[1]||'medium';
    const style=text.match(/\b(red|orange|yellow|gold|green|blue|purple|pink|white|black)\b/)?.[1]||'auto';
    // A follow-up can describe the rider or course, but not name another game.
    if(!named){
      const words=('you your own that like the a this it game games play again race races do drive run runs complete finish win start '+
        'times time round rounds for me now on with as track course number pick choose make set up customize character rider driver bike outfit '+
        'and then easy medium hard expert excellent city highway rally midnight mayhem by yourself automatically difficulty mode').split(' ');
      if(text.split(' ').some(word=>word!==style&&!words.includes(word)&&!/^(?:\d+x?|x\d+)$/.test(word)))return null;
    }
    const setup=/\b(?:character|rider|driver|bike|outfit|track|course|difficulty|easy|medium|hard|expert|excellent race|city highway rally|midnight mayhem)\b/.test(text);
    const repeats=/\b(?:times|races|rounds|runs|games|x ?\d+|\d+ ?x|\d+ (?:time|race|round|game|run)|forever|nonstop)\b/.test(text);
    const delegate=/\b(?:for me|by yourself|on your own|you (?:play|race|drive)|take over|automatically|again)\b/.test(text);
    const viaArcade=/\bchopswag\b/.test(text);
    const sequence=/\b(?:open|visit|go to|go on|load) chopswag (?:and )?(?:then )?(?:go )?play\b/.test(text);
    const direct=/^(?:(?:on )?chopswag )?(?:play|start|drive|race|run)(?: (?:the )?game)? daredevil(?: on chopswag)?$/.test(text);
    if(!direct&&!repeats&&!(action&&(sequence||setup||delegate)))return null;
    // Only numbers attached to a repeat unit count. Track 2 still means one race.
    const counts=[...text.matchAll(/\b(?:(\d+) (?:times?|races?|rounds?|runs?|games?)|x ?(\d+)|(\d+) ?x)\b/g)];
    const count=counts.length?Number(counts[0][1]||counts[0][2]||counts[0][3]):1;
    if(count<1||count>10||counts.length>1||(repeats&&!counts.length)||/[-−]\d|\d[.,]\d|\d\s*[-–]\s*\d/.test(request)||
       /\b(?:forever|nonstop|hundred|thousand|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|minus|negative)\b/.test(text))
      return {error:'Tell me how many races to drive, from 1 to 10.'};
    const track=text.match(/\b(?:track|course) (?:number )?(\d+)\b/)?.[1]||
      (/\b(?:city highway rally|riverbend)\b/.test(text)?'2':/\bmidnight(?: mayhem)?\b/.test(text)?'3':'1');
    if(!/^[123]$/.test(track))return {error:'Pick track 1, 2 or 3.'};
    return {count,style,track,difficulty,viaArcade};
  }
