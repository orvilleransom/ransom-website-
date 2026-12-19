import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {roomService,planPutt} from '../server/putt-rooms.mjs';
const page=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const engine=page.split('// STAR PUTT ENGINE')[1].split('// Draw static scenery')[0];
const physics=runInNewContext(engine+';({course,round,advance,strike,MAX,releasedShot,seeded})');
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
    const body={v:3,code,secret,action,seq:snapshot?.seq,match:snapshot?.match,...extra};
    const res=await handle(new Request('https://project.invalid',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify(body)}));
    const data=await res.json();
    if(Array.isArray(status))assert.ok(status.includes(res.status),action+' '+data.error);
    else assert.equal(res.status,status,action+' '+data.error);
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
test('Classic accepts all three strokes from the same snapshot and tracks each ball independently',async()=>{
  const {request,room,advance}=setup();
  const r=await room(3);
  assert.equal(r.turn,undefined);
  assert.equal(r.startAt-r.serverTime,3000);
  await request(4,'join',{},409);
  await request(4,'sync',{},403);
  const stroke={x:454,y:0,hits:0,seq:r.seq};
  assert.equal((await request(3,'putt',stroke)).players[2].ball.hits,0);
  advance(3000);
  await request(1,'putt',{x:2000,y:0,hits:0},400);
  await Promise.all([request(1,'putt',stroke),request(2,'putt',{...stroke,x:580}),request(3,'putt',{...stroke,x:30})]);
  const shot=await request(1,'sync');
  assert.equal(shot.seq,r.seq+3);
  assert.deepEqual(shot.players.map(p=>p.motion.at),Array(3).fill(r.startAt));
  assert.deepEqual(shot.players.map(p=>p.ball.hits),[1,1,1]);
  assert.equal(shot.players[0].ball.score,3);assert.equal(shot.players[0].ball.left,4);
  assert.equal(shot.players[1].ball.sunk,true);assert.equal(shot.players[2].ball.score,0);
  assert.equal((await request(1,'putt',{...stroke,hits:1})).seq,shot.seq);
  advance(400);
  assert.ok(shot.players[0].stopAt>r.startAt+400);
  const rolling=await request(3,'putt',{...stroke,hits:1,x:550});
  assert.deepEqual(rolling.players.map(p=>p.ball.hits),[1,1,2]);
  advance(2000);
  assert.equal((await request(1,'putt',stroke)).seq,rolling.seq);
  const star=physics.course(1).stars[3],b=shot.players[0].ball;
  const rainbow=await request(1,'putt',{x:star.x-b.x,y:star.y-b.y,hits:1});
  assert.equal(rainbow.players[0].ball.left,-1);
  assert.equal(rainbow.players[0].ball.score,13);
  assert.equal(rainbow.phase,'playing');
  advance(2000);
  await request(1,'putt',{x:b.x-star.x,y:b.y-star.y,hits:2});
  advance(2000);
  const last=await request(1,'putt',{x:125,y:0,hits:3});
  assert.equal(last.phase,'playing');
  assert.ok(last.players.every(p=>p.ball.sunk));
  advance(last.players[0].stopAt-last.serverTime-1);
  assert.equal((await request(2,'sync')).phase,'playing');
  advance(1);
  assert.equal((await request(1,'sync')).phase,'results');
  assert.equal((await request(2,'next')).phase,'results');
  const next=await request(1,'next');
  assert.equal(next.phase,'lobby');assert.equal(next.level,2);
  assert.ok(next.players.every(p=>!p.ready&&!p.ball&&!p.motion&&!p.stopAt&&!p.deadline));
});
test('duplicate sends charge one stroke and a double tap cannot sit out a moving ball',async()=>{
  const {request,room,advance}=setup();
  const game=await room(2);
  advance(3000);
  const shot={x:210,y:0,hits:0,seq:game.seq};
  await Promise.all([request(2,'putt',shot),request(2,'putt',shot),request(1,'putt',shot)]);
  const partial=await request(2,'pass',{hits:1});
  assert.equal(partial.seq,game.seq+2);assert.ok(!partial.players[1].pass);
  const restored=await request(2,'join');
  assert.deepEqual(restored.players,partial.players);
  advance(2000);
  await request(2,'pass',{hits:1});
  const end=await request(1,'pass',{hits:1,seq:partial.seq});
  assert.equal(end.phase,'results');
  const lobby=await request(1,'again');
  assert.equal(lobby.match,2);
  for(const i of [1,2])await request(i,'ready',{ready:true});
  advance(3000);
  const old=await request(1,'putt',{...shot,match:1});
  assert.ok(old.players.every(p=>p.ball.hits===0));
});
test('concurrent join cannot overfill a room and reconnect retains the seat',async()=>{
  const {request}=setup();
  await request(1,'create',{size:2,level:100});
  const joined=await Promise.all([request(2,'join',{},[200,409]),request(3,'join',{},[200,409])]);
  assert.equal(joined.filter(r=>r.code).length,1);
  assert.equal(joined.filter(r=>r.error).length,1);
  const winner=joined[0].code?2:3,loser=winner===2?3:2;
  assert.match(joined[loser-2].error,/full/);
  const reconnect=await request(winner,'join');
  assert.equal(reconnect.me,1);assert.equal(reconnect.players.length,2);
  await request(loser,'join',{},409);
  await request(1,'ready',{ready:true});
  const state=await request(winner,'sync');
  assert.equal(state.phase,'lobby');
  await request(1,'leave');
  const left=await request(winner,'sync');
  assert.equal(left.host,1);assert.equal(left.players.length,1);
  await request(winner,'leave');
  await request(loser,'join',{},404);
});
test('only idle golfers sit out and a departure does not interrupt another player',async()=>{
  const {room,request,advance}=setup();
  const r=await room(3);
  advance(44000);
  await request(2,'putt',{hits:0,x:100,y:0});
  advance(49000);
  const current=await request(2,'putt',{hits:1,x:100,y:0});
  assert.ok(current.players[0].pass&&current.players[2].pass);
  assert.equal(current.players[1].ball.hits,2);
  assert.equal(current.players[1].deadline,current.players[1].stopAt+90000);
  assert.ok(current.players[1].deadline>r.players[1].deadline);
  await request(1,'leave');
  const after=await request(2,'sync');
  assert.equal(after.phase,'playing');
  assert.equal(after.host,1);
  assert.deepEqual(after.players[0].motion,current.players[1].motion);
  await request(3,'leave');
  assert.equal((await request(2,'sync')).phase,'closed');
});
test('a departing last active player leaves a scorecard for the remaining pair',async()=>{
  const {room,request,advance}=setup();
  await room(3);advance(3000);
  for(const i of [1,2])await request(i,'putt',{hits:0,x:580,y:0});
  advance(2000);await request(3,'leave');
  const after=await request(2,'sync');
  assert.equal(after.phase,'results');
  assert.equal(after.players.length,2);
});
test('room settings and shot limits apply to both golfers. Only the custom domain is accepted',async()=>{
  const {handle,request,advance}=setup();
  const denied=await handle(new Request('https://project.invalid',{headers:{origin:'https://other.invalid'}}));
  assert.equal(denied.status,403);
  const options={stars:false,exact:true};
  await request(1,'create',{size:2,level:1,options});
  await request(2,'join');
  const both=await Promise.all([request(1,'ready',{ready:true}),request(2,'ready',{ready:true})]);
  assert.ok(both.some(r=>r.phase==='playing'));
  advance(3000);
  for(let hits=0;hits<3;hits++){
    for(const i of [1,2])await request(i,'putt',{x:9,y:0,hits});
    advance(500);
  }
  const end=await request(1,'sync');
  assert.equal(end.phase,'results');
  assert.ok(end.players.every(p=>!p.ball.stars&&p.ball.left===0&&p.ball.hits===3));
});

