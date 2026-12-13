/* Both rows run from separate builds. Replay the same canonical input
 * coordinates on each viewer at the same fixed stepping frequency. */
({paths,updated})=>{
  const a=avatar,c=a.canvas;
  a.loop=()=>{};a.cancelInteraction();
  Object.assign(a.toggles,{breathing:false,autoBlink:false,dragFollow:false});
  a.currentChar.idleMotionScale=0;a.params.wind=0;a.time=0;
  const rect=c.getBoundingClientRect(),W=720,H=900;
  const center=[rect.x+rect.width/2+2,392.887];
  const board=document.createElement('canvas');board.width=W;board.height=H;
  const g=board.getContext('2d',{alpha:false});
  const bg=g.createRadialGradient(W*.5,H*.36,65,W*.5,H*.42,810);
  bg.addColorStop(0,'#2a2035');bg.addColorStop(.52,'#171320');bg.addColorStop(1,'#100d16');
  const font=' "Microsoft YaHei", "PingFang SC", sans-serif';
  const tint=updated?'#ffb9cf':'#c5b8cf';
  const head=updated?'本次全身版':'修改前版本';
  const line=(msg,x,y,size,color,weight=400,align='left')=>{
    g.fillStyle=color;g.font=weight+' '+size+'px'+font;g.textAlign=align;g.textBaseline='middle';g.fillText(msg,x,y);
  };
  let segment=-1,next=0,elapsed=0,pressed=false,position=null,started=false,caption='';
  c.setPointerCapture=()=>{};
  const fire=(kind,x,y,t)=>{
    const e=new PointerEvent('pointer'+kind,{pointerId:1,pointerType:'mouse',clientX:x,clientY:y,
      button:0,buttons:kind==='up'?0:1,isPrimary:true,bubbles:true});
    Object.defineProperty(e,'timeStamp',{value:t});
    c.dispatchEvent(e);
    position=[x,y];
    if(kind==='down')pressed=true;
    if(kind==='up')pressed=false;
  };
  const begin=(id)=>{
    a.cancelInteraction();a.stage?.stopGesture();
    a.applyCameraMode(id<2?'full':'bust',true);
    a.hairRig?.reset();a.garmentRig?.reset();a.bodyMotion.reset();
    next=0;elapsed=0;pressed=false;position=null;started=false;segment=id;
    for(const key of ['faceX','faceY','faceZ','bodyX','bodyZ','gazeX','gazeY'])a.params[key]=0;
    for(let i=0;i<20;i++)a.updateSimulation(1/60);
    a.render(a.updateSimulation(1/60));
  };
  const pathFrame=(rows,ms)=>{
    const send=(t,k,x,y)=>{if(['down','move','up'].includes(k))fire(k,center[0]+x,center[1]+y,t);};
    while(next<rows.length&&rows[next][0]<=ms+.01)send(...rows[next++]);
    const from=rows[next-1],to=rows[next];
    if(pressed&&to?.[1]==='move'&&ms>from[0]){
      const u=(ms-from[0])/(to[0]-from[0]);
      send(ms,'move',from[2]+(to[2]-from[2])*u,from[3]+(to[3]-from[3])*u);
    }
  };
  const starts=[0,2.3,5,7.9,12.5],lengths=[2.3,2.7,2.9,4.6,2.5];
  const shots=['全身视角','点按手掌','反向拖头','拨发与拉袖','半身挥手'];
  const panels=[
    ['原图在腰带下方截断','左右腿、裙褶、长摆和鞋底'],
    ['原画结束，缺少完整手掌','点击右手，抬臂回礼'],
    ['原发丝参数','柔软档，观察肩前发梢'],
    ['原袖片和侧发','分束发梢与独立袖褶'],
    ['原版本没有挥手预设','肩、肘、腕和指尖依次收住']
  ];
  window.compareFrame=(index)=>{
    const time=index/30;
    const id=starts.findLastIndex(x=>x<=time+1e-6);
    const t=time-starts[id];
    if(id!==segment)begin(id);
    let st;
    for(let n=0;n<2;n++){
      const ms=(t+n/60)*1000;
      if(id===2)pathFrame(paths.C,ms);
      if(id===3)pathFrame(paths.D,ms);
      if(id===1&&updated&&!started&&ms>=220){
        const a0=a.stage.arms.R,ref=a0.palm,scale=rect.height*a.cam.zoom/1536;
        fire('down',rect.width/2+(ref[0]-512)*scale,rect.height*(.5-a.cam.y)+(ref[1]-768)*scale,ms);
        started=true;
      }
      if(id===1&&pressed&&ms>=297)fire('up',position[0],position[1],ms);
      if(id===4&&!started&&ms>=95){a.stage?.gesture('wave');started=true;}
      st=a.updateSimulation(1/60);
    }
    a.render(st);
    g.fillStyle=bg;g.fillRect(0,0,W,H);
    const full=id<2,hand=id===4;
    let f=full?.655:hand?.76:1;
    const x=W/2-rect.width/2*f-(hand?105:0);
    const y=full?83:hand?6:-120;
    g.drawImage(c,x,y,rect.width*f,rect.height*f);
    if(pressed&&position){
      const [px,py]=position;
      g.strokeStyle='#ffccdf';g.fillStyle='#fca9cf4a';g.lineWidth=2;g.beginPath();
      g.arc(x+px*f,y+py*f,10,0,Math.PI*2);g.fill();g.stroke();
    }
    const shade=g.createLinearGradient(0,H-148,0,H);
    shade.addColorStop(0,'#100e1900');shade.addColorStop(.45,'#100e19ee');shade.addColorStop(1,'#100e19ff');
    g.fillStyle=shade;g.fillRect(0,H-148,W,148);
    line(head,31,42,21,tint,600);
    line(shots[id],W-31,42,20,'#f9f3f8',500,'right');
    line(panels[id][+updated],W*.5,H-49,21,'#eee6f0',500,'center');
    g.fillStyle='#ffffff22';g.fillRect(32,H-17,W-64,3);
    g.fillStyle=tint;g.fillRect(32,H-17,Math.max(0,(W-64)*t/lengths[id]),3);
    if(!updated){g.fillStyle='#ffffff24';g.fillRect(W-1,0,1,H);}
    return {jpeg:board.toDataURL('image/jpeg',.95).split(',')[1],id,part:a.contact?.part||'',action:a.stage?.action?.name||''};
  };
  return 450;
}
