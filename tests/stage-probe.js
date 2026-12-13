/* Real WebGL geometry and input probes. Loaded only in the integration tests. */
(()=>{
  const v=window.avatar,canvas=v.canvas;
  const screen=([x,y])=>{
    const {left,top,width,height}=canvas.getBoundingClientRect(),scale=height*v.cam.zoom/1536;
    return [left+width/2+height*(v.cam.x+v.charPos.x)+(x+v.stage.shift[0]-512)*scale,
      top+height*(.5-v.cam.y-v.charPos.y)+(y+v.stage.shift[1]-768)*scale];
  };
  const pick=([x,y])=>{const {u,v:y0}=v.screenToCharUV(x,y);return v.pickContact(u,y0);};
  const arms=id=>v.stage.arms[id];
  const locate=(id,part='hand')=>{
    const a=arms(id),leg=v.stage.legs.sides[id==='R'?1:0];
    const point=part==='hand'?a.palm:part==='wrist'?a.W:part==='shoe'?[leg.A[0],leg.A[1]+112]:
        part==='sleeve'?a.E:part==='forearm'?a.W.map((x,i)=>x*.6+a.E[i]*.4):[512,280];
    const [x,y]=screen(point);
    for(let r=0;r<39;r+=2)for(let i=0;i<12;i++){
      const px=Math.round(x+r*Math.cos(i*Math.PI/6)),py=Math.round(y+r*Math.sin(i*Math.PI/6));
      const hit=pick([px,py]);
      if(hit?.part===part&&(part==='crown'||hit.side===id)&&document.elementFromPoint(px,py)===canvas)
        return {x:px,y:py,layer:hit.layerId,part};
    }
    throw Error('No visible '+id+' '+part+' near '+[x,y]+'; got '+pick([x,y])?.part);
  };
  function dist(a,b){return Math.hypot(...a.map((n,i)=>n-b[i]));}
  const state=id=>{
    const a=arms(id),p=v.performancePlayer;
    return {
      S:a.S,E:a.E,W:a.W,screen:screen(a.palm),shape:a.shape,angle:a.gamma,
      error:Math.max(Math.abs(dist(a.S,a.E)-a.length[0]),Math.abs(dist(a.E,a.W)-a.length[1])),
      grip:Boolean(a.grip),drag:a.drag,release:a.fadeAge,hit:v.contact?.part||null,
      action:v.stage.action?.name||null,side:v.stage.action?.side||null,
      last:v.lastContact?.kind||null,capture:v.pointer.pointerId,phase:p.status,beat:p.beat,
      speaking:Boolean(p.narration),mouth:v.articulation.aperture
    };
  };
  const events=[],frames=[];
  let stamp,side;
  for(const name of ['pointerdown','pointerup','pointercancel']){
    canvas.addEventListener(name,e=>{
      const c=v.contact;
      events.push({name,id:c?.side,part:c?.part,t:e.timeStamp,device:e.pointerType});
      if(name==='pointerdown'&&['hand','wrist'].includes(c?.part)){
        stamp=e.timeStamp;side=c.side;
      }
    });
  }
  const render=v.render.bind(v);
  v.render=st=>{
    render(st);
    if(stamp!==undefined&&v.stage){
      const a=arms(side);
      if(a.grip||v.stage.action?.side===side){
        frames.push({side,ms:performance.now()-stamp,shape:a.shape,gesture:v.stage.action?.name||null});
        stamp=undefined;
      }
    }
  };
  const freeze=()=>{
    v.loop=()=>{};v.render=render;
    v.cancelInteraction();v.performancePlayer.stop(true);
    v.params.wind=0;v.currentChar.idleMotionScale=0;
    Object.assign(v.toggles,{autoBlink:false,dragFollow:false,breathing:false});
    v.applyCameraMode('stage',true);
  };
  function scan(track,rate){
    freeze();
    const s=v.stage,run=s.tracks[track],tempo=run.track.bpm,dt=1/rate;
    s.danceWeight=1;
    const head=v.layers.find(l=>l.id==='head_base');
    const N=Math.ceil(64*60/tempo*rate);
    const gl={bindBuffer(){},bufferSubData(){}};
    const report={frames:0,noSupport:0,boneError:0,maxPlantPixels:0,locks:0,feetBelow:0,
      flips:{},maxRotation:0,limits:[1e6,-1e6,1e6,-1e6],samples:[],badNumbers:0,clipped:0};
    const last={},locks={},store=[];
    const range=p=>{
      const [x,y]=p,a=report.limits;
      if(!Number.isFinite(x+y)){report.badNumbers++;return;}
      a[0]=Math.min(a[0],x);a[1]=Math.max(a[1],x);a[2]=Math.min(a[2],y);a[3]=Math.max(a[3],y);
      const {width,height}=canvas.getBoundingClientRect();
      if(x<0||x>width||y<0||y>height)report.clipped++;
    };
    function geometry(l){
      const {mesh}=l,{cols,rows,baseUV:uv,deformedPos:p}=mesh,map=l.alphaMap;
      const d=(cols+1)*2;
      const tri=(a,b,c)=>(p[b]-p[a])*(p[c+1]-p[a+1])-(p[b+1]-p[a+1])*(p[c]-p[a]);
      const [u0,v0,u1,v1]=l.bbox;
      for(let r=0;r<=rows;r++)for(let c=0;c<=cols;c++){
        const a=r*d+2*c;
        if(!Number.isFinite(p[a]+p[a+1]))report.badNumbers++;
        if(c<cols&&r<rows&&(tri(a,a+2,a+d)<=0||tri(a+2,a+d+2,a+d)<=0)){
          report.flips[l.id]=(report.flips[l.id]||0)+1;
        }
        if((l.slot==='hand'||l.slot==='shoe')&&map){
          const ix=Math.round((uv[a]-u0)/(u1-u0)*(map.w-1)),iy=Math.round((uv[a+1]-v0)/(v1-v0)*(map.h-1));
          if(map.alpha[iy*map.w+ix]>62)range(screen([p[a]*1024,p[a+1]*1536]));
        }
      }
    }
    for(let k=0;k<=N;k++){
      const beat=Math.min(64,k*dt*tempo/60);
      s.setBeat(track,beat,true,k===0);
      const st=v.updateSimulation(dt),layers=s.order(v.layers);
      const feet=s.legs.sides;
      report.frames++;
      if(!feet.some(l=>l.plant))report.noSupport++;
      const row={t:beat,shift:[...s.shift],arms:{},legs:{}};
      for(const a of Object.values(s.arms)){
        const id=a.side;
        if(last[id]){
          const jump=Math.max(...[a.alpha,a.beta,a.gamma].map((q,i)=>Math.abs(Math.atan2(Math.sin(q-last[id][i]),Math.cos(q-last[id][i])))));
          report.maxRotation=Math.max(report.maxRotation,jump);
        }
        last[id]=[a.alpha,a.beta,a.gamma];
        report.boneError=Math.max(report.boneError,Math.abs(dist(a.S,a.E)/a.length[0]-1),Math.abs(dist(a.E,a.W)/a.length[1]-1));
        row.arms[id]={s:a.S,e:a.E,w:a.W,shape:a.shape};
      }
      for(const l of feet){
        report.boneError=Math.max(report.boneError,Math.abs(dist(l.H,l.K)/LegRig.UPPER-1),Math.abs(dist(l.K,l.A)/LegRig.LOWER-1));
        const foot=[l.A[0]+s.shift[0],l.A[1]+s.shift[1]+LegRig.SOLE];
        const scale=v.cam.zoom*canvas.clientHeight/1536;
        report.feetBelow=Math.max(report.feetBelow,(foot[1]-l.floor)*scale);
        if(l.plant){
          if(!locks[l.id]){locks[l.id]=foot;report.locks++;}
          report.maxPlantPixels=Math.max(report.maxPlantPixels,dist(locks[l.id],foot)*scale);
        }else locks[l.id]=null;
        row.legs[l.id]={hip:l.H,knee:l.K,ankle:l.A,heel:l.heel,ball:l.ball,toe:l.toe,plant:l.plant};
      }
      if(k%Math.round(rate/10)===0||k===N)report.samples.push(row);
      for(const l of layers){
        if(!l.slot||l.slot==='shadow'||l.slot==='wisp')continue;
        s.deform(gl,l,st);geometry(l);
      }
      if(k%Math.max(1,Math.floor(rate/6))===0){
        v.render(st);
        for(const l of layers)if(l.slot==='wisp'||l.material==='sleeve'||l.material==='shoulder'||l===head)geometry(l);
      }
    }
    report.glError=v.gl.getError();
    return report;
  }
  window.stageProbe={screen,locate,state,pick,events,frames,scan,freeze};
})();
