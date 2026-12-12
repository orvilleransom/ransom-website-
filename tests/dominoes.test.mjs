import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {test} from 'node:test';
import assert from 'node:assert/strict';

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const source=html.split('// DOMINO RULES')[1].split('// The horizon')[0];
const {set,id,deal,trainDeal,valid,options,place,draw,choose,ends,layout,pips,impact}=runInNewContext(
  source+';({set,id,deal,trainDeal,valid,options,place,draw,choose,ends,layout,pips,impact})',
  {matchMedia:()=>({matches:false})}
);
function rng(n) {
  return ()=> (n=n*16807%2147483647)/2147483647;
}

test('the one-file deployment includes the game, every venue and a complete double-six set',()=>{
  assert.match(html,/href="#dominoes" aria-label="Play 3D Dominoes"/);
  assert.match(html,/Mountains.*Beach.*Times Square.*Castle Park.*Scenic Train.*Restaurant/);
  const g=deal();
  assert.deepEqual(g.hands.map(a=>a.length).join(','),'7,7');
  assert.equal(g.bag.length,14);
  assert.equal(new Set(set.map(id)).size,28);
  assert.ok(valid(g));
  assert.ok(valid(JSON.parse(JSON.stringify(g))));
  g.bag[0]=g.hands[0][1];
  assert.equal(valid(g),false);
  assert.equal(valid({}),false);
  assert.equal(valid(null),false);
});

test('choices orient both ends, including blanks, and reject a forced draw or illegal move',()=>{
  const g=deal(0);
  g.line=[[0,3]];g.hands=[[[0,3],[1,2]],[[2,3],[6,6]]];
  assert.equal(options(g).length,2);
  assert.equal(draw(g),false);
  assert.equal(place(g,{i:1,side:0}),false);
  assert.ok(place(g,{i:0,side:1}));
  assert.equal(ends(g).join(','),'0,0');
  assert.equal(g.turn,1);
  assert.equal(place(g,{i:0,side:0}),false);
  g.bag=[[0,6]];
  assert.ok(draw(g));
  assert.equal(g.turn,1);
  assert.ok(place(g,{i:2,side:0}));
  assert.equal(ends(g).join(','),'6,0');
  assert.ok(draw(g));
  assert.ok(place(g,{i:1,side:0}));
  assert.equal(g.passed,false);
});

test('two passes finish a blocked hand, including ties, with no repeat score',()=>{
  for(const [tile,winner,points] of [[[2,5],0,4],[[1,2],-1,0],[[1,1],1,1]]) {
    const g=deal(0);g.line=[[6,6]];g.hands=[[[0,3]],[tile]];g.bag=[];
    assert.ok(draw(g));assert.equal(g.result,null);
    assert.ok(draw(g));assert.equal(g.result.winner,winner);assert.equal(g.result.points,points);
    assert.equal(draw(g),false);
    assert.equal(options(g).length,0);
  }
});

test('Kai uses only public state, finds a forced win and cannot inspect unseen hands',()=>{
  const g=deal(1,rng(20));
  g.line=[g.bag.pop()];
  assert.equal(options(g).length,3);
  const top=choose(g,true,rng(1));
  [g.hands[0][0],g.bag[1]]=[g.bag[1],g.hands[0][0]];
  assert.deepEqual(choose(g,true,rng(1)),top);
  // A complete deal where covering the two forces a win and covering the five loses.
  const last=deal(1);
  last.line=[[2,4],[4,4],[4,3],[3,0],[0,0],[0,6],[6,6],[6,5],[5,1],[1,0],[0,2],[2,1],
    [1,3],[3,6],[6,4],[4,0],[0,5],[5,5],[5,4],[4,1],[1,1],[1,6],[6,2],[2,5]];
  last.bag=[];
  last.hands=[[[2,2]],[[2,3],[3,3],[3,5]]];
  assert.ok(valid(last));
  const win=choose(last,true,rng(1));
  assert.deepEqual([win.i,win.side],[0,0]);
});

