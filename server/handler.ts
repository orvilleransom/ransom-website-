// Email text and raw login codes never enter the database.
const env = (key: string) => Deno.env.get(key) || '';
const base = env('SUPABASE_URL');
const key = JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}').default || env('SUPABASE_SERVICE_ROLE_KEY');
const origins = new Set(['https://ransommccauley.onrender.com','https://ransommccauley.com','https://www.ransommccauley.com']);
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const encoder = new TextEncoder();
const signingKey = crypto.subtle.importKey('raw', encoder.encode(key), {name:'HMAC', hash:'SHA-256'}, false, ['sign']);

async function fingerprint(value: string) {
  const bytes = await crypto.subtle.sign('HMAC', await signingKey, encoder.encode('ransom-contact/v1/'+value));
  return Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2,'0')).join('');
}

function nickname(hex: string) {
  const colors = ['Ruby','Sky','Mint','Amber','Lime','Silver','Indigo','Gold','Coral','Blue','Red','Jade'];
  const names = ['Fox','Otter','Panda','Hawk','Tiger','Husky','Cat','Seal','Wolf','Koala','Bear','Gecko'];
  return colors[parseInt(hex.slice(0,4),16)%colors.length] + ' ' +
    names[parseInt(hex.slice(4,8),16)%names.length] + ' ' + (10+parseInt(hex.slice(8,12),16)%90);
}

async function rpc(name: string, body: object) {
  const headers = new Headers({'Content-Type':'application/json', apikey:key});
  if (!key.startsWith('sb_secret_')) headers.set('Authorization','Bearer '+key);
  const res = await fetch(base+'/rest/v1/rpc/ransom_site_'+name,
    {method:'POST', headers, body:JSON.stringify(body), signal:AbortSignal.timeout(6000)});
  if (!res.ok) throw new Error('Storage unavailable');
  return res.json();
}

const hex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2,'0')).join('');

async function tokenHash(token: string) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(token))));
}

async function sessionName(token: unknown, logout = false): Promise<string | null> {
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) return null;
  const result = await rpc('chop_session',{p_token_hash:await tokenHash(token), p_logout:logout});
  return result.username || null;
}

type Respond = (data: object, status?: number) => Response;

