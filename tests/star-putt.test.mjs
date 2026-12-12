import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

// Exercise the same code the one-page deployment ships, without a second physics engine.
const page=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const engine=page.split('// STAR PUTT ENGINE')[1].split('// Draw static scenery')[0];
const {course,round,dist,strike,advance,MAX,available,releasedShot}=runInNewContext(
  engine+';({course,round,dist,strike,advance,MAX,available,releasedShot})'
);

function shoot(c,b,target){
  const events=[];
  assert.ok(dist(b,target)<MAX+1);
  assert.ok(strike(b,target.x-b.x,target.y-b.y));
  for(let k=0;k<550&&(b.vx||b.vy);k++)advance(c,b,e=>events.push(e));
  assert.ok(b.sunk||dist(b,target)<1,'stopped off target at level '+c.level);
  return events;
}

test('all 100 levels grow and can be completed on the gold route and the rainbow detour',()=>{
  let w=0,h=0;
  for(let i=1;i<=100;i++){
    const c=course(i),b=round(c),z=round(c,{extra:false}),s=c.stars[3];
    assert.ok(c.w>w&&c.h>h);
    w=c.w;h=c.h;
    assert.equal(c.stars.length,4);
    assert.ok(s.rainbow);
    assert.ok(!available(z,3));
    const events=[];
    for(const p of c.line.slice(1))events.push(...shoot(c,b,p));
    assert.ok(b.sunk);
    assert.equal(b.score,3);
    const bonuses=events.filter(x=>x==='bonus').length;
    assert.ok(bonuses<=1);
    assert.equal(b.left,c.limit-b.hits+2*bonuses);
    if(i===1)assert.equal(bonuses,0,'no bonus on a hole in one');
    // Take the rainbow detour only after the third gold star, even without a refill.
    const third=c.stars[2];
    let via=c.line.indexOf(s.from);
    const mid=via<0;
    if(mid){
      assert.equal(s.from,third);
      via=c.line.findIndex((end,j)=>j>0&&Math.abs(
        dist(c.line[j-1],third)+dist(third,end)-dist(c.line[j-1],end)
      )<.001);
      assert.ok(via>=1);
      via--;
    }
    for(const p of c.line.slice(1,via+1))shoot(c,z,p);
    if(mid)shoot(c,z,third);
    assert.equal(z.score,3);
    assert.ok(available(z,3));
    assert.equal(z.left,c.limit-z.hits);
    assert.ok(z.left>0,'no shot left to reach rainbow on level '+i);
    assert.ok(shoot(c,z,s).includes('rainbow'));
    assert.equal(z.left,Infinity);
    assert.equal(z.score,13);
    assert.ok(!available(z,3));
    shoot(c,z,s.from);
    for(const p of c.line.slice(via+1))shoot(c,z,p);
    assert.ok(z.sunk);
    assert.equal(z.score,13);
    assert.equal(z.left,Infinity);
  }
});

test('last-shot refill, one-time pickups, stop at zero and clean retries',()=>{
  const c=course(1),b=round(c);
  b.left=1;
  shoot(c,b,c.stars[2]);
  assert.equal(b.left,2);
  assert.equal(b.score,3);
  shoot(c,b,c.tee);
  shoot(c,b,c.stars[2]);
  assert.equal(b.left,0);
  assert.equal(b.score,3);
  assert.equal(strike(b,100,0),false);
  const reset=round(c);
  assert.equal(reset.left,3);
  assert.equal(reset.mask,0);
  assert.equal(reset.score,0);
  assert.equal(strike(reset,0,0),false);
  assert.equal(reset.hits,0);
});

test('rainbow pickup is inactive until all three gold stars, then resets on a retry',()=>{
  const c=course(1),s=c.stars[3];
  for(let mask=0;mask<8;mask++){
    const b=round(c);
    Object.assign(b,{mask,x:s.x-2,y:s.y,score:[1,2,4].filter(bit=>mask&bit).length});
    assert.equal(available(b,3),mask===7);
    const events=shoot(c,b,s);
    assert.equal(events.includes('rainbow'),mask===7);
    assert.equal(b.score,mask===7?13:[1,2,4].filter(bit=>mask&bit).length);
    assert.equal(b.left,mask===7?Infinity:2);
    assert.ok(!available(b,3));
  }
  assert.ok(!available(round(c),3));
});

