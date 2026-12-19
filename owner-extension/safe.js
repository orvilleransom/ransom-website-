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
  // Avoid interpreting "Chop Swag Cards" or "Chop Swag Game" as a site prefix.
  s=s.replace(/(twisty|twistie|twistee) (?:on|at|from|in) @arcade (?=(?:and |then |to )?(?:then )?(?:play|start|click|press|hit|tap)\b)/,'$1 ')
    .replace(/ (?:and (?:then )?)?(?:try to )?(?:win(?: it)?|beat (?:it|the level|the game))$/,'')
    .replace(/@arcade (cards|game)$/,'chop swag $1').replace(/@arcade (?:and (?:then )?)?last trick$/,'@arcade chop swag cards');
  const viaArcade=s.includes('@arcade')||/chop ?swag/i.test(raw);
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
    .replace(/^(?:(?:the )?game (?:called |named )?|some )/,''));
  const name=Object.keys(games).find(k=>key(k)===(Object.hasOwn(aliases,title)?aliases[title]:title));
  if(!name||name==='Daredevil Races'||(!verb&&!trailing&&!viaArcade&&name!=='Twisty'))return null;
  if(suffix&&(!playing||count<1||count>5))return {error:'Ask me to play between one and five times.'};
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
    "Zoo Escape":"zoo-escape/index.html",
    "Sphere of Fame":"sphere-of-fame/index.html",
    "Cloudy":"cloudy/index.html",
    "Pool Dive":"pool-dive/index.html",
    "Street Heroes":"street-heroes/index.html",
    "Life Skills":"life-skills/index.html",
    "Shapes":"shapes/index.html"
  };
}
