import {readFileSync, writeFileSync, mkdirSync, readdirSync, copyFileSync} from 'node:fs';
import {resolve, dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';

const here=dirname(fileURLToPath(import.meta.url));
const source=readFileSync(resolve(here,'../index.html'),'utf8');
const output=resolve(process.argv[2] || join(here,'app/build/arcadeAssets'));
const res=resolve(process.argv[3] || join(here,'app/build/arcadeRes'));
const need=(regex,label)=>{
    const match=source.match(regex);
    if(!match) throw Error('Missing upstream '+label);
    return match[0];
};
const scripts=[...source.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
const pick=(predicate,label)=>{
    const matches=scripts.filter(predicate);
    if(matches.length!==1)throw Error('Expected one '+label+' runtime; found '+matches.length);
    return matches[0][2];
};
const hideOnline = (markup,id)=>markup.replace(/<style>/,'<style>#'+id+'{display:none!important}');
const domino=hideOnline(need(/<template id="domino-ui">[\s\S]*?<\/template>/,'Dominoes UI'),'multi');
const putt=hideOnline(need(/<template id="putt-ui">[\s\S]*?<\/template>/,'Star Putt UI'),'together');
const christmasStyle=need(/<style id="christmas-game-styles">[\s\S]*?<\/style>/,'Christmas styles');
const christmas=need(/<section class="page" id="christmas-game"[\s\S]*?<\/section>/,'Christmas UI');
const gameScripts=[
    pick(x=>x[1].includes('id="domino-runtime"'),'Dominoes').replace('https://cdn.jsdelivr.net/npm/three@0.169.0/build/three.module.js','/three/three.module.js'),
    pick(x=>x[2].includes("const host=document.getElementById('star-putt');"),'Star Putt'),
    pick(x=>x[1].includes('id="christmas-game-script"'),'Christmas'),
];
for(const code of gameScripts)new vm.Script(code);
const html='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="color-scheme" content="dark"><meta http-equiv="Content-Security-Policy" content="default-src \'self\'; script-src \'self\' \'unsafe-inline\'; style-src \'self\' \'unsafe-inline\'; img-src \'self\' data: blob:; media-src \'self\' data: blob:; connect-src \'none\'; object-src \'none\'; frame-src \'none\'; form-action \'none\'"><title>Ransom Arcade</title>'+
'<style>*{box-sizing:border-box}html,body{margin:0;min-height:100%;background:#0c0c0f;color:#fff;font-family:system-ui,sans-serif}button,a{font:inherit}a{color:inherit}.page{display:none}.page:target{display:block}#home{min-height:100vh;padding:24px max(24px,env(safe-area-inset-left));max-width:1100px;margin:auto}body:not(:has(.page:target)) #home{display:block}header{display:flex;align-items:center;gap:20px;margin-bottom:35px}header img{height:84px;width:84px;object-fit:contain;border-radius:14px}h1{font-size:clamp(28px,5vw,48px);margin:0;letter-spacing:-1px}header p{color:#babac5;margin:4px 0}.games{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px}.game{display:flex;flex-direction:column;justify-content:space-between;min-height:195px;text-decoration:none;padding:22px;border:1px solid #444452;border-radius:20px;background:linear-gradient(145deg,#272735,#17171e);box-shadow:0 12px 20px #0004}.game:active{transform:scale(.98)}.game span{font-size:38px}.game h2{margin:20px 0 5px;font-size:25px}.game small{color:#c8c8d4}.game b{color:#fff;background:#b71224;padding:9px 14px;border-radius:8px;margin-top:18px;align-self:start}#star-putt:target,#dominoes:target{position:fixed;inset:0;height:100vh;height:100dvh;width:100vw;overflow:hidden}#christmas-game:target{display:block}#channels:target{display:none}[hidden]{display:none!important}@media(max-width:510px){header{margin-bottom:20px}header img{height:60px;width:60px}.games{grid-template-columns:1fr}.game{min-height:135px}}</style>'+
christmasStyle+'</head><body><main><section class="page" id="home"><header><img src="rm_logo.png" alt="RM"><div><h1>Ransom Arcade</h1><p>Choose a game</p></div></header><div class="games"><a class="game" href="#star-putt"><span>⛳</span><div><h2>Star Putt</h2><small>100 mini-golf levels and ball collection</small></div><b>Play</b></a><a class="game" href="#dominoes"><span>🎲</span><div><h2>3D Dominoes</h2><small>Classic and Mexican Train, against the computer</small></div><b>Play</b></a><a class="game" href="#christmas-game"><span>🎄</span><div><h2>Christmas Game</h2><small>Explore the winter world</small></div><b>Play</b></a></div></section><section class="page" id="dominoes"></section><section class="page" id="star-putt"></section>'+christmas.replaceAll('href="#channels"','href="#home"')+'</main>'+
domino.replaceAll('href="#channels"','href="#home"')+putt.replaceAll('href="#channels"','href="#home"')+
'<script>if(!["#home","#star-putt","#dominoes","#christmas-game"].includes(location.hash))location.hash="#home"; addEventListener("hashchange",()=>{if(!["#home","#star-putt","#dominoes","#christmas-game"].includes(location.hash))location.hash="#home"});</script>'+
gameScripts.map(code=>'<script>'+code+'</script>').join('')+'</body></html>';
mkdirSync(output,{recursive:true});
writeFileSync(join(output,'index.html'),html);
const logo=Buffer.from(readFileSync(join(here,'logo.base64'),'utf8').trim(),'base64');
if(logo.readUInt32BE(16)!==128||logo.readUInt32BE(20)!==128)throw Error('Unexpected RM icon size');
writeFileSync(join(output,'rm_logo.png'),logo);
mkdirSync(join(res,'drawable-nodpi'),{recursive:true});
writeFileSync(join(res,'drawable-nodpi/rm_logo.png'),logo);
const three=join(here,'node_modules/three/build');
mkdirSync(join(output,'three'),{recursive:true});
for(const name of readdirSync(three).filter(x=>x.endsWith('.js')))copyFileSync(join(three,name),join(output,'three',name));
copyFileSync(join(here,'node_modules/three/LICENSE'),join(output,'THREE-LICENSE.txt'));
console.log('Bundled 3 existing games and exact 128px RM icon; no web connection required.');
