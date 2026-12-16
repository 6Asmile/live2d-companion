/* Floor anchors live in art pixels, independent of the camera or body origin.
 * The virtual +Z axis and orthographic floor slope are shared by both legs. */
((root)=>{
  'use strict';
  const {cos,sin,hypot,atan2}=Math;
  const {frame,clamp,lerp,aim}=typeof module!=='undefined'&&module.exports?require('./arm-rig.js'):root.ArmRig;
  const CX=514, GROUND=2376, SOLE=175, SPAN=1060, HEIGHT=1310;
  const UPPER=578, LOWER=563;
  // Daily figure: a longer tailored inseam. Keep the same neutral
  // flexion, ankle clearance and shoe length as the original art.
  const classic=Object.freeze({upper:UPPER,lower:LOWER,ground:GROUND});
  const fit=Object.freeze({upper:618,lower:611,ground:GROUND+88});
  const diff=(a,b)=>a.map((x,i)=>x-b[i]),dot=(a,b)=>a.reduce((n,x,i)=>n+x*b[i],0);
  const normal=a=>a.map(x=>x/Math.max(.0001,hypot(...a)));
  function bend(hip,foot,axis,{upper,lower}=classic){
    const d=diff(foot,hip),len=hypot(...d),u=normal(d);
    const along=(len*len+upper**2-lower**2)/(2*len);
    const rise=Math.sqrt(Math.max(0,upper**2-along**2));
    const v=normal(axis.map((x,i)=>x-dot(u,axis)*u[i]));
    return hip.map((x,i)=>x+along*u[i]+rise*v[i]);
  }
  class Legs{
    constructor(){
      this.sides=[{id:'L',sign:-1},{id:'R',sign:1}];
      this.front='R';
      this.swing=this.velocity=this.last=this.tail=this.tailV=0;
      this.open=0;this.lean=0;
    }
    step(stage,st,dt){
      const w=stage.danceWeight, p=stage.motion?.pose;
      const shift=stage.shift;
      const daily=stage.daily&&!w?stage.locomotion.step(stage,st,dt):null;
      const size=daily?fit:classic;
      const {upper,lower,ground}=size,total=upper+lower-3;
      shift[0]=p?p.core[0]*SPAN*w:0;
      shift[1]=p?(.918-p.core[1])*HEIGHT*w:0;
      if(daily){shift[0]=daily.x;shift[1]=daily.y;}
      const yaw=daily?clamp(stage.locomotion.turn*.37+(stage.stance?.hip||0),-.44,.44):p?p.yaw*w*.59:0;
      this.lean=st.waistZ*.46;
      this.waist=stage.body([CX,1120]);
      let openness=0;
      for(let i=0;i<2;i++){
        const leg=this.sides[i],s=leg.sign,part=p?.limbs[i];
        const hip=stage.body([CX+s*115*cos(yaw),1268]);
        hip[0]+=st.waistX*9;
        hip[1]+=(part?(p.core[1]-part.hip[1])*w*HEIGHT:0)+s*st.waistZ*18;
        // Let the pelvis settle over the support leg. The ankle stays
        // anchored and the distance constraints place the relaxed knee.
        if(daily)hip[1]+=4.2*Math.max(0,-s*(stage.locomotion.pivot?.settled||0));
        hip[2]=part?(part.hip[2]-p.core[2])*w*SPAN:
          daily?-s*115*sin(yaw)*(stage.stance?.deep||0):0;
        leg.H=hip;
        const cue=leg.cue=daily?.[leg.id];
        const x=part?lerp(.12*s,part.ankle[0],w):.12*s;
        const z=cue?cue.z/SPAN:part?part.ankle[2]*w:0;
        leg.lift=cue?cue.lift:part?part.lift*w*HEIGHT:0;
        leg.plant=cue?leg.lift===0:!part||w<.0001||part.plant;
        leg.depth=z*SPAN;
        leg.perspective=daily?clamp(leg.depth/235,-1,1):0;
        const floor=ground+z*(daily?143:105);
        leg.floor=floor+SOLE;
        // Push off around the forefoot only while it is in contact.
        // An airborne foot rotates about the ankle instead of stretching.
        const push=cue?clamp(1-leg.lift/82):0;
        leg.heelLift=cue?Math.max(0,cue.tip)*39*push:0;
        const foot=[CX+x*SPAN+(cue?.x||0),floor-leg.lift-leg.heelLift,z*SPAN];
        leg.world=foot;
        // Solve minimum pelvic drop for both legs before placing either knee.
        const dx=foot[0]-shift[0]-hip[0],dz=foot[2]-(p?p.core[2]*w*SPAN:0)-hip[2];
        const reach=Math.sqrt(Math.max(0,total**2-dx*dx-dz*dz));
        shift[1]=Math.max(shift[1],foot[1]-hip[1]-reach);
      }
      for(const leg of this.sides){
        const {H,world,sign:s,lift}=leg;
        const A=leg.A=[world[0]-shift[0],world[1]-shift[1],world[2]-(p?p.core[2]*w*SPAN:0)];
        const cue=leg.cue;
        const pole=[s*(.045+w*.11+(cue?.pole||0))+sin(yaw)*.87,-.06,1];
        const K=leg.K=bend(H,A,pole,size);
        const thigh=diff(K,H),shin=diff(A,K);
        const alpha=atan2(thigh[0],thigh[1]),beta=atan2(shin[0],shin[1]);
        leg.alpha=alpha;leg.beta=beta;
        leg.thighScale=hypot(thigh[0],thigh[1])/upper;
        leg.thigh=frame(K,alpha,0,leg.thighScale*upper/476);
        leg.shin=frame(K,beta,0,hypot(shin[0],shin[1])/570);
        leg.knee=frame(K,aim(alpha,beta,.6),0,1);
        // During swing the toe trails the ankle, then squares up before contact.
        leg.roll=cue?clamp(cue.roll+clamp(lift/178)*(s*.035+beta*.19),-.30,.30):clamp(lift/166)*(s*.205+beta*.36);
        leg.yaw=clamp(cue?.yaw||0);
        leg.tip=cue?.tip||0;
        leg.ankleFlex=cue?.ankle||0;
        leg.shoe=frame(A,leg.roll,0,1);
        const h=clamp(lift/188),offset=s*8;
        const site=(x,y)=>[world[0]+x*cos(leg.roll)+y*sin(leg.roll),world[1]+y*cos(leg.roll)-x*sin(leg.roll),world[2]];
        leg.heel=site(-offset,SOLE-13);
        leg.ball=site(offset*.4,SOLE);
        leg.toe=site(offset,SOLE-2);
        if(cue){
          // Positive flex pivots at the ball, negative at the heel.
          const floor=leg.floor-lift;
          leg.heel[1]=floor-leg.heelLift*1.30;
          leg.ball[1]=floor-Math.max(0,-leg.tip)*18;
          leg.toe[1]=floor-Math.max(0,-leg.tip)*39;
          leg.toe[0]+=s*leg.yaw*123;leg.ball[0]+=s*leg.yaw*84;
        }
        leg.shadow=frame([A[0],leg.floor-shift[1]+1],0,0,1);
        leg.contactShade=lerp(.49,.13,h);
        leg.clearance=Math.max(0,s*(K[0]-H[0])*.41);
        openness=Math.max(openness,leg.clearance+lift*.31);
      }
      const [left,right]=this.sides,depth=right.depth-left.depth+(right.lift-left.lift)*.66;
      // Hysteresis avoids flicker where boots pass at the same depth.
      if(Math.abs(depth)>12)this.front=depth>0?'R':'L';
      const cloth=stage.viewer.rigOptions.cloth?clamp(st.pCloth*2.8,0,1.35):0;
      const rootX=shift[0]+this.waist[0];
      if(!this.last||stage.jump){this.last=rootX;this.swing=this.velocity=this.tail=this.tailV=0;}
      const dx=clamp(rootX-this.last,-78,78);
      this.last=rootX;
      const target=clamp(-dx/Math.max(dt,.005)*(daily?.142:.082),-165,165)*cloth;
      const n=Math.max(1,Math.ceil(dt*120)),h=dt/n;
      for(let i=0;i<n;i++){
        this.velocity+=((target-this.swing)*178-this.velocity*18)*h;
        this.swing+=this.velocity*h;
        this.tailV+=((this.swing*1.32-this.tail)*76-this.tailV*(daily?8.8:10.8))*h;
        this.tail+=this.tailV*h;
      }
      this.open=lerp(this.open,Math.min(106,openness),1-Math.exp(-dt*18));
    }
  }
  const api={Legs,bend,classic,fit,UPPER,LOWER,GROUND,SOLE,CX,SPAN,HEIGHT};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.LegRig=api;
})(globalThis);