test('seeded matches finish, conserve all 28 stones, keep the chain legal and score correctly',()=>{
  let drew=0,passed=0;
  for(let i=1;i<=140;i++) {
    const random=rng(i);
    const g=deal(i%2,random);
    for(let turn=0;!g.result;turn++) {
      assert.ok(turn<110);
      const m=choose(g,g.turn===1&&i<=30,random);
      if(m)assert.ok(place(g,m));
      else {g.bag.length?drew++:passed++;assert.ok(draw(g));}
      assert.ok(valid(g));
    }
    if(!g.result.blocked) {
      assert.equal(g.hands[g.result.winner].length,0);
      assert.equal(g.result.points,pips(g.hands[1-g.result.winner]));
    }
  }
  assert.ok(drew>0&&passed>0);
});

test('long chains and oversized hands fit phones in both orientations and desktop',()=>{
  for(const [w,h] of [[320,568],[568,320],[390,844],[844,390],[667,375],[1366,768]]) {
    for(let k=0;k<=28;k++) {
      const g=deal();g.line=set.slice(0,k);
      const l=layout(w,h,g,0);
      assert.equal(l.board.length,k);
      for(const p of [...l.hand,...l.board,...l.backs]) {
        assert.ok(p.x>=p.s*.5 && p.x+p.s*.5<=w);
        assert.ok(p.y>0 && p.y+p.s<h);
      }
      for(const [x,y] of l.targets)assert.ok(x>=22 && x<=w-22 && y>l.top && y<l.hint);
      if(k) {
        const [[x,y],[a,b]]=l.targets;
        assert.ok(Math.abs(x-a)>=44 || Math.abs(y-b)>=44,'end controls overlap');
      }
    }
    const g=deal();g.hands[0].push(...g.bag);
    const seen=[];
    for(let i=0;i<layout(w,h,g,0).pages;i++)seen.push(...layout(w,h,g,i).hand.map(p=>p.i));
    assert.equal(new Set(seen).size,21);
  }
});

test('the landing pulse propagates and settles on the next stones',()=>{
  const fx={key:0,x:130,y:100,start:100,fromX:10,fromY:10,cpu:false};
  const p={tile:[2,3],kind:'line',x:245,y:100,s:44};
  assert.equal(impact(p,fx,300)[1],0);
  assert.ok(impact(p,fx,555)[1]<0);
  assert.equal(impact(p,fx,1800)[1],0);
});

test('a direct link waits for layout and initializes only one table',()=>{
  const code=html.split('<script id="domino-runtime">')[1].split('</script>')[0];
  const start=code.slice(code.indexOf('function navigate()'),code.lastIndexOf('})();'));
  const handlers={},frames=[];
  const host={clientWidth:0,clientHeight:0,shadowRoot:{replaceChildren(){}}};
  const listen=(name,fn)=>{handlers[name]=fn;};
  let builds=0,exits=0;
  const location={hash:'#dominoes'};
  runInNewContext('let stop;'+start,{
    host,location,window:{addEventListener:listen},requestAnimationFrame:fn=>frames.push(fn),
    document:{readyState:'loading',addEventListener:listen,getElementById:()=>({content:{cloneNode(){}}})},
    build(){builds++;return ()=>exits++;}
  });
  assert.equal(builds,0);
  handlers.DOMContentLoaded();
  assert.equal(builds,0);
  host.clientWidth=390;host.clientHeight=844;
  handlers.pageshow();
  frames.shift()();
  assert.equal(builds,1);
  location.hash='#channels';handlers.hashchange();
  assert.equal(exits,1);
  assert.equal(layout(390,844,deal(0),0).targets.length,0);
});

test('Mexican Train opens only the right tracks, covers doubles and closes a personal train',()=>{
  const g=trainDeal();
  g.hands=[[[4,6],[4,4],[1,4],[3,6]],[[2,6],[2,4],[0,3]]];
  assert.deepEqual(Array.from(options(g),m=>m.side),[0,0,2,2]);
  assert.ok(!place(g,{i:0,side:1}));
  assert.ok(place(g,{i:0,side:0}));
  assert.equal(ends(g).join(','),'4,6,6');
  assert.ok(place(g,{i:0,side:2}));
  g.marked[0]=true;
  assert.ok(place(g,{i:0,side:0}));
  assert.equal(g.marked[0],false);
  assert.equal(g.turn,0);
  assert.equal(g.cover,0);
  assert.equal(ends(g).join(','),'4,6,2');
  assert.deepEqual(Array.from(options(g),m=>m.side),[0]);
  assert.ok(!place(g,{i:1,side:1}));
  assert.ok(place(g,{i:0,side:0}));
  assert.equal(g.cover,-1);
  assert.equal(g.turn,1);
});

