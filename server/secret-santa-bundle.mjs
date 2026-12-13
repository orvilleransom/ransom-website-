// Run with Node to build the single-file Secret Santa Edge Function.
import {readFileSync} from 'node:fs';
const service=readFileSync(new URL('./secret-santa-rooms.mjs',import.meta.url),'utf8');
console.log(service+'\nDeno.serve(secretSantaService(secretSantaDatabase(Deno.env)));');
