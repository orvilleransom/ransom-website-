// Deploy with the physics section of index.html as assembled in putt-bundle.mjs.
// The only player credential is a per-tab random secret. No usernames or login codes are needed.
const origin='https://ransommccauley.com';
const shotMs=90000, grace=95000, ttl=1200000;
const makePlayer=(seat,key,seen)=>({seat,key,seen,ready:false,ball:null});
const pack=b=>({...b,left:b.left===Infinity?-1:b.left});
const alive=p=>p.ball&&!p.ball.sunk&&p.ball.left!==0&&!p.pass;
// Guest ranks use five tiers. A team always has two human seats and two server-run opponents.
const tier=n=>Number.isInteger(n)&&n>=0&&n<=4?n:0;
// Players share a cosmetic index only. No balance or inventory is sent to the room.
const designIndex=value=>Number.isInteger(value)&&value>=0&&value<36?value:0;
const team=r=>r.mode==='team';
const race=r=>r.mode==='race';
const roster=r=>[...r.players,...(r.bots||[])];
// Both CPUs aim independently. Offset their releases a little so their trails separate.
const thinkMs=p=>p.seat===2?1050:1490;
const supported=(mode,v)=>v===3||(mode==='race'&&v===2);
function pairBots(r,reroll=false){
  if(!team(r))return;
  const rank=Math.round(r.players.reduce((sum,p)=>sum+p.rank,0)/r.players.length);
  if(reroll||!r.bots){
    const skins=[3,4,5,6,7,8,9,10];
    const designs=Array.from({length:35},(_,i)=>i+1);
    r.bots=[2,3].map(seat=>({seat,cpu:true,ready:true,ball:null,
      design:designs.splice(Math.floor(Math.random()*designs.length),1)[0],
      skin:skins.splice(Math.floor(Math.random()*skins.length),1)[0]}));
  }
  for(const p of r.bots)p.rank=rank;
  r.teamRank=rank;
}
function tally(side){
  const done=side.filter(p=>p.ball.sunk);
  return {finished:done.length,points:done.reduce((v,p)=>v+p.ball.score,0),
    shots:done.reduce((v,p)=>v+p.ball.hits,0)};
}
function finish(r){
  r.phase='results';r.deadline=0;
  if(team(r)){
    const a=tally(r.players),b=tally(r.bots);
    const margin=a.finished-b.finished||a.points-b.points||b.shots-a.shots;
    r.teams={friends:a,cpu:b,winner:margin>0?'friends':margin<0?'cpu':'tie'};
  }
}
function begin(r,now,c,round){
  r.phase='playing';
  r.startAt=now+(race(r)?5000:3000);
  if(race(r))r.deadline=r.startAt+shotMs;
  for(const p of roster(r)){
    p.ball=pack(round(c,r.options));
    if(p.cpu)p.shootAt=r.startAt+thinkMs(p);
    else if(!race(r))p.deadline=r.startAt+shotMs;
  }
}
// A shot is simulated up front, but the hole is still live until its ball stops.
function settle(r,now){
  if(race(r))return settleRace(r,now);
  if(roster(r).some(p=>alive(p)||p.stopAt>now))return false;
  finish(r);return true;
}
// Decide a race using the simulated instant of cup entry. An earlier release can
// still lose to a shorter shot that reaches the flag first.
function settleRace(r,now){
  const first=r.players.filter(p=>p.ball.sunk&&p.stopAt<=now).sort((a,b)=>a.stopAt-b.stopAt)[0];
  if(!first&&r.players.some(p=>p.stopAt>now||now<r.deadline&&alive(p)))return false;
  r.winners=first?r.players.filter(p=>p.ball.sunk&&p.stopAt===first.stopAt).map(p=>p.seat):[];
  r.finishTime=first?first.stopAt-r.startAt:null;
  finish(r);return true;
}
function remove(r,p){
  r.players=r.players.filter(x=>x!==p);
  if(!r.players.length)return;
  if(r.host===p.seat)r.host=r.players[0].seat;
  if(r.phase==='lobby'){
    for(const left of r.players)left.ready=false;
    pairBots(r);
  }else if(r.players.length<2){
    r.phase='closed';
  }
}
function snapshot(r,me,now){
  const {players,...rest}=r;
  return {...rest,me:me.seat,serverTime:now,players:players.map(({key,seen,...p})=>p)};
}
function fail(message,status=400){return {error:message,status}}
const digest=async value=>{
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
};
function simulate(physics,c,b,shot){
  const ball={...b};
  if(ball.left===-1)ball.left=Infinity;
  if(!physics.strike(ball,shot.x,shot.y))return null;
  let ticks=0;
  while((ball.vx||ball.vy)&&ticks<550){physics.advance(c,ball);ticks++}
  if(ball.vx||ball.vy)return null;
  return {ball:pack(ball),duration:Math.ceil(ticks*1000/120)};
}
// Aim down the playable lane, then simulate approaches, safer layups and shortcuts.
// Re-plan from the actual stop after every rebound, instead of moving a ball by script.
export function planPutt(physics,c,p,random=Math.random){
  const b=p.ball,rank=p.rank;
  const distance=(a,z)=>Math.hypot(a.x-z.x,a.y-z.y);
  const line=c.line;
  let next=Math.min(p.target||1,line.length-1);
  while(next<line.length-1&&distance(b,line[next])<42)next++;
  let best=null;
  function consider(target,index){
    const d=distance(b,target);
    if(d<.01)return;
    const scale=Math.min(1,physics.MAX/d);
    const aim={x:(target.x-b.x)*scale,y:(target.y-b.y)*scale};
    const test=simulate(physics,c,b,aim);
    if(!test)return;
    const end=test.ball,miss=distance(end,target);
    if(index>next&&miss>36&&!end.sunk)return;
    const value=end.sunk?1e6:(index-next)*140-miss+40*(end.score-b.score);
    if(!best||value>best.value)best={aim,value,index};
  }
  consider(line[next],next);
  if(rank>0||b.left===1){
    for(let i=next+1;i<line.length;i++){
      if(distance(b,line[i])<=physics.MAX+15)consider(line[i],i);
      if(best?.value===1e6)break;
    }
  }
  if(!best||best.value < -32){
    for(const angle of [.18,-.18,.48,-.48,1.1,-1.1]){
      const t=line[next],a=Math.atan2(t.y-b.y,t.x-b.x)+angle;
      const d=Math.min(physics.MAX,distance(t,b));
      const aim={x:d*Math.cos(a),y:d*Math.sin(a)};
      const end=simulate(physics,c,b,aim).ball;
      const value=end.sunk?1e6:-distance(end,t)+40*(end.score-b.score);
      if(!best||value>best.value)best={aim,value,index:next};
    }
  }
  p.target=best.index;
  const aim=best.aim,len=Math.hypot(aim.x,aim.y);
  const spread=Math.min([.145,.105,.07,.048,.022][rank],[72,58,44,34,20][rank]/len);
  const theta=Math.atan2(aim.y,aim.x)+(random()*2-1)*spread;
  const power=Math.min(physics.MAX,len*(1+(random()*2-1)*spread*.85));
  return {x:power*Math.cos(theta),y:power*Math.sin(theta)};
}
function takeShot(physics,r,p,aim,now,c=physics.course(r.level)){
  const shot=physics.releasedShot(aim,r.options.exact);
  const result=simulate(physics,c,p.ball,shot);
  if(!result)return false;
  p.motion={seq:r.seq+1,seat:p.seat,shot,before:p.ball,at:now};
  p.stopAt=now+result.duration;
  p.ball=result.ball;
  if(p.cpu)p.shootAt=p.stopAt+thinkMs(p);
  else if(!race(r))p.deadline=p.stopAt+shotMs;
  return true;
}
// Polls and player shots may drive the same AI step. Changes are committed
// together with the requesting golfer's action using the room revision below.
function advanceRoom(physics,r,now){
  if(race(r))return settleRace(r,now);
  let changed=false,c;
  for(const p of r.players){
    if(alive(p)&&now>=p.deadline){p.pass=true;changed=true}
  }
  for(const p of r.bots||[]){
    if(!alive(p)||now<p.shootAt)continue;
    c??=physics.course(r.level);
    const aim=planPutt(physics,c,p);
    if(!takeShot(physics,r,p,aim,now,c))p.pass=true;
    changed=true;
  }
  return settle(r,now)||changed;
}
export function roomService(physics,store,clock=Date.now){
  const {course,round,MAX}=physics;
  async function run(d,ip){
    const now=clock();
    if(!d||!['create','join','sync','leave','ready','putt','pass','again','next'].includes(d.action)
      ||typeof d.secret!=='string'||!/^[0-9a-f]{64}$/.test(d.secret))return fail('Invalid room request.');
    const key=await digest('putt/player/'+d.secret);
    const limitKey=async kind=>digest('putt/'+kind+'/'+Math.floor(now/ttl)+'/'+ip);
    if(d.action==='create'){
      if(![2,3].includes(d.size)||!Number.isInteger(d.level)||d.level<1||d.level>100)return fail('Choose a level and two or three players.');
      const mode=d.mode??'classic';
      if(!['classic','team','race'].includes(mode)||mode==='team'&&d.size!==2)return fail('Team Play needs two players.');
      if(!supported(mode,d.v))return fail('Refresh Star Putt to play together.',409);
      const options={};
      for(const name of ['exact','stars','rainbow','extra'])options[name]=d.options?.[name]!==false;
      const host=makePlayer(0,key,now);host.rank=tier(d.rank);host.design=designIndex(d.design);
      for(let attempt=0;attempt<5;attempt++){
        const code=String(100000+crypto.getRandomValues(new Uint32Array(1))[0]%900000);
        const room={code,mode,seq:1,phase:'lobby',size:d.size,level:d.level,options,host:0,players:[host],match:1};
        pairBots(room);
        const out=await store('create',code,null,room,attempt?null:await limitKey('create'));
        if(out.limited)return fail('Too many rooms. Try again in a minute.',429);
        if(out.ok)return snapshot(room,host,clock());
      }
      return fail('Try creating the room again.',503);
    }
    if(typeof d.code!=='string'||!/^[1-9][0-9]{5}$/.test(d.code))return fail('Enter a six-digit room code.');
    for(let retry=0;retry<6;retry++){
      const row=await store('read',d.code,null,null,d.action==='join'&&!retry?await limitKey('join'):null);
      if(row.limited)return fail('Too many attempts. Try again in a minute.',429);
      const r=row.state;
      if(!r)return fail('Room not found. Check the code or create another room.',404);
      if(d.action!=='leave'&&!supported(r.mode,d.v))return fail('Refresh Star Putt to play together.',409);
      let me=r.players.find(p=>p.key===key);
      if(!me&&d.action!=='join')return fail('Your seat expired. Join the room again.',403);
      let changed=false;
      for(const p of r.players.slice()){
        if(now-p.seen>grace){remove(r,p);changed=true}
      }
      if(!r.players.length)return fail('That room has expired.',404);
      if(me&&!r.players.includes(me))return fail('Your seat expired. Join the room again.',403);
      // A refreshed tab can resume a pre-update room with the same balls and scores.
      if(r.phase==='playing'&&r.turn!=null){
        delete r.turn;delete r.last;
        for(const p of r.players)p.deadline=now+shotMs;
        for(const p of r.bots||[])p.shootAt=now+thinkMs(p);
        changed=true;
      }
      if(r.phase==='playing'&&advanceRoom(physics,r,now))changed=true;
      if(!me){
        if(r.phase!=='lobby'||r.players.length>=r.size)return fail('This room is full or already playing.',409);
        me=makePlayer([0,1,2].find(i=>!r.players.some(p=>p.seat===i)),key,now);
        me.rank=tier(d.rank);me.design=designIndex(d.design);
        for(const p of r.players)p.ready=false;
        r.players.push(me);r.players.sort((a,b)=>a.seat-b.seat);pairBots(r);changed=true;
      }
      const heartbeat=now-me.seen>15000;
      me.seen=now;
      // Repeated or stale actions return the committed state without spending another shot.
      if(d.match===r.match){
        if(d.action==='ready'&&r.phase==='lobby'&&r.players.length===r.size&&typeof d.ready==='boolean'){
          if(me.ready!==d.ready){
            me.ready=d.ready;changed=true;
            if(d.rank!==undefined)me.rank=tier(d.rank);
            if(d.design!==undefined)me.design=designIndex(d.design);
            pairBots(r);
          }
          if(r.players.every(p=>p.ready))begin(r,now,course(r.level),round);
        }else if(r.phase==='playing'&&['putt','pass'].includes(d.action)&&alive(me)&&
            now>=r.startAt&&now<(race(r)?r.deadline:me.deadline)&&!(me.stopAt>now)&&d.hits===me.ball.hits){
          if(d.action==='pass'){
            me.pass=true;settle(r,now);
          }else{
            const {x,y}=d;
            if(!Number.isFinite(x)||!Number.isFinite(y)||Math.hypot(x,y)<.001||Math.hypot(x,y)>MAX+.01)return fail('Aim again.');
            if(!takeShot(physics,r,me,{x,y},now))return fail('Please aim again.',409);
          }
          changed=true;
        }else if(r.phase==='results'&&me.seat===r.host&&d.seq===r.seq&&['next','again'].includes(d.action)){
          r.level=d.action==='next'?r.level%100+1:r.level;
          r.match++;r.phase='lobby';r.size=r.players.length;
          for(const p of r.players){
            p.ready=false;p.ball=null;delete p.pass;delete p.motion;delete p.stopAt;delete p.deadline;
          }
          delete r.startAt;delete r.winners;delete r.finishTime;delete r.teams;
          pairBots(r,true);
          changed=true;
        }
      }
      if(d.action==='leave'){
        remove(r,me);
        if(r.phase==='playing'&&r.players.length)settle(r,now);
        changed=true;
      }
      if(changed)r.seq++;
      if(changed||heartbeat){
        const out=await store(r.players.length?'save':'empty',d.code,row.revision,r,null);
        if(!out.ok)continue;
      }
      return d.action==='leave'?{left:true}:snapshot(r,me,clock());
    }
    return fail('Room is busy. Try again.',503);
  }
  return async req=>{
    if(req.headers.get('Origin')!==origin)return new Response(null,{status:403});
    const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS',
      'Access-Control-Allow-Headers':'content-type','Access-Control-Max-Age':'600','Vary':'Origin','Cache-Control':'no-store'};
    if(req.method==='OPTIONS')return new Response(null,{headers,status:204});
    const respond=(data,status=200)=>Response.json(data,{status,headers});
    if(req.method!=='POST'||!req.headers.get('Content-Type')?.startsWith('application/json'))return respond({error:'Invalid request.'},400);
    try{
      const size=Number(req.headers.get('content-length'));
      if(size>2048)return respond({error:'Request too large.'},413);
      const raw=await req.text();
      if(raw.length>2048)return respond({error:'Request too large.'},413);
      let payload;
      try{payload=JSON.parse(raw)}catch{return respond({error:'Invalid request.'},400)}
      const ip=req.headers.get('cf-connecting-ip')||req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()||'shared';
      const result=await run(payload,ip);
      return respond(result,result.status||200);
    }catch{return respond({error:'Room connection interrupted. Please try again.'},503)}
  };
}
export function database(env){
  const key=JSON.parse(env.get('SUPABASE_SECRET_KEYS')||'{}').default||env.get('SUPABASE_SERVICE_ROLE_KEY');
  const endpoint=env.get('SUPABASE_URL')+'/rest/v1/rpc/ransom_putt_sync';
  const headers={apikey:key,'Content-Type':'application/json'};
  if(!key.startsWith('sb_secret_'))headers.Authorization='Bearer '+key;
  return async (p_op,p_code,p_revision,p_state,p_bucket)=>{
    const response=await fetch(endpoint,{method:'POST',headers,signal:AbortSignal.timeout(5000),
      body:JSON.stringify({p_op,p_code,p_revision,p_state,p_bucket})});
    if(!response.ok)throw Error('Room store unavailable');
    return response.json();
  };
}
