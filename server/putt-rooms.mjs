// Deploy with the physics section of index.html as assembled in putt-bundle.mjs.
// The only player credential is a per-tab random secret. No usernames or login codes are needed.
const origin='https://ransommccauley.com';
const turnMs=90000, grace=95000, ttl=1200000;
const makePlayer=(seat,key,seen)=>({seat,key,seen,ready:false,ball:null});
const pack=b=>({...b,left:b.left===Infinity?-1:b.left});
const alive=p=>p.ball&&!p.ball.sunk&&p.ball.left!==0&&!p.pass;
function rotate(r,now){
  const current=r.turn;
  const next=r.players.find(p=>p.seat>current&&alive(p))||r.players.find(alive);
  if(!next){r.phase='results';r.turn=null;r.deadline=0;return}
  r.turn=next.seat;r.deadline=now+turnMs;
}
function remove(r,p,now){
  r.players=r.players.filter(x=>x!==p);
  if(!r.players.length)return;
  if(r.host===p.seat)r.host=r.players[0].seat;
  if(r.phase==='lobby'){
    for(const left of r.players)left.ready=false;
  }else if(r.players.length<2){
    r.phase='closed';r.turn=null;
  }else if(r.turn===p.seat)rotate(r,now);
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
export function roomService(physics,store,clock=Date.now){
  const {course,round,advance,strike,MAX,releasedShot}=physics;
  async function run(d,ip){
    const now=clock();
    if(!d||!['create','join','sync','leave','ready','putt','pass','again','next'].includes(d.action)
      ||typeof d.secret!=='string'||!/^[0-9a-f]{64}$/.test(d.secret))return fail('Invalid room request.');
    const key=await digest('putt/player/'+d.secret);
    const limitKey=async kind=>digest('putt/'+kind+'/'+Math.floor(now/ttl)+'/'+ip);
    if(d.action==='create'){
      if(![2,3].includes(d.size)||!Number.isInteger(d.level)||d.level<1||d.level>100)return fail('Choose a level and two or three players.');
      const options={};
      for(const name of ['exact','stars','rainbow','extra'])options[name]=d.options?.[name]!==false;
      const host=makePlayer(0,key,now);
      for(let attempt=0;attempt<5;attempt++){
        const code=String(100000+crypto.getRandomValues(new Uint32Array(1))[0]%900000);
        const room={code,seq:1,phase:'lobby',size:d.size,level:d.level,options,host:0,turn:null,deadline:0,
          players:[host],last:null,match:1};
        const out=await store('create',code,null,room,attempt?null:await limitKey('create'));
        if(out.limited)return fail('Too many rooms. Try again in a minute.',429);
        if(out.ok)return snapshot(room,host,now);
      }
      return fail('Try creating the room again.',503);
    }
    if(typeof d.code!=='string'||!/^[1-9][0-9]{5}$/.test(d.code))return fail('Enter a six-digit room code.');
    for(let retry=0;retry<6;retry++){
      const row=await store('read',d.code,null,null,d.action==='join'&&!retry?await limitKey('join'):null);
      if(row.limited)return fail('Too many attempts. Try again in a minute.',429);
      const r=row.state;
      if(!r)return fail('Room not found. Check the code or create another room.',404);
      let me=r.players.find(p=>p.key===key);
      if(!me&&d.action!=='join')return fail('Your seat expired. Join the room again.',403);
      let changed=false;
      for(const p of r.players.slice()){
        if(now-p.seen>grace){remove(r,p,now);changed=true}
      }
      if(!r.players.length)return fail('That room has expired.',404);
      if(me&&!r.players.includes(me))return fail('Your seat expired. Join the room again.',403);
      if(r.phase==='playing'&&now>r.deadline){
        r.players.find(p=>p.seat===r.turn).pass=true;
        rotate(r,now);changed=true;
      }
      if(!me){
        if(r.phase!=='lobby'||r.players.length>=r.size)return fail('This room is full or already playing.',409);
        me=makePlayer([0,1,2].find(i=>!r.players.some(p=>p.seat===i)),key,now);
        for(const p of r.players)p.ready=false;
        r.players.push(me);r.players.sort((a,b)=>a.seat-b.seat);changed=true;
      }
      const heartbeat=now-me.seen>15000;
      me.seen=now;
      // Repeated or stale actions return the committed state without spending another shot.
      if(!changed&&d.match===r.match){
        if(d.action==='ready'&&r.phase==='lobby'&&r.players.length===r.size&&typeof d.ready==='boolean'){
          if(me.ready!==d.ready){me.ready=d.ready;changed=true}
          if(r.players.every(p=>p.ready)){
            const c=course(r.level);
            for(const p of r.players)p.ball=pack(round(c,r.options));
            r.phase='playing';r.turn=r.host;r.deadline=now+turnMs;
          }
        }else if(d.seq===r.seq&&r.phase==='playing'&&me.seat===r.turn&&['putt','pass'].includes(d.action)){
          if(d.action==='pass'){me.pass=true;r.last=null}
          else {
            const {x,y}=d;
            if(!Number.isFinite(x)||!Number.isFinite(y)||Math.hypot(x,y)<.001||Math.hypot(x,y)>MAX+.01)return fail('Aim again.');
            const ball={...me.ball};
            if(ball.left===-1)ball.left=Infinity;
            const shot=releasedShot({x,y},r.options.exact);
            const c=course(r.level);
            if(!strike(ball,shot.x,shot.y))return fail('This shot is unavailable.',409);
            r.last={seq:r.seq+1,seat:me.seat,shot,before:me.ball};
            for(let k=0;k<550&&(ball.vx||ball.vy);k++)advance(c,ball);
            if(ball.vx||ball.vy)return fail('Please aim again.',409);
            me.ball=pack(ball);
          }
          rotate(r,now);changed=true;
        }else if(r.phase==='results'&&me.seat===r.host&&d.seq===r.seq&&['next','again'].includes(d.action)){
          r.level=d.action==='next'?r.level%100+1:r.level;
          r.match++;r.last=null;r.phase='lobby';r.size=r.players.length;
          for(const p of r.players){p.ready=false;p.ball=null;delete p.pass}
          changed=true;
        }
      }
      if(d.action==='leave'){remove(r,me,now);changed=true}
      if(changed)r.seq++;
      if(changed||heartbeat){
        const out=await store(r.players.length?'save':'empty',d.code,row.revision,r,null);
        if(!out.ok)continue;
      }
      return d.action==='leave'?{left:true}:snapshot(r,me,now);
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
