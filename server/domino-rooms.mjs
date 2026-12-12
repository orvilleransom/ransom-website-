// Bundle with the site's Domino rules using domino-bundle.mjs. No account required.
const origin='https://ransommccauley.com';
const random=()=>crypto.getRandomValues(new Uint32Array(1))[0]/4294967296;
const grace=180000;
const fail=(error,status=400)=>({error,status});
async function digest(value){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('');
}
// Each browser sees itself at the bottom. Only personal train indices flip.
// Classic's left and right ends stay identical on both screens.
const relative=(index,seat)=>index===0||index===1?index^seat:index;
function snapshot(r,seat,now,pips){
  const g=r.game,other=1-seat;
  const pair=a=>[a[seat],a[other]];
  const out={code:r.code,mode:r.mode,seq:r.seq,round:r.round,seat,
    waiting:!g,away:!!g && now-r.players[other].seen>35000};
  if(!g)return out;
  out.ready=pair(r.players).map(p=>p.ready);
  out.score=pair(r.score);
  out.last=r.last;
  out.game={turn:relative(g.turn,seat),line:g.line,hand:g.hands[seat],
    opponentCount:g.hands[other].length,bagCount:g.bag.length,result:null};
  if(g.tracks)Object.assign(out.game,{tracks:[...pair(g.tracks),g.tracks[2]],
    marked:pair(g.marked),cover:relative(g.cover,seat),totals:pair(g.totals)});
  if(g.result)out.game.result={...g.result,winner:relative(g.result.winner,seat),
    left:pair(g.hands).map(pips)};
  return out;
}
function start(r,rules){
  r.round++;
  r.players.forEach(p=>p.ready=false);
  r.last=null;
  if(r.mode==='classic')r.game=rules.deal((r.round-1)%2,random);
  else {
    const engine=6-(r.round-1)%7;
    r.game=rules.trainDeal(engine,engine===6?[0,0]:r.game.totals,random);
  }
}
export function dominoService(rules,store,clock=Date.now){
  async function run(d,ip){
    const now=clock();
    if(!d||!['create','join','sync','leave','play','draw','next'].includes(d.action)||
       typeof d.secret!=='string'||!/^[a-f0-9]{64}$/.test(d.secret))return fail('Invalid room request.');
    const key=await digest('domino/seat/'+d.secret);
    const bucket=()=>digest('domino/'+d.action+'/'+Math.floor(now/3600000)+'/'+ip);
    const player={key,seen:now,ready:false};
    if(d.action==='create'){
      if(!['classic','train'].includes(d.mode))return fail('Choose a game.');
      for(let i=0;i<6;i++){
        const code=String(100000+Math.floor(random()*900000));
        const r={code,mode:d.mode,players:[player],score:[0,0],seq:1,round:0};
        const result=await store('create',code,null,r,i?null:await bucket());
        if(result.limited)return fail('Too many rooms. Try again in a minute.',429);
        if(result.ok)return snapshot(r,0,now,rules.pips);
      }
      return fail('Try creating a room again.',503);
    }
    if(typeof d.code!=='string'||!/^\d{6}$/.test(d.code))return fail('Enter a six-digit room code.');
    for(let attempt=0;attempt<6;attempt++){
      const row=await store('read',d.code,null,null,d.action==='join'&&!attempt?await bucket():null);
      if(row.limited)return fail('Too many attempts. Try again in a minute.',429);
      const r=row.state;
      if(!r || r.players.some(p=>now-p.seen>grace))return fail(
        d.action==='join'?'Room not found. Check the code.':'Your opponent left or the room expired.',404);
      let seat=r.players.findIndex(p=>p.key===key);
      let changed=false;
      if(seat<0){
        if(d.action!=='join')return fail('This seat has expired.',403);
        if(r.players.length>=2)return fail('Room full. Only two players can play.',409);
        seat=1;r.players.push(player);
        start(r,rules);changed=true;
      }
      if(d.action==='leave'){
        if((await store('leave',d.code,row.revision,null,null)).ok)return {left:true};
        continue;
      }
      const me=r.players[seat],g=r.game;
      const heartbeat=now-me.seen>=12000;
      me.seen=now;
      // A retried move, including a draw or a double that retains the turn, cannot run twice.
      if(d.action==='play'||d.action==='draw'){
        if(!g||g.result||g.turn!==seat)return fail('Wait for your turn.',409);
        if(d.seq!==r.seq)return fail('The table changed. Try again.',409);
        if(d.action==='play'){
          const side=g.tracks?relative(d.side,seat):d.side;
          const tile=g.hands[seat][d.i];
          if(!Number.isInteger(d.i)||!Number.isInteger(side)||!rules.place(g,{i:d.i,side}))
            return fail('That tile does not fit there.',409);
          r.last={seat,tile};
        }else{
          const drew=!!g.bag.length;
          if(!rules.draw(g))return fail('Play a matching tile first.',409);
          r.last={seat,drew};
        }
        if(!g.tracks&&g.result&&g.result.winner>=0)r.score[g.result.winner]+=g.result.points;
        changed=true;
      }
      if(d.action==='next'&&g?.result&&d.round===r.round&&!me.ready){
        me.ready=true;changed=true;
        if(r.players.every(p=>p.ready))start(r,rules);
      }
      if(changed)r.seq++;
      if(changed||heartbeat){
        const saved=await store('save',d.code,row.revision,r,null);
        if(!saved.ok)continue;
      }
      return snapshot(r,seat,now,rules.pips);
    }
    return fail('Table busy. Try again.',503);
  }
  return async req=>{
    if(req.headers.get('origin')!==origin)return new Response(null,{status:403});
    const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS',
      'Access-Control-Allow-Headers':'content-type','Access-Control-Max-Age':'600','Vary':'Origin','Cache-Control':'no-store'};
    if(req.method==='OPTIONS')return new Response(null,{headers,status:204});
    const respond=data=>Response.json(data,{status:data.status||200,headers});
    if(req.method!=='POST'||!req.headers.get('content-type')?.startsWith('application/json'))
      return respond(fail('Invalid request.'));
    try{
      if(Number(req.headers.get('content-length'))>1024)return respond(fail('Request too large.',413));
      const raw=await req.text();
      if(raw.length>1024)return respond(fail('Request too large.',413));
      let payload;
      try{payload=JSON.parse(raw)}catch{return respond(fail('Invalid request.'))}
      const ip=req.headers.get('cf-connecting-ip')||req.headers.get('x-forwarded-for')?.split(',')[0].trim()||'shared';
      return respond(await run(payload,ip));
    }catch{return respond(fail('Connection interrupted. Try again.',503))}
  };
}
export function dominoDatabase(env){
  const key=JSON.parse(env.get('SUPABASE_SECRET_KEYS')||'{}').default||env.get('SUPABASE_SERVICE_ROLE_KEY');
  const endpoint=env.get('SUPABASE_URL')+'/rest/v1/rpc/ransom_domino_sync';
  const headers={apikey:key,'Content-Type':'application/json'};
  if(!key.startsWith('sb_secret_'))headers.Authorization='Bearer '+key;
  return async (p_op,p_code,p_revision,p_state,p_bucket)=>{
    const response=await fetch(endpoint,{method:'POST',headers,signal:AbortSignal.timeout(5000),
      body:JSON.stringify({p_op,p_code,p_revision,p_state,p_bucket})});
    if(!response.ok)throw Error('Room store unavailable');
    return response.json();
  };
}
