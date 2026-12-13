/* A deterministic, rig-independent 3D rehearsal solver. The caller supplies time in beats. */
(function(global) {
"use strict";
const PI=Math.PI,rad=PI/180,sin=Math.sin,cos=Math.cos,clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const add=(a,b)=>a.map((x,i)=>x+b[i]),sub=(a,b)=>a.map((x,i)=>x-b[i]),scale=(a,k)=>a.map(x=>x*k);
const dot=(a,b)=>a.reduce((t,x,i)=>t+x*b[i],0),len=a=>Math.hypot(...a),unit=a=>scale(a,1/Math.max(1e-8,len(a)));
const mix=(a,b,t)=>a.map((x,i)=>x+(b[i]-x)*t),ease=x=>.5-.5*cos(PI*clamp(x,0,1));
const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a];
const rotY=([x,y,z],a)=>[x*cos(a)+z*sin(a),y,z*cos(a)-x*sin(a)];
const rotZ=([x,y,z],a)=>[x*cos(a)-y*sin(a),y*cos(a)+x*sin(a),z];
const rotX=([x,y,z],a)=>[x,y*cos(a)-z*sin(a),z*cos(a)+y*sin(a)];
const ids=['L','R'];
// Local orthonormal frame perpendicular to a forward-facing 3D direction.
// Its orientation stays continuous as the wrist passes the shoulder in screen space.
function planeBasis(axis){
 const n=rotX(unit(axis),.168),[x,y,z]=n,k=1/Math.max(.00001,1+z);
 const h=rotX([1-x*x*k,-x*y*k,-x],-.168);
 const v=rotX([-x*y*k,1-y*y*k,-y],-.168);
 return [h,v,unit(axis)];
}
function carry(v,from,to){
 return add(add(scale(to[0],dot(v,from[0])),scale(to[1],dot(v,from[1]))),scale(to[2],dot(v,from[2])));
}
function knee(hip,ankle,up,a,b){
 const q=sub(ankle,hip),d=len(q),nx=unit(q),plane=unit(sub(up,scale(nx,dot(up,nx))));
 const along=(d*d+a*a-b*b)/(2*d),height=Math.sqrt(Math.max(0,a*a-along*along));
 return add(hip,add(scale(nx,along),scale(plane,height)));
}
function compile(data,idx) {
 const rig=data.rig,track=data.tracks[idx],entries=track.phrases.flatMap(p=>p.counts),n=entries.length;
 const feet=[data.initialFeetCm.map(([x,z])=>[x/100,rig.ankle,z/100])];
 for(const {step} of entries){
   let after=[...feet[feet.length-1]];
   if(step)after[ids.indexOf(step[0])]=[step[1]/100,rig.ankle,step[2]/100];
   feet.push(after);
 }
 const idle=track.startPose || {step:null,arms:track.id==='fan'?['petal','fan']:['waist','rise'],yaw:track.id==='fan'?-12:12,dip:3};
 const row=i=>i<0?idle:entries[Math.min(i,n-1)];
 // The hand keys arrive in the second half of each beat. Cubic interpolation
 // preserves extrema without introducing artificial stops at every sample.
 function interp(t,get){
   let i=Math.floor(t),u=t-i;
   const [p,a,b,q]=[-1,0,1,2].map(k=>get(row(i+k)));
   const slope=(m,n)=>m*n<=0?0:2*m*n/(m+n);
   return a+(b-a)*u*u*(3-2*u)+u*(1-u)*((1-u)*slope(a-p,b-a)-u*slope(b-a,q-b));
 }
 function support(i){const f=row(i).step;return (!f||i>=n) ? .5 : (f[0]==='L' ? .86 : .14);}
 function pose(time,control=null) {
  const t=clamp(time,0,n),i=Math.min(n-1,Math.floor(t+1e-9)),u=Math.max(0,t-i),key=entries[i],swing=key.step,
   part=Math.floor(i/8),fan=track.id==='fan',energy=track.armsOnly?0:ease(t/.8)*ease((n-t)/.9),
   phase=PI*2*t,impulse=sin(phase-1.3),groove=energy*(fan?.009:.013),weightShift=energy*(fan?.011:.016)*sin(PI*t-1);
  let frac=ease((u-.16)/.66);
  const solo=swing&&u>.16&&u<.82;
  const feetNow=feet[i].map((v,k)=>{
    const moving=swing&&swing[0]===ids[k];
    const p=moving?mix(v,feet[i+1][k],frac):v.slice();
    const lift=moving?swing[3]/100*sin(PI*frac):0;
    p[1]+=lift;
    return {p,plant:!(moving&&solo),lift};
  });
  const w0=support(i),rawWeight=u<.5?support(i-1)+(w0-support(i-1))*ease((u+.39)/.77):
   w0+(support(i+1)-w0)*ease((u-.61)/.77);
  const w=.5+(rawWeight-.5)*ease(t/.24)*ease((n-t)/.24);
  const centroid=mix(feetNow[0].p,feetNow[1].p,w);
  const yaw=rad*interp(t-.60,a=>a.yaw),yawHip=rad*interp(t-.36,a=>a.yaw)*.59;
  const bend=interp(t-.78,a=>a.dip)/100;
  const bow=ease((t-61.2)/1.6)*ease((64-t)/1.1);
  const hipTilt=rad*((w-.5)*7+1.7*sin(PI*t)*energy),lean=rad*(-(w-.5)*8+2.5*sin(PI*t-.7)*energy);
  const chestTilt=lean+.029*sin(PI*t+.5)*energy;
  const core=[centroid[0]+weightShift,.918-bend+groove*impulse,centroid[2]-.037];
  const offsets=[-1,1].map(sign=>rotY(rotZ([sign*rig.hipHalf,0,0],hipTilt),yawHip));
  for(let k=0;k<2;k++){
   const p=feetNow[k].p,q=add(core,offsets[k]),r2=(p[0]-q[0])**2+(p[2]-q[2])**2;
   core[1]=Math.min(core[1],p[1]-offsets[k][1]+Math.sqrt(Math.max(0,(rig.thigh+rig.shin-.004)**2-r2)));
  }
  const pitch=(.033+bow*.30+groove*impulse);
  const T=p=>rotY(rotZ(rotX(p,pitch),chestTilt),yaw);
  const waist=add(core,T([0,.138,0])),chest=add(waist,T([0,.325,.002])),
        neck=add(chest,T([0,.101,0])),head=add(neck,T([0,.111,0]));
  const look=rotY(rotX([0,0,1],pitch-.055+groove*impulse*2),rad*interp(t-.27,a=>a.yaw)*1.24);
  const limbs=ids.map((id,k)=>{
   const sign=k?1:-1,hip=add(core,offsets[k]),{p:ankle,plant,lift}=feetNow[k];
   const footYaw=sign*.13+lift*yawHip*2;
   const footDir=rotY(rotX([0,0,1],Math.min(.28,lift*1.4)),footYaw);
   const heel=add(ankle,rotY([0,-rig.ankle+.021,-.036],footYaw));
   const toe=add(add(ankle,[0,-rig.ankle+.019,0]),scale(footDir,.153));
   const mid=knee(hip,ankle,rotY([sign*.13,0,1],yawHip),rig.thigh,rig.shin);
   const times=[.49,.54,.59,.56,.75,.80,.85];
   const par=times.map((v,h)=>interp(t-v-(k?.018:-.018),r=>{
    const key=r.arms[k],base=data.arms[key][h];
    // Stagger the palms in depth when the two wrists cross in front.
    if(h===3 && ['bow','closed','chest','heart','hold','down'].includes(key)){
      return base-(k?31:3);
    }
    return base;
   }));
   let [alpha,phi,beta,plane,flex,roll,spread]=par.map((q,h)=>h===6?q:q*rad);
   const wristFlutter=energy*(fan?.15:.052)*sin(phase+sign*.95)*spread;
   const shoulder=add(chest,T([sign*rig.shoulderHalf,.032*(1-cos(alpha))*.5,0]));
   const upper=[sign*sin(alpha)*cos(phi),-cos(alpha)*cos(phi),sin(phi)];
   const tangent=[sign*cos(alpha),sin(alpha),0],front=[-sign*sin(alpha)*sin(phi),cos(alpha)*sin(phi),cos(phi)];
   const axis=add(scale(tangent,cos(plane)),scale(front,sin(plane)));
   const bendDir=b=>T(add(scale(upper,cos(b)),scale(axis,sin(b))));
   let elbow=add(shoulder,scale(T(upper),rig.upper));
   let wrist=add(elbow,scale(bendDir(beta),rig.fore));
   let handAxis=bendDir(beta+flex+wristFlutter);
   const grab=control?.[id];
   let carryHand=v=>v;
   if(grab&&grab.strength>0){
    const [sx,sy]=rotX(shoulder,.168);
    // Keep the wrist in front of the torso. Invert the exact stage axes.
    const dx=clamp((grab.x-sx)*sign,-.245,.535)*sign,dy=clamp(grab.y-sy,-.55,.55);
    const radius=Math.hypot(dx,dy),spanMax=rig.upper+rig.fore-.008;
    const depth=.057+.202*ease(1-radius/.53);
    let delta=rotX([dx,dy,depth],-.168);
    if(len(delta)>spanMax)delta=scale(unit(delta),spanMax);
    const amount=grab.strength,restArm=sub(wrist,shoulder),baseElbow=sub(elbow,shoulder);
    // The return path goes around the shoulder in depth. A line through
    // the shoulder can be shorter than the difference in bone lengths.
    let blend=rotX(mix(restArm,delta,amount),.168);
    const gap=len(sub(delta,restArm));
    blend[2]+=4*amount*(1-amount)*.197*ease(gap/.70);
    const planar=Math.hypot(blend[0],blend[1]);
    if(planar<.178)blend[2]=Math.max(blend[2],Math.sqrt(.178**2-planar**2));
    const reachable=Math.max(spanMax,len(restArm))*(1-amount)+spanMax*amount;
    if(len(blend)>reachable)blend=scale(unit(blend),reachable);
    const next=rotX(blend,-.168);
    wrist=add(shoulder,next);
    const oldBasis=planeBasis(restArm),newBasis=planeBasis(next);
    const start=Math.atan2(dot(oldBasis[1],baseElbow),sign*dot(oldBasis[0],baseElbow));
    const goal=-.79,arc=Math.atan2(sin(goal-start),cos(goal-start)),angle=start+arc*amount;
    const pole=add(scale(newBasis[0],sign*cos(angle)),scale(newBasis[1],sin(angle)));
    elbow=knee(shoulder,wrist,pole,rig.upper,rig.fore);
    const a0=planeBasis(bendDir(beta)),a1=planeBasis(sub(wrist,elbow));
    carryHand=v=>carry(v,a0,a1);
    handAxis=unit(carryHand(handAxis));
    spread+=(.94-spread)*amount;
   }
   const palm=add(wrist,scale(handAxis,rig.palm));
   const baseSide=carryHand(T(add(scale(tangent,-sin(plane)),scale(front,cos(plane)))));
   const a=roll+.9+sign*wristFlutter;
   let span=unit(add(scale(baseSide,cos(a)),scale(cross(handAxis,baseSide),sin(a)*sign)));
   const normal=unit(cross(handAxis,span));
   const digits=[-.047,-.027,-.009,.009,.027].map((d,m)=>{
    const thumb=m===0,root=add(mix(wrist,palm,thumb?.38:1),scale(span,thumb?-.023:d));
    const l=[.057,.069,.076,.07,.056][m];
    const diverge=(thumb?-.72:d*(2+8*spread));
    const curl=(1-spread)*(thumb?.47:1.1);
    let finger=[root];
    for(let j=0;j<3;j++){
     const dir=unit(add(add(scale(handAxis,cos(curl*(j+.45))),scale(normal,sin(curl*(j+.45)))),scale(span,diverge)));
     finger.push(add(finger[j],scale(dir,l*[.46,.32,.22][j])));
    }
    return finger;
   });
   return {id,hip,knee:mid,ankle,heel,toe,plant,lift,shoulder,elbow,wrist,palm,digits,spread};
  });
  return {t,part,beat:i,sub:u,limbs,core,waist,chest,neck,head,look,yaw,weightR:w,phrase:track.phrases[part]};
 }
 return {pose,entries,feet,track};
}
const api={compile,add,sub,unit,len,scale,mix,cross,rotY,rotX};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else global.SoloStudy=api;
})(globalThis);
