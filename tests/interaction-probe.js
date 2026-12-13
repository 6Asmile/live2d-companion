// Playwright only. Keep screen coordinates in CSS pixels and contact anchors in
// original image UV. Approximate locations are landmarks on the bust view at
// 1910 x 1094. Never search outside the nominated feature to make a hit pass.
(() => {
  const a = avatar, c = a.canvas, clock = () => performance.now();
  const marks = {
    crown: [0,-73], cheek: [49,35], sideHair: [104,298], backHair: [273,515],
    shoulder: [183,331], sleeve: [231,504], armor: [0,257], belt: [0,581],
    blank: [-418,25]
  };
  const fields = o => o && Object.fromEntries(['part','side','layerId','u','v','phase',
    'kind','weight','dx','dy','grabU','grabV','liveU','liveV'].map(k=>[k,o[k]]));
  const state = () => ({
    at: clock(), id: a.pointer.pointerId, hit: a.pointer.hitPart,
    held: a.pointer.leftDown, head: !!a.pointer.headDrag, mode: a.pointer.dragMode,
    active: fields(a.contact), last: fields(a.lastContact), motion: a.motion.name,
    pull: [a.pointer.pullTargetX,a.pointer.pullTargetY],
    x:a.params.faceX, y:a.params.faceY, z:a.params.faceZ, zoom:a.cam.zoom
  });
  const at = (x,y) => {
    if (document.elementFromPoint(x,y)!==c) return {part:'ui'};
    const {u,v}=a.screenToCharUV(x,y);
    if (a.pickContact) return fields(a.pickContact(u,v));
    const name=a.detectHitPart(u,v);
    return name ? {part:name} : null;
  };
  function locate([part,side,edge=false]){
    const rect=c.getBoundingClientRect(), lm=a.currentChar.landmarks.faceCenter;
    const width=rect.height*a.cam.zoom*a.currentChar.aspect, scale=width/(1094*1.18*2/3);
    const cx=rect.left+rect.width/2+rect.height*(a.cam.x+a.charPos.x)+(lm.x-.5)*width;
    const cy=rect.top+rect.height*(.5-a.cam.y-a.charPos.y+(lm.y-.5)*a.cam.zoom);
    const [dx,dy]=marks[part], sy=side==='L' ? -1 : 1;
    const x0=Math.round(cx+sy*dx*scale), y0=Math.round(cy+dy*scale);
    const ok = hit => part==='blank' ? !hit : hit?.part===part && (!side || hit.side===side);
    const original={x:x0,y:y0,scale,hit:at(x0,y0)};
    if (!a.pickContact) return original;
    let fallback;
    const step=Math.max(1,Math.round(scale*4)), reach=Math.max(6,Math.round(42*scale));
    for(let radius=0;radius<=reach;radius+=step){
      for(let j=-radius;j<=radius;j+=step)for(let i=-radius;i<=radius;i+=step){
        if(Math.max(Math.abs(i),Math.abs(j))!==radius)continue;
        const x=x0+i,y=y0+j,hit=at(x,y);
        if(!ok(hit))continue;
        fallback ??= {x,y,scale,hit};
        if(edge){
          for(const drift of [4,-4]){
            const end=at(x+drift,y);
            if(end && end.part!=='ui' && !ok(end))return {x,y,scale,hit,drift,end};
          }
        } else if(ok(at(x+2,y))&&ok(at(x-2,y))&&ok(at(x,y-2))&&ok(at(x,y+2))){
          return {x,y,scale,hit};
        }
      }
    }
    return fallback||original;
  }
  let log;
  function reset(){
    log = {events:[],frames:[],manual:[],presets:[]};
  }
  reset();
  for(const type of ['pointerdown','pointermove','pointerup','pointercancel','lostpointercapture']){
    c.addEventListener(type,e=>{
      log.events.push({type,t:e.timeStamp,x:e.clientX,y:e.clientY,device:e.pointerType,
        pointer:e.pointerId,...state()});
    });
  }
  window.addEventListener('avatar-manual-control',()=>log.manual.push(clock()));
  const motion=a.triggerMotion;
  a.triggerMotion=function(name,...args){
    log.presets.push({t:clock(),name});
    return motion.call(this,name,...args);
  };
  const render=a.render;
  a.render=function(st){
    render.call(this,st);
    const audio=document.getElementById('companion-chat').dataset;
    const chatVoice=audio.audioPlaying==='true',demo=a.voice&&!a.voice.paused;
    const audioTime=chatVoice?Number(audio.audioTime||0):demo?a.voice.currentTime:null;
    const row={at:clock(),raf:this.lastFrameTime,phase:a.contact?.phase,w:a.contact?.weight,
      audioTime, expectedMouth:audioTime===null?null:
        a.voiceEnvelope?.frames[Math.floor(audioTime*a.voiceEnvelope.rate)]?.[0],
      x:a.params.faceX,y:a.params.faceY,body:a.params.bodyX,gaze:[st.gazeX,st.gazeY],
      eyes:[st.eyeL,st.eyeR],mouth:st.mouth,viseme:st.lips?.selected,jaw:st.jawOpen,blush:st.blush,brow:st.brow};
    log.frames.push(row);
    if(window.touchPixels)window.touchPixels(row,st);
  };
  function speech(){
    const d=document.getElementById('companion-chat').dataset;
    return {state:d.state, playing:d.audioPlaying==='true',time:Number(d.audioTime||0),
      disabled:document.getElementById('stop-reply').disabled,
      stopped:document.querySelectorAll('.interrupted').length,
      demo:a.voice && !a.voice.paused, demoTime:a.voice?.currentTime,
      motion:a.motion.name};
  }
  window.ix={at,locate,state,reset,speech,read:()=>({...log,latest:state()})};
})();

