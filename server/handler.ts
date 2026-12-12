// The site and chat use separate requests. Email text never enters the database.
const env = (key: string) => Deno.env.get(key) || '';
const base = env('SUPABASE_URL');
const key = JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}').default || env('SUPABASE_SERVICE_ROLE_KEY');
const origins = new Set(['https://ransommccauley.onrender.com']);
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
    if (req.method!=='POST' || !['email','chat','report'].includes(route)) return respond({},404);
    const data = await readBody(req);
    if (!data || typeof data.id!=='string' || !uuid.test(data.id)) return invalid();
    const ip = req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'shared';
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
    const alias = route==='chat' ? nickname(await fingerprint('alias/'+data.visitor)) : '';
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
    return unavailable();
  }
}
