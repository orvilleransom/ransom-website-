import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {roomService} from '../server/putt-rooms.mjs';
const page=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const engine=page.split('// STAR PUTT ENGINE')[1].split('// Draw static scenery')[0];
const physics=runInNewContext(engine+';({course,round,advance,strike,MAX,releasedShot})');
const origin='https://ransommccauley.com';
function setup(){
  let row=null,now=Date.now(),revision=0;
  const store=async(op,code,rev,state)=>{
    if(op==='read')return (row&&row.state.code===code)?structuredClone(row):{state:null};
    if(op!=='create'&&rev!==row?.revision)return {ok:false};
    row=op==='empty'?null:{state:structuredClone(state),revision:++revision};
    return {ok:true};
  };
  const handle=roomService(physics,store,()=>now);
  let code='',snapshot;
  const request=async (id,action,extra={},status=200)=>{
    const secret=String(id).repeat(64);
    const body={code,secret,action,seq:snapshot?.seq,match:snapshot?.match,...extra};
    const res=await handle(new Request('https://project.invalid',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify(body)}));
    const data=await res.json();
    assert.equal(res.status,status,action+' '+data.error);
    assert.doesNotMatch(JSON.stringify(data),/secret|"key"|[a-f\d]{64}/);
    if(data.code){code=data.code;snapshot=data}
    return data;
  };
  const room=async size=>{
    const info=await request(1,'create',{size,level:1});
    assert.match(info.code,/^[1-9][0-9]{5}$/);
    for(let id=2;id<=size;id++)await request(id,'join');
    for(let id=1;id<=size;id++)await request(id,'ready',{ready:true});
    assert.equal(snapshot.phase,'playing');return snapshot;
  };
  return {request,room,advance:ms=>now+=ms,handle};
}
test('three players share a hole with individual stars, turns and ready checks',async()=>{
  const {request,room}=setup();
  const r=await room(3);
  assert.equal(r.turn,0);
  await request(4,'join',{},409);
  await request(4,'sync',{},403);
  assert.equal((await request(3,'putt',{x:580,y:0})).seq,r.seq);
  await request(1,'putt',{x:2000,y:0},400);
  const shot=await request(1,'putt',{x:454,y:0});
  assert.equal(shot.turn,1);
  assert.equal(shot.players[0].ball.score,3);assert.equal(shot.players[0].ball.left,4);
  assert.equal(shot.players[1].ball.score,0);
  assert.equal((await request(1,'putt',{seq:r.seq,x:454,y:0})).seq,shot.seq);
  await request(2,'putt',{x:580,y:0});
  await request(3,'putt',{x:580,y:0});
  const again=await request(1,'sync');
  assert.equal(again.turn,0);
  const star=physics.course(1).stars[3],b=again.players[0].ball;
  const rainbow=await request(1,'putt',{x:star.x-b.x,y:star.y-b.y});
  assert.equal(rainbow.players[0].ball.left,-1);
  assert.equal(rainbow.players[0].ball.score,13);
  await request(1,'putt',{x:b.x-star.x,y:b.y-star.y});
  const end=await request(1,'putt',{x:125,y:0});
  assert.ok(end.players.every(p=>p.ball.sunk));
  assert.equal(end.phase,'results');
  assert.equal((await request(2,'next')).phase,'results');
  const next=await request(1,'next');
  assert.equal(next.phase,'lobby');assert.equal(next.level,2);
  assert.ok(next.players.every(p=>!p.ready&&!p.ball));
});
test('concurrent join cannot overfill a room and reconnect retains the seat',async()=>{
  const {request}=setup();
  await request(1,'create',{size:2,level:100});
  await Promise.all([request(2,'join'),request(3,'join',{},409)]);
  assert.equal((await request(2,'join')).me,1);
  await request(1,'ready',{ready:true});
  const state=await request(2,'sync');
  assert.equal(state.phase,'lobby');
  await request(1,'leave');
  const left=await request(2,'sync');
  assert.equal(left.host,1);assert.equal(left.players.length,1);
  await request(2,'leave');
  await request(3,'join',{},404);
});
test('inactive player loses turn after 90 seconds, leaving a match does not stall play',async()=>{
  const {room,request,advance}=setup();
  await room(3);
  advance(91000);
  const current=await request(2,'sync');
  assert.equal(current.turn,1);assert.ok(current.players[0].pass);
  await request(2,'leave');
  assert.equal((await request(3,'sync')).turn,2);
  await request(3,'leave');
  assert.equal((await request(1,'sync')).phase,'closed');
});
test('room settings and shot limits apply to both golfers. Only the custom domain is accepted',async()=>{
  const {handle,request}=setup();
  const denied=await handle(new Request('https://project.invalid',{headers:{origin:'https://other.invalid'}}));
  assert.equal(denied.status,403);
  const options={stars:false,exact:true};
  await request(1,'create',{size:2,level:1,options});
  await request(2,'join');
  const both=await Promise.all([request(1,'ready',{ready:true}),request(2,'ready',{ready:true})]);
  assert.ok(both.some(r=>r.phase==='playing'));
  for(let i=0;i<6;i++)await request(1+i%2,'putt',{x:9,y:0});
  const end=await request(1,'sync');
  assert.equal(end.phase,'results');
  assert.ok(end.players.every(p=>!p.ball.stars&&p.ball.left===0&&p.ball.hits===3));
});