test('disabling stars, the rainbow or extra shots affects only the selected rules',()=>{
  const c=course(1);
  for(const options of [{stars:false},{rainbow:false},{extra:false},{extra:false,rainbow:false}]){
    const b=round(c,options);
    shoot(c,b,c.stars[2]);
    const gold=options.stars!==false;
    assert.equal(b.score,gold?3:0);
    assert.equal(b.left,gold&&options.extra!==false?4:2);
    assert.equal(available(b,3),gold&&options.rainbow!==false);
    if(!gold)assert.ok(c.stars.every((s,i)=>!available(b,i)));
    shoot(c,b,c.stars[3]);
    assert.equal(b.left===Infinity,gold&&options.rainbow!==false);
  }
});

test('exact aim is deterministic and the alternative varies direction and power within limits',()=>{
  const aim={x:400,y:0};
  assert.deepEqual(releasedShot(aim,true,()=>assert.fail('unexpected random draw')),aim);
  const right=releasedShot(aim,false,()=>1),left=releasedShot(aim,false,()=>0);
  assert.ok(right.y>0&&left.y<0);
  assert.ok(dist(right,{x:0,y:0})>400&&dist(left,{x:0,y:0})<400);
  assert.ok(Math.abs(Math.atan2(right.y,right.x))<.06);
  const full=releasedShot({x:MAX,y:0},false,()=>1);
  assert.ok(Math.hypot(full.x,full.y)<=MAX+.001);
});

const catalog=runInNewContext(page.split('// STAR PUTT COLLECTION')[1].split('// END STAR PUTT COLLECTION')[0]+
  ';({designs,tiers,prices,newCollection,readCollection,equip,creditMatch})');
test('36 original designs from the supplied sheet use the given order and increasing prices',()=>{
  const {designs,tiers,prices}=catalog;
  assert.equal(designs.length,36);assert.equal(new Set(designs).size,36);
  assert.equal(tiers.length,6);assert.equal(prices.length,designs.length);
  assert.equal(designs[0],'Classic White');assert.equal(prices[0],0);
  assert.equal(designs[1],'Wildfire');assert.equal(prices[1],100);
  assert.equal(designs[35],'Neon Hive');assert.equal(prices[35],5000);
  assert.ok(prices.every((p,i)=>!i||p>prices[i-1]));
  const sheet=page.match(/id="ball-sheet"[^>]+base64,([A-Za-z0-9+/=]+)/);
  assert.ok(sheet);
  const webp=Buffer.from(sheet[1],'base64');
  assert.equal(webp.subarray(8,12).toString(),'WEBP');
  assert.equal(webp.readUInt16LE(26)&16383,1254);
  assert.equal(webp.readUInt16LE(28)&16383,1254);
});
test('credit existing best scores once, preserve rank and require enough balance to buy',()=>{
  const {readCollection,equip}=catalog;
  const old={best:{1:13,2:3},onlineBest:{2:13}};
  const state=readCollection(null,old);
  assert.equal(state.balance,29);
  for(const id of [-1,1,35,36,0.5,'1'])assert.equal(equip(state,id),false);
  assert.equal(state.owned.length,1);assert.equal(state.equipped,0);
  state.balance+=71;
  assert.ok(equip(state,1));assert.equal(state.balance,0);
  const next=readCollection(JSON.stringify(state),old);
  assert.equal(next.balance,0);assert.equal(next.equipped,1);
  assert.ok(equip(next,0));assert.ok(equip(next,1));
  assert.equal(next.balance,0);assert.equal(next.owned.length,2);
  assert.equal(old.best[1],13);assert.equal(old.onlineBest[2],13);
});
test('every design can be bought once and freely re-equipped in any order',()=>{
  const {newCollection,equip,prices}=catalog;
  const state=newCollection({});
  state.balance=prices.reduce((a,b)=>a+b,0);
  for(let i=35;i>=0;i--){
    const old=state.balance;
    assert.ok(equip(state,i));assert.equal(state.balance,old-prices[i]);
    assert.ok(equip(state,i));assert.equal(state.balance,old-prices[i]);
  }
  assert.equal(state.balance,0);assert.equal(state.owned.length,36);
  assert.ok(equip(state,35));assert.equal(state.equipped,35);
});
test('only your own stars pay out, with no duplicates after a sync or reload',()=>{
  const {creditMatch,newCollection,readCollection}=catalog;
  let state=newCollection({});
  const room={code:'123456',match:1,startAt:99221,me:1,players:[
    {seat:0,ball:{score:13}},{seat:1,ball:{score:0}}]};
  assert.equal(creditMatch(state,room),0);
  room.players[1].ball.score=3;
  assert.equal(creditMatch(state,room),3);
  state=readCollection(JSON.stringify(state),{});
  assert.equal(creditMatch(state,room),0);
  room.players[1].ball.score=13;
  assert.equal(creditMatch(state,room),10);
  assert.equal(state.balance,13);
  room.match++;room.startAt+=1000;
  assert.equal(creditMatch(state,room),13);
  assert.equal(state.balance,26);
});

