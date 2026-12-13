// Playwright only. Compare material samples at the exact same pose and time.
(() => {
  const a=avatar, c=a.canvas, gl=a.gl, cfg=a.currentChar, g=cfg.garmentRig;
  if(!g || !a.garmentRig)throw Error('Expected the split garment rig');
  const layers=a.layers.filter(l=>l.deformType==='body_base');
  if(a.stage)layers.push(...a.stage.extras.filter(l=>l.slot==='sleeve'||l.slot==='skirt'));
  const originals=Object.fromEntries(layers.map(l=>[l.id,l]));
  const clones=Object.fromEntries(layers.map(l=>[l.id,{...l,bounds:new Float32Array(4),mesh:{...l.mesh,
    deformedPos:new Float32Array(l.mesh.deformedPos.length)}}]));
  const context=Object.create(a);
  context.gl={bindBuffer(){},bufferSubData(){}};
  const marks={
    collar:['body_base',g.collar], armor:['body_base',g.armor], buckle:['body_base',g.buckle],
    hem:a.stage?['skirt_both',{x:.32,y:.86}]:['body_base',{x:.31,y:.889}],
  };
  for(const [name,side] of [['left','L'],['right','R']]){
    marks['attachment'+side]=['shoulder_'+name,g[side].ornament];
    marks['plate'+side]=['shoulder_'+name,g[side].ornamentTip];
    const forearm=a.stage?'sleeve_'+side:'arm_'+name;
    marks['fold'+side]=[forearm,g[side].elbow];
    marks['armpit'+side]=['arm_'+name,g[side].armpit];
    marks['cuff'+side]=[forearm,g[side].cuff];
  }
  const screen=([u,v])=>{
    const r=c.getBoundingClientRect();
    return [r.left+r.width*.5+r.height*(a.cam.x+a.charPos.x+(u-.5)*a.cam.zoom*cfg.aspect),
            r.top+r.height*(.5-a.cam.y-a.charPos.y+(v-.5)*a.cam.zoom)];
  };
  // Barycentric sampling, not nearest grid corners (which can be transparent).
  function locate(layer,{x,y}){
    const {cols,rows,baseUV:b,deformedPos:p}=layer.mesh;
    const u=(x-b[0])/(b[b.length-2]-b[0])*cols;
    const v=(y-b[1])/(b[b.length-1]-b[1])*rows;
    const i=Math.floor(u),j=Math.floor(v),k=2*(j*(cols+1)+i),d=2*(cols+1);
    if(i<0 || i>=cols || j<0 || j>=rows)throw Error('Marker outside '+layer.id);
    const dx=u-i,dy=v-j;
    return [k,k+1].map(z=>dx+dy<=1
      ? p[z]+dx*(p[z+2]-p[z])+dy*(p[z+d]-p[z])
      : p[z+d+2]+(1-dx)*(p[z+d]-p[z+d+2])+(1-dy)*(p[z+2]-p[z+d+2]));
  }
  function positions(map){
    const pts={};
    for(const [name,[id,m]] of Object.entries(marks))pts[name]=screen(locate(map[id],m));
    return pts;
  }
  function target(name){
    const [id,m]=marks[name], uv=locate(originals[id],m), hit=a.pickContact(...uv);
    return {id,hit:hit?.layerId,part:hit?.part,xy:screen(uv)};
  }
  function reproject(st){
    for(const l of Object.values(clones))a.deformLayer.call(context,l,st);
    return positions(clones);
  }
  const round=n=>+n.toFixed(4);
  function distances(a,b){
    const delta={};
    for(const k in a)delta[k]=round(Math.hypot(a[k][0]-b[k][0],a[k][1]-b[k][1]));
    return delta;
  }
  function offsets(a,b){
    const xy={};
    for(const k in a)xy[k]=[round(a[k][0]-b[k][0]),round(a[k][1]-b[k][1])];
    return xy;
  }
  function strain(){
    // An equal shift of all vertices could pass an on/off difference even
    // when the metal had been stretched by the body transform itself.
    let error=0;
    for(const [anchor,span] of [[g.armor,.106],[g.collar,.034],[g.buckle,.022]]){
      const sample=d=>screen(locate(originals.body_base,{x:anchor.x+d,y:anchor.y}));
      const p=sample(-span),q=sample(span);
      const scale=c.clientHeight*a.cam.zoom*cfg.aspect;
      error=Math.max(error,Math.abs(Math.hypot(p[0]-q[0],p[1]-q[1])-2*span*scale));
    }
    return round(error);
  }
  const draw=a.render.bind(a);
  let last,trace=null,downAt=null,releaseAt=null;
  c.addEventListener('pointerdown',e=>{if(trace)downAt=e.timeStamp;});
  c.addEventListener('pointerup',e=>{if(trace)releaseAt=e.timeStamp;});
  a.render=st=>{
    draw(st);
    last=st;
    if(!trace)return;
    const t=performance.now();
    const current=positions(originals);
    const base=reproject({...st,contact:null,pCloth:0});
    const direct=st.contact?reproject({...st,pCloth:0}):base;
    const high=reproject({...st,pCloth:1});
    const flips=probe.inspect().flips;
    trace.push({t,downAt,releaseAt,part:st.contact?.part,phase:st.contact?.phase,
      side:st.contact?.side,pose:[st.faceX,st.bodyX,st.bodyZ,st.waistX,st.waistZ],
      xy:current,strain:strain(),local:distances(current,base),direct:distances(direct,base),
      localXY:offsets(current,base),physicsXY:offsets(current,direct),
      physics:distances(current,direct),high:distances(high,direct),flips});
  };

  function read(st,cx,cy,w,h) {
    draw({...st});
    const r=c.getBoundingClientRect();
    const left=Math.round(cx-r.left-w/2),bottom=Math.round(c.height-cy+r.top-h/2);
    if(left<0||bottom<0||left+w>c.width||bottom+h>c.height)throw Error('ROI clipped');
    const pixels=new Uint8Array(w*h*4);
    gl.readPixels(left,bottom,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
    return pixels;
  }
  // Compare the whole shoulder-to-belt silhouette, with hair and head hidden.
  // Every newly clear or opaque pixel should be very near a previous edge.
  function mask(st,base,pts) {
    const visibility=a.layers.map(l=>l.visible);
    a.layers.forEach(l=>l.visible=l.deformType==='body_base');
    const holes={};
    try{
      const cx=screen([.5,.5])[0], cy=(pts.collar[1]+pts.buckle[1])/2;
      const w=744,h=Math.ceil(pts.buckle[1]-pts.collar[1])+110;
      const flat=read(base,cx,cy,w,h), moved=read(st,cx,cy,w,h);
      const d=8;
      for(const side of ['L','R'])holes[side]={inside:0,missing:0,added:0,edgePixels:0,maxEdge:0};
      for(let y=d;y<h-d;y++)for(let x=d;x<w-d;x++){
        const i=4*(w*y+x)+3,was=flat[i]>=128,now=moved[i]>=128;
        const row=holes[x<w/2?'L':'R'];
        if(was)row.inside++;
        if(was===now)continue;
        let best=Infinity;
        for(let v=-d;v<=d;v++)for(let u=-d;u<=d;u++){
          if((flat[i+4*(v*w+u)]>=128)===now)best=Math.min(best,u*u+v*v);
        }
        if(best>d*d)row[now?'added':'missing']++;
        else{
          row.edgePixels++;
          row.maxEdge=Math.max(row.maxEdge,round(Math.sqrt(best)));
        }
      }
    }finally{
      a.layers.forEach((l,i)=>l.visible=visibility[i]);
    }
    return holes;
  }
  function snapshot(name) {
    const st=last, base={...st,contact:null,pCloth:0};
    const pts=positions(originals), marker=target(name);
    try{
      const [x,y]=pts[name], w=100,h=100;
      const flat=read(base,x,y,w,h), held=read(st,x,y,w,h);
      let pixels=0,peak=0;
      for(let i=0;i<flat.length;i+=4){
        if(held[i+3]<128 && flat[i+3]<128)continue;
        const diff=Math.max(...[0,1,2].map(k=>Math.abs(flat[i+k]-held[i+k])));
        if(diff>=12)pixels++;
        peak=Math.max(peak,diff);
      }
      const holes=mask(st,base,pts);
      return {marker,pixels,peakChannelDifference:peak,holes,detached:a.clothState.detached,
        error:gl.getError(),intensity:st.pCloth};
    }finally{ draw(st); }
  }
  window.fabric={
    target,snapshot,
    begin(){trace=[];downAt=releaseAt=null;},
    end(){const data=trace;trace=null;return data;},
    info:{defaultStrength:cfg.defaults.physCloth,layers:layers.map(l=>l.id),marks}
  };
})();
