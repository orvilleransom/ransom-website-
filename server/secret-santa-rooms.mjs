// Secret Santa rooms: 3–4 players, private giver assignments, and a shared reveal.
const origin='https://ransommccauley.com';
const ttl=20*60*1000;
const heartbeat=12000;
const gifts=[
  ['plush','Giant plushie','🧸','Cozy'],['headphones','Wireless headphones','🎧','Tech'],
  ['socks','Funny socks','🧦','Wear'],['controller','Game controller','🎮','Tech'],
  ['slime','Galaxy slime','🫧','Fun'],['bricks','Building bricks set','🧱','Make'],
  ['mystery-book','Mystery book','📚','Read'],['puzzle','Huge jigsaw puzzle','🧩','Play'],
  ['skateboard','Skateboard','🛹','Sport'],['mini-fridge','Mini fridge','🧊','Cool'],
  ['lamp','Color-changing lamp','💡','Room'],['basketball','Basketball','🏀','Sport'],
  ['bottle','Awesome water bottle','🥤','Wear'],['sneakers','Fresh sneakers','👟','Wear'],
  ['camera','Instant camera','📸','Tech'],['snack-box','Snack box','🍿','Snack'],
  ['art-kit','Art kit','🎨','Make'],['tiny-plant','Tiny plant','🪴','Room'],
  ['keychain','Strange keychain','🔑','Fun'],['blanket','Super-soft blanket','🛏️','Cozy'],
  ['toy-drone','Toy drone','🚁','Tech'],['board-game','Board game','🎲','Play'],
  ['cap','Cool cap','🧢','Wear'],['led-lights','LED room lights','✨','Room'],
  ['fidget','Fidget toy','🪀','Fun'],['music-box','Music box','🎵','Room'],
  ['sunglasses','Sunglasses','🕶️','Wear'],['rc-car','Remote-control car','🏎️','Play'],
  ['pocket-game','Handheld mini game','🕹️','Tech'],['cookie-kit','Cookie decorating kit','🍪','Snack'],
  ['comic','Comic book collection','💥','Read'],['soccer-ball','Soccer ball','⚽','Sport'],
  ['pillow','Funny throw pillow','😴','Cozy'],['watercolor','Watercolor set','🖌️','Make'],
  ['model-kit','Build-your-own model','🛠️','Make'],['gift-card','Mystery gift card','🎟️','Surprise']
].map(([id,name,emoji,category])=>({id,name,emoji,category}));
const giftById=new Map(gifts.map(g=>[g.id,g]));
const fail=(error,status=400)=>({error,status});
const random=()=>crypto.getRandomValues(new Uint32Array(1))[0]/4294967296;
const randomInt=n=>Math.floor(random()*n);
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
async function digest(value){
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))));
}
function cleanName(value){
  if(typeof value!=='string')return '';
  const name=value.normalize('NFKC').replace(/[\u0000-\u001f\u007f]/g,'').trim().replace(/\s+/g,' ');
  if([...name].length<1||[...name].length>20||/@|https?:|www\.|(?:\d[\s()+.-]*){7}/i.test(name))return '';
  return name;
}
function assign(r){
  const order=r.players.map(p=>p.seat);
  for(let i=order.length-1;i>0;i--){const j=randomInt(i+1);[order[i],order[j]]=[order[j],order[i]];}
  // A shuffled circle guarantees everyone gives once and receives once, never themselves.
  order.forEach((seat,i)=>{
    const p=r.players.find(x=>x.seat===seat);
    p.recipientSeat=order[(i+1)%order.length];
    p.giftId=null;p.wrap=randomInt(8);p.guessGiver=null;p.guessGift=null;
  });
  r.phase='shopping';r.round=(r.round||0)+1;
}
function roomView(r,me,now){
  const players=r.players.slice().sort((a,b)=>a.seat-b.seat);
  const view={
    code:r.code,size:r.size,host:r.host,phase:r.phase,seq:r.seq,round:r.round||0,
    me:me.seat,closeReason:r.closeReason||'',
    players:players.map(p=>({seat:p.seat,name:p.name,score:p.score||0,hasGift:!!p.giftId,hasGuess:p.guessGiver!==null&&p.guessGiver!==undefined})),
    serverTime:now
  };
  if(r.phase==='shopping'){
    const recipient=players.find(p=>p.seat===me.recipientSeat);
    view.assignment=recipient?{recipientSeat:recipient.seat,recipientName:recipient.name,submitted:!!me.giftId}:null;
    view.gifts=gifts;
  }
  if(r.phase==='guessing'){
    view.presents=players.map(receiver=>{
      const giver=players.find(p=>p.recipientSeat===receiver.seat);
      return {recipientSeat:receiver.seat,recipientName:receiver.name,wrap:giver?.wrap??0};
    });
    const giver=players.find(p=>p.recipientSeat===me.seat);
    view.myPresent=giver?{recipientName:me.name,wrap:giver.wrap}:null;
    view.gifts=gifts;
  }
  if(r.phase==='results'){
    view.gifts=gifts;
    view.results=players.map(receiver=>{
      const giver=players.find(p=>p.recipientSeat===receiver.seat);
      const gift=giver&&giftById.get(giver.giftId);
      const guessGiver=players.find(p=>p.seat===receiver.guessGiver);
      const guessGift=giftById.get(receiver.guessGift);
      const giverCorrect=!!giver&&receiver.guessGiver===giver.seat;
      const giftCorrect=!!gift&&receiver.guessGift===gift.id;
      return {
        recipientSeat:receiver.seat,recipientName:receiver.name,
        giverSeat:giver?.seat??-1,giverName:giver?.name||'Unknown',
        giftId:gift?.id||'',giftName:gift?.name||'Unknown gift',giftEmoji:gift?.emoji||'🎁',
        guessGiverName:guessGiver?.name||'No guess',guessGiftName:guessGift?.name||'No guess',
        giverCorrect,giftCorrect,points:Number(giverCorrect)+Number(giftCorrect)
      };
    });
    view.myResult=view.results.find(x=>x.recipientSeat===me.seat)||null;
  }
  return view;
}
export function secretSantaService(store,clock=Date.now){
  async function run(d,ip){
    const now=clock();
    if(!d||!['create','join','sync','start','gift','guess','again','leave'].includes(d.action)||
       typeof d.secret!=='string'||!/^[a-f0-9]{64}$/.test(d.secret))return fail('Invalid room request.');
    const key=await digest('secret-santa/seat/'+d.secret);
    const limitKey=()=>digest('secret-santa/'+d.action+'/'+Math.floor(now/3600000)+'/'+ip);
    if(d.action==='create'){
      const name=cleanName(d.name);
      if(!name||![3,4].includes(d.size))return fail('Enter a player name and choose 3 or 4 players.');
      const player={seat:0,key,name,seen:now,score:0,recipientSeat:null,giftId:null,wrap:0,guessGiver:null,guessGift:null};
      for(let attempt=0;attempt<6;attempt++){
        const code=String(100000+Math.floor(random()*900000));
        const r={code,size:d.size,host:0,seq:1,phase:'lobby',round:0,players:[player]};
        const out=await store('create',code,null,r,attempt?null:await limitKey());
        if(out.limited)return fail('Too many rooms. Try again in a minute.',429);
        if(out.ok)return roomView(r,player,now);
      }
      return fail('Could not create a room. Try again.',503);
    }
    if(typeof d.code!=='string'||!/^[1-9][0-9]{5}$/.test(d.code))return fail('Enter a six-digit room code.');
    for(let attempt=0;attempt<6;attempt++){
      const row=await store('read',d.code,null,null,d.action==='join'&&!attempt?await limitKey():null);
      if(row.limited)return fail('Too many attempts. Try again in a minute.',429);
      const r=row.state;
      if(!r)return fail('Room not found. Check the code.',404);
      let me=r.players.find(p=>p.key===key);
      let changed=false;
      if(!me){
        if(d.action!=='join')return fail('Your seat expired. Join the room again.',403);
        if(r.phase!=='lobby'||r.players.length>=r.size)return fail('This room is full or already started.',409);
        const name=cleanName(d.name);
        if(!name)return fail('Enter a player name to join.',400);
        const seat=[0,1,2,3].find(n=>!r.players.some(p=>p.seat===n));
        me={seat,key,name,seen:now,score:0,recipientSeat:null,giftId:null,wrap:0,guessGiver:null,guessGift:null};
        r.players.push(me);r.players.sort((a,b)=>a.seat-b.seat);changed=true;
      }
      if(d.action==='leave'){
        if(r.phase==='lobby'){
          r.players=r.players.filter(p=>p!==me);
          if(r.host===me.seat)r.host=r.players[0]?.seat??-1;
        }else{
          r.phase='closed';r.closeReason=me.name+' left the room.';
        }
        changed=true;r.seq++;
        const out=await store(r.players.length?'save':'empty',d.code,row.revision,r,null);
        if(!out.ok)continue;
        return {left:true};
      }
      const heartbeatDue=now-me.seen>=heartbeat;
      me.seen=now;
      if(d.action==='start'||d.action==='gift'||d.action==='guess'||d.action==='again'){
        if(d.seq!==r.seq)return fail('The room changed. Refresh and try again.',409);
        if(d.action==='start'){
          if(me.seat!==r.host)return fail('Only the host can start the game.',403);
          if(r.phase!=='lobby'||r.players.length!==r.size)return fail('Wait until all players have joined.',409);
          assign(r);
        }else if(d.action==='gift'){
          if(r.phase!=='shopping'||me.giftId)return fail('You have already wrapped your gift.',409);
          if(!giftById.has(d.giftId))return fail('Choose a gift from the list.',400);
          me.giftId=d.giftId;
          if(r.players.every(p=>p.giftId))r.phase='guessing';
        }else if(d.action==='guess'){
          if(r.phase!=='guessing'||me.guessGiver!==null)return fail('Your guess has already been locked.',409);
          if(!Number.isInteger(d.giverSeat)||!r.players.some(p=>p.seat===d.giverSeat&&p.seat!==me.seat)||!giftById.has(d.giftId))
            return fail('Choose who sent it and what is inside.',400);
          me.guessGiver=d.giverSeat;me.guessGift=d.giftId;
          if(r.players.every(p=>p.guessGiver!==null)){
            r.phase='results';
            for(const receiver of r.players){
              const giver=r.players.find(p=>p.recipientSeat===receiver.seat);
              const points=Number(!!giver&&receiver.guessGiver===giver.seat)+Number(!!giver&&receiver.guessGift===giver.giftId);
              receiver.score=(receiver.score||0)+points;
            }
          }
        }else if(d.action==='again'){
          if(me.seat!==r.host)return fail('Only the host can start another round.',403);
          if(r.phase!=='results')return fail('Finish the guesses first.',409);
          assign(r);
        }
        changed=true;
      }
      if(changed)r.seq++;
      if(changed||heartbeatDue){
        const out=await store('save',d.code,row.revision,r,null);
        if(!out.ok)continue;
      }
      return roomView(r,me,now);
    }
    return fail('Room is busy. Try again.',503);
  }
  return async req=>{
    if(req.headers.get('Origin')!==origin)return new Response(null,{status:403});
    const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS',
      'Access-Control-Allow-Headers':'content-type','Access-Control-Max-Age':'600','Vary':'Origin','Cache-Control':'no-store'};
    if(req.method==='OPTIONS')return new Response(null,{headers,status:204});
    const respond=(data,status=data.status||200)=>Response.json(data,{status,headers});
    if(req.method!=='POST'||!req.headers.get('Content-Type')?.startsWith('application/json'))return respond(fail('Invalid request.'));
    try{
      const length=Number(req.headers.get('content-length'));
      if(length>2048)return respond(fail('Request too large.',413));
      const raw=await req.text();
      if(raw.length>2048)return respond(fail('Request too large.',413));
      let payload;try{payload=JSON.parse(raw)}catch{return respond(fail('Invalid request.'))}
      const ip=req.headers.get('cf-connecting-ip')||req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()||'shared';
      return respond(await run(payload,ip));
    }catch{return respond(fail('Room connection interrupted. Try again.',503))}
  };
}
export function secretSantaDatabase(env){
  const key=JSON.parse(env.get('SUPABASE_SECRET_KEYS')||'{}').default||env.get('SUPABASE_SERVICE_ROLE_KEY');
  const endpoint=env.get('SUPABASE_URL')+'/rest/v1/rpc/ransom_secret_santa_sync';
  const headers={apikey:key,'Content-Type':'application/json'};
  if(!key.startsWith('sb_secret_'))headers.Authorization='Bearer '+key;
  return async(p_op,p_code,p_revision,p_state,p_bucket)=>{
    const response=await fetch(endpoint,{method:'POST',headers,signal:AbortSignal.timeout(5000),
      body:JSON.stringify({p_op,p_code,p_revision,p_state,p_bucket})});
    if(!response.ok)throw Error('Room store unavailable');
    return response.json();
  };
}