const {puttMessage}=runInNewContext(page.split('// STAR PUTT CALLOUTS')[1]
  .split('// END STAR PUTT CALLOUTS')[0]+';({puttMessage})');
test('callouts match actual star pickups and keep the spawn visible when the bonus lands',()=>{
  const c=course(1);
  for(const rainbow of [true,false])for(const extra of [true,false]){
    const b=round(c,{rainbow,extra}),messages=[];
    assert.ok(strike(b,c.stars[2].x-b.x,c.stars[2].y-b.y));
    while(b.vx||b.vy)advance(c,b,event=>{
      const m=puttMessage(event,b);
      if(m)messages.push(m.filter(Boolean).join(' '));
    });
    assert.equal(messages.length,extra?2:1);
    for(const m of messages){
      assert.match(m,/All 3 stars!/);
      assert.equal(m.includes('Rainbow Star has spawned!'),rainbow);
    }
    assert.equal(messages.at(-1).includes('+2 shots'),extra);
    assert.ok(!messages[0].includes('+2 shots'));
    if(rainbow){
      assert.ok(shoot(c,b,c.stars[3]).includes('rainbow'));
      assert.match(puttMessage('rainbow',b).join(' '),/Rainbow star! Unlimited shots! \+10 points/);
    }
  }
});
test('putting callouts distinguish a hole in one, a perfect score and a regular finish',()=>{
  const c=course(1),b=round(c);
  shoot(c,b,c.cup);
  assert.match(puttMessage('cup',b).join(' '),/Good putt! Hole in one! · All 3 stars!/);
  const plain=round(c,{stars:false});
  shoot(c,plain,c.stars[1]);shoot(c,plain,c.cup);
  assert.equal(puttMessage('cup',plain).filter(Boolean).join(' '),'Good putt!');
  assert.match(puttMessage('cup',{...b,mask:15,hits:4}).join(' '),/Perfect score!/);
  assert.equal(puttMessage('gold',{mask:3}),null);
  assert.equal(puttMessage('bank',b).join(' '),'Bank shot!');
  assert.equal(puttMessage('pop',b).join(' '),'Super bounce!');
});

const cpu=runInNewContext(engine+page.split('// STAR PUTT OPPONENTS')[1].split('// END STAR PUTT OPPONENTS')[0]+
  ';({opponentCount,makeOpponents,stepOpponent,scorecard,cpuDone,seeded})');

test('zero to three local rivals start independently and putt together',()=>{
  for(const value of [null,undefined,-1,4,2.5,'3'])assert.equal(cpu.opponentCount(value),0);
  const c=course(1),rng=cpu.seeded(200);
  for(let n=0;n<=3;n++){
    const players=cpu.makeOpponents(c,{cpus:n,stars:false},2,7,rng);
    assert.equal(players.length,n);
    assert.equal(new Set([7,...players.map(p=>p.design)]).size,n+1);
    assert.equal(new Set(players.map(p=>p.ball)).size,n);
    for(let i=0;i<50;i++)for(const p of players)cpu.stepOpponent(c,p,true,rng);
    for(const p of players){
      assert.equal(p.rank,2);
      assert.equal(p.ball.hits,1);
      assert.ok(!p.ball.stars&&p.ball.score===0);
    }
  }
});

test('ranked opponents play all courses within a bounded number of ticks',()=>{
  let sunk=0;
  for(let level=1;level<=100;level++){
    const c=course(level),rng=cpu.seeded(level);
    const [p]=cpu.makeOpponents(c,{cpus:1,stars:true},4,0,rng);
    for(let i=0;i<12000&&!cpu.cpuDone(p.ball);i++)cpu.stepOpponent(c,p,true,rng);
    assert.ok(cpu.cpuDone(p.ball),'stalled at level '+level);
    if(p.ball.sunk)sunk++;
  }
  assert.ok(sunk>=95,'finished '+sunk+' courses');
});

test('only finishers win, then points and fewer shots decide or tie',()=>{
  const player=(score,hits,sunk=true)=>({ball:{score,hits,sunk}});
  const out=player(13,4,false),a=player(3,3),b=player(2,1),d=player(3,2);
  assert.equal(cpu.scorecard([out]).leaders.length,0);
  assert.equal(cpu.scorecard([out,a,b]).leaders[0],a);
  assert.equal(cpu.scorecard([out,a,b,d]).leaders[0],d);
  assert.equal(cpu.scorecard([a,d,player(3,2)]).leaders.length,2);
});
