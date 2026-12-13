// A narrow OAuth/PKCE and MCP bridge. No chat history, database or public feed.
const origin = 'https://ransommccauley.com';
const client = 'dcr-2b6_Yrd6hRo17eFhfo8EnQ';
const oauth = 'https://studio-api-prod.suno.com/api/v2/external/oauth/';
const resource = 'https://api.suno.com/mcp';
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const text = (v:unknown, max:number):v is string => typeof v==='string' && !!v.trim() && v.length<=max;
class Failure extends Error {
  status:number;
  constructor(status:number, reason:string) { super(reason);this.status=status }
}

const check = (code:number, message='') => {
  if(code===401 || code===403 || /invalid.token|unauthori[sz]ed|insufficient.scope/i.test(message)) throw new Failure(401,'connect');
  if(code===402 || /credit|quota|payment|insufficient.balance/i.test(message)) throw new Failure(402,'credits');
  if(code===429) throw new Failure(429,'busy');
  if(/moderation|inappropriate|copyright|artist name|disallowed/i.test(message)) throw new Failure(422,'revise');
  throw new Failure(502,'upstream');
};

type Json = Record<string,any>;
async function rpcResult(response:Response,id:number) {
  if(!response.ok)check(response.status,await response.text());
  if(!response.headers.get('content-type')?.includes('text/event-stream'))return response.json();
  if(!response.body)throw new Failure(502,'upstream');
  // A stream may send progress events or stay open after the final reply.
  const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer='';
  try{
    for(;;){
      const {value,done}=await reader.read();
      buffer+=done?'\n\n':value;
      const frames=buffer.split(/\r?\n\r?\n/);
      buffer=frames.pop()!;
      for(const frame of frames){
        const data=frame.split(/\r?\n/).filter(l=>l.startsWith('data:')).map(l=>l.slice(5)).join('\n');
        if(!data || data.trim()==='[DONE]')continue;
        const payload=JSON.parse(data);
        if(payload.id===id)return payload;
      }
      if(done)throw new Failure(502,'upstream');
    }
  }finally{await reader.cancel().catch(()=>{})}
}

async function callTool(send:typeof fetch,token:string,name:'audio-create'|'audio-wait',args:Json) {
  const headers=new Headers({
    'Authorization':'Bearer '+token,'Accept':'application/json, text/event-stream','Content-Type':'application/json'
  });
  const signal=AbortSignal.timeout(name==='audio-wait'?70000:30000);
  async function rpc(method:string,params:Json,id?:number){
    const res=await send(resource,{method:'POST',headers:new Headers(headers),signal,redirect:'error',
      body:JSON.stringify({jsonrpc:'2.0',method,params,id})});
    if(!id){
      if(!res.ok)check(res.status);
      await res.body?.cancel();
      return;
    }
    const session=res.headers.get('mcp-session-id');
    if(session)headers.set('Mcp-Session-Id',session);
    const data=await rpcResult(res,id);
    if(data.id!==id||data.error||!data.result||data.result.isError)check(502,JSON.stringify(data));
    return data.result;
  }
  const hello=await rpc('initialize',{protocolVersion:'2025-11-25',capabilities:{},
    clientInfo:{name:'ransom-song-studio',version:'1.0.0'}},1);
  headers.set('MCP-Protocol-Version',hello.protocolVersion||'2025-06-18');
  await rpc('notifications/initialized',{});
  const result=await rpc('tools/call',{name,arguments:args},2);
  const parts=[result.structuredContent,...(result.content||[]).map((item:Json)=>{
    try{return JSON.parse(item.text)}catch{return item.text}
  })].filter(Boolean);
  if(!parts.length)check(502);
  if(parts[0].error)check(502,JSON.stringify(parts[0].error));
  return parts;
}

function clipInfo(parts:unknown[],allowed?:string[]) {
  const found=new Map<string,string>();
  function add(id:unknown,status:unknown){
    if(typeof id!=='string'||!uuid.test(id)||(allowed&&!allowed.includes(id)))return;
    if(!found.has(id)||status)found.set(id,String(status||'pending').toLowerCase());
  }
  function visit(item:any,depth=0) {
    if(depth>7||!item)return;
    if(typeof item==='string'){
      for(const m of item.matchAll(/https:\/\/suno\.com\/song\/([a-f\d-]{36})/gi))add(m[1],null);
    }else if(Array.isArray(item))item.forEach(v=>visit(v,depth+1));
    else if(typeof item==='object'){
      if(Array.isArray(item.clip_ids))item.clip_ids.forEach((id:unknown)=>add(id,item.status));
      add(item.clip_id||item.id,item.status);
      for(const field of ['clips','songs','results','result','data','items','song_url','audio'])visit(item[field],depth+1);
    }
  }
  visit(parts);
  return found;
}

