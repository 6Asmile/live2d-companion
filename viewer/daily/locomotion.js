/* Contact planner for the orthographic stage, in artwork space. Stored
   world foot targets are independent of camera panning and waist motion. */
((root)=>{
  'use strict';
  const {PI,sin,cos,abs,exp,sign,min,max}=Math;
  const {clamp,mix,fade,envelope,phase}=typeof module==='object'?require('./motion.js'):root.DailyMotion;
  const follow=(value,target,dt,gain=16)=>mix(value,target,-Math.expm1(-gain*dt));
  const legParts=['thigh','shin','knee','shoe','ankle'];
  const trunk=['belt','waist','armor'];
  const neutral=()=>({x:0,z:0,lift:0,tip:0,yaw:0,pole:0,ankle:0,roll:0});
  const rest=()=>({x:0,y:0,swing:0,L:neutral(),R:neutral()});
  const stepCurve=(t,start,end)=>{
    const u=clamp((t-start)/(end-start)),blend=fade(u);
    return {u,blend,lift:sin(PI*u)**1.7,tip:sin(2*PI*u)*sin(PI*u)};
  };
  function stride(p,part,dx,dz,height,curve){
    const {u,blend,lift,tip}=curve,f=p[part];
    f.x+=dx*blend;f.z+=dz*blend;f.lift+=height*lift;
    f.tip+=tip*.8;f.yaw+=.56*lift;f.roll+=sign(dx)*.087*lift;
    f.ankle+=.32*sin(PI*u);
  }
  // Double support → unload → swing → load → return. Depth and yaw
  // are separate: a straight step must not turn the shoe into a profile.
  function transfer(t,dir){
    const out=stepCurve(t,.145,.389),back=stepCurve(t,.626,.878);
    const travel=out.blend-back.blend;
    const support=envelope(t,.005,.166,.25,.435)+.94*envelope(t,.528,.674,.794,1);
    const load=envelope(t,.266,.473,.553,.703);
    const swing=dir*(out.lift-back.lift);
    const recoil=envelope(t,.342,.401,.415,.5)+.68*envelope(t,.834,.886,.899,.981);
    const lead=dir*(travel+.25*out.lift-.19*back.lift);
    return {out,back,travel,support,load,swing,recoil,lead};
  }
  function advanceFoot(p,lead,direction,t){
    const s=lead==='L'?-1:1,f=p[lead],other=p[s<0?'R':'L'];
    const {out,back,travel,support,load,swing,recoil}=transfer(t,direction);
    const lift=out.lift+back.lift;
    const forward=direction>0,front=forward?out:back,rear=forward?back:out;
    f.x+=s*((forward?-16:15)*travel+17*lift);
    f.z+=travel*(forward?238:-234);
    f.lift+=front.lift*89+rear.lift*73;
    // The ball leaves last on a forward step. Reach back with the toe
    // instead, then bring the heel down before accepting the weight.
    f.tip+=front.tip*.46+rear.lift*.35;
    f.tip+=!forward?.35*envelope(t,.242,.395,.411,.494):-.29*envelope(t,.284,.365,.383,.464);
    f.tip+=(forward?.26:-.18)*envelope(t,.748,.835,.862,.944);
    f.ankle+=.14*lift;
    f.yaw+=.105*travel+.162*lift;
    f.roll+=s*(.032*rear.lift-.016*front.lift);
    f.pole+=.022*travel+.071*lift;
    other.pole+=.032*support;
    // Press through the trailing toe only once the lead is planted.
    if(forward)other.tip+=.32*envelope(t,.392,.477,.523,.611);
    p.x+=s*(-67*support+56*load);
    p.y+=support*9+13*recoil+load*(forward?14:9)-lift*9;
    p.swing+=s*swing;
  }
  function authored(p,a,t){
    const lead=a.side,s=lead==='L'?-1:1,other=s===1?'L':'R',f=p[lead];
    const mid=envelope(t,.06,.35,.68,.94);
    const shift=envelope(t,.09,.43,.62,.92);
    const prep=envelope(t,0,.13,.18,.34),land=envelope(t,.64,.79,.83,.985);
    switch(a.name){
      case 'hip':
        p.x+=s*71*shift;p.y+=8*mid;
        p[other].pole=-.14*shift;p[other].tip=.34*shift;
        break;
      case 'shift':{
        const pivot=envelope(t,.081,.396,.584,.962);
        const bend=envelope(t,0,.158,.193,.382)+.74*envelope(t,.56,.714,.741,.967);
        p.x+=s*(76*pivot-11*prep);
        p.y+=12*bend-5*pivot;
        f.pole-=.024*pivot;
        p[other].pole+=.166*pivot;
        break;
      }
      case 'step':{
        const out=stepCurve(t,.125,.387),back=stepCurve(t,.634,.922);
        stride(p,lead,219*s,16,90,out);stride(p,lead,-219*s,-16,68,back);
        f.yaw+=.44*shift;
        p.x+=s*(-49*prep+131*envelope(t,.237,.49,.59,.79)-38*land);
        p.y+=18*(out.lift+back.lift)+9*shift;
        p.swing+=s*(out.lift-back.lift);break;
      }
      case 'forward':advanceFoot(p,lead,1,t);break;
      case 'tap':{
        const a=stepCurve(t,.16,.377),b=stepCurve(t,.42,.606),c=stepCurve(t,.66,.847);
        const h=a.lift+.75*b.lift+.58*c.lift;
        const travel=envelope(t,.176,.332,.715,.837);
        f.x+=s*90*travel;f.z+=73*travel;f.lift+=h*56;f.tip+=.43*h;f.yaw+=.43*travel;
        p.x-=s*80*envelope(t,0,.195,.793,.99);p.y+=8*mid;break;
      }
      case 'heel':{
        const v=envelope(t,.13,.33,.42,.54)+.86*envelope(t,.54,.715,.778,.94);
        p.y-=v*44-9*(prep+land);p.x+=s*18*mid;
        for(const side of ['L','R']){
          p[side].tip+=v;p[side].ankle+=v;p[side].yaw+=.14*v;
        }
        break;
      }
      case 'knee':
        f.lift=218*shift;f.z=49*shift;f.x=31*s*shift;
        f.tip=.24*shift;f.yaw=.42*shift;f.pole=.17*shift;
        p.x-=s*85*envelope(t,.01,.265,.735,.98);p.y+=10*(prep+land)-12*mid;
        break;
      case 'walk':{
        for(let k=0;k<4;k++){
          const dir=k%2?-1:1,side=k%2?other:lead;
          const start=.062+k*.218,curve=stepCurve(t,start,start+.192);
          const m=curve.lift;
          p[side].lift+=m*123;p[side].z+=134*m;
          p[side].x+=s*dir*13*m;p[side].tip+=curve.tip;
          p[side].yaw+=.26*m;
          p.x-=s*dir*58*envelope(t,start-.054,start+.043,start+.103,start+.205);
          p.y+=9*envelope(t,start-.043,start+.008,start+.038,start+.156)-9*m;
          p.swing+=s*dir*m;
        }break;
      }
      case 'backstep':advanceFoot(p,lead,-1,t);break;
      case 'ankle':{
        const u=fade((t-.16)/.69)*PI*4;
        const lift=envelope(t,.15,.319,.718,.904);
        p.x-=s*96*envelope(t,0,.21,.795,1);
        p.y+=12*mid;
        f.x+=s*(69+20*sin(u))*lift;
        f.z+=(135+29*cos(u))*lift;f.lift+=(124-14*cos(u))*lift;
        f.pole=.19*lift;f.roll=s*(.095+.31*sin(u))*lift;
        f.yaw=(.51+.27*sin(u+.36))*lift;f.tip=.74*cos(u)*lift;f.ankle=.72*lift;
        break;
      }
      case 'shoe':
        f.z+=136*shift;f.x+=85*s*shift;f.yaw+=.94*mid;
        f.tip-=.93*mid;f.lift+=22*shift;
        p.x-=s*59*mid;p.y+=26*mid;break;
      case 'bow':p.y+=52*mid;break;
      case 'stretch':p.y-=16*mid;p.x+=s*21*mid;break;
      case 'cheer':p.y+=mid*12*cos(PI*9*t);break;
      case 'breath':p.y-=9*mid;break;
      default:p.x+=s*22*mid;p.y+=5*prep;
    }
  }
  // A side reach, a knee lift and a heel roll are different movements.
  // Reserve depth for the knee. Moving both the knee and ankle toward the
  // camera shortens a leg twice, especially under a skirt.
  function leadFoot(p,c,grip){
    const side=c.side,s=side==='L'?-1:1,f=p[side];
    const high=c.part==='thigh'||c.part==='knee',shin=c.part==='shin';
    const start=grip.pose[side],base=grip.anchor;
    const x=c.dx*1024*s*(high?.62:shin?.87:1)+s*(start.x-base);
    const rise=start.lift-c.dy*1536*(high?.74:shin?.92:1);
    // Keep the grab point continuous if the user takes over a moving foot.
    const lift=rise<=start.lift?max(0,rise):
      start.lift+(342-start.lift)*Math.tanh((rise-start.lift)/max(1,342-start.lift));
    const up=fade(lift/202),raised=fade((lift-80)/240);
    const cap=x<0?122:369-85*raised;
    const raw=cap*Math.tanh(x/cap);
    const motion=fade((abs(x)+lift)/155);
    const out=raw/369,foot=fade((lift-7)/88);
    f.x+=s*raw;
    f.z=clamp(lift*.17*(1-.85*raised)+max(0,-rise)*.31,0,128);
    f.lift=lift;
    f.tip=clamp(rise/460,-.63,.42)*(1-.49*raised);
    f.yaw=clamp(.11*motion+.72*abs(out)+.14*up);
    f.pole=clamp((high?.26:.075)*out+.106*up-.083*raised,-.135,.243);
    f.roll=s*(.04*up+.066*out)*foot;
    p.x+=s*(raw*(.075-.059*up)-81*fade(lift/163));
    p.y+=6*motion-14*up-16*raised;
  }
  class Locomotion{
    constructor(){this.reset();}
    reset(){
      this.base=0;this.turn=0;this.swing=0;this.offset=0;
      this.goal=0;this.track=null;this.grip=null;this.pose=rest();
      this.carry=null;this.handoff=null;
      this.blocked={L:null,R:null};
    }
    interrupt(){
      if(!this.track&&!this.grip?.live)
        this.handoff={from:this.pose,age:0,duration:.32};
    }
    press(c){
      if(!legParts.includes(c.part)&&!trunk.includes(c.part))return;
      this.grip={c,anchor:this.base,pose:this.pose};
      this.carry=null;
    }
    release(c,cancel){
      if(!this.grip||this.grip.c!==c)return;
      if(legParts.includes(c.part)&&this.grip.live){
        this.carry={p:this.pose,side:c.side,age:0};
      }
      this.grip=null;
      // Finish the airborne foot even if the pointer leaves the window.
      // A quick tug goes back to the last pair of planted feet.
      this.goal=this.track?this.track.dest:this.base;
      if(cancel)this.turn=0;
    }
    preview(stage,dt){
      const c=this.grip?.c;
      const torso=c?.phase==='drag'&&trunk.includes(c.part);
      if(c?.phase==='drag'&&!this.grip.live){
        this.handoff=null;this.grip.live=true;stage.stopGesture();
      }
      if(torso){
        const dx=1024*c.dx;
        this.goal=clamp(this.grip.anchor+dx*.94,-485,485);
      }
      const distance=this.goal-this.base;
      const next=torso?Math.tanh(c.dx*8.7):this.track?sign(this.track.delta)*.4:0;
      this.turn=follow(this.turn,next,dt,torso?18:6.8);
      if(!this.track&&torso&&abs(distance)>97){
        const delta=clamp(distance,-289,289);
        this.track={start:this.base,delta,dest:this.base+delta,time:0,duration:.689+.176*abs(delta/289)};
      }
      if(this.track){
        const stride=this.track;
        if(torso&&stride.time<stride.duration*.42){
          // A fast pull often begins with a tiny threshold crossing. The
          // free foot can retarget until it starts braking for contact.
          const progress=stride.time/stride.duration,s=sign(stride.delta);
          const desired=s*clamp((this.goal-stride.start)*s,74,289);
          stride.delta=follow(stride.delta,desired,dt,27*fade((.42-progress)/.116));
          stride.dest=stride.start+stride.delta;
        }
        // The lead and trailing steps have two separate double-support
        // intervals. Do not use up the arc of a waiting foot while its
        // partner is still braking. A sampled pose can lag the authored
        // curve by several frames, especially during an interrupted step.
        const progress=stride.time/stride.duration;
        const lead=stride.delta>0?'R':'L',other=lead==='R'?'L':'R';
        let nextTime=stride.time+dt;
        if(progress<.107&&this.pose[other].lift>=.7)
          nextTime=min(nextTime,stride.duration*.105);
        if(progress<.551&&this.pose[lead].lift>=.7)
          nextTime=min(nextTime,stride.duration*.549);
        stride.time=nextTime;
        if(this.track.time>=this.track.duration){
          this.base=this.track.dest;this.track=null;
        }
      }
      this.offset=follow(this.offset,torso&&!this.track?clamp(distance*.59,-61,61):0,dt,14);
    }
    sample(stage,st){
      const p=rest(),a=stage.action,t=phase(a),g=this.grip;
      p.x=this.base+this.offset;p.L.x=p.R.x=this.base;
      const c=g?.c;
      if(this.track){
        const {delta:d,time,duration,start}=this.track,t=clamp(time/duration);
        const s=sign(d),lead=s<0?'L':'R',other=s<0?'R':'L';
        const first=stepCurve(t,.107,.511),second=stepCurve(t,.551,.949);
        stride(p,lead,d,0,102,first);stride(p,other,d,0,74,second);
        p.x=start+d*fade((t-.124)/.718)-s*31*envelope(t,0,.11,.17,.338)+s*28*envelope(t,.49,.68,.77,.99)+this.offset;
        p.y+=13*(first.lift+second.lift);p.swing=s*(first.lift-second.lift);
      }else if(a&&t>0)authored(p,a,t);
      else if(!stage.quiet&&!g&&!this.carry){
        const v=sin(st.time*.865)*.72+.28*sin(st.time*.456+1.52);
        p.x+=v*18+15;p.y+=3.4*sin(st.time*1.738-.24);
        p.L.pole=.09-.038*v;p.R.pole=-.04+.036*v;
        // The free knee softens as weight settles on the opposite hip.
        // Both shoe contacts remain on their original ground anchors.
        p.L.tip=.05+.038*v;p.L.yaw=.13+.026*v;
      }
      if(c&&g.live&&trunk.includes(c.part)){
        p.y+=clamp(c.dy*485,-19,82);
      }else if(c&&g.live&&legParts.includes(c.part)&&!this.track){
        leadFoot(p,c,g);
      }else if(this.carry&&!this.track){
        const {p:source,side,age}=this.carry;
        const w=1-fade(age/.475);
        for(const k in p[side])p[side][k]=mix(p[side][k],source[side][k],w);
        p.x=mix(p.x,source.x,w);p.y=mix(p.y,source.y,w);
        if(age>=.48)this.carry=null;
      }
      return p;
    }
    step(stage,st,dt){
      if(this.carry)this.carry.age+=dt;
      const target=this.sample(stage,st),prev=this.pose;
      if(this.handoff){
        const h=this.handoff;
        h.age+=dt;
        const w=fade(h.age/h.duration);
        for(const k of ['x','y','swing'])target[k]=mix(h.from[k],target[k],w);
        for(const side of ['L','R']){
          for(const k in target[side])target[side][k]=mix(h.from[side][k],target[side][k],w);
        }
        if(w>=1||this.grip?.live||this.track)this.handoff=null;
      }
      // A new cue can request the opposite foot before this one lands.
      // Lower the old foot first. Never snap the lower of two ankles down.
      for(const side of ['L','R']){
        const other=side==='L'?'R':'L';
        if(prev[side].lift>=.7&&target[other].lift>=.7){
          // Direct dragging or a preset can also request a change of
          // support. Start the new swing from the actual planted pose.
          this.blocked[other]={from:{...prev[other],lift:0},age:0};
          target[other]={...prev[other],lift:0};
          target[side].lift=0;
        }
      }
      const gain=this.grip?.live?23:stage.action||this.track?36:17;
      // Smooth interruptions in world space, keeping small offsets exactly
      // zero so contact math can distinguish a planted toe from a raised one.
      for(const key of ['x','y','swing']){
        target[key]=follow(prev[key],target[key],dt,gain);
      }
      for(const side of ['L','R']){
        const f=target[side],a=prev[side],wait=this.blocked[side];
        if(wait){
          const other=side==='L'?'R':'L';
          if(prev[other].lift<.7){
            wait.age+=dt;
            const w=fade(wait.age/.166);
            for(const k in f)f[k]=mix(wait.from[k],f[k],w);
            if(w>=1)this.blocked[side]=null;
          }
        }
        const footGain=this.track?48:gain;
        for(const k in f){
          if(abs(f[k]-a[k])>(k==='x'||k==='z'||k==='lift'?.05:.0004))
            f[k]=follow(a[k],f[k],dt,footGain);
        }
        if(f.lift<.7)f.lift=0;
      }
      if(target.L.lift&&target.R.lift){
        // On a fresh start both feet can have a tiny interpolation
        // residue. Choose the lead before removing it from the floor.
        target[target.L.lift<target.R.lift?'L':'R'].lift=0;
      }
      this.pose=target;this.swing=target.swing;
      return target;
    }
  }
  const api={Locomotion,legParts,trunk,authored,rest,leadFoot,transfer};
  if(typeof module==='object')module.exports=api;else root.DailyGait=api;
})(globalThis);
