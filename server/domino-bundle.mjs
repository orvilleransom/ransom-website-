// Run with Node to build the domino-rooms function from the same rules as the table.
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const rules=read('../index.html').split('// DOMINO RULES')[1].split('function valid(g)')[0];
console.log(rules+read('./domino-rooms.mjs')+
  '\nDeno.serve(dominoService({deal,trainDeal,place,draw,pips},dominoDatabase(Deno.env)));');
