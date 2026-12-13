from preview import *
measure="""([mode,sel])=>{
 const v=avatar,s=v.stage,rect=v.canvas.getBoundingClientRect(),h=rect.height;
 s.settings.hold=false;s.settings.idle=false;s.quiet=true;
 v.autoHand=mode==='hands';
 const fit=[],cfg=[];
 for(const name of Object.keys(DailyMotion.catalog)){
   v.applyCameraMode(mode,true);
   const side=sel;
   s.settings.side=side;
   for(let n=0;n<55;n++)v.updateSimulation(1/60);
   s.gesture(name,side);
   let ox=0,oy=0,cnt=0,mx=0,my=0,ux=0,uy=0;
   for(let i=0;i<310&&s.action;i++){
     const st=v.updateSimulation(1/60),z=v.cam.zoom*h/1536;
     for(const a of Object.values(s.arms)){
       if(mode==='hands'&&a.side!==side)continue;
       for(const u of [1,1.77]){
         const x=a.W[0]+u*(a.palm[0]-a.W[0])+s.shift[0]-512;
         const y=a.W[1]+u*(a.palm[1]-a.W[1])+s.shift[1]-768;
         const xp=x*z+v.cam.x*h,yp=y*z-v.cam.y*h;
         ox=Math.max(ox,Math.abs(xp)-rect.width/2+z*43);
         oy=Math.max(oy,Math.abs(yp)-h/2+z*42);
         mx=Math.max(mx,Math.abs(x));my=Math.max(my,Math.abs(y));
         ux=Math.min(ux,x);uy=Math.min(uy,y+768);
       }
     }
   }
   if(ox>0||oy>0)fit.push([name,Math.round(ox),Math.round(oy)])
   cfg.push([name,Math.round(mx),Math.round(uy)])
 }
 return [fit,cfg]
}"""
