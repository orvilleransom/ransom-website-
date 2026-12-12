import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {dominoService} from '../server/domino-rooms.mjs';
const page=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const rules=runInNewContext(page.split('// DOMINO RULES')[1].split('// END DOMINO RULES')[0]+
  ';({deal,trainDeal,options,place,draw,pips,valid})');
const origin='https://ransommccauley.com';

async function setup(mode='classic'){
  let row,now=Date.now(),revision=0;
  const store=async(op,code,rev,state)=>{
    if(op==='read')return row?.state.code===code?structuredClone(row):{state:null};
    if(op!=='create'&&rev!==row?.revision)return {ok:false};
    row=op==='leave'?null:{state:structuredClone(state),revision:++revision};
    return {ok:true};
  };
  const service=dominoService(rules,store,()=>now);
  let code;
  async function send(i,action,data={}){
    const res=await service(new Request('https://example.com',{method:'POST',
      headers:{origin,'content-type':'application/json'},
      body:JSON.stringify({action,secret:String(i).repeat(64),code,...data})}));
    return res.json();
  }
  const lobby=await send(0,'create',{mode});
  assert.match(lobby.code,/^[1-9]\d{5}$/);
  assert.ok(lobby.waiting&&!lobby.game);
  code=lobby.code;
  return {send,service,advance:n=>now+=n,state:()=>row?.state};
}

test('exactly one simultaneous join succeeds, seats stay private, and a reload keeps the same deal',async()=>{
  const {send,state,service}=await setup();
  const joins=await Promise.all([send(1,'join'),send(2,'join')]);
  const guest=joins.findIndex(x=>!!x.game);
  assert.ok(guest>=0);
  assert.equal(joins[1-guest].status,409);
  assert.equal(state().players.length,2);
  const host=await send(0,'sync'),second=await send(guest+1,'sync');
  assert.deepEqual(second,joins[guest]);
  assert.deepEqual(host.game.hand,state().game.hands[0]);
  assert.deepEqual(second.game.hand,state().game.hands[1]);
  assert.equal(host.game.opponentCount,7);
  assert.equal(host.game.bagCount,14);
  assert.equal(host.game.turn,0);
  assert.equal(second.game.turn,1);
  for(const view of [host,second]){
    assert.deepEqual(Object.keys(view.game).sort(),['bagCount','hand','line','opponentCount','result','turn']);
    assert.ok(!view.players&&!view.secret&&!view.key);
    for(const p of state().players)assert.ok(!JSON.stringify(view).includes(p.key));
  }
  assert.equal((await send(3,'sync')).status,403);
  assert.equal((await send(3,'leave')).status,403);
  assert.equal((await send(guest+1,'play',{seq:host.seq,i:0,side:0})).status,409);
  assert.equal((await send(0,'draw',{seq:host.seq})).status,409);
  assert.equal((await send(0,'play',{seq:host.seq,i:22,side:1})).status,409);
  assert.equal((await send(0,'play',{seq:host.seq-1,i:0,side:0})).status,409);
  assert.equal((await service(new Request('https://example.com',{method:'OPTIONS',headers:{origin}}))).status,204);
  assert.equal((await service(new Request('https://example.com'))).status,403);
  assert.equal((await send(0,'leave')).left,true);
  assert.equal((await send(guest+1,'sync')).status,404);
});

test('a disconnected rival can return during the grace period, then both seats expire',async()=>{
  const {send,advance}=await setup();
  await send(1,'join');
  advance(40000);
  assert.ok((await send(0,'sync')).away);
  assert.ok(!(await send(1,'sync')).away);
  assert.ok(!(await send(0,'sync')).away);
  advance(181000);
  assert.equal((await send(0,'sync')).status,404);
});

for(const mode of ['classic','train'])test(mode+' plays from both perspectives, scores and requires two rematch votes',async()=>{
  const {send,state}=await setup(mode);
  await send(1,'join');
  const train=mode==='train';
  let scores=[0,0];
  for(let round=1;round<=(train?7:3);round++){
    assert.equal(state().round,round);
    assert.equal(state().game.turn,(round-1)%2);
    if(train)assert.equal(state().game.line[0][0],7-round);
    for(let n=0;!state().game.result;n++){
      assert.ok(n<110);
      const {game,seq}=state();
      const actor=game.turn;
      const view=await send(actor,'sync'),g=view.game;
      assert.equal(g.turn,0);
      assert.deepEqual(g.hand,game.hands[actor]);
      const move=rules.options({...g,hands:[g.hand,[]]})[0];
      const data={seq,...move},action=move?'play':'draw';
      const [one,two]=await Promise.all([send(actor,action,data),send(actor,action,data)]);
      assert.ok([one,two].some(v=>v.game));
      assert.equal([one,two].filter(v=>v.status===409).length,1);
      assert.equal(state().seq,seq+1);
      assert.ok(rules.valid(state().game));
      const a=await send(0,'sync'),b=await send(1,'sync');
      assert.equal(a.game.turn,1-b.game.turn);
      assert.deepEqual(a.game.line,b.game.line);
      assert.equal(a.game.hand.length,b.game.opponentCount);
      assert.deepEqual(a.score,[...b.score].reverse());
      if(train){
        assert.deepEqual(a.game.tracks,[b.game.tracks[1],b.game.tracks[0],b.game.tracks[2]]);
        assert.deepEqual(a.game.marked,[...b.game.marked].reverse());
        assert.deepEqual(a.game.totals,[...b.game.totals].reverse());
      }
    }
    const {game}=state(),{winner,points}=game.result;
    const a=await send(0,'sync'),b=await send(1,'sync');
    assert.deepEqual(a.game.result.left,game.hands.map(rules.pips));
    assert.equal(b.game.result.winner,winner===-1?-1:1-winner);
    if(train){
      scores=scores.map((v,i)=>v+rules.pips(game.hands[i]));
      assert.deepEqual(a.game.totals,scores);
    }else{
      if(winner>=0)scores[winner]+=points;
      assert.deepEqual(a.score,scores);
    }
    await send(0,'next',{round});
    assert.deepEqual((await send(1,'sync')).ready,[false,true]);
    assert.equal((await send(0,'next',{round})).round,round);
    const next=await send(1,'next',{round});
    assert.equal(next.round,round+1);
    assert.equal(next.game.result,null);
    if(round===7)assert.deepEqual(next.game.totals,[0,0]);
  }
});
