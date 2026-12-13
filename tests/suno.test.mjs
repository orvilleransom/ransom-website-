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
      assert.equal(body.get('code_verifier'),verifier);
      assert.equal(body.get('redirect_uri'),origin+'/');
      assert.equal(body.get('resource'),'https://api.suno.com/mcp');
      return Response.json({access_token:'mock-access',refresh_token:'mock-refresh',expires_in:3600});
    }
    if(url.endsWith('/revoke_token/')){
      assert.equal(body.get('token'),'mock-access');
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
