import test from 'node:test';
import assert from 'node:assert/strict';
import {createHandler} from '../server/suno.ts';

const origin='https://ransommccauley.com';
const verifier='a'.repeat(43), ids=[crypto.randomUUID(),crypto.randomUUID()];
const request={action:'create',title:'Test Song',lyrics:'We are the stars',style:'Jazz',duration:60,key:crypto.randomUUID()};
function setup(reject=false){
  const calls=[];
  const handle=createHandler('local mock key',async(url,{headers,body})=>{
    if(url.endsWith('/token/')){
      if(body.get('grant_type')==='refresh_token'){
        assert.equal(body.get('resource'),'https://api.suno.com/mcp');
        assert.equal(body.get('refresh_token'),'mock-refresh');
        return Response.json({access_token:'mock-access',refresh_token:'mock-refresh-rotated',expires_in:7200});
      }
      assert.equal(body.get('code_verifier'),verifier);
      assert.equal(body.get('redirect_uri'),origin+'/');
      assert.equal(body.get('resource'),'https://api.suno.com/mcp');
      return Response.json({access_token:'mock-access',refresh_token:'mock-refresh',expires_in:3600});
    }
    if(url.endsWith('/revoke_token/')){
      if(body.get('token_type_hint')==='refresh_token')assert.equal(body.get('token'),'mock-refresh-rotated');
      else assert.equal(body.get('token'),'mock-access');
      return new Response();
    }
    assert.equal(url,'https://api.suno.com/mcp');
    assert.equal(headers.get('Authorization'),'Bearer mock-access');
    const {method,params,id}=JSON.parse(body);
    if(method==='initialize')return Response.json({id,result:{protocolVersion:'2025-06-18'}},{headers:{'Mcp-Session-Id':'server-id'}});
    assert.equal(headers.get('Mcp-Session-Id'),'server-id');
    assert.equal(headers.get('MCP-Protocol-Version'),'2025-06-18');
    if(method==='notifications/initialized')return new Response(null,{status:202});
    assert.equal(method,'tools/call');
    calls.push(params);
    if(reject)return Response.json({id,result:{isError:true,content:[{text:'Insufficient credits for mock-access'}]}});
    if(params.name==='audio-wait')return Response.json({id,result:{structuredContent:{clips:ids.map(id=>({id,status:'complete'}))}}});
    const result={content:[{type:'text',text:JSON.stringify({clip_ids:ids,id:ids[0],status:'submitted'})}]};
    return new Response('event: message\r\ndata: {"method":"update"}\r\n\r\ndata: '+JSON.stringify({id,result})+'\r\n\r\n',{headers:{'Content-Type':'text/event-stream'}});
  });
  const send=async(data,site=origin)=>{
    const res=await handle(new Request('https://example.test',{method:'POST',headers:{origin:site,'Content-Type':'application/json'},body:JSON.stringify(data)}));
    assert.equal(res.headers.get('Cache-Control'),'no-store');
    const result=await res.json();
    assert.doesNotMatch(JSON.stringify(result),/mock-(access|refresh)/);
    return result;
  };
  return {send,calls,login:async()=>(await send({action:'exchange',code:'sample',verifier})).ticket};
}
test('OAuth checks input and origin, rejects arbitrary tools and tampered tickets',async()=>{
  const {send,calls,login}=setup();
  assert.equal((await send(request,'https://other.example')).error,'origin');
  assert.equal((await send({action:'exchange',code:'code',verifier:'abc'})).error,'input');
  const ticket=await login();
  assert.ok(ticket);
  assert.equal((await send({action:'audio-download',ticket})).error,'input');
  assert.equal((await send({...request,ticket:ticket.slice(4)})).error,'connect');
  assert.equal((await send({...request,ticket,lyrics:'a'.repeat(3201)})).error,'input');
  assert.equal((await send({action:'wait',ticket,ids})).error,'input');
  assert.deepEqual(calls,[]);
  assert.ok((await send({action:'disconnect',ticket})).disconnected);
});
test('one creation, both takes, wait can only read clips returned by this job',async()=>{
  const {send,calls,login}=setup(),ticket=await login();
  const result=await send({...request,ticket,max_mode:true,token:'untrusted',tool:'audio-download'});
  assert.deepEqual(result.ids,ids);
  assert.deepEqual(calls,[{name:'audio-create',arguments:{title:request.title,style:'Jazz',lyrics:request.lyrics,duration:60,idempotency_key:request.key}}]);
  assert.equal((await send({...request,ticket:result.receipt})).error,'input');
  const {states}=await send({action:'wait',ticket:result.receipt,ids:[crypto.randomUUID()]});
  assert.deepEqual(states,['complete','complete']);
  assert.deepEqual(calls[1],{name:'audio-wait',arguments:{ids,until:'complete'}});
});
test('automatic lyrics and instrumentals send distinct prompts',async()=>{
  const {send,calls,login}=setup(),ticket=await login();
  for(const autoLyrics of [false,true])await send({...request,ticket,lyrics:'',autoLyrics});
  assert.ok(calls[0].arguments.instrumental);
  assert.equal(calls[0].arguments.lyrics,undefined);
  assert.match(calls[1].arguments.description,/Jazz/);
  assert.equal(calls[1].arguments.style,undefined);
});
test('no credit purchases, retries, credential exposure or fallback to a different engine',async()=>{
  const {send,calls,login}=setup(true),ticket=await login();
  assert.deepEqual(await send({...request,ticket}),{error:'credits'});
  assert.equal(calls.length,1);
});
test('remembered access is opt-in, expires, rotates and does not give a renewal ticket creation rights',async()=>{
  const {send,calls}=setup();
  const signIn={action:'exchange',code:'sample',verifier};
  const once=await send(signIn);
  assert.equal(once.renewal,undefined);
  assert.equal((await send({action:'renew',ticket:once.ticket})).error,'input');
  const saved=await send({...signIn,remember:true});
  assert.ok(saved.renewal && saved.until>Date.now());
  assert.ok(saved.until<=Date.now()+30*86400000);
  assert.equal((await send({...request,ticket:saved.renewal})).error,'input');
  assert.equal((await send({action:'wait',ticket:saved.renewal})).error,'input');
  const next=await send({action:'renew',ticket:saved.renewal});
  assert.equal(next.until,saved.until);
  assert.ok(next.expires<=Date.now()+1800000);
  assert.notEqual(next.renewal,saved.renewal);
  assert.equal(calls.length,0);
  assert.deepEqual((await send({...request,ticket:next.ticket})).ids,ids);
  assert.ok((await send({action:'disconnect',ticket:next.renewal})).disconnected);
  const now=Date.now;
  try{
    Date.now=()=>saved.until+1;
    assert.equal((await send({action:'renew',ticket:saved.renewal})).error,'connect');
  }finally{Date.now=now}
});