// Isolated differential experiment. Suppress spontaneous motion only in this
// experiment. Real input, contact envelopes, camera and physical deformation run
// normally. Hold the free-running shader wind phase constant in each pair.
(() => {
  const a=avatar, c=a.canvas, gl=a.gl;
  let session;
  function anchors() {
    const {mesh:m}=a.layers.find(l=>l.id==='body_base');
    const {deformedPos:d,baseUV:q,cols,rows}=m;
    const sx=c.clientHeight*a.cam.zoom*a.currentChar.aspect;
    const sy=c.clientHeight*a.cam.zoom;
    function pin(x){
      const i=Math.round((x-q[0])*cols/(q[q.length-2]-q[0]));
      const j=Math.round((.51-q[1])*rows/(q[q.length-1]-q[1]));
      const k=2*(j*(cols+1)+i);
      return [c.clientWidth/2+c.clientHeight*(a.cam.x+a.charPos.x)+(d[k]-.5)*sx,
        c.clientHeight*(.5-a.cam.y-a.charPos.y)+(d[k+1]-.5)*sy];
    }
    const l=pin(.433),r=pin(.567);
    return {x:(l[0]+r[0])*.5,y:(l[1]+r[1])*.5,rad:Math.atan2(r[1]-l[1],r[0]-l[0])};
  }
  // Compare only rendered skin or clothing, excluding DOM, cursor and empty
  // pixels. Bring the neutral sample into the current armor's rigid frame.
  function count(s) {
    const now=anchors(), ref=s.origin, delta=ref.rad-now.rad;
    const cs=Math.cos(delta),sn=Math.sin(delta);
    const {width:w,height:h,base,actual}=s;
    let changed=0,total=0,peak=0;
    for(let y=3;y<h-3;y++){
      for(let x=3;x<w-3;x++){
        const dx=s.left+x-now.x,dy=s.top+y-now.y;
        const u=ref.x+cs*dx-sn*dy-s.left, v=ref.y+sn*dx+cs*dy-s.top;
        if(u<0||v<0||u>=w-1||v>=h-1)continue;
        const i=4*((h-1-y)*w+x),j=4*((h-1-Math.floor(v))*w+Math.floor(u));
        if(actual[i+3]<128||base[j+3]<128)continue;
        const fx=u-Math.floor(u),fy=v-Math.floor(v);
        let difference=0;
        for(let b=j;b<j+3;b++){
          const near=base[b]*(1-fx)+base[b+4]*fx;
          const far=base[b-4*w]*(1-fx)+base[b-4*w+4]*fx;
          const d=Math.abs(near*(1-fy)+far*fy-actual[i+b-j]);
          if(d>difference)difference=d;
        }
        peak=Math.max(peak,difference);
        total++;
        if(difference>=12)changed++;
      }
    }
    let pinResidual=null;
    const hit=a.contact;
    if(hit && Number.isFinite(hit.liveU)){
      const dx=c.clientWidth/2+c.clientHeight*(a.cam.x+a.charPos.x+
        (hit.liveU-.5)*a.cam.zoom*a.currentChar.aspect)-now.x;
      const dy=c.clientHeight*(.5-a.cam.y-a.charPos.y+(hit.liveV-.5)*a.cam.zoom)-now.y;
      const r=c.getBoundingClientRect();
      pinResidual=Math.hypot(ref.x+cs*dx-sn*dy+r.left-s.pos.x,
                             ref.y+sn*dx+cs*dy+r.top-s.pos.y);
    }
    return {changed,total,peak:Math.round(peak),registration:now,pinResidual};
  }
  function init(){
    a.currentChar.idleMotionScale=0;
    a.params.wind=0;
    Object.assign(a.toggles,{autoBlink:false,breathing:false,dragFollow:false});
    const render=a.render;
    a.render=function(st){ return render.call(a,{...st,time:0}); };
    c.addEventListener('pointerdown',e=>{
      if(session?.armed)session.down=e.timeStamp;
    });
  }
  function arm([part,side]){
    window.touchPixels=null;
    a.cancelInteraction();
    // Fast-forward only between trials. No synthetic updates or pointer
    // events between pointerdown and the two measured browser frames.
    for(let i=0;i<150;i++)a.updateSimulation(1/60);
    a.render(a.updateSimulation(1/60));
    const pos=ix.locate([part,side]), r=c.getBoundingClientRect();
    const gaze=part==='armor'||part==='belt';
    const center=gaze?ix.locate(['cheek','L']):pos;
    const radius=Math.max(16,Math.round((part==='cheek'||gaze ? 49:36)*pos.scale));
    const x=Math.round(center.x-r.left),y=Math.round(center.y-r.top-
      ((part==='cheek'||gaze)?26:0)*pos.scale);
    const left=Math.max(0,x-radius),top=Math.max(0,y-radius);
    const width=Math.min(c.width-left,2*radius),height=Math.min(c.height-top,2*radius);
    if(width<8||height<8)throw Error('Empty observation area '+part+side);
    const bytes=width*height*4;
    const s=session={origin:anchors(),pos,part,side,left,top,width,height,
      roi:gaze?'eyes':'contact',noise:[],sample:[],base:new Uint8Array(bytes),
      actual:new Uint8Array(bytes),armed:false,down:null,done:false};
    function read(dst){
      gl.readPixels(left,c.height-top-height,width,height,gl.RGBA,gl.UNSIGNED_BYTE,dst);
      if(gl.getError()!==gl.NO_ERROR)throw Error('Failed to read rendered ROI');
    }
    read(s.base);
    return new Promise(resolve=>{
      let prev=null;
      window.touchPixels=row=>{
        if(s.done || (s.armed&&s.down===null))return;
        read(s.actual);
        const ready=performance.now();
        const stat=count(s);
        if(!s.armed){
          s.noise.push(stat.changed);
          if(s.noise.length===3){
            s.threshold=Math.max(...s.noise)+Math.max(5,Math.ceil(stat.total*.003));
            s.armed=true;
            ix.reset();
            resolve(pos);
          }
          return;
        }
        const t=row.at-s.down;
        if(t<0)return;
        s.sample.push({t,ready:ready-s.down,raf:row.raf-s.down,...stat});
        const soft=['sideHair','backHair','shoulder','sleeve'].includes(s.part);
        if(stat.changed>=s.threshold && (!soft || stat.pinResidual>.12*s.pos.scale)){
          if(prev){
            s.first=prev.t;
            s.firstRead=prev.ready;
            s.done=true;
          }
          prev=s.sample.at(-1);
        }else prev=null;
        if(t>320)s.done=true;
      };
    });
  }
  function result(){
    const {base,actual,...record}=session;
    window.touchPixels=null;
    return {...record,events:ix.read().events};
  }
  ix.pixel={init,arm,result,done:()=>session.done};
})();

