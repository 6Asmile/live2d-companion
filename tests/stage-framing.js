/* Compare registered material points and visible pixels in camera space. */
(mode)=>{
  const v=avatar,c=v.canvas,gl=v.gl;
  v.loop=()=>{};v.cancelInteraction();v.params.wind=0;
  Object.assign(v.toggles,{breathing:false,autoBlink:false,dragFollow:false});
  v.currentChar.idleMotionScale=0;
  v.applyCameraMode(mode,true);
  for(const key of ['faceX','faceY','faceZ','bodyX','bodyZ','gazeX','gazeY']){
    v.manualOverride.add(key);
    v.params[key]=0;
  }
  v.resize();v.applyCameraMode(mode,true);
  for(let i=0;i<24;i++)v.updateSimulation(1/60);
  v.render(v.updateSimulation(1/60));
  const {width:w,height:h,x,y}=c.getBoundingClientRect(),W=c.width,H=c.height;
  const material=(name,u,z)=>{
    const l=v.layers.find(l=>l.id===name),[l0,t0,r0,b0]=l.bbox;
    const {cols,rows,deformedPos:p}=l.mesh;
    const i=Math.round((u-l0)*cols/(r0-l0)),j=Math.round((z-t0)*rows/(b0-t0)),k=(j*(cols+1)+i)*2;
    return [x+w*.5+h*(v.cam.x+v.charPos.x)+(p[k]-.5)*v.cam.zoom*h*2/3,
      y+h*(.5-v.cam.y-v.charPos.y)+(p[k+1]-.5)*v.cam.zoom*h];
  };
  const anchors={forehead:material('head_base',.5,.26),collar:material('neck',.5,.415),buckle:material('body_base',.5,.75)};
  const image=new Uint8Array(W*H*4);
  gl.readPixels(0,0,W,H,gl.RGBA,gl.UNSIGNED_BYTE,image);
  let x0=W,y0=H,x1=0,y1=0;
  for(let row=0;row<H;row++)for(let col=0;col<W;col++){
    if(image[(row*W+col)*4+3]<35)continue;
    x0=Math.min(x0,col);y0=Math.min(y0,H-row-1);x1=Math.max(x1,col);y1=Math.max(y1,H-row-1);
  }
  const chat=document.querySelector('#companion-chat').getBoundingClientRect();
  const consoleBox=document.getElementById('dance-console')?.getBoundingClientRect();
  const bottom=Math.min(y+h,chat.width>w*.78&&chat.x<x+w*.4?chat.y:Infinity,consoleBox?.height?consoleBox.y:Infinity);
  const margin=[x0/W,y0/H,1-(1+x1)/W,(bottom-y)/h-(1+y1)/H];
  const points={},failures=[];
  if(v.stage&&mode!=='bust'){
    for(const side of ['L','R'])for(const part of ['hand','shoe']){
      try{points[side+' '+part]=stageProbe.locate(side,part);}catch(e){failures.push(e.message);}
    }
  }
  const px=n=>Number(n.toFixed(4));
  return {cam:v.cam,anchors,canvas:[w,h],image:[x0,y0,x1,y1],margin:margin.map(px),bottom,
    points,failures,glError:gl.getError(),overflow:document.body.scrollWidth>innerWidth+1};
}
