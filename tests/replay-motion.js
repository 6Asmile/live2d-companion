// Time-controlled counterpart to the native pointer suite. Targets the actual
// viewer handlers and WebGL renderer. Only scheduling and OS capture are faked.
({path,mirror,record,scene})=>{
  const a=avatar,cv=a.canvas,tick=1000/60;
  a.loop=()=>{};
  a.cancelInteraction();
  a.setConversation(null);
  a.manualOverride.clear();
  a.time=0;
  if(a.presence)a.presence=new AvatarBehavior.Presence(42);
  a.blink={timer:2.2,phase:0,active:false,value:1};
  Object.assign(a.params,{faceX:0,faceY:0,faceZ:0,bodyX:0,bodyZ:0,eyeL:1,eyeR:1,
    gazeX:0,gazeY:0,brow:0,blush:.15,mouth:0});
  for(const k of Object.keys(a.prevState))a.prevState[k]=0;
  Object.values(a.springs).forEach(s=>s.reset());
  const neutral=a.updateSimulation(1/60);
  a.render(neutral);
  const ctx=record?document.createElement('canvas').getContext('2d',{alpha:false}):null;
  const [cx,cy]=probe.center.map(Math.round),w=700,h=940;
  if(ctx){ctx.canvas.width=w;ctx.canvas.height=h;}
  const rect=cv.getBoundingClientRect();
  let captured=null;
  cv.setPointerCapture=id=>captured=id;
  cv.hasPointerCapture=id=>id===captured;
  cv.releasePointerCapture=()=>captured=null;
  if(scene==='E'){
    // Sample the shipped demo envelope on a fixed audio clock. Real media
    // playback, network abort and clock continuity are verified separately.
    a.voice={paused:true,ended:false,currentTime:0,
      play(){this.paused=false;return Promise.resolve();},pause(){this.paused=true;}};
    a.triggerMotion('talk');
  }
  let index=0,frame=0,down=false;
  const samples=[],events=[];
  function send(time,action,x,y){
    if(action==='stop'){a.triggerMotion('stop');return;}
    if(!['down','move','up','cancel'].includes(action))return;
    const pressed=action==='down'||action==='move';
    const event=new PointerEvent('pointer'+action,{pointerType:'mouse',pointerId:41,
      clientX:cx+x*mirror,clientY:cy+y,button:action==='move'?-1:0,buttons:pressed?1:0,
      isPrimary:true,bubbles:true,cancelable:true});
    Object.defineProperty(event,'timeStamp',{value:1000+time});
    cv.dispatchEvent(event);
    down=pressed;
    events.push([time,action,cx+x*mirror,cy+y]);
  }
  function advance(t){
    while(index<path.length && path[index][0]<=t+.0001)send(...path[index++]);
    const next=path[index],prev=path[index-1];
    if(down&&next?.[1]==='move'&&t>prev[0]+.001){
      const alpha=(t-prev[0])/(next[0]-prev[0]);
      send(t,'move',prev[2]+(next[2]-prev[2])*alpha,prev[3]+(next[3]-prev[3])*alpha);
    }
    if(scene==='E'&&!a.voice.paused)a.voice.currentTime=t/1000;
    const s=a.updateSimulation(1/60);
    a.render(s);
    const c=a.contact,ins=probe.inspect();
    const row={t:Math.round(t*100)/100,face:s.faceX*30,pitch:s.faceY*30,roll:s.faceZ,
      eyeL:s.eyeL,eyeR:s.eyeR,gaze:s.gazeX,gazeY:s.gazeY,body:s.bodyX*15,lean:s.bodyZ,
      waist:s.waistX==null?null:s.waistX*15,waistZ:s.waistZ??null,
      mouth:s.mouth,audio:!!a.voice&&!a.voice.paused,hit:a.pointer.hitPart,
      layer:c?.layerId,part:c?.part,side:c?.side,phase:c?.phase,u:c?.u,v:c?.v,
      motion:a.motion.name||a.conversationGesture?.name,flips:ins.flips};
    samples.push(row);
    if(ctx && frame%2===0){
      const grad=ctx.createLinearGradient(0,0,0,h);
      grad.addColorStop(0,'#1e1728');grad.addColorStop(1,'#110e17');
      ctx.fillStyle=grad;ctx.fillRect(0,0,w,h);
      ctx.drawImage(cv,cx-w/2-rect.left,148-rect.top,w,h,0,0,w,h);
      return ctx.canvas.toDataURL('image/jpeg',.96).split(',')[1];
    }
  }
  window.replayBatch=()=>{
    const imgs=[];
    for(let i=0;i<(record?12:65)&&frame*tick<path.at(-1)[0];i++){
      const img=advance(frame*tick);
      if(img)imgs.push(img);
      frame++;
    }
    const end=frame*tick>=path.at(-1)[0];
    return {end,imgs,log:end?{samples,events,gl:a.gl.getError(),width:probe.width,center:probe.center}:null};
  };
}