async function enterAccount(data: Record<string,unknown>, ip: string, respond: Respond) {
  const username = typeof data.username === 'string' ? data.username.trim().toLowerCase() : '';
  const code = data.code;
  const denied = () => respond({error:'Check your Chop Swag username and code. Finish registration on Chop Swag first.'},401);
  if (!/^[a-z0-9_]{3,24}$/.test(username) || typeof code !== 'string' ||
      [...code].length < 4 || encoder.encode(code).length > 72) return denied();
  // Use the same per-IP and per-name buckets as arcade-accounts/core.js.
  const account = await rpc('chop_start',{
    p_username:username, p_ip_hash:await tokenHash('ip:'+ip), p_name_hash:await tokenHash('login:'+username)
  });
  if (account.limited) return respond({error:'Too many attempts. Please try again later.'},429);
  if (!account.email || !account.id) return denied();

  // Match Chop Swag's arcade-accounts/credentials.js v1 derivation exactly.
  const pepper = env('ACCOUNT_CODE_PEPPER');
  const anon = env('SUPABASE_ANON_KEY');
  if (pepper.length<32 || !anon) throw new Error('Account service unavailable');
  const secret = await crypto.subtle.importKey('raw',encoder.encode(pepper),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const input = encoder.encode(JSON.stringify(['arcade-code-v1',account.email,code]));
  const password = 'Aa1!'+hex(new Uint8Array(await crypto.subtle.sign('HMAC',secret,input)));
  const res = await fetch(base+'/auth/v1/token?grant_type=password',{
    method:'POST',headers:{apikey:anon,'Content-Type':'application/json'},
    body:JSON.stringify({email:account.email,password}),signal:AbortSignal.timeout(8000)
  });
  if (res.status===429) return respond({error:'Too many attempts. Please try again later.'},429);
  if ([400,401,403,422].includes(res.status)) return denied();
  if (!res.ok) throw new Error('Login unavailable');
  // Only read the token from the Auth server's own response, never from the caller.
  const auth = await res.json();
  if (auth.user?.id!==account.id || !auth.access_token) return denied();
  const part = auth.access_token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
  const claims = JSON.parse(atob(part));
  if (claims.sub!==account.id || !uuid.test(claims.session_id)) return denied();
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const result = await rpc('chop_session',{p_token_hash:await tokenHash(token),p_logout:false,
    p_session_id:claims.session_id,p_user_id:account.id});
  if (result.username!==username) return denied();
  return respond({username,token});
}

function filter(text: string) {
  const s = text.normalize('NFKC').replace(/[\p{Cf}\p{Mn}]/gu,'').toLowerCase();
  if (/@|https?\s*:|www\s*\.|\b[\w-]+(?:\s*\.\s*|\s+dot\s+)(?:com|net|org|edu|me|gg|io|app|xyz|co|tv|info|ru|uk|ly|link|dev|site)\b|(?:\d[\s()+.-]*){7}|\b(?:my (?:real )?name is|i live (?:in|at)|my (?:phone|number|school|address|snap|discord|email) is|dm me|text me|call me|meet me|where do you live|how old are you|send (?:me )?(?:pics|photos))\b/iu.test(s)) {
    return 'Please leave out links, personal details and requests for contact.';
  }
  const words = s.replace(/[013457@$]/g, c => ({'0':'o','1':'i','3':'e','4':'a','5':'s','7':'t','@':'a','$':'s'}[c] || c));
  if (/\b(?:fuck\w*|sh[i!]t\w*|bitch\w*|asshole\w*|cunt\w*|dick\w*|pussy|porn\w*|sex(?:y|ual\w*)?|nudes?|n[i!]gg(?:er|a)s?|faggots?|retard(?:ed)?|kys|kill (?:yourself|you)|go die|i hate you)\b/i.test(words) ||
      /f+u+c+k+|n+i+g+g+e+r+|killyourself|sendnudes/.test(words.replace(/[^a-z]/g,''))) {
    return 'Please keep messages friendly and appropriate for everyone.';
  }
  return '';
}

async function readBody(req: Request) {
  if (!req.body || !/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type') || '')) return null;
  const reader = req.body.getReader();
  const buffer = new Uint8Array(12288);
  let length = 0;
  for (;;) {
    const {done,value} = await reader.read();
    if (done) break;
    if (length + value.length > buffer.length) { await reader.cancel(); return null; }
    buffer.set(value,length);
    length += value.length;
  }
  try { return JSON.parse(new TextDecoder().decode(buffer.subarray(0,length))); } catch { return null; }
}

export async function handle(req: Request) {
  const origin = req.headers.get('origin') || '';
  if (!origins.has(origin)) return new Response(null,{status:403});
  const headers = {
    'Access-Control-Allow-Origin':origin, 'Access-Control-Allow-Methods':'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers':'content-type', 'Access-Control-Max-Age':'600',
    'Cache-Control':'no-store', 'Vary':'Origin', 'X-Content-Type-Options':'nosniff'
  };
  if (req.method === 'OPTIONS') return new Response(null,{status:204,headers});
  const respond = (data: object, status=200) => Response.json({ok:status<400,...data},{headers,status});
  const invalid = (error='Check your message and try again.') => respond({error},400);
  const unavailable = () => respond({error:'Couldn’t confirm delivery. Please try again later.'},503);
  const route = new URL(req.url).pathname.split('/').pop() || '';
  try {
    if (route==='chat' && req.method==='GET') {
      const rows = await rpc('feed',{});
      return respond({messages:rows.map(({id,alias,message,created_at}: Record<string,string>) => ({id,alias,message,created_at}))});
    }
    const account = ['signup','login','session','logout'].includes(route);
    if (req.method!=='POST' || (!account && !['email','chat','report'].includes(route))) return respond({},404);
    const data = await readBody(req);
    if (!data || typeof data !== 'object') return invalid('Check your details and try again.');
    const ip = req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'unknown';
    if (route==='session' || route==='logout') {
      const username = await sessionName(data.token,route==='logout');
      return respond({username});
    }
    if (route==='signup') return respond({error:'Create your account at chopswag.com, then log in here.'},410);
    if (account) return await enterAccount(data,ip,respond);
    if (typeof data.id!=='string' || !uuid.test(data.id)) return invalid();
    const client = await fingerprint('limit/'+new Date().toISOString().slice(0,10)+'/'+ip);
    const email = route === 'email';
    const report = route === 'report';
    const message = !report && typeof data.message==='string' ? data.message.trim() : '';
    const subject = email && typeof data.subject==='string' ? data.subject.trim() : '';
    if (!report) {
      if (!message || !/[^\p{C}\s]/u.test(message) || message.length>(email?1800:300) ||
          /[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(message.replace(/\r\n/g,'\n'))) return invalid();
      if (email) {
        if (!['nathan','ransom','both'].includes(data.recipient) || subject.length>90 ||
            (data.subject!==undefined && typeof data.subject!=='string') || /[\p{C}\r\n\u2028\u2029]/u.test(subject)) return invalid();
        if (!env('ACCOUNT_EMAIL_API_KEY') || !env('ACCOUNT_EMAIL_FROM')) return unavailable();
      } else if (typeof data.visitor!=='string' || !uuid.test(data.visitor) || /[\r\n]/.test(message)) return invalid();
      const reason = filter(subject+' '+message);
      if (reason) return invalid(reason);
    }
    let alias = '';
    if (route==='chat') {
      if (data.token !== undefined) {
        const username = await sessionName(data.token);
        if (!username) return respond({error:'Please log in again to post with your username.'},401);
        if (filter(username.replaceAll('_',' ')) || filter(username.replaceAll('_',''))) {
          return invalid('Uncheck the username option to post with a nickname.');
        }
        alias = '@'+username;
      } else {
        alias = nickname(await fingerprint('alias/'+data.visitor));
      }
    }
    const stamp = await rpc('write',{
      p_kind:route, p_id:data.id, p_client:client,
      p_alias:alias, p_message:route==='chat' ? message : '',
      p_recipient:email ? data.recipient : ''
    });
    if (stamp.limited) return respond({error:'Too many requests. Please wait before trying again.'},429);
    if (!stamp.allowed) return invalid();
    if (!email) return respond(report ? {} : {alias});
    if (!Array.isArray(stamp.to) || stamp.to.length!==(data.recipient==='both'?2:1)) return unavailable();
    const res = await fetch('https://api.resend.com/emails', {
      method:'POST', headers:{Authorization:'Bearer '+env('ACCOUNT_EMAIL_API_KEY'),
        'Content-Type':'application/json','Idempotency-Key':'ransom-site/'+data.id},
      body:JSON.stringify({from:env('ACCOUNT_EMAIL_FROM'),to:stamp.to,
        subject:'[Ransom’s website] '+(subject || 'New feedback'),
        text:'A visitor sent this private message through Ransom’s website.\n\n'+message}),
      signal:AbortSignal.timeout(11000)
    });
    if (!res.ok || !(await res.json()).id) return unavailable();
    return respond({});
  } catch {
    if (['signup','login','session','logout'].includes(route)) {
      return respond({error:'Couldn’t reach your account. Please try again.'},503);
    }
    return unavailable();
  }
}
