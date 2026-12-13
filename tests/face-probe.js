// Additional developer-only checks. Read back the actual default framebuffer.
() => {
  const a=avatar, g=a.gl, flips=[], stats=[], misses=[];
  const show=types=>a.layers.forEach(l=>l.visible=types.includes(l.deformType));
  const all=()=>a.layers.forEach(l=>l.visible=true);
  const draw=(pose)=>{
    const data=probe.frame(pose);
    if(Object.keys(data.flips).length)flips.push([pose,data.flips]);
    return data.points;
  };
  // Independent of the face stencil, test the aperture with/without the iris.
  const w=360,h=230, read=()=>{
    const rgba=new Uint8Array(4*w*h);
    const r=a.canvas.getBoundingClientRect();
    g.readPixels(Math.round(probe.center[0]-r.left-w/2),Math.round(r.height-probe.center[1]+r.top-h/2),
      w,h,g.RGBA,g.UNSIGNED_BYTE,rgba);
    return rgba;
  };
  for(const x of [-30,-22,0,22,30])for(const eyelid of [1,.5,.18]){
    for(const [gx,gy] of [[-1,0],[1,0],[0,1],[0,-1]]){
      const pose={faceX:x,eyeL:eyelid,eyeR:eyelid,gazeX:gx,gazeY:gy};
      show(['eye_sclera']);
      draw(pose);
      const mask=read();
      show(['eye_sclera','eye_iris']);
      draw(pose);
      const iris=read();
      let leaked=0,painted=0;
      for(let i=3;i<mask.length;i+=4){
        if(!mask[i]&&iris[i])leaked++;
        if(mask[i]&&Math.abs(iris[i-3]-mask[i-3])>8)painted++;
      }
      stats.push({x,eyelid,gx,gy,leaked,painted});
    }
  }
  // Isolate the neck and test continuity from face to body without hair hiding cracks.
  const cracks=[];
  for(const x of [-30,-22,0,22,30])for(const y of [-18,0,18]){
    for(const z of [-10,0,10]){
      show(['body_base','neck','head_base']);
      const points=draw({faceX:x,faceY:y,faceZ:z,bodyZ:z*.5});
      const [cx,cy]=probe.center;
      const r=a.canvas.getBoundingClientRect();
      const pixels=new Uint8Array(400*360*4);
      g.readPixels(Math.round(cx-r.left-200),Math.round(r.height-cy+r.top-185),
        400,360,g.RGBA,g.UNSIGNED_BYTE,pixels);
      // Scan the projected centerline of the neck from its hidden end to the collar.
      const neck=a.layers.find(l=>l.id==='neck').mesh;
      let holes=0;
      for(let j=3;j<=neck.rows-4;j++){
        const i=2*(j*(neck.cols+1)+neck.cols/2);
        const px=Math.round(a.canvas.width/2+(neck.deformedPos[i]-.5)*probe.width-cx+r.left+200);
        const py=Math.round(a.canvas.height*(.5+a.cam.y+(.5-neck.deformedPos[i+1])*a.cam.zoom)
          -(r.height-cy+r.top-185));
        if(pixels[4*(py*400+px)+3]<250)holes++;
      }
      if(holes)cracks.push({x,y,z,holes,points});
    }
  }
  all();
  let maxStep=0, count=0;
  for(const y of [-18,-12,0,12,18]){
    let prev=null;
    for(let x=-30;x<=30;x++){
      const pts=draw({faceX:x,faceY:y});
      if(prev)for(const key of Object.keys(pts)){
        maxStep=Math.max(maxStep,Math.hypot(...pts[key].map((v,i)=>v-prev[key][i])));
      }
      prev=pts;
      count++;
      if(!(x%6)){
        for(const [id,u,v] of [['cheek',pts.nose[0]-Math.sign(x)*30,pts.nose[1]+10],
          ['bangs',pts.root[0],pts.root[1]+75],['blank',.05*1024,.05*1536]]){
          const part=a.detectHitPart(u/1024,v/1536);
          if(part!==(id==='blank'?null:'head'))misses.push({x,y,id,part});
        }
      }
    }
  }
  return {stats,flips,misses,cracks,maxStep,count,stencilBits:g.getParameter(g.STENCIL_BITS),error:g.getError()};
}