function songArgs(data:Json) {
  const {title,style,lyrics,autoLyrics,duration,key}=data;
  if(!text(title,100)||!text(style,1000)||typeof lyrics!=='string'||lyrics.length>3200||
     !text(key,36)||!uuid.test(key)||![0,30,60,90,120].includes(duration))throw new Failure(400,'input');
  // Simple mode creates its own lyrics. Custom mode preserves the writer's lines.
  if(autoLyrics===true&&!lyrics)return {description:('Write and sing an original song called '+title+'. '+style).slice(0,500),idempotency_key:key};
  return {title,style,...(lyrics.trim()?{lyrics}:{instrumental:true}),...(duration?{duration}:{}),idempotency_key:key};
}

export function createHandler(secret:string,send:typeof fetch=fetch){
  const key=crypto.subtle.importKey('raw',encoder.encode(secret),'HKDF',false,['deriveKey']).then(k=>
    crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:encoder.encode(origin),info:encoder.encode('ransom-suno/v1')},
      k,{name:'AES-GCM',length:256},false,['encrypt','decrypt']));
  async function seal(session:Json) {
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},await key,encoder.encode(JSON.stringify(session)));
    return btoa(String.fromCharCode(...iv,...new Uint8Array(cipher)));
  }
  async function open(ticket:unknown){
    try{
      if(!text(ticket,16000))throw Error();
      const bytes=Uint8Array.from(atob(ticket),c=>c.charCodeAt(0));
      const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12)},await key,bytes.slice(12));
      const session=JSON.parse(decoder.decode(clear));
      if(!session.token||!(Date.now()<session.expires))throw Error();
      return session;
    }catch{throw new Failure(401,'connect')}
  }
  const post=(path:string,params:Record<string,string>)=>send(oauth+path,{method:'POST',
    body:new URLSearchParams({client_id:client,...params}),redirect:'error',signal:AbortSignal.timeout(12000)});
  // A renewal ticket can only refresh or revoke the connection. Keep the
  // original deadline across rotations, even if the issuer grants more time.
  async function issue(res:Response,until=0,previous=''){
    if(res.status>=500||res.status===429)throw new Failure(503,'upstream');
    if(!res.ok)throw new Failure(401,'connect');
    const auth=await res.json();
    if(!text(auth.access_token,9500))throw new Failure(401,'connect');
    const now=Date.now(),expires=Math.min(until||Infinity,now+1000*Math.min(1800,Number(auth.expires_in)||1800));
    const result:Json={ticket:await seal({token:auth.access_token,expires}),expires};
    const refresh=auth.refresh_token||previous;
    if(until>now&&text(refresh,9500)){
      result.until=until;
      result.renewal=await seal({kind:'renewal',token:refresh,expires:until});
    }
    return result;
  }
  return async (req:Request)=>{
    const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS',
      'Access-Control-Allow-Headers':'content-type','Cache-Control':'no-store','Vary':'Origin'};
    const respond=(body:Json,status=200)=>Response.json(body,{headers,status});
    if(req.headers.get('origin')!==origin)return respond({error:'origin'},403);
    if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
    if(req.method!=='POST'||req.headers.get('content-type')?.split(';')[0]!=='application/json')return respond({error:'input'},400);
    try{
      if(Number(req.headers.get('content-length'))>40000)throw new Failure(413,'input');
      const body=await req.text();
      if(body.length>40000)throw new Failure(413,'input');
      let data:Json;
      try{data=JSON.parse(body)}catch{throw new Failure(400,'input')}
      if(!['exchange','renew','create','wait','disconnect'].includes(data?.action))throw new Failure(400,'input');
      if(data.action==='exchange'){
        if(!text(data.code,4096)||!text(data.verifier,128)||!/^[A-Za-z0-9._~-]{43,128}$/.test(data.verifier))throw new Failure(400,'input');
        const res=await post('token/',{grant_type:'authorization_code',code:data.code,code_verifier:data.verifier,
          redirect_uri:origin+'/',resource});
        return respond(await issue(res,data.remember===true?Date.now()+30*86400000:0));
      }
      const session=await open(data.ticket);
      const renewal=session.kind==='renewal';
      if(data.action==='disconnect'&&!session.ids){
        const res=await post('revoke_token/',{token:session.token,token_type_hint:renewal?'refresh_token':'access_token'});
        if(!res.ok)throw new Failure(502,'upstream');
        return respond({disconnected:true});
      }
      if(renewal){
        if(data.action!=='renew')throw new Failure(400,'input');
        const res=await post('token/',{grant_type:'refresh_token',refresh_token:session.token,resource});
        return respond(await issue(res,session.expires,session.token));
      }
      if(data.action==='create'&&!session.ids){
        const parts=await callTool(send,session.token,'audio-create',songArgs(data));
        const ids=[...clipInfo(parts).keys()].slice(0,2);
        if(!ids.length)check(502,JSON.stringify(parts));
        return respond({ids,receipt:await seal({...session,ids})});
      }
      if(data.action==='wait'&&session.ids){
        const ids:string[]=session.ids;
        const parts=await callTool(send,session.token,'audio-wait',{ids,until:'complete'});
        const clips=clipInfo(parts,ids);
        return respond({states:ids.map(id=>clips.get(id)||'pending')});
      }
      throw new Failure(400,'input');
    }catch(err){
      return err instanceof Failure?respond({error:err.message},err.status):respond({error:'upstream'},502);
    }
  }
}
