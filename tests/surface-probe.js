// Compare two draws of the very same state. Count visual changes inside
// previously painted receivers, plus any newly opaque background samples.
()=>{
  probe.freeze();
  const a=avatar, g=a.gl, cv=a.canvas, w=cv.width,h=cv.height;
  const [cx,cy]=probe.center;
  const snapshots=[], rect=cv.getBoundingClientRect();
  const read=enabled=>{
    a.rigOptions.contactShadows=enabled;
    a.render(st);
    const rgba=new Uint8Array(w*h*4);
    g.readPixels(0,0,w,h,g.RGBA,g.UNSIGNED_BYTE,rgba);
    return rgba;
  };
  let st;
  for(const yaw of [-26,0,26]){
    probe.frame({faceX:yaw});
    st=a.updateSimulation(1/60);
    const first=read(false),last=read(true);
    let eyes=0,torso=0,changed=0,empty=0,edge=0,brightest=0;
    for(let i=0;i<first.length;i+=4){
      const lum=(first[i]+2*first[i+1]+first[i+2]-last[i]-2*last[i+1]-last[i+2])/4;
      if(first[i+3]===0&&last[i+3]>0)empty++;
      if(first[i+3]!==last[i+3])edge++;
      if(first[i+3]===255)brightest=Math.max(brightest,-lum);
      if(lum<1)continue;
      const x=(i/4%w+.5)*rect.width/w+rect.left-cx;
      const y=(h-Math.floor(i/(4*w))-.5)*rect.height/h+rect.top-cy;
      if(Math.abs(x)<108&&y>-32&&y<40)eyes++;
      if(y>190&&y<610)torso++;
      changed++;
    }
    snapshots.push({yaw,eyes,torso,changed,empty,edge,brightest});
  }
  return {snapshots,samples:a.templeSamples??0,stencil:a.stencilBits,
          associated:g.getContextAttributes().premultipliedAlpha,error:g.getError()};
}
