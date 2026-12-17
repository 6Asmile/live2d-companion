/* Arm coordinates are in the original 1024 x 1536 artboard, +Z towards the eye.
 * L/R denote screen sides at the frontal rest pose. Length tests use XYZ,
 * including the depth that a foreshortened sleeve loses in projection. */
((root) => {
  'use strict';
  const pi=Math.PI, rad=pi/180, {sin,cos,hypot,atan2}=Math;
  const clamp=(n,a=0,b=1)=>Math.min(b,Math.max(a,n));
  const fade=t=>clamp(t)**2*(3-2*clamp(t));
  const lerp=(a,b,t)=>a+(b-a)*t;
  const arc=(a,b)=>atan2(sin(b-a),cos(b-a));
  const aim=(a,b,t)=>a+arc(a,b)*t;
  const delta=(a,b)=>a.map((x,i)=>x-b[i]);
  const mix=(a,b,t)=>a.map((x,i)=>lerp(x,b[i],t));
  const dot=(a,b)=>a.reduce((v,q,i)=>v+q*b[i],0);
  const unit=d=>d.map(x=>x/Math.max(.000001,hypot(...d)));
  const project=(v,n)=>v.map((x,i)=>x-n[i]*dot(v,n));
  
  const extend=(p,d,n)=>p.map((x,i)=>x+n*d[i]);
  const names=['wave','present','hand_to_heart','open_arms'];
  const duration=[2.10,2.28,2.46,2.62];
  const direction=(angle,z)=>[sin(angle)*cos(z),cos(angle)*cos(z),sin(z)];

  // Solve in 3D, including the depth of the elbow. The pole is defined in a
  // continuous orthonormal frame perpendicular to the wrist. Casting a ray
  // through the shoulder therefore never swaps inside/outside elbow branches.
  function solve(shoulder,goal,upper,fore,sign,bend=-.68){
    let d=delta(goal,shoulder);
    const radius=hypot(d[0],d[1]);
    d[2]=Math.max(d[2],72+226*fade(1-radius/(upper+fore)));
    const axis=unit(d), reach=clamp(hypot(...d),Math.abs(upper-fore)+1,upper+fore-4);
    const [x,y,z]=axis,k=1/(1+z);
    const h=[1-x*x*k,-x*y*k,-x],v=[-x*y*k,1-y*y*k,-y];
    const pole=h.map((f,i)=>f*sign*cos(bend)-v[i]*sin(bend));
    const along=(upper*upper-fore*fore+reach*reach)/(2*reach);
    const height=Math.sqrt(Math.max(0,upper*upper-along*along));
    const elbow=extend(extend(shoulder,axis,along),pole,height);
    return {elbow,wrist:extend(shoulder,axis,reach)};
  }
  // A spherical blend avoids shortening either bone when replacing a gesture.
  function turn(a,b,t,side){
    if(t<=0)return a;
    if(t>=1)return b;
    const theta=Math.acos(clamp(dot(a,b),-1,1));
    if(theta<.002)return unit(mix(a,b,t));
    let guide=project(b,a);
    if(hypot(...guide)<.0001)guide=project([side,0,.4],a);
    const p=unit(guide);
    return a.map((x,i)=>x*cos(t*theta)+p[i]*sin(t*theta));
  }
  function rotate(d,theta){return [d[0]*cos(theta)-d[1]*sin(theta),d[0]*sin(theta)+d[1]*cos(theta),d[2]];}
  function poseFor(name,time,id,side,rest){
    const hand=id===side, lead=hand?0:.085, t=time-lead;
    let a=rest[0],b=rest[1],g=b-6,z1=0,z2=0,shape='back',spread=0,raise=0;
    const span=(s,p,f,e)=>fade((t-s)/(p-s))*fade((e-t)/(e-f));
    if(name==='wave'&&hand){
      const upper=span(.085,.56,1.47,2.1),lower=span(.17,.55,1.45,1.97);
      const wrist=span(.22,.58,1.52,1.94),p=(t-.54)*2*pi/.455;
      const flourish=span(.39,.55,1.32,1.55);
      a=lerp(a,60+3.5*sin(p*.5),upper)-4*span(0,.10,.13,.25);
      b=lerp(b,176,lower)+flourish*(10*sin(p)-1.4*sin(2*p));
      g=b+lerp(-6,5,wrist)+flourish*(18*sin(p-.7)-2.7*cos(2*p));
      z1=9*upper; z2=14*lower; raise=17*upper;
      spread=wrist;
      shape=t<.17?'hold':wrist<.09?'back':wrist<.61?'angle':'open';
    }else if(name==='present'&&hand){
      const u=span(.04,.63,1.57,2.24),v=span(.12,.73,1.57,2.11);
      a=lerp(a,32,u);b=lerp(b,115,v);
      // The angled-palm painting already has a bend at the knuckles.
      // Supinate into the hold before lowering the forearm.
      g=b-6+v*(10+4*sin(4*t-.5))-9*span(1.06,1.18,1.52,1.70);
      z1=12*u;z2=36*v;raise=6*u;spread=.64*v;
      shape=v<.14?'back':v<.58?'relax':t>1.16&&t<1.53?'point':'angle';
    }else if(name==='hand_to_heart'&&hand){
      const u=span(.08,.60,1.63,2.42),v=span(.13,.73,1.69,2.27);
      a=lerp(a,17,u)+12*span(.08,.28,.29,.62);
      b=lerp(b,-131,v);g=b-4+14*v;
      z1=13*u;z2=23*v+24*Math.sin(pi*v);raise=7*u;
      shape=v>.35?'back':v>.1?'relax':'back';spread=.23*v;
    }else if(name==='open_arms'){
      const u=span(.04,.99,1.72,2.46),v=span(.08,.93,1.69,2.29);
      a=lerp(a,hand?74:64,u);b=lerp(b,hand?96:84,v)+13*sin(pi*v);
      g=b+14*v-6+6*sin(t*6)*v;z1=4*u;z2=14*v+22*sin(pi*v);
      shape=v<.13?'back':v<.52?'angle':'open';spread=.86*v;raise=12*u;
    }else {
      a+=4*span(.1,.6,1.47,2);
      b+=5*span(.2,.7,1.52,2.05);
      g=b-5;
    }
    return {a,b,g,z1,z2,shape,spread,raise};
  }
  // Projecting a forearm that points at the lens makes atan2 unstable.
  // Fit an unwrapped direction through those intervals. Precomputing in beat
  // space makes a seek, a slow rehearsal and normal playback deterministic.
  const poses={
    rest:'back',low:'back',side:'open',rise:'open',star:'open',scoop:'angle',
    wave:'open',hi:'open',frame:'angle',closed:'hold',heart:'back',chest:'back',
    waist:'relax',give:'angle',down:'back',diagonal:'open',fan:'open',
    petal:'open',tip:'point',arc:'open',reach:'open',bend:'relax',palm:'open',
    float:'open',bow:'back',hold:'angle'
  };
  function projectTrack(compiled){
    const steps=24,count=compiled.entries.length*steps+1;
    const curves=[[],[]],armKey=(i,t)=>{
      const index=clamp(Math.floor(t-.255),0,compiled.entries.length-1);
      return compiled.entries[index].arms[i];
    };
    for(let k=0;k<count;k++){
      const t=k/steps;
      const p=compiled.pose(t);
      for(let i=0;i<2;i++){
        const {elbow,wrist,palm}=p.limbs[i];
        const f=unit(delta(wrist,elbow)),hand=unit(delta(palm,wrist));
        const r=hypot(f[0],f[1]),h=hypot(hand[0],hand[1]);
        const angle=atan2(f[0],-f[1]);
        const curl=clamp(arc(angle,atan2(hand[0],-hand[1])),-.82,.82)*fade(h/.52)*fade(r/.52);
        curves[i].push({angle,r,curl});
      }
    }
    for(const curve of curves){
      let start=0;
      while(start<count){
        const a=curve[start];
        if(start>0)a.angle=aim(curve[start-1].angle,a.angle,1);
        let end=start+1;
        while(end<count-1&&curve[end].r<.425)end++;
        if(end<count&&end>start+1){
          const endAngle=aim(a.angle,curve[end].angle,1);
          for(let k=start+1;k<end;k++)curve[k].angle=lerp(a.angle,endAngle,(k-start)/(end-start));
        }
        start=end;
      }
      const kernel=[1,2,3,4,5,4,3,2,1];
      for(let k=0;k<count;k++){
        const a=curve[k];
        let angle=0,curl=0;
        for(let j=-4;j<=4;j++){
          const q=curve[clamp(k+j,0,count-1)];
          angle+=q.angle*kernel[j+4]/25;curl+=q.curl*kernel[j+4]/25;
        }
        const influence=.14+.86*fade((.72-a.r)/.45);
        a.smooth=lerp(a.angle,angle,influence);
        a.flex=lerp(a.curl,curl,.78);
      }
    }
    return (i,t)=>{
      const curve=curves[i],k=clamp(t*steps,0,count-1);
      const a=curve[Math.floor(k)],b=curve[Math.ceil(k)],u=k-Math.floor(k);
      const angle=lerp(a.smooth,b.smooth,u);
      return {angle,flex:lerp(a.flex,b.flex,u),shape:poses[armKey(i,t)]||'back'};
    };
  }
  function elliptic(vector,angle,min){
    const z=clamp(vector[2],-Math.sqrt(1-min*min),Math.sqrt(1-min*min));
    return direction(angle,Math.asin(z));
  }
  class Arm {
    constructor(side,art){
      this.side=side;this.sign=side==='L'?-1:1;this.art=art;
      const {shoulder:s,elbow:e,wrist:w}=art;
      const U=delta(e,s),F=delta(w,e);
      this.length=[hypot(...U),hypot(...F)];
      this.rest=[atan2(U[0]*this.sign,U[1]),atan2(F[0]*this.sign,F[1])];
      this.S=[...s,0];this.E=[...e,0];this.W=[...w,0];
      this.alpha=this.sign*this.rest[0];this.beta=this.sign*this.rest[1];this.gamma=this.beta;
      this.drag=0; this.cuff=0; this.swing=0; this.shape='back';this.spread=0;this.grip=null;
      this.fingers=0;this.fadeAge=1;this.front=false;
    }
    press(contact){
      this.grip={contact,start:[...this.W],position:[...this.W],dragging:false};
      if(this.control)this.grip.anchor=root.ArmControl.gripPoint(this,contact);
    }
    release(){
      if(!this.grip)return;
      if(!this.grip.dragging){this.grip=null;return;}
      if(this.control){this.control.aim=0;this.interrupt();}
      this.releasePose={a:[...this.u],b:[...this.f],g:this.gamma,shape:this.shape};
      this.grip=null;this.fadeAge=0;this.drag=0;
    }
    step(dt,st,stage,limb){
      const {sign:s,side:id,rest,art}=this;
      const {action,danceWeight:w,quiet}=stage;
      const theta=st.bodyZ*.45;
      const scale=quiet?.28:1,t=st.time;
      const daily=stage.daily&&!w;
      const source=poseFor(action?.t>=0?action.name:null,action?.t||0,id,action?.side,rest.map(a=>a/rad));
      const arm=daily?root.DailyMotion.posture(stage,id,source,rest.map(a=>a/rad),t,quiet):source;
      const follow=stage.speaking&&!action&&!w?1:0;
      const restSway=(1.4*sin(t*1.74+s*.63)+.4*sin(t*2.9-s)+follow*(2+2*sin(t*4.4+s)))*scale;
      // A planted fingertip already moves with the skull and the hair guide.
      // Fade only the idle wrist sway while the elbow completes its approach.
      const factor=daily?.42*(1-(arm.fold?.progress||0)):action?1-.85*action.weight:1;
      // A compact half-length gesture sweeps forward, keeping a bent elbow
      // instead of sliding a straight arm horizontally out of the portrait.
      const close=stage.viewer.cameraMode==='bust'&&action?1:0;
      if(!daily&&close&&action.weight){
        const k=action.weight;
        if(action.name==='wave'&&action.side===id){
          arm.a-=9*k;
          arm.z1+=14*k;
          arm.z2+=k*(8+39*sin(pi*clamp((arm.b-17)/159)));
          arm.g-=3*k;
        }else if(action.name==='present'&&action.side===id){
          arm.z1+=17*k;arm.z2+=23*k;
          arm.a-=9*k;
        }else if(action.name==='open_arms'){
          arm.a-=19*k;arm.z1+=35*k;
          arm.z2+=37*k;
        }
      }
      let a=direction((arm.a+factor*restSway)*rad*s,arm.z1*rad);
      let b=direction((arm.b+factor*(1.63*restSway+1.4*sin(t*1.4+s*.9)))*rad*s,arm.z2*rad);
      let g=(arm.g+factor*(2.3*restSway+2.4*sin(t*1.48-s)))*rad*s;
      let raise=arm.raise,shape=arm.shape,spread=arm.spread;
      if(limb&&w>0){
        const dir=(p,q)=>unit([q[0]-p[0],p[1]-q[1],q[2]-p[2]]);
        const upper=dir(limb.shoulder,limb.elbow),fore=dir(limb.elbow,limb.wrist);
        const q=stage.motion.projected(id==='L'?0:1,stage.motion.pose.t);
        const visible=elliptic(fore,q.angle,.32);
        a=turn(a,upper,w,s);b=turn(b,visible,w,s);
        g=aim(g,q.angle+q.flex,w);
        raise=lerp(raise,Math.max(0,-upper[1])*22,w);spread=lerp(spread,limb.spread,w);
        if(w>.48)shape=q.shape;
        if(stage.cue){
          const wave=stage.cueLift*s,turn=stage.cueTwist;
          a=rotate(a,(id==='R'?-.082:.048)*turn);
          b=rotate(b,-.12*wave-.087*turn);
          g+=.29*wave+.13*turn;
          raise+=6*stage.accent+5*wave;
          if(stage.cue.phase===1&&stage.accent>.48)shape='back';
        }
      }
      const S=stage.body(art.shoulder);S[1]-=raise;
      S[2]=daily&&stage.stance?(514-art.shoulder[0])*stage.stance.sine:0;
      this.S=S;
      a=rotate(a,theta);b=rotate(b,theta);g-=theta;
      const grab=this.grip;
      if(daily){
        ({a,b,g,shape,spread}=root.ArmControl.apply(this,st,stage,dt,S,arm,a,b,g,shape,spread));
        this.fadeAge=Math.min(1,this.fadeAge+dt);
      }else if(grab){
        const c=grab.contact;
        if(c.phase==='drag'){
          if(!grab.dragging){grab.dragging=true;stage.viewer.performancePlayer?.pauseForHand();}
          const target=[grab.start[0]+c.dx*1024,grab.start[1]+c.dy*1536,96];
          grab.position=mix(grab.position,target,1-Math.exp(-dt*34));
          this.drag=1-(1-this.drag)*Math.exp(-dt*39);
          const {elbow,wrist}=solve(S,grab.position,...this.length,s);
          const next=unit(delta(wrist,elbow));
          a=turn(a,unit(delta(elbow,S)),this.drag,s);b=turn(b,next,this.drag,s);
          g=aim(g,atan2(next[0],next[1])-.12*s,this.drag);
          shape='open';spread=.92;
        }else {
          shape=c.elapsed>.095?'hold':'relax';
          g-=s*.23*c.weight;
        }
      }else if(this.fadeAge<.56&&this.releasePose){
        this.fadeAge+=dt;
        const u=fade(this.fadeAge/.56);
        a=turn(this.releasePose.a,a,u,s);b=turn(this.releasePose.b,b,u,s);
        g=aim(this.releasePose.g,g,u);
        if(u<.5)shape=this.releasePose.shape;
      }
      if(!daily&&this.switchFrom&&this.switchAge<.26){
        this.switchAge+=dt;
        const u=fade(this.switchAge/.26);
        a=turn(this.switchFrom.a,a,u,s);b=turn(this.switchFrom.b,b,u,s);g=aim(this.switchFrom.g,g,u);
        if(u<.4)shape=this.switchFrom.shape;
      }
      // Keep the visible wrist seated in the cuff during contact and blends.
      if(hypot(a[0],a[1])<.25)a=elliptic(a,atan2(a[0],a[1]),.25);
      if(hypot(b[0],b[1])<.27)b=elliptic(b,atan2(b[0],b[1]),.27);
      this.u=a;this.f=b;
      this.E=extend(S,a,this.length[0]);this.W=extend(this.E,b,this.length[1]);
      const lastB=this.beta;
      this.alpha=atan2(a[0],a[1]);this.beta=atan2(b[0],b[1]);this.gamma=g;
      if(this.templeGoal){
        const [side,length]=this.fingerPad;
        const x=this.W[0]+sin(g)*length+s*side*cos(g);
        const y=this.W[1]+cos(g)*length-s*side*sin(g);
        this.templeDistance=hypot(x-this.templeGoal[0],y-this.templeGoal[1]);
      }else this.templeDistance=Infinity;
      this.uScale=Math.max(.25,hypot(a[0],a[1]));
      this.fScale=Math.max(.27,hypot(b[0],b[1]));
      this.shape=shape;this.spread=spread;
      if(grab?.anchor&&!grab.contact.local&&daily){
        const c=grab.contact,k=grab.anchor;
        c.liveU=c.grabU+(S[0]+a[0]*k.u+b[0]*k.f-k.x)/1024;
        c.liveV=c.grabV+(S[1]+a[1]*k.u+b[1]*k.f-k.y)/1536;
      }else if(grab){
        grab.contact.liveU=(this.W[0]+sin(this.gamma)*77)/1024;
        grab.contact.liveV=(this.W[1]+cos(this.gamma)*77)/1536;
      }
      this.fingers=lerp(this.fingers,spread,1-Math.exp(-dt*18));
      if(daily&&root.DailyDigits)root.DailyDigits.follow(this,dt,stage,st.time||0);
      const jump=clamp(arc(lastB,this.beta),-.40,.40);
      this.swing=clamp((this.swing+jump*.9)*Math.exp(-dt*12),-.32,.32);
      this.cuff=lerp(this.cuff,this.swing,1-Math.exp(-dt*24));
      this.front=Boolean(grab||this.fadeAge<.54||this.W[2]>45||this.W[1]<this.S[1]+220);
      this.palm=extend(this.W,direction(this.gamma,0),96*(this.handDepth||1));
      if(daily){
        this.front=Boolean(this.grip||this.fadeAge<.42||this.W[2]>100||this.W[1]<this.S[1]+340||this.W[0]*s<this.S[0]*s);
        this.cap=frame(this.S,this.alpha,0,this.uScale);
        this.fore=frame(this.E,this.beta,0,this.fScale);
      }
      this.setTransforms();
    }
    setTransforms(){
      this.upp=frame(this.S,this.alpha,this.sign*this.rest[0],this.uScale);
      this.low=frame(this.E,this.beta,this.sign*this.rest[1],this.fScale);
      this.hand=frame(this.W,this.gamma,pi,this.handDepth||1);
    }
    interrupt(){
      if(!this.u)return;
      if(this.control){
        const {q,roll,lift,foldName}=this.control;
        // Capture anatomical angles before selecting a new gesture. A
        // partially completed transition can itself be interrupted.
        const sweep=Math.max(Math.abs(q[0]-this.rest[0]),Math.abs(arc(q[1],this.rest[1])));
        // A raised wrist is released through the front even if the lift
        // was entirely manual. Keep deliberately extended arms open.
        const inside=root.ArmControl.foldsIn(this);
        this.control.blend={q:q.slice(),roll,lift,inside,foldName,shape:this.shape,age:0,
          duration:.24+(inside?.57:.31)*clamp(sweep/3.25,0,1)};
        return;
      }
      this.switchFrom={a:[...this.u],b:[...this.f],g:this.gamma,shape:this.shape};this.switchAge=0;
    }
  }
  // Isotropic in the cross-section, foreshortened only along the bone.
  function frame(p,angle,bind,stretch){
    const a=cos(bind),b=sin(bind),c=cos(angle),d=sin(angle);
    return [p[0],p[1],a*c+b*d*stretch,-b*c+a*d*stretch,
                            -a*d+b*c*stretch,b*d+a*c*stretch];
  }
  const api={Arm,solve,frame,projectTrack,names,duration,fade,lerp,clamp,aim};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.ArmRig=api;
})(globalThis);