test('team opponents average both ranks and both can shoot alongside the two friends',async()=>{
  const {advance,request}=setup();
  await request(1,'create',{mode:'team',level:1,size:3},400);
  await request(1,'create',{mode:'team',level:1,size:2,rank:1});
  await request(2,'join',{v:1},409);
  const paired=await request(2,'join',{rank:3});
  assert.equal(paired.teamRank,2);
  assert.deepEqual(paired.bots.map(p=>p.rank),[2,2]);
  assert.notEqual(paired.bots[0].skin,paired.bots[1].skin);
  await request(3,'join',{},409);
  await request(1,'ready',{ready:true});
  await request(2,'ready',{ready:true});
  advance(4590);
  // Bot shots are due on this very request. A human putt must still be committed.
  const first=await request(2,'putt',{hits:0,x:580,y:0});
  assert.deepEqual(first.bots.map(p=>p.ball.hits),[1,1]);
  assert.equal(first.players[1].ball.hits,1);
  const all=await request(1,'putt',{hits:0,x:580,y:0,seq:first.seq-1});
  assert.equal(all.phase,'playing');
  assert.ok([...all.players,...all.bots].every(p=>p.motion.at===first.serverTime&&p.stopAt>all.serverTime));
  const [one,two]=await Promise.all([request(1,'sync'),request(2,'sync')]);
  assert.deepEqual(one.bots,two.bots);
  assert.equal(one.bots[0].ball.hits,1);
  let state=two;
  for(let i=0;i<16&&state.phase==='playing';i++){
    advance(2500);state=await request(1,'sync');
  }
  assert.equal(state.phase,'results');
  assert.equal(state.teams.friends.finished,2);
  assert.equal(state.teams.friends.points,6);
  assert.ok(['tie','friends'].includes(state.teams.winner));
  assert.ok(state.bots.every(p=>p.ball.hits>0));
  const again=await request(1,'again');
  assert.equal(again.mode,'team');assert.ok(again.bots.every(p=>!p.ball));
  await request(1,'ready',{ready:true,rank:3});
  const replay=await request(2,'ready',{ready:true,rank:4});
  assert.equal(replay.teamRank,4);
  await request(2,'leave');
  assert.equal((await request(1,'sync')).phase,'closed');
});
test('CPUs play while humans aim and never wait for a player to shoot',async()=>{
  const {advance,request}=setup();
  await request(1,'create',{mode:'team',level:100,size:2});
  await request(2,'join');
  await request(1,'ready',{ready:true});
  const start=await request(2,'ready',{ready:true});
  const [a,b]=start.bots;
  advance(a.shootAt-start.serverTime);
  await Promise.all([request(1,'sync'),request(2,'sync')]);
  const solo=await request(2,'sync');
  assert.deepEqual(solo.bots.map(p=>p.ball.hits),[1,0]);
  advance(b.shootAt-a.shootAt);
  const both=await request(1,'sync');
  assert.ok(both.bots.every(p=>p.ball.hits===1&&p.stopAt>both.serverTime));
  assert.ok(both.players.every(p=>p.ball.hits===0));
  advance(both.bots[0].shootAt-both.serverTime);
  const follow=await request(2,'putt',{hits:0,x:100,y:0,seq:start.seq});
  assert.equal(follow.players[1].ball.hits,1);
  assert.equal(follow.bots[0].ball.hits,2);
  assert.ok(follow.bots[0].motion.at>both.bots[0].stopAt);
});
test('outdated turn-based tabs are shown a refresh prompt',async()=>{
  const {request}=setup();
  assert.match((await request(1,'create',{mode:'classic',level:1,size:2,v:2},409)).error,/Refresh/);
  await request(1,'create',{mode:'team',level:1,size:2});
  await request(2,'join',{v:2},409);
  await request(2,'join');
});
test('CPU plans legal shots across all courses and gets more accurate as the team improves',()=>{
  const counts=[];
  for(const rank of [0,4]){
    const rng=physics.seeded(5123);
    let finished=0,shots=0;
    for(let i=1;i<=100;i++){
      const c=physics.course(i),ball=physics.round(c),cpu={ball,rank};
      while(!ball.sunk&&ball.left&&ball.hits<30){
        const {x,y}=planPutt(physics,c,cpu,rng);
        assert.ok(Math.hypot(x,y)<=physics.MAX+.001);
        assert.ok(physics.strike(ball,x,y));
        while(ball.vx||ball.vy)physics.advance(c,ball);
      }
      if(ball.sunk)finished++;
      shots+=ball.hits;
    }
    counts.push({finished,shots});
  }
  assert.ok(counts[0].finished>40&&counts[1].finished>95);
  assert.ok(counts[1].finished>counts[0].finished&&counts[1].shots<counts[0].shots);
});
async function startRace(size=2){
  const api=setup(),{request}=api;
  await request(1,'create',{mode:'race',size,level:1});
  for(let i=2;i<=size;i++)await request(i,'join');
  let r;
  for(let i=1;i<=size;i++)r=await request(i,'ready',{ready:true});
  assert.equal(r.startAt-r.serverTime,5000);assert.equal(r.turn,undefined);
  return {...api,initial:r};
}
test('race is simultaneous with a shared start and separate stroke counters for retries',async()=>{
  const {advance,request,initial}=await startRace(3);
  const shot={x:250,y:0,hits:0,seq:initial.seq};
  assert.equal((await request(1,'putt',shot)).players[0].ball.hits,0);
  advance(5000);
  await Promise.all([request(1,'putt',shot),request(2,'putt',shot)]);
  const three=await request(3,'putt',shot);
  assert.deepEqual(three.players.map(p=>p.ball.hits),[1,1,1]);
  assert.equal((await request(2,'putt',{...shot,hits:1})).seq,three.seq);
  advance(1700);
  assert.equal((await request(2,'putt',shot)).seq,three.seq);
  await request(2,'putt',{x:332,y:0,hits:1});
  advance(1400);
  const end=await request(1,'sync');
  assert.equal(end.phase,'results');assert.deepEqual(end.winners,[1]);
  assert.equal((await request(1,'putt',{x:332,y:0,hits:1})).players[0].ball.hits,1);
  const next=await request(1,'next');
  assert.equal(next.mode,'race');assert.equal(next.winners,undefined);assert.equal(next.startAt,undefined);
  assert.ok(next.players.every(p=>!p.motion&&!p.stopAt));
});
test('race winner is decided by cup arrival, even when a longer shot was submitted first',async()=>{
  const {request,advance}=await startRace();
  advance(5000);await request(2,'putt',{hits:0,x:530,y:0});
  advance(1700);const long=await request(1,'putt',{hits:0,x:580,y:0});
  assert.equal(long.phase,'playing');
  advance(100);const short=await request(2,'putt',{hits:1,x:51,y:0});
  assert.ok(short.players[1].stopAt<short.players[0].stopAt);
  advance(500);
  const end=await request(1,'sync');
  assert.deepEqual(end.winners,[1]);
  assert.ok(end.finishTime>1800&&end.finishTime<2300);
});
test('a race can tie, expire or end with no finishers',async()=>{
  const a=await startRace();
  a.advance(5300);
  for(const i of [1,2])await a.request(i,'putt',{hits:0,x:580,y:0});
  a.advance(1500);assert.deepEqual((await a.request(1,'sync')).winners,[0,1]);
  const b=await startRace();
  b.advance(6000);
  for(const i of [1,2])await b.request(i,'pass',{hits:0});
  assert.deepEqual((await b.request(2,'sync')).winners,[]);
  const c=await startRace();
  for(let i=0;i<5;i++){c.advance(20000);await c.request(1,'sync');await c.request(2,'sync')}
  assert.equal((await c.request(1,'sync')).phase,'results');
});

test('ball choices are shared in the room, validated and retained on rejoin and during shots',async()=>{
  const {request,advance}=setup();
  const first=await request(1,'create',{mode:'team',level:1,size:2,rank:2,design:35});
  assert.equal(first.players[0].design,35);
  assert.ok(first.bots.every(p=>p.design>0&&p.design<36));
  assert.notEqual(first.bots[0].design,first.bots[1].design);
  const joined=await request(2,'join',{design:99});
  assert.equal(joined.players[1].design,0);
  await request(2,'ready',{ready:true,design:11});
  await request(1,'ready',{ready:true,design:35});
  const state=await request(1,'join',{design:5});
  assert.deepEqual(state.players.map(p=>p.design),[35,11]);
  advance(3000);
  const shot=await request(1,'putt',{x:580,y:0,design:1,hits:0});
  assert.equal(shot.players[0].design,35);
  assert.equal(shot.players[0].ball.score,3);
  assert.equal(shot.players[0].ball.sunk,true);
  assert.doesNotMatch(JSON.stringify(shot),/balance|owned/);
});
