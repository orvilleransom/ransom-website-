import {computer} from './computer.mjs';
import {research, safeQuery} from './research.mjs';

const env = (name:string) => Deno.env.get(name) || '';
const secret = JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}').default || env('SUPABASE_SERVICE_ROLE_KEY');
const endpoint = env('SUPABASE_URL')+'/rest/v1/rpc/arcade_account_rate_limit';
async function take(key_hash:string, maximum:number) {
  const headers = new Headers({'Content-Type':'application/json',apikey:secret});
  if (!secret.startsWith('sb_secret_')) headers.set('Authorization','Bearer '+secret);
  const response = await fetch(endpoint,{method:'POST',headers,body:JSON.stringify({key_hash,maximum}),
    signal:AbortSignal.timeout(4500),redirect:'error'});
  if (!response.ok) throw Error('Limit unavailable');
  return await response.json() === true;
}
Deno.serve(computer({secret,take,research,safeQuery}));
