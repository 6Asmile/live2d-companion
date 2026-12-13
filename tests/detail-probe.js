// Deterministic render tests. Use the real input handlers, mesh and shader.
// Pointer capture and media time are controlled only for the recorded paths.
({scene,sign,record})=>{
  const a=avatar, cv=a.canvas, rect=cv.getBoundingClientRect(),hz=60;
  const [cx,cy]=probe.center.map(Math.round);
  const duration={contact:2.4, return:2.55, voice:4.85, demo:8.1, breath:4.6, skin:2.1, stroke:2.7, fabric:2.7, look:2.55, blink:2.1}[scene];
  const path={
    contact:[[150,'down',-49,35],[265,'up',-49,35],[333,'down',49,35],[470,'up',49,35],
      [550,'down',-49,35],[730,'move',-49,35],[815,'move',-68,32],[1090,'move',-152,16],
      [1220,'up',-152,16],[1510,'down',0,-72],[1740,'up',0,-72]],
    stroke:[[120,'down',0,-72],[320,'move',35,-68],[530,'move',-37,-65],
      [742,'move',36,-68],[968,'move',-39,-64],[1200,'move',39,-65],[1448,'move',-40,-68],
      [1672,'move',38,-68],[1815,'move',0,-70],[1860,'up',0,-70]],
    fabric:[[120,'down',-231,504],[470,'move',-231,432],[775,'move',-231,580],
      [1080,'move',-231,432],[1440,'move',-231,583],[1820,'move',-231,500],[1920,'up',-231,500]],
    skin:[[120,'down',-51,36],[238,'up',-51,36],[320,'down',51,36],[497,'up',51,36],
      [577,'down',-51,36],[820,'up',-51,36],[933,'down',0,46],[1170,'up',0,46]],
    return:[[120,'down',0,-45],[480,'move',388,-130],[1020,'up',388,-130]],
    look:[[80,'hover',-104,0],[650,'hover',99,-6],[1220,'hover',0,120],[1850,'hover',0,-104]],
    blink:[],voice:[],demo:[],breath:[]
  }[scene];
  a.loop=()=>{};a.cancelInteraction();a.setConversation(null);a.time=0;
  a.presence=new AvatarBehavior.Presence(42);
  a.currentChar.idleMotionScale=0;
  a.manualOverride.clear();
  Object.assign(a.params,{faceX:0,faceY:0,faceZ:0,bodyX:0,bodyZ:0,eyeL:1,eyeR:1,
    gazeX:0,gazeY:0,brow:0,blush:.15,mouth:0,wind:0});
  a.toggles.breathing=scene==='breath';
  a.toggles.autoBlink=scene==='blink';
  a.blink={timer:.52,phase:0,active:false,value:1};
  for(const k in a.prevState)a.prevState[k]=0;
  Object.values(a.springs).forEach(s=>s.reset());
  const offset=scene==='look'?sign*258:0;
  a.charPos.x=a.charPosTarget.x=offset/rect.height;
  a.render(a.updateSimulation(1/hz));
  const neutral=probe.inspect().points;
  const squeeze=side=>{
    const uv=a.currentChar.landmarks.faceCenter;
    const x=uv.x+side*51/probe.width, y=uv.y+36/height;
    return -side*(probe.locate('head_base',x,y)[0]-x)*probe.width;
  };
  let captured=null;
  cv.setPointerCapture=id=>captured=id;
  cv.hasPointerCapture=id=>captured===id;
  cv.releasePointerCapture=()=>captured=null;
  const g=a.currentChar.garmentRig;
  const height=rect.height*a.cam.zoom;
  const shift=mark=>(probe.locate('body_base',mark.x,mark.y)[1]-mark.y)*height;
  if(scene==='voice'||scene==='demo'){
    a.voice={currentTime:0,paused:true,ended:false,
      play(){this.paused=false;return Promise.resolve();}, pause(){this.paused=true;}};
    a.triggerMotion('talk');
  }
  if(scene==='voice'||scene==='breath'||scene==='skin'){
    // Isolate articulation and breathing from torso rotation and idle pose.
    for(const axis of ['faceX','faceY','faceZ','bodyX','bodyZ'])a.manualOverride.add(axis);
  }
  if(scene==='blink'){
    a.params.faceX=sign*21;
    a.manualOverride.add('faceX');
    a.manualOverride.add('gazeY');
  }
  let index=0,frame=0,pressed=false;
  const events=[];
  function send(t,action,dx,dy){
    const x=cx+offset+sign*dx,y=cy+dy;
    const move=action==='move'||action==='hover';
    const e=new PointerEvent('pointer'+(move?'move':action),{pointerId:77,pointerType:'mouse',
      clientX:x,clientY:y,buttons:action==='up'||action==='hover'?0:1,
      button:move?-1:0,isPrimary:true,bubbles:true});
    Object.defineProperty(e,'timeStamp',{value:t+1000});
    cv.dispatchEvent(e);
    if(!move)pressed=action==='down';
    events.push([t,action,x,y]);
  }
  const crop=scene==='fabric'?{w:354,h:458,x:cx-(sign>0?343:11),y:cy+210}:
    scene==='stroke'?{w:358,h:342,x:cx-179,y:cy-211}:
    scene==='breath'?{w:584,h:684,x:cx-292,y:cy+35}:
    scene==='demo'?{w:512,h:610,x:cx-256,y:cy-201}:{w:456,h:426,x:cx+offset-228,y:cy-219};
  const ctx=record?document.createElement('canvas').getContext('2d',{alpha:false}):null;
  const scale=cv.width/rect.width;
  if(ctx){ctx.canvas.width=crop.w*2;ctx.canvas.height=crop.h*2;}
  // Sample only the material offset (CSS pixels). The head, body and
  // camera transforms remain visible in the recording but not the metric.
  function materialOffset(rig,id,u,v,state){
    const l=a.layers.find(layer=>layer.id===id)||a.stage?.byId[id],m=l.mesh;
    const [x,y,r,b]=l.bbox;
    const col=(u-x)/(r-x)*m.cols,row=(v-y)/(b-y)*m.rows;
    const i=Math.floor(col),j=Math.floor(row),p=col-i,q=row-j;
    const s=m.cols+1,k=i+s*j;
    const points=p+q<=1?[[k,1-p-q],[k+1,p],[k+s,q]]:[[k+s+1,p+q-1],[k+s,1-p],[k+1,1-q]];
    let dx=0,dy=0;
    for(const [n,weight] of points){
      const d=[0,0];
      rig.deform(l,state,n,m.baseUV[2*n],m.baseUV[2*n+1],d,0);
      dx+=d[0]*weight;dy+=d[1]*weight;
    }
    return [dx*probe.width,dy*height];
  }
  function step(i) {
    const t=i*1000/hz;
    while(index<path.length&&path[index][0]<=t+.001)send(...path[index++]);
    const next=path[index],prev=path[index-1];
    if(pressed&&next?.[1]==='move'&&t>prev[0]+.01){
      const q=(t-prev[0])/(next[0]-prev[0]);
      send(t,'move',prev[2]+(next[2]-prev[2])*q,prev[3]+(next[3]-prev[3])*q);
    }
    if(scene==='voice'||scene==='demo')a.voice.currentTime=t/1000;
    if(scene==='blink')a.params.gazeY=t<905?.75:-.7;
    const st=a.updateSimulation(1/hz);
    a.render(st);
    const {points,flips}=probe.inspect();
    const marks=scene==='breath'?{collar:shift(g.collar),armor:shift(g.armor),buckle:shift(g.buckle)}:{};
    if(scene==='stroke'){
      marks.fringeL=Math.hypot(...materialOffset(a.hairRig,'front_hair',.458,.248,st));
      marks.fringeR=Math.hypot(...materialOffset(a.hairRig,'front_hair',.542,.248,st));
    }
    if(scene==='fabric'){
      const left=sign>0,m=g[left?'L':'R'].sleeve;
      const layer=a.stage?'sleeve_'+(left?'L':'R'):'arm_'+(left?'left':'right');
      [marks.foldX,marks.foldY]=materialOffset(a.garmentRig,layer,m.x,m.y,st);
    }
    if(scene==='skin'){
      marks.pressL=squeeze(-1);
      marks.pressR=squeeze(1);
      marks.noseX=(points.nose[0]-neutral.nose[0])*probe.width/1024;
    }
    const row={...marks,t:Math.round(t*100)/100,x:st.faceX*30,y:st.faceY*30,z:st.faceZ*180/Math.PI,bodyX:st.bodyX*15,gazeX:st.gazeX,
      gazeY:st.gazeY,eyeL:st.eyeL,eyeR:st.eyeR,mouth:st.mouth,smile:st.smile,
      shape:st.speechShape||null,phase:a.contact?.phase,part:a.contact?.part,
      chin:(points.chin[1]-neutral.chin[1])*probe.width/1024,
      nose:(points.nose[1]-neutral.nose[1])*probe.width/1024,
      layers:a.layers.filter(l=>l.id.startsWith('mouth_')&&l.opacity>.01).map(l=>[l.id,l.opacity]),
      flips};
    let image;
    if(ctx&&i%2===0){
      ctx.fillStyle='#191421';ctx.fillRect(0,0,ctx.canvas.width,ctx.canvas.height);
      ctx.drawImage(cv,(crop.x-rect.left)*scale,(crop.y-rect.top)*scale,crop.w*scale,crop.h*scale,
        0,0,ctx.canvas.width,ctx.canvas.height);
      image=ctx.canvas.toDataURL('image/jpeg',.975).split(',')[1];
    }
    return {row,image};
  }
  window.nextDetail=()=>{
    const rows=[],images=[];
    for(let i=0;i<(record?12:80)&&frame<duration*hz;i++){
      const {row,image}=step(frame++);
      rows.push(row);if(image)images.push(image);
    }
    return {done:frame>=duration*hz,rows,images,events,crop,error:a.gl.getError()};
  };
}
