// A fully shaded neck must still show through a partially covered collar
// sample. Check the compositing equation in the actual WebGL framebuffer.
()=>{
  probe.freeze();
  const a=avatar,g=a.gl,c=a.canvas,cfg=a.currentChar;
  const collar=cfg.garmentRig.collar, zoom=3.55;
  Object.assign(a.cam,{zoom,x:(.5-collar.x)*cfg.aspect*zoom,y:(collar.y-.5)*zoom});
  Object.assign(a.camTarget,a.cam);
  const w=400,h=224;
  const draws=(faceX,ids)=>{
    for(const l of a.layers)l.visible=ids.includes(l.id);
    probe.frame({faceX});
    const pixels=new Uint8Array(w*h*4);
    g.readPixels((c.width-w)>>1,(c.height-h)>>1,w,h,g.RGBA,g.UNSIGNED_BYTE,pixels);
    return pixels;
  };
  const rows=[];
  for(const yaw of [-22,0,22]){
    const below=draws(yaw,['neck','head_base']);
    const over=draws(yaw,['body_base']);
    const full=draws(yaw,['neck','body_base','head_base']);
    const face=draws(yaw,['head_base']);
    let count=0,bright=0,peak=0;
    for(let k=0;k<below.length;k+=4){
      if(face[k+3] || below[k+3]!==255 || over[k+3]===0 || over[k+3]>=185)continue;
      if(below[k]<132||below[k]>239||below[k+1]<85||below[k+1]>186)continue;
      count++;
      for(let i=0;i<3;i++){
        const predicted=over[k+i]+below[k+i]*(1-over[k+3]/255);
        const delta=full[k+i]-predicted;
        if(delta>5)bright++;
        peak=Math.max(peak,Math.abs(delta));
      }
    }
    rows.push({yaw,count,bright,peak});
  }
  return {rows,error:g.getError()};
}