test('one draw per turn, a forced cover after a miss, and both players score leftover pips once',()=>{
  const g=trainDeal(6,[10,17]);
  g.hands=[[[1,1]],[[4,5],[3,6]]];
  g.tracks[0]=[[6,4],[4,4]];
  g.cover=0;
  g.bag=[[2,3]];
  assert.ok(draw(g));
  assert.equal(g.turn,1);
  assert.ok(g.marked[0]);
  assert.equal(g.cover,0);
  assert.equal(options(g).length,1);
  assert.ok(place(g,{i:0,side:0}));
  assert.ok(g.marked[0]);
  assert.equal(g.cover,-1);
  assert.ok(draw(g));
  assert.ok(place(g,{i:0,side:1}));
  assert.equal(g.result.winner,1);
  assert.equal(g.totals.join(','),'17,17');
  assert.equal(draw(g),false);
  assert.deepEqual(Array.from(g.totals),[17,17]);

  const matching=trainDeal();
  matching.hands=[[[0,1]],[[1,2]]];
  matching.bag=[[5,6]];
  assert.ok(draw(matching));
  assert.equal(matching.turn,0);
  assert.ok(!matching.marked[0]);
  assert.equal(draw(matching),false);
  assert.equal(options(matching).length,2);
});

test('a newly opened train can prevent a false block, then a true block scores both hands',()=>{
  const g=trainDeal();
  g.bag=[];
  g.tracks[1]=[[6,3]];
  g.hands=[[[1,3],[2,2]],[[4,4]]];
  assert.ok(draw(g));
  assert.ok(draw(g));
  assert.ok(!g.result);
  assert.ok(place(g,{i:0,side:1}));
  assert.ok(draw(g));
  assert.ok(draw(g));
  assert.ok(g.result.blocked);
  assert.equal(g.totals.join(','),'4,8');
  assert.equal(g.result.winner,0);
});

test('Mexican Train conserves all 28 stones and scores all seven rounds across seeded matches',()=>{
  for(let seed=1;seed<=20;seed++) {
    const rand=rng(seed*77);
    let totals=[0,0];
    for(let engine=6;engine>=0;engine--) {
      const g=trainDeal(engine,totals,rand);
      assert.ok(valid(g));
      assert.equal(g.bag.length,13);
      assert.equal(g.line[0].join(','),engine+','+engine);
      for(let k=0;!g.result;k++) {
        assert.ok(k<100);
        const before=JSON.stringify(g);
        const m=choose(g,seed<=3 && !!g.turn,rand);
        assert.equal(JSON.stringify(g),before,'planning must not play any moves');
        assert.ok(m?place(g,m):draw(g));
        assert.ok(valid(g));
        if(k%4===0) {
          const l=layout(390,844,g,0);
          assert.equal(l.targets.length,3);
          assert.ok(l.board.every(p=>p.x-p.s*.5>0 && p.x<390 && p.y>l.top && p.y<l.hint));
          assert.equal(l.board.length+l.rails.reduce((a,t)=>a+t.hidden,0),1+g.tracks.flat().length);
        }
      }
      totals=totals.map((n,i)=>n+pips(g.hands[i]));
      assert.equal(g.totals.join(','),totals.join(','));
      assert.ok(valid(JSON.parse(JSON.stringify(g))));
    }
  }
});

test('train saves reject malformed tracks, markers, scores and cover targets',()=>{
  for(const data of [{marked:[]},{totals:[0,-1]},{cover:0},{tracks:[[],null,[]]},{line:[[6,5]]}])
    assert.equal(valid({...trainDeal(),...data}),false);
});
