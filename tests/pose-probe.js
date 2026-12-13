// Playwright-only. Use the application's actual simulation, grid and WebGL canvas.
(() => {
  const a=window.avatar, c=a.canvas, cfg=a.currentChar, lm=cfg.landmarks;
  const rect=c.getBoundingClientRect();
  const screen=(u,v)=>[rect.left+rect.width/2+rect.height*(a.cam.x+a.charPos.x+(u-.5)*cfg.aspect*a.cam.zoom),
    rect.top+rect.height*(.5-a.cam.y-a.charPos.y+(v-.5)*a.cam.zoom)];
  const center=screen(lm.faceCenter.x,lm.faceCenter.y);
  const width=rect.height*a.cam.zoom*cfg.aspect;
  const marks={leftOuter:[699,619],leftInner:[818,619],rightInner:[935,618],rightOuter:[1056,618],
    nose:[878,703],lipL:[838,768],lipR:[926,768],chin:[880,869],neck:[880,895],root:[880,200]};
  function locate(name,u,v) {
    const l=a.layers.find(q=>q.id===name) || a.layers.find(q=>q.id==='head_base');
    const {cols,rows,baseUV:b,deformedPos:p}=l.mesh;
    const x=(u-b[0])/(b[b.length-2]-b[0])*cols, y=(v-b[1])/(b[b.length-1]-b[1])*rows;
    const i=Math.max(0,Math.min(cols-1,Math.floor(x))),j=Math.max(0,Math.min(rows-1,Math.floor(y)));
    const n=2*(i+j*(cols+1)),d=2*(cols+1),dx=x-i,dy=y-j;
    return [0,1].map(t=>{const k=n+t;
      return dx+dy<=1 ? p[k]+dx*(p[k+2]-p[k])+dy*(p[k+d]-p[k])
        : p[k+d+2]+(1-dx)*(p[k+d]-p[k+d+2])+(1-dy)*(p[k+2]-p[k+d+2]);
    });
  }
  function inspect() {
    const points={},flips={};
    for(const [id,[x,y]] of Object.entries(marks)){
      const name=id==='root'?'front_hair':id==='neck'?(a.layers.some(l=>l.id==='neck')?'neck':'body_base'):
        id.startsWith('lip')?'mouth_closed':/^(left|right)/.test(id)?
        (a.layers.some(l=>l.id==='eye_left_sclera')?'eye_'+(x<880?'left':'right')+'_sclera':'eye_open_'+(x<880?'L':'R')):'head_base';
      const [u,v]=locate(name,x/1752,(y*1365/2336+85)/1536);
      points[id]=[u*1024,v*1536];
    }
    for(const l of a.layers) {
      if(!l.visible||l.opacity<.005)continue;
      const {cols,rows,deformedPos:p}=l.mesh, d=2*(cols+1);
      const area=(k,j,h)=>(p[j]-p[k])*(p[h+1]-p[k+1])-(p[j+1]-p[k+1])*(p[h]-p[k]);
      let count=0;
      for(let r=0;r<rows;r++)for(let i=0;i<cols;i++){
        const k=r*d+2*i;
        if(!(area(k,k+2,k+d)>0))count++;
        if(!(area(k+d+2,k+d,k+2)>0))count++;
      }
      if(count)flips[l.id]=count;
    }
    return {points,flips};
  }
  function freeze() {
    a.loop=()=>{};
    a.setConversation(null);
    Object.assign(a.toggles,{dragFollow:false,autoBlink:false,breathing:false,physics:false});
    cfg.idleMotionScale=0;
    a.time=0;
    Object.values(a.springs).forEach(s=>s.reset());
    a.params.wind=0;
  }
  function frame(options={},overlay=false) {
    document.getElementById('marker')?.remove();
    const pose={faceX:0,faceY:0,faceZ:0,eyeL:1,eyeR:1,brow:0,blush:0,mouth:0,bodyX:0,bodyZ:0,gazeX:0,gazeY:0,...options};
    a.manualOverride=new Set(Object.keys(pose));
    if(a.vowel) a.vowel.value=pose.vowel||'a';
    Object.assign(a.params,pose);
    const st=a.updateSimulation(1/60);
    a.render(st);
    const data=inspect();
    if(overlay){
      const tag=document.createElement('div');tag.id='marker';document.body.append(tag);
      for(const [u,v] of Object.values(data.points)){
        const [x,y]=screen(u/1024,v/1536),dot=document.createElement('div');
        dot.style.cssText='position:fixed;z-index:999;pointer-events:none;border-radius:50%;background:#00ffd5;border:1px solid #222;width:5px;height:5px;left:'+(x-3)+'px;top:'+(y-3)+'px';
        tag.append(dot);
      }
    }
    return {...data,pose};
  }
  const frames=[],inputs=[];
  function trace(){
    for(const e of ['pointerdown','pointermove','pointerup','pointercancel'])c.addEventListener(e,event=>{
      inputs.push([performance.now(),e,event.clientX,event.clientY]);
    });
    const original=a.render.bind(a);
    a.render=st=>{
      original(st);
      frames.push({t:performance.now(),x:st.faceX*30,y:st.faceY*30,z:st.faceZ*180/Math.PI,
        gaze:st.gazeX,eye:st.eyeL,blush:st.blush,mouth:st.mouth,body:st.bodyX*15,hit:a.pointer.hitPart,down:a.pointer.leftDown});
    };
  }
  window.probe={center,width,frame,inspect,locate,freeze,trace,frames,inputs};
})();
