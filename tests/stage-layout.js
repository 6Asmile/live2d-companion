/* Production layout checks, including the real transport, local audio buffers
   and the chat visibility toggle. The stopped clock samples exact beat times. */
async ()=>{
  const v=avatar,c=v.canvas,player=v.performancePlayer;
  const $=id=>document.getElementById(id);
  const failures=[],rows=[];
  const check=(el)=>{
    const r=el.getBoundingClientRect();
    const target=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
    if(!r.width||r.left<0||r.right>innerWidth+1||r.top<0||r.bottom>innerHeight+1||!el.contains(target)){
      failures.push({id:el.id||el.className,occludedBy:target?.id||target?.tagName,
        box:[r.x,r.y,r.width,r.height]});
    }
  };
  const chat=()=>{
    check($('chat-input'));check(document.querySelector('.chat-submit'));check($('open-settings'));
  };
  const paint=()=>{
    for(let i=0;i<26;i++)v.updateSimulation(1/60);
    v.render(v.updateSimulation(1/60));
  };
  const checkPose=(focus,track,t)=>{
    player.seek(t);
    paint();
    const cv=c.getBoundingClientRect();
    const controls=$('dance-console').getBoundingClientRect();
    const status=$('stage-subtitles');
    const bottom=status.hidden?controls.top:status.getBoundingClientRect().top;
    let x0=Infinity,y0=Infinity,x1=0,y1=0;
    for(const layer of v.stage.drawList){
      if(!['hand','shoe'].includes(layer.slot)&&layer.id!=='head_base')continue;
      const {deformedPos:q,baseUV:u}=layer.mesh;
      for(let i=0;i<q.length;i+=2){
        const map=layer.alphaMap;
        if(layer.slot&&map){
          const x=Math.min(map.w-1,Math.floor(u[i]*map.w)),y=Math.min(map.h-1,Math.floor(u[i+1]*map.h));
          if(map.alpha[y*map.w+x]<32)continue;
        }
        const [x,y]=stageProbe.screen([q[i]*1024,q[i+1]*1536]);
        x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
      }
    }
    const gaps=[x0-cv.left,cv.right-x1,y0-cv.top,bottom-y1];
    rows.push({focus,track,t,gaps});
    if(Math.min(...gaps)<-1||!gaps.every(Number.isFinite))failures.push({focus,track,t,gaps});
  };
  const initial=v.cameraMode;
  check($('stage-focus'));chat();
  for(const track of [0,1]){
    await player.play(track);player.pause();
    if(!player.active)throw Error('Track failed to load');
    for(const focus of [false,true]){
      if(focus!==player.focusMode)$('stage-focus').click();
      v.resize();v.applyCameraMode('stage',true);
      check($('stage-focus'));
      for(const id of ['stage-back','stage-play','stage-next','stage-speed','stage-section','stage-end','stage-seek'])check($(id));
      if(!focus)check(document.querySelector('.chat-submit'));
      for(const t of [4.2,17.5,25.8,40.8,47.8,54,62.6])checkPose(focus,track,t);
    }
    $('stage-focus').click();player.stop(true);paint();
    if(v.cameraMode!==initial||player.sources.size||player.focusMode)failures.push('camera or audio not restored');
  }
  chat();check($('stage-focus'));
  return {rows,failures};
}
