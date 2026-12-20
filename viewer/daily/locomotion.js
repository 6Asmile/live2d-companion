/* Contact planner for the orthographic stage, in artwork space. Stored
   world foot targets are independent of camera panning and waist motion. */
((root)=>{
  'use strict';
  const {PI,sin,cos,abs,exp,sign,min,max}=Math;
  const {clamp,mix,fade,envelope,phase,catalog}=typeof module==='object'?require('./motion.js'):root.DailyMotion;
  const follow=(value,target,dt,gain=16)=>mix(value,target,-Math.expm1(-gain*dt));
  const legParts=['thigh','shin','knee','shoe','ankle'];
  const trunk=['belt','waist','armor'];
  const neutral=()=>({x:0,z:0,lift:0,tip:0,yaw:0,pole:0,ankle:0,roll:0});
  const rest=()=>({x:0,y:0,swing:0,L:neutral(),R:neutral()});
  const stepCurve=(t,start,end)=>{
    const u=clamp((t-start)/(end-start)),blend=fade(u);
    return {u,blend,lift:sin(PI*u)**1.7,tip:sin(2*PI*u)*sin(PI*u)};
  };
  // While the sole is low, stay on the departure or landing mark. The
  // ankle filter has time to settle before the foot accepts weight.
  const airborneTravel=u=>fade((u-.088)/.714);
  function stride(p,part,dx,dz,height,curve,travel=curve.blend){
    const {u,lift,tip}=curve,f=p[part],arc=lift*fade(lift/.115);
    f.x+=dx*travel;f.z+=dz*travel;f.lift+=height*lift;
    f.tip+=tip*.8;f.yaw+=.56*arc;f.roll+=sign(dx)*.087*arc;
    f.ankle+=.32*sin(PI*u);
  }
  // Double support → unload → swing → load → return. Depth and yaw
  // are separate: a straight step must not turn the shoe into a profile.
  function transfer(t,dir){
    const out=stepCurve(t,.145,.389),back=stepCurve(t,.626,.878);
    const travel=airborneTravel(out.u)-airborneTravel(back.u);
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
    const arc=lift*fade(lift/.115);
    f.x+=s*((forward?-16:15)*travel+17*arc);
    f.z+=travel*(forward?238:-234);
    f.lift+=front.lift*89+rear.lift*73;
    // The ball leaves last on a forward step. Reach back with the toe
    // instead, then bring the heel down before accepting the weight.
    f.tip+=front.tip*.46+rear.lift*.35;
    f.tip+=!forward?.35*envelope(t,.242,.395,.411,.494):-.29*envelope(t,.284,.365,.383,.464);
    f.tip+=(forward?.26:-.18)*envelope(t,.748,.835,.862,.944);
    f.ankle+=.14*lift;
    f.yaw+=.105*travel+.162*arc;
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
        const start=airborneTravel(out.u),end=airborneTravel(back.u);
        stride(p,lead,219*s,16,90,out,start);stride(p,lead,-219*s,-16,68,back,end);
        f.yaw+=.44*(start-end);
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
    const startX=s*(start.x-base),dx=c.dx*1024*s*(high?.62:shin?.87:1);
    const dy=-c.dy*1536*(high?.74:shin?.92:1),rise=start.lift+dy;
    // Keep the grab point continuous if the user takes over a moving foot.
    const lift=rise<=start.lift?max(0,rise):
      start.lift+(342-start.lift)*Math.tanh((rise-start.lift)/max(1,342-start.lift));
    const up=fade(lift/202),raised=fade((lift-80)/240);
    // Limit just the travel left from the actual grip, not the already
    // planted offset. Preserve depth and toe angle under a still pointer.
    const cap=max(0,dx<0?122+startX:369-85*raised-startX);
    const raw=startX+cap*Math.tanh(dx/max(1,cap));
    const motion=fade((abs(startX+dx)+lift)/155);
    const out=raw/369,foot=fade((lift-7)/88);
    f.x+=s*raw;
    f.z=clamp(lift*.17*(1-.85*raised)+max(0,-rise)*.31,0,128);
    f.lift=lift;
    f.tip=clamp(rise/460,-.63,.42)*(1-.49*raised);
    f.yaw=clamp(.11*motion+.72*abs(out)+.14*up);
    f.pole=clamp((high?.26:.075)*out+.106*up-.083*raised,-.135,.243);
    f.roll=s*(.04*up+.066*out)*foot;
    const travel=fade(Math.hypot(dx,dy)/94);
    for(const key of ['z','tip','yaw','pole','ankle','roll'])f[key]=mix(start[key],f[key],travel);
    p.x+=s*(raw*(.075-.059*up)-81*fade(lift/163));
    p.y+=6*motion-14*up-16*raised;
  }

  // The hips can turn over planted feet. A committed look beyond the
  // oblique key also changes their ground anchors, one shoe at a time.
  // Keep each landing independent: a reversal may arrive between steps.
  function footprint(side,heading){
    if(!heading)return {x:0,z:0,yaw:0};
    const lead=(side==='L'?-1:1)===heading;
    // Use the three-quarter shoe, not the lateral one. In a reversal
    // both leads touch down briefly before the former lead can pivot in.
    return {x:heading*(lead?72:39),z:lead?-54:39,yaw:lead?.46:0};
  }
  class TurnSteps{
    constructor(){
      this.planted={L:0,R:0};
      this.active=null;
      this.request=this.age=this.lean=this.weight=this.center=0;
      this.bias=this.velocity=0;
      this.rest=this.settled=0;
    }
    advance(stage,gait,dt){
      const a=stage.stance,action=stage.action;
      const fixed=stage.quiet||stage.settings.planted;
      const busy=!a||a.suspended||gait.track||gait.grip||gait.carry||gait.handoff||
        action?.footwork||catalog[action?.name]?.group==='feet'||action?.name==='hip'||stage.viewer.contact?.phase==='drag';
      const ready=!fixed&&!busy;
      const request=ready&&abs(a.intent)>65?sign(a.intent):0;
      this.age=ready&&this.request===request?this.age+dt:0;
      this.request=request;
      const {planted}=this;
      const side=request<0?'L':request>0?'R':(planted.L||planted.R)<0?'R':'L';
      const other=side==='L'?'R':'L';
      // It is safe to abandon a weight transfer while both soles are
      // grounded. After toe-off, finish that step before changing support.
      if(this.active&&this.active.time<=this.active.load&&
          (!ready||request!==this.active.heading))this.active=null;
      // Wait for the head to leave the forward cone. In a side-to-side
      // turn, unload the old lead as the head comes back through centre.
      const crossing=planted.L===-request||planted.R===-request;
      const gap=request?a.yaw*request-(crossing?-40:31):76-abs(a?.yaw||0);
      const id=planted[side]!==request?side:planted[other]!==request?other:null;
      const pace=clamp(stage.settings.tempo||1,.5,1.22);
      if(ready&&!this.active&&this.age>=.14&&gap>0&&id&&!gait.pose.L.lift&&!gait.pose.R.lift){
        const from=footprint(id,planted[id]),to=footprint(id,request);
        const distance=abs(to.x-from.x);
        this.active={id,from,to,heading:request,time:0,load:.16/pace,start:this.bias,
          duration:(.215+distance*.00155)/pace,height:16+distance*.41};
      }
      const step=this.active;
      if(step){
        step.time+=dt;
        if(step.time>=step.load+step.duration){
          planted[step.id]=step.heading;
          this.active=null;
        }
      }
      const moving=this.active;
      const heading=(planted.L+planted.R)*.5;
      let bias=heading*18;
      if(ready&&!request&&!heading)bias=sign(a.yaw)*29*fade((abs(a.yaw)-26)/30);
      // Shift onto the support leg before toe-off. A short glance cannot
      // start a step, and changing sides can still cancel the preparation.
      if(ready&&id&&!step){
        const lead=fade((gap+20)/26)*fade((this.age-.048)/.136);
        bias=mix(bias,id==='L'?46:-46,lead);
      }
      if(moving){
        const s=moving.id==='L'?-1:1;
        const u=clamp((moving.time-moving.load)/moving.duration);
        const next=planted[s<0?'R':'L']!==moving.heading;
        const load=mix(moving.start,-s*66,fade(moving.time/(.78*moving.load)));
        bias=mix(load,next?s*54:moving.heading*18,fade((u-.285)/.715));
      }else if(step&&ready&&request===step.heading){
        // The incoming sole has just landed. Keep carrying weight toward
        // it instead of recentering for a frame between the two steps.
        if(planted[step.id==='L'?'R':'L']!==step.heading)bias=step.id==='L'?-54:54;
      }
      // Exact critically damped response. Preserve velocity when a cue
      // reverses or the camera changes during a weight transfer.
      this.bias=bias;
      const w=21.5*pace,k=exp(-w*dt),x=this.lean-bias,b=this.velocity+w*x;
      this.lean=bias+(x+b*dt)*k;
      this.velocity=(this.velocity-w*b*dt)*k;
      const involved=moving||planted.L||planted.R?1:fade(abs(bias)/31);
      this.weight=follow(this.weight,involved,dt,involved?19:7);
      // Only soften the unloaded knee after the second real contact.
      // A new direction or an authored step releases the stance first.
      const landed=ready&&!step&&request&&planted.L===request&&planted.R===request&&
        !gait.pose.L.lift&&!gait.pose.R.lift;
      this.rest=follow(this.rest,landed?request:0,dt,landed?6.7:13);
      this.settled=sign(this.rest)*fade(abs(this.rest));
    }
    apply(p){
      const step=this.active;
      this.center=this.lean;
      const settle=abs(this.settled);
      p.y+=2.1*settle;
      for(const id of ['L','R']){
        const f=p[id],at=footprint(id,this.planted[id]);
        if(this.settled*(id==='L'?-1:1)<0)f.pole+=.052*settle;
        if(step?.id===id){
          const s=id==='L'?-1:1;
          const {u,lift,tip}=stepCurve(step.time,step.load,step.load+step.duration);
          // Toe-off and heel strike happen at a stationary world position.
          // Finish the horizontal arc before the last bit of clearance.
          const t=fade((u-.10)/.73);
          for(const k of ['x','z','yaw'])at[k]=mix(step.from[k],step.to[k],t);
          f.lift+=step.height*lift;
          f.tip+=.32*tip+.18*envelope(step.time/step.load,.24,.89,1,1.36);
          f.ankle+=.22*lift;
          f.roll+=s*.044*lift;
          f.pole+=.048*lift;
          p.y+=7*fade(step.time/step.load)*(1-u)+4*envelope(u,.61,.82,.83,1);
          p.swing+=.42*s*lift;
        }
        f.x+=at.x;f.z+=at.z;f.yaw+=at.yaw;
        this.center+=at.x*.5;
      }
      p.x+=this.center;
    }
  }
  class Locomotion{
    constructor(){this.reset();}
    reset(){
      this.base=0;this.turn=0;this.swing=0;this.offset=0;
      this.goal=0;this.track=null;this.grip=null;this.pose=rest();
      this.carry=null;this.handoff=null;
      this.blocked={L:null,R:null};
      this.pivot=new TurnSteps();
    }
    interrupt(previous){
      if(this.track||this.grip?.live)return;
      // Multiple changes of action cannot restart the same
      // landing. A live drag on the waist or a shoe can still take over.
      if(this.handoff?.returnStep)return;
      const h=this.handoff={from:this.pose,age:0,duration:.32};
      if(this.pivot.active||!['step','forward','backstep'].includes(previous?.name))return;
      const side=previous.side,f=this.pose[side],at=footprint(side,this.pivot.planted[side]);
      const distance=Math.hypot(f.x-this.base-at.x,f.z-at.z);
      if(distance<2)return;
      // Blending from a planted footprint to neutral would slide a whole
      // stride across the floor. Unload that foot, then bring it home.
      // For an interruption in midair, finish from the sampled clearance.
      const load=f.lift?0:.217,flight=.304+.00105*distance;
      const height=Math.max(0,32+.188*distance-.79*f.lift);
      h.returnStep={side,load,flight,height};
      h.duration=load+flight+.06;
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
      // Capture the heading at toe-off. Let a change of mind reach
      // the eyes first, and release the pelvis on the first loaded frame.
      const floating=Math.max(this.pose.L.lift,this.pose.R.lift)>.7;
      if(stage.stance){
        if(floating&&!this.inFlight)this.departure={yaw:stage.stance.yaw,hip:stage.stance.hip,intent:stage.stance.intent};
        this.inFlight=floating;
        stage.stance.support=floating?this.departure:null;
      }
      const torso=c?.phase==='drag'&&trunk.includes(c.part);
      if(c?.phase==='drag'&&!this.grip.live){
        this.handoff=null;this.grip.live=true;
        if(stage.action&&!stage.canShareContact?.(stage.action.name,stage.action.side,c))stage.stopGesture();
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
        if(progress<.107&&(this.pose[other].lift>=.7||this.pivot.active))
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
      }else if(a&&t>0)authored(p,a.footwork?{...a,name:a.footwork}:a,t);
      else if(!stage.quiet&&!g&&!this.carry){
        const v=sin(st.time*.865)*.72+.28*sin(st.time*.456+1.52);
        const free=1-this.pivot.weight;
        p.x+=(v*18+15)*free;p.y+=3.4*sin(st.time*1.738-.24)*free;
        p.L.pole=(.09-.038*v)*free;p.R.pole=(-.04+.036*v)*free;
        // The free knee softens as weight settles on the opposite hip.
        // Both shoe contacts remain on their original ground anchors.
        // Ease the heel down before take-off. A planted toe cannot yaw
        // with a breathing cycle, or slide as idle motion fades out.
        if(!stage.settings.planted)p.L.tip=(.05+.038*v)*free;
      }
      this.pivot.apply(p);
      if(c&&g.live&&trunk.includes(c.part)){
        p.y+=clamp(c.dy*485,-19,82);
      }else if(c&&g.live&&legParts.includes(c.part)&&!this.track){
        p[c.side]=neutral();p[c.side].x=this.base;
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
      this.pivot.advance(stage,this,dt);
      const target=this.sample(stage,st),prev=this.pose;
      if(this.handoff){
        const h=this.handoff;
        h.age+=dt;
        const w=fade(h.age/.32),step=h.returnStep;
        for(const k of ['x','y','swing'])target[k]=mix(h.from[k],target[k],w);
        for(const side of ['L','R']){
          const f=target[side],from=h.from[side];
          if(step?.side===side){
            const {load,flight,height}=step,s=side==='L'?-1:1;
            const {u,blend,lift,tip}=stepCurve(h.age,load,load+flight);
            const travel=airborneTravel(u);
            const loadOther=fade(h.age/(load||.175))*(1-fade((u-.34)/.66));
            target.x=mix(target.x,this.base+this.pivot.center-s*62,loadOther);
            target.y+=loadOther*(7-9*lift);
            for(const k in f){
              const t=k==='x'||k==='z'||k==='yaw'?travel:k==='lift'?blend:w;
              f[k]=mix(from[k],f[k],t);
            }
            f.lift+=height*lift;
            f.tip+=.27*tip;
            f.ankle+=.15*lift;
            f.pole+=.064*lift;
          }else for(const k in f)f[k]=mix(from[k],f[k],w);
        }
        if(h.age>=h.duration||this.grip?.live||this.track)this.handoff=null;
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
          // A pivot has a committed landing of its own. Forcing it down
          // here would lift the same foot again on the next sampled frame.
          if(this.pivot.active?.id!==side)target[side].lift=0;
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
        const footGain=this.track||this.pivot.active||this.handoff?.returnStep?48:gain;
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
