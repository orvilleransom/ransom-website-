import {test} from 'node:test';
import assert from 'node:assert/strict';
import {secretSantaService} from '../server/secret-santa-rooms.mjs';
const origin='https://ransommccauley.com';
function setup(){
  let row=null,revision=0,now=Date.now();
  const store=async(op,code,rev,state,bucket)=>{
    if(op==='read')return row&&row.state.code===code?structuredClone(row):{state:null};
    if(op!=='create'&&rev!==row?.revision)return {ok:false};
    if(op==='empty'){row=null;return {ok:true}}
    row={state:structuredClone(state),revision:String(++revision)};
    return {ok:true};
  };
  const service=secretSantaService(store,()=>now),clients=new Map();
  async function send(id,action,extra={}){
    const prior=clients.get(id)||{},secret=String(id).repeat(64);
    const body={action,secret,code:prior.code,seq:prior.seq,...extra};
    const req=new Request('https://edge.invalid',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)});
    const res=await service(req),data=await res.json();
    if(data.code)clients.set(id,{code:data.code,seq:data.seq});
    return {...data,status:res.status};
  }
  return {send,inspect:()=>structuredClone(row?.state),advance:ms=>now+=ms};
}
test('3-player game privately assigns a giver and recipient, hides gifts until everyone guesses',async()=>{
  const {send,inspect}=setup();
  const host=await send(1,'create',{name:'Alex',size:3});
  assert.equal(host.phase,'lobby');assert.match(host.code,/^[1-9]\d{5}$/);
  await send(2,'join',{code:host.code,name:'Blake'});
  await send(3,'join',{code:host.code,name:'Casey'});
  const state=inspect();
  const start=await send(1,'start',{seq:state.seq});
  assert.equal(start.phase,'shopping');
  const assignments=[];
  for(const id of [1,2,3]){
    const view=await send(id,'sync');
    assert.ok(view.assignment);
    assert.notEqual(view.assignment.recipientSeat,view.me);
    assignments.push([view.me,view.assignment.recipientSeat]);
  }
  assert.equal(new Set(assignments.map(x=>x[1])).size,3);
  const before=await send(1,'sync');
  assert.equal(JSON.stringify(before).includes('giftId'),false);
  const giftIds=['plush','controller','snack-box'];
  for(let i=0;i<3;i++){
    const current=await send(i+1,'sync');
    await send(i+1,'gift',{seq:current.seq,giftId:giftIds[i]});
  }
  for(const id of [1,2,3]){
    const view=await send(id,'sync');
    assert.equal(view.phase,'guessing');
    assert.equal(JSON.stringify(view).includes('"giftId":"plush"'),false);
    assert.equal(view.presents.length,3);
    assert.ok(view.myPresent);
  }
  const raw=inspect();
  for(let id=1;id<=3;id++){
    const view=await send(id,'sync');
    const giver=raw.players.find(p=>p.recipientSeat===id-1);
    const correctGift=giver.giftId;
    const guessed=await send(id,'guess',{seq:view.seq,giverSeat:giver.seat,giftId:correctGift});
    if(id<3)assert.equal(guessed.phase,'guessing');
  }
  const results=await send(1,'sync');
  assert.equal(results.phase,'results');
  assert.equal(results.results.length,3);
  assert.ok(results.results.every(x=>x.giverCorrect&&x.giftCorrect&&x.points===2));
});
test('4 players supported, fifth is rejected, and only the host can start',async()=>{
  const {send,inspect}=setup();
  const host=await send(1,'create',{name:'Host',size:4});
  await send(2,'join',{code:host.code,name:'Two'});
  await send(3,'join',{code:host.code,name:'Three'});
  await send(4,'join',{code:host.code,name:'Four'});
  assert.equal((await send(5,'join',{code:host.code,name:'Five'})).status,409);
  const room=inspect();
  assert.equal((await send(2,'start',{seq:room.seq})).status,403);
  const started=await send(1,'start',{seq:room.seq});
  assert.equal(started.players.length,4);
  assert.equal(started.phase,'shopping');
});
test('room validation, stale updates, capacity and invalid gifts are rejected',async()=>{
  const {send,inspect}=setup();
  assert.equal((await send(1,'create',{name:'',size:2})).status,400);
  const host=await send(1,'create',{name:'Alex',size:3});
  await send(2,'join',{code:host.code,name:'Blake'});
  const row=inspect();
  assert.equal((await send(1,'start',{seq:row.seq-1})).status,409);
  await send(3,'join',{code:host.code,name:'Casey'});
  const current=inspect();
  await send(1,'start',{seq:current.seq});
  const player=await send(1,'sync');
  assert.equal((await send(1,'gift',{seq:player.seq,giftId:'not-a-gift'})).status,400);
  assert.equal((await send(1,'guess',{seq:player.seq,giverSeat:0,giftId:'plush'})).status,409);
});
test('leave closes an active room for everyone',async()=>{
  const {send,inspect}=setup();
  const host=await send(1,'create',{name:'Alex',size:3});
  await send(2,'join',{code:host.code,name:'Blake'});
  await send(3,'join',{code:host.code,name:'Casey'});
  await send(1,'start',{seq:inspect().seq});
  await send(2,'leave');
  const current=await send(1,'sync');
  assert.equal(current.phase,'closed');
  assert.match(current.closeReason,/Blake left/);
});
test('only the configured site origin may access the room service',async()=>{
  const {send}=setup();
  const response=await (async()=>{
    const svc=secretSantaService(async()=>({state:null}),()=>Date.now());
    return svc(new Request('https://edge.invalid',{headers:{Origin:'https://other.example'}}));
  })();
  assert.equal(response.status,403);
  assert.ok((await send(1,'create',{name:'Alex',size:3})).code);
});
