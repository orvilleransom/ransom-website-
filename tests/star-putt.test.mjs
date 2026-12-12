import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

// Exercise the same code the one-page deployment ships, without a second physics engine.
const page=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const engine=page.split('// STAR PUTT ENGINE')[1].split('// Draw static scenery')[0];
const {course,round,dist,strike,advance,MAX}=runInNewContext(
  engine+';({course,round,dist,strike,advance,MAX})'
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
    const c=course(i),b=round(c),z=round(c),s=c.stars[3];
    assert.ok(c.w>w&&c.h>h);
    w=c.w;h=c.h;
    assert.equal(c.stars.length,4);
    assert.ok(s.rainbow);
    const events=[];
    for(const p of c.line.slice(1))events.push(...shoot(c,b,p));
    assert.ok(b.sunk);
    assert.equal(b.score,3);
    const bonuses=events.filter(x=>x==='bonus').length;
    assert.ok(bonuses<=1);
    assert.equal(b.left,c.limit-b.hits+2*bonuses);
    if(i===1)assert.equal(bonuses,0,'no bonus on a hole in one');
    for(const p of c.line){
      if(p!==c.tee)shoot(c,z,p);
      if(p===s.from)break;
    }
    assert.ok(shoot(c,z,s).includes('rainbow'));
    assert.equal(z.left,Infinity);
    assert.equal(z.score,10+[1,2,4].filter(x=>z.mask&x).length);
    shoot(c,z,s.from);
    for(const p of c.line.slice(c.line.indexOf(s.from)+1))shoot(c,z,p);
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
