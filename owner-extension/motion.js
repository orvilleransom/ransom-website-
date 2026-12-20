// Executed in the isolated world of the selected, preflighted document.
// Only a status leaves the page. The overlay never receives a click or a key.
async function operate(origin,action,text,session) {
  const doc=document, startURL=location.href, scroller=doc.scrollingElement;
  if (location.origin!==origin || window!==top || !doc.body || !scroller) return 'expired';
  if (session?.aborted) return 'expired';
  if (doc.hidden) return 'interrupted';
  const find=action==='find', focus=action==='focus', up=action==='top'||action==='up';
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
  const ease=p=>p*p*(3-2*p);
  const host=doc.createElement('div');
  host.setAttribute('aria-hidden','true');
  host.style.cssText='all:initial!important;position:fixed!important;inset:0!important;z-index:2147483647!important;overflow:hidden!important;contain:strict!important;pointer-events:none!important;user-select:none!important';
  const root=host.attachShadow({mode:'closed'});
  function layer(css,parent=root) {
    const el=doc.createElement('div');
    el.style.cssText='box-sizing:border-box;pointer-events:none;'+css;
    parent.append(el);
    return el;
  }
  layer('position:absolute;inset:0;border:3px solid;border-image:linear-gradient(115deg,#00fff2,#55b4ff 28%,#9b6aff 58%,#ff36f1) 1;box-shadow:inset 0 0 18px #16ecff66');
  const badge=layer('position:absolute;top:11px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:9px;border-radius:24px;border:1px solid #84ebff;padding:8px 14px;color:white;background:#100e24;box-shadow:0 3px 16px #17113e52,0 0 13px #06eeff4d;white-space:nowrap;font:650 13px/1.3 system-ui,sans-serif');
  layer('width:8px;height:8px;background:#1cfff0;border-radius:100%;box-shadow:0 0 9px #22f8ff',badge);
  badge.append('Drip Cat');
  const status=layer('color:#c6cde9;font-weight:500',badge);
  status.textContent=find?'Finding text…':focus?'Switching tabs…':up?'Scrolling up…':'Scrolling down…';
  const highlight=layer('display:none;position:absolute;border-radius:5px;background:#ffdc3044;box-shadow:0 0 0 2px #482ae4,0 0 0 4px #00fff1');
  const pointer=layer('position:absolute;left:0;top:0;will-change:transform;filter:drop-shadow(0 3px 3px #08061c88) drop-shadow(0 0 4px #34faff99)');
  function svg(tag,attrs,parent) {
    const el=doc.createElementNS('http://www.w3.org/2000/svg',tag);
    for (const [key,val] of Object.entries(attrs)) el.setAttribute(key,val);
    parent.append(el);
    return el;
  }
  const icon=svg('svg',{width:46,height:54,viewBox:'0 0 46 54','stroke-linejoin':'round'},pointer);
  const gradient=svg('linearGradient',{id:'edge',x1:'0%',y1:'65%',x2:'80%',y2:'30%'},icon);
  for(const [at,color] of [[0,'#00fff6'],[.55,'#04edff'],[1,'#ee23ff']]) svg('stop',{offset:at,'stop-color':color},gradient);
  for(const [width,stroke] of [[9,'#11101a'],[6,'url(#edge)'],[3,'#11101a']])
    svg('path',{d:'M6 6L40 31L27 32L35 45L28 49L19 35L10 43Z',stroke,'stroke-width':width,fill:'#fff'},icon);

  // A highlighted result can split a single word over several inline elements.
  // Keep the original offsets for the selection, including collapsed whitespace.
  const phrase=find && new RegExp(text.trim().split(/\s+/u)
    .map(part=>part.replace(/[.*+?^$()|[\]{}\\]/g,'\\$&')).join('\\s+'),'iu');
  function visible(el) {
    return el && !el.isContentEditable &&
      !el.closest('script,style,noscript,textarea,input,select,[hidden],[aria-hidden="true"],[role="textbox"]') &&
      el.getClientRects().length && getComputedStyle(el).visibility==='visible' &&
      (!el.checkVisibility || el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}));
  }
  function inRun(nodes) {
    if(!nodes.length) return;
    const hit=phrase.exec(nodes.map(node=>node.data).join(''));
    if(!hit?.[0]) return;
    let first=0, start=hit.index;
    while(start>=nodes[first].length) start-=nodes[first++].length;
    let last=first, end=start+hit[0].length;
    while(end>nodes[last].length) end-=nodes[last++].length;
    const range=new Range();
    range.setStart(nodes[first],start);range.setEnd(nodes[last],end);
    if(range.getBoundingClientRect().width)
      return {range,nodes:nodes.slice(first,last+1),value:hit[0]};
  }
  function match() {
    const walker=doc.createTreeWalker(doc.body,NodeFilter.SHOW_TEXT), blocks=new WeakMap();
    let node, block, run=[];
    while ((node=walker.nextNode())) {
      const el=node.parentElement;
      if(!node.length || !el) continue;
      if(!blocks.has(el)) {
        let parent=visible(el)?el:null;
        while(parent && parent!==doc.body && getComputedStyle(parent).display==='inline')
          parent=parent.parentElement;
        blocks.set(el,parent);
      }
      const next=blocks.get(el);
      if(next!==block) {
        const found=inRun(run);
        if(found) return found;
        block=next;run=[];
      }
      if(block) run.push(node);
    }
    return inRun(run);
  }

  const controller=new AbortController(), {signal}=controller;
  let frame,timer;
  try {
    doc.documentElement.append(host);
    return await new Promise((resolve,reject)=>{
      const cancel=()=>resolve('interrupted');
      for(const event of ['pointerdown','wheel','touchstart','keydown','visibilitychange'])
        window.addEventListener(event,cancel,{signal,capture:true,passive:true});
      window.addEventListener('blur',cancel,{signal});
      window.addEventListener('pagehide',()=>resolve('expired'),{signal});
      session?.addEventListener('abort',()=>resolve('expired'),{signal});
      // Leave room for the extension's reply before the site's 4.5s timeout.
      timer=setTimeout(cancel,find?3900:3000);
      const began=performance.now(), deadline=began+2500;
      let started=began, nextTry=began, retry=150, seeking=find, settled=false;
      let from=scrollY, hit, x0=innerWidth*.62, y0=45, px=x0, py=y0;
      function render() {
        try {
          if (startURL!==location.href || !host.isConnected) return resolve('expired');
          if (doc.hidden) return cancel();
          const now=performance.now();
          if(hit && (hit.range.toString()!==hit.value ||
              !hit.nodes.every(node=>node.isConnected && visible(node.parentElement)))) {
            if(now>=deadline) return cancel();
            // A results list was replaced. Never select the detached result.
            hit=null;seeking=true;settled=false;
            highlight.style.display='none';status.textContent='Finding text…';
          }
          if(seeking && now>=nextTry) {
            hit=match();
            nextTry=Math.min(deadline,now+retry);
            retry=Math.min(500,retry+100);
            if(hit || now>=deadline) {
              seeking=false;started=now;from=scrollY;x0=px;y0=py;
            } else status.textContent='Waiting for results…';
          }
          const range=hit?.range, rect=range?.getBoundingClientRect();
          const limit=Math.max(0,scroller.scrollHeight-innerHeight);
          const goal=clamp(find ? rect ? scrollY+rect.top+rect.height/2-innerHeight/2 : from :
              focus ? from : action==='top' ? 0 : action==='bottom' ? limit :
              from+Math.round(innerHeight*.8)*(up?-1:1),0,limit);
          const fast=started-began>1000, ms=now-started;
          const progress=reduced ? 1 : ease(clamp(fast?ms/430:(ms-300)/660,0,1));
          if (!seeking && !settled && progress>0 && goal!==from)
            window.scrollTo({top:from+(goal-from)*progress,behavior:'instant'});
          if (!seeking && !settled && progress===1) {
            settled=true;
            if (range) {
              const bounds=range.getBoundingClientRect();
              if (!bounds || bounds.top<0 || bounds.bottom>innerHeight || bounds.left<0 || bounds.right>innerWidth)
                range.startContainer.parentElement.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
              const selection=window.getSelection();
              selection.removeAllRanges();selection.addRange(range);
            }
            status.textContent=find ? range ? 'Found it' : 'No match' : focus ? 'Tab open' :
                scrollY===from ? up ? 'At the top' : 'At the bottom' : up ? 'Scrolled up' : 'Scrolled down';
          }
          const target=range?.getBoundingClientRect();
          if (target && settled) {
            Object.assign(highlight.style,{display:'block',left:target.left-2+'px',top:target.top-2+'px',width:target.width+4+'px',height:target.height+4+'px'});
          }
          const x=target ? target.right+5 : innerWidth*(find?.5:focus?.42:.86);
          const y=target ? target.bottom+4 : find ? 54 : innerHeight*(focus?.38:up?.24:.78);
          const p=reduced ? 1 : ease(clamp(ms/(fast?560:1150),0,1));
          const bend=4*p*(1-p);
          px=x0*(1-p)+clamp(x,8,innerWidth-44)*p+Math.min(65,innerWidth*.09)*bend;
          py=y0*(1-p)+clamp(y,8,innerHeight-50)*p+(up?1:-1)*innerHeight*.08*bend;
          pointer.style.transform='translate3d('+(px-6)+'px,'+(py-6)+'px,0)';
          if (!seeking && ms>=(reduced?480:fast?960:1800))
            return resolve(find ? range ? 'found' : 'not_found' : 'ok');
          frame=requestAnimationFrame(render);
        } catch(error) {reject(error)}
      }
      render();
    });
  } finally {
    controller.abort();clearTimeout(timer);cancelAnimationFrame(frame);host.remove();
  }
}
