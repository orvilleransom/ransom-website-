// Run with Node to produce the single-file star-putt-rooms Edge Function on stdout.
// This keeps shot calculations identical to the one-page game without a second engine.
import {readFileSync} from 'node:fs';
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const engine=read('../index.html').split('// STAR PUTT ENGINE')[1].split('// Draw static scenery')[0];
const service=read('./putt-rooms.mjs');
console.log(engine+'\n'+service+'\nDeno.serve(roomService({course,round,advance,strike,MAX,releasedShot},database(Deno.env)));');