// Simulation only. Pointer capture starts with real input. The subsequent path
// and frame clock are synthetic. Use the production loop (including dt caps),
// with GPU submission suppressed, so this cannot be mistaken for an FPS test.
(() => {
  const a=avatar, c=a.canvas;
  let loop;
  function setup() {
    loop=a.loop;
    a.loop=()=>{};
    a.currentChar.idleMotionScale=0;
    Object.assign(a.toggles,{autoBlink:false,breathing:false,dragFollow:false});
    a.params.wind=0;
  }
  function start(){
    a.cancelInteraction();
    for(let k=0;k<200;k++)a.updateSimulation(1/60);
    a.render(a.updateSimulation(1/60));
    ix.reset();
    return ix.locate(['crown',null]);
  }
  function run([rate,sign,stall]){
    const hit=a.contact;
    if(!hit)throw Error('Synthetic timing sweep did not start on the crown');
    const render=a.render, raf=window.requestAnimationFrame, trace=[], release=400;
    const frames=[];
    const dt=1000/rate;
    for(let t=dt;t<1900;t+=dt){
      if(stall && t>=150 && t<220)continue;
      frames.push(t);
    }
    for(const boundary of [300,release]){
      if(!frames.some(t=>Math.abs(t-boundary)<.001))frames.push(boundary);
    }
    frames.sort((x,y)=>x-y);
    const dispatch=(type,t)=>{
      const amp=(1-Math.cos(Math.PI*Math.min(t/300,1)))*.5;
      const e=new PointerEvent(type,{
        pointerId:hit.pointerId,pointerType:'mouse',button:0,
        buttons:type==='pointerup'?0:1,clientX:hit.downX+sign*.172*hit.width*amp,
        clientY:hit.downY-.062*hit.height*amp
      });
      Object.defineProperty(e,'timeStamp',{value:hit.downTime+t});
      c.dispatchEvent(e);
    };
    a.lastFrameTime=hit.downTime;
    let t=0, released=false;
    try {
      window.requestAnimationFrame=()=>0;
      a.render=()=>trace.push({t,x:a.params.faceX,y:a.params.faceY,body:a.params.bodyX});
      for(t of frames){
        if(t<=300.001)dispatch('pointermove',t);
        loop.call(a,hit.downTime+t);
        if(t>=release-.001&&!released){dispatch('pointerup',t);released=true;}
      }
    } finally {
      a.render=render;
      window.requestAnimationFrame=raf;
    }
    const metrics={};
    for(const axis of ['x','y','body']){
      const peak=Math.max(...trace.map(f=>Math.abs(f[axis])));
      const limit=peak*.05;
      const k=trace.findLastIndex(f=>Math.abs(f[axis])>limit);
      let recovery=null;
      if(k>=0&&k+1<trace.length){
        const p=trace[k],q=trace[k+1];
        const blend=(Math.abs(p[axis])-limit)/(Math.abs(p[axis])-Math.abs(q[axis]));
        recovery=p.t+blend*(q.t-p.t)-release;
      }
      metrics[axis]={peak,recovery};
    }
    return {rate,sign,stall,trace,metrics,kind:a.lastContact?.kind,
      maxDt:Math.max(...frames.map((t,i)=>t-(frames[i-1]||0)))};
  }
  ix.sim={setup,start,run};
})();
