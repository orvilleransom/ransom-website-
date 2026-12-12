// Run with Node 24 or newer. All requests are simulated. No email is sent.
import assert from 'node:assert/strict';
import test from 'node:test';
const env = {
  SUPABASE_URL:'https://project.invalid', SUPABASE_SERVICE_ROLE_KEY:'fake-server-only-key',
  ACCOUNT_EMAIL_API_KEY:'fake-email-key',ACCOUNT_EMAIL_FROM:'outbound@example.invalid'
};
globalThis.Deno = {env:{get:name=>env[name]}};
const {handle} = await import('./handler.ts');
const origin = 'https://ransommccauley.onrender.com';
const inboxes = {nathan:'one@example.invalid',ransom:'two@example.invalid'};
let sent = [], writes = [], log = [], rejectEmail = false, limited = false;
globalThis.fetch = async (url, opts) => {
  const payload = JSON.parse(opts.body);
  if (url==='https://api.resend.com/emails') {
    sent.push(payload);
    assert.equal(opts.headers.Authorization,'Bearer '+env.ACCOUNT_EMAIL_API_KEY);
    assert.match(opts.headers['Idempotency-Key'],/^ransom-site\//);
    if(rejectEmail) return Response.json({error:'should not leak'}, {status:401});
    return Response.json({id:'provider-confirmation'});
  }
  assert.equal(opts.headers.get('apikey'),env.SUPABASE_SERVICE_ROLE_KEY);
  if (url===env.SUPABASE_URL+'/rest/v1/rpc/ransom_site_feed') return Response.json(log);
  assert.equal(url,env.SUPABASE_URL+'/rest/v1/rpc/ransom_site_write');
  writes.push(payload);
  if (limited) return Response.json({limited:true});
  const {p_kind,p_recipient,p_message,p_id,p_alias} = payload;
  if (p_kind==='chat') log.push({id:p_id,alias:p_alias,message:p_message,created_at:'2026-12-11T10:00:00Z',internal:'hidden'});
  if (p_kind==='report') log = log.filter(m=>m.id!==p_id);
  return Response.json({allowed:true,to:p_recipient==='both'?Object.values(inboxes):[inboxes[p_recipient]]});
};
const id = ()=>crypto.randomUUID();
async function call(path,body,expected=200,source=origin,method=body?'POST':'GET') {
  const response = await handle(new Request('https://project.invalid/functions/v1/ransom-contact/'+path,{
    method,body:body ? JSON.stringify(body):undefined,
    headers:{Origin:source,'Content-Type':'application/json','X-Forwarded-For':'192.0.2.4'}
  }));
  assert.equal(response.status,expected);
  if(source===origin) assert.equal(response.headers.get('Access-Control-Allow-Origin'),origin);
  const text = await response.text();
  assert.doesNotMatch(text,/@|example.invalid|fake-server-only-key|fake-email-key|provider-confirmation|hidden|should not leak/);
  if(text) return JSON.parse(text);
}
test('restrict origin, route, method and preflight',async()=>{
  await call('chat',null,403,'https://other.invalid');
  await call('chat',null,204,origin,'OPTIONS');
  await call('email',null,404);
  await call('other',{id:id()},404);
});
test('private email routing with and without subject',async()=>{
  for (const recipient of ['nathan','ransom','both']) {
    for(const subject of [undefined,'','Race tracks']) {
      const message = 'Can the game have a winter track?';
      await call('email',{id:id(),message,recipient,subject,to:'other@example.invalid',bcc:'other@example.invalid'});
      assert.deepEqual(sent.at(-1).to,recipient==='both'?Object.values(inboxes):[inboxes[recipient]]);
      assert.equal(sent.at(-1).subject,'[Ransom’s website] '+(subject||'New feedback'));
      assert.equal(sent.at(-1).bcc,undefined);
      assert.ok(sent.at(-1).text.includes(message));
      assert.equal(writes.at(-1).p_message,'');
      assert.doesNotMatch(JSON.stringify(writes),/winter|Race tracks|192\.0\.2\.4/);
    }
  }
  assert.equal(sent.length,9);
  assert.deepEqual((await call('chat')).messages,[]);
});
test('reject blank messages, bad recipients, injected headers and oversized inputs',async()=>{
  const before = sent.length;
  for (const changes of [{message:'   '},{message:'\u200b'},{recipient:'other@example.invalid'},{recipient:['nathan']},{subject:'hey\r\nCC: abc'},{subject:'x'.repeat(91)},{message:'x'.repeat(1801)},{message:'x'.repeat(15000)}]) {
    await call('email',{id:id(),recipient:'nathan',message:'Hello',...changes},400);
  }
  assert.equal(sent.length,before);
});
test('public post, shared feed, and report, without email',async()=>{
  const before = sent.length;
  const data = {visitor:id(),id:id(),message:'Let’s make another game!',recipient:'both',alias:'someone'};
  const {alias} = await call('chat',data);
  assert.notEqual(alias,data.alias);
  const rows = (await call('chat')).messages;
  assert.deepEqual(rows,[{id:data.id,alias,message:data.message,created_at:'2026-12-11T10:00:00Z'}]);
  await call('report',{id:data.id});
  assert.deepEqual((await call('chat')).messages,[]);
  assert.equal(sent.length,before);
});
test('chat validation, links, personal details and abuse',async()=>{
  for(const message of ['','\n','a'.repeat(301),'name@example.com','My number is 123','go to wwW.example.org','555 555 5555','https://example.invalid','example dot com','how old are you?','go die','send nudes','KYS']){
    await call('chat',{visitor:id(),id:id(),message},400);
  }
});
test('rate limits and mail provider failure never return success',async()=>{
  limited=true;
  const before=sent.length;
  await call('email',{id:id(),message:'Hello!',recipient:'both'},429);
  await call('chat',{id:id(),visitor:id(),message:'Hello!'},429);
  assert.equal(sent.length,before);
  limited=false;
  rejectEmail=true;
  await call('email',{id:id(),message:'Hello!',recipient:'both'},503);
  delete env.ACCOUNT_EMAIL_API_KEY;
  await call('email',{id:id(),message:'Hello!',recipient:'both'},503);
  assert.equal(sent.length,before+1);
});
