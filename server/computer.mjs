// A short-lived, origin-bound guest pass authorizes one kind of operation only.
// No user accounts, provider keys, stored questions or access to visitor files.
const origins = new Set(['https://ransommccauley.com', 'https://www.ransommccauley.com']);
const encoder = new TextEncoder();
const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,'0')).join('');

async function payload(request) {
  if (!request.body || !/^application\/json(?:;|$)/i.test(request.headers.get('content-type') || '')) return null;
  const reader = request.body.getReader(), buffer = new Uint8Array(2048);
  let size = 0;
  for (;;) {
    const {done,value} = await reader.read();
    if (done) break;
    if (size + value.length > buffer.length) { await reader.cancel(); return null; }
    buffer.set(value, size);
    size += value.length;
  }
  return JSON.parse(new TextDecoder().decode(buffer.subarray(0,size)));
}

export function computer({secret, take, research, safeQuery, now = Date.now}) {
  if (!secret) throw Error('Missing signing secret');
  const key = crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
  const bytes = label => encoder.encode('ransom-computer/v1/' + label);
  const sign = async label => hex(await crypto.subtle.sign('HMAC',await key,bytes(label)));
  return async request => {
    const origin = request.headers.get('origin');
    if (!origins.has(origin)) return new Response(null,{status:403});
    const headers = {
      'Access-Control-Allow-Origin':origin, 'Access-Control-Allow-Methods':'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers':'content-type', 'Access-Control-Max-Age':'600',
      'Cache-Control':'no-store', 'Vary':'Origin', 'X-Content-Type-Options':'nosniff'
    };
    const reply = (body,status=200) => Response.json(body,{status,headers});
    if (request.method === 'OPTIONS') return new Response(null,{status:204,headers});
    if (request.method === 'GET') {
      const expires = now()+90000;
      return reply({expires, pass:await sign('pass/'+origin+'/'+expires)});
    }
    if (request.method !== 'POST') return reply({error:'method'},405);
    const data = await payload(request).catch(()=>null);
    if (!data || typeof data.query !== 'string' || data.query.length > 240 || !data.query.trim())
      return reply({error:'invalid'},400);
    const {pass,expires} = data;
    if (!Number.isSafeInteger(expires) || expires <= now() || expires > now()+90000 ||
        typeof pass !== 'string' || !/^[0-9a-f]{64}$/.test(pass) ||
        !await crypto.subtle.verify('HMAC', await key, Uint8Array.from(pass.match(/../g), n => parseInt(n,16)),
          bytes('pass/'+origin+'/'+expires))) return reply({error:'expired'},401);
    const query = data.query.trim();
    if (!safeQuery(query)) return reply({error:'blocked'},422);
    const address = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
    try {
      const day = Math.floor(now()/86400000);
      if (!await take(await sign('visitor/'+day+'/'+address), 24) || !await take(await sign('all'), 180))
        return reply({error:'limit'},429);
    } catch { return reply({error:'unavailable'},503); }

    const controller = new AbortController();
    const signal = AbortSignal.any([request.signal,controller.signal,AbortSignal.timeout(35000)]);
    // One JSON record per line. Disconnected readers must not keep fetching pages.
    const body = new ReadableStream({
      async start(stream) {
        const send = value => {
          if (!controller.signal.aborted) stream.enqueue(encoder.encode(JSON.stringify(value)+'\n'));
        };
        try {
          const result = await research(query,{signal,progress:status=>send({status})});
          signal.throwIfAborted();
          send({result});
        } catch (error) {
          const code = ['blocked','no_results','limit'].includes(error?.message) ? error.message :
            signal.aborted ? 'timeout' : 'unavailable';
          send({error:code});
        } finally {
          if (!controller.signal.aborted) stream.close();
        }
      },
      cancel() { controller.abort(); }
    });
    return new Response(body,{headers:{...headers,'Content-Type':'application/x-ndjson; charset=utf-8'}});
  };
}
