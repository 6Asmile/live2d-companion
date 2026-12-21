/* Daily stage secondary motion. Values are in artboard pixels or radians.
 * Physics is advanced once per simulation tick, independent of draw count,
 * resolution, layers, and off-screen PSD export passes. */
((root)=>{
  'use strict';
  const {clamp,fade,catalog}=typeof module==='object'?require('./motion.js'):root.DailyMotion;
  const Acting=typeof module==='object'?require('./acting.js'):root.DailyActing;
  const {sin,cos,exp,hypot}=Math;
  class Spring {
    constructor(){this.reset();}
    reset(){this.x=this.v=0;this.crossed=false;}
    // Analytic integration for a piecewise constant target. Suppress the
    // second, tiny crossing after release to avoid a persistent tremor.
    step(target,w,z,t,settle=false){
      const prev=this.x,d=w*z,b=w*Math.sqrt(1-z*z),k=exp(-d*t),c=cos(b*t),s=sin(b*t)/b;
      const a=prev-target;
      this.x=target+k*((c+d*s)*a+s*this.v);
      this.v=k*((c-d*s)*this.v-w*w*s*a);
      if(!settle)this.crossed=false;
      else if(Math.abs(this.x)+Math.abs(this.v)/w<.0001)this.reset();
      else if(prev*this.x<0){
        if(this.crossed)this.reset();else this.crossed=true;
      }
      return this.x;
    }
  }
  // Anchor to the same two triangles used by the renderer and picker.
  function follow(layer,x,y,out){
    const {cols,rows,deformedPos:v}=layer.mesh;
    const [l,t,r,b]=layer.bbox;
    const u=clamp((x/1024-l)/(r-l),0,.999999)*cols,w=clamp((y/1536-t)/(b-t),0,.999999)*rows;
    const i=u|0,j=w|0,s=u-i,f=w-j;
    const a=(j*(cols+1)+i)*2,c=a+(cols+1)*2;
    for(let n=0;n<=1;n++){
      const px=s+f<=1?v[a+n]*(1-s-f)+v[a+n+2]*s+v[c+n]*f:
        v[c+n+2]*(s+f-1)+v[a+n+2]*(1-f)+v[c+n]*(1-s);
      out[n]=px*(n?1536:1024);
    }
    return out;
  }
  // A full turn demo owns the base of support. A manual change of facing
  // and a spoken hair stroke can still keep a hand at the temple.
  function blocksTurn(action){
    const name=action?.name;
    return name==='salute'||name==='braid'||name==='hip'||catalog[name]?.group==='feet';
  }
  function turnRoute(id,s){
    const {yaw,aim}=s.stance;
    const right=id==='pivot'?s.settings.side==='R':yaw>0;
    const first=right?'profile-right':'profile-left',other=right?'profile-left':'profile-right';
    const route=id==='pivot'?[yaw===(right?90:-90)?other:first]:[first,other];
    if(id==='turn'&&Math.abs(yaw)===90)route.shift();
    if(route.at(-1)!==aim)route.push(aim);
    return {id,route,dwell:0};
  }
  // The six phrases of the local recording already drive lip sync. Change
  // direction in the pauses and start the stroke at the second breath.
  // Keep the selected stance, arm, speed and hold preferences untouched.
  function spokenTurn(s){
    const spans=s.viewer.voicePhrases,side=s.settings.side;
    if(!spans||spans.length<6||s.quiet)return {id:'spoken-turn',voiceOnly:true};
    return {id:'spoken-turn',side,action:null,
      look:spans[0][1],lift:spans[1][1],glance:spans[3][1],rest:spans[4][1]};
  }
  function speak(c,s,out,acting,dt){
    const voice=s.viewer.voice;
    if(!voice||voice.ended||s.viewer.motion?.name!=='talk'||
       (s.action&&s.action!==c.action)||(s.viewer.contact&&s.viewer.contact.phase!=='release')){
      if(c.action&&s.action===c.action)s.stopGesture();
      acting.follow(null,dt);
      return false;
    }
    if(c.voiceOnly||s.quiet){
      if(c.action&&s.action===c.action)s.stopGesture();
      c.voiceOnly=true;
      acting.follow(null,dt);
      return true;
    }
    const t=voice.currentTime,dir=c.side==='L'?1:-1;
    if(t>=c.lift&&t<c.glance&&!c.action){
      if(!s.gesture('braid',c.side,'sample'))return false;
      c.action=s.action;
      c.action.voiceStart=c.lift;
      c.action.t=t-c.lift;
    }
    out.facing=t<c.look?'front':t<c.glance?(dir>0?'profile-right':'profile-left'):
      t<c.rest?(dir>0?'oblique-left':'oblique-right'):s.stance.aim;
    out.pace=.94;
    const lead=at=>fade((t-at+.19)/.15)*(1-fade((t-at)/.36));
    const stroke=fade((t-c.lift)/1.25)*(1-fade((t-c.glance+.81)/.81));
    const returnLook=fade((t-c.glance)/.86)*(1-fade((t-c.rest)/.72));
    out.gx=dir*.21*(lead(c.look)-lead(c.glance));
    out.gy=-.08*stroke;
    out.z=dir*(stroke*2.6-returnLook*1.7);
    out.breath=.27*lead(c.lift);
    acting.follow({close:.16*stroke,tilt:.14*returnLook,
      smile:.28*stroke+.49*returnLook,warm:.08*returnLook},dt);
    return true;
  }
  class DailyPerformance {
    constructor(){
      this.profile='lively';this.jewels=null;this.light='original';this.ink=true;this.lux=1;this.labels=false;
      this.intensity=1;this.wave=1;this.breath=1;this.metal=1;
      this.rx=new Spring();this.ry=new Spring();
      this.ear=[new Spring(),new Spring()];this.prev=null;this.shift=new Float32Array(2);
      this.x=this.y=this.expand=this.bend=0;
      this.air=0;this.cue=null;this.phase=0;this.tone=1;
      this.acting=new Acting();
      this.followLight=false;this.lightTarget=null;
      this.spot={x:0,y:0,weight:0};
      this.delivery={x:0,y:0,z:0,bx:0,bz:0,gx:0,gy:0,breath:0,dx:0,dy:0};
    }
    settle(){
      this.rx.reset();this.ry.reset();this.ear.forEach(e=>e.reset());this.prev=null;
      this.x=this.y=this.expand=this.bend=this.air=0;
    }
    reset(){
      this.settle();this.cue=null;
      this.acting.reset();
      this.lightTarget=null;this.spot.weight=0;
    }
    play(id,stage){
      if(id==='spoken-turn'){
        this.cue=spokenTurn(stage);
        return;
      }
      if(Acting.has(id)){
        this.cue=Acting.start(stage,id);
        return;
      }
      if(id==='turn'||id==='pivot'){
        if(blocksTurn(stage.action))stage.stopGesture();
        this.cue=turnRoute(id,stage);
      }else this.cue={id,elapsed:0,duration:id==='posture'?3.54:2.64};
    }
    direct(s,dt){
      const out=this.delivery;
      out.facing=null;
      out.pace=1;
      out.x=out.y=out.z=out.bx=out.bz=out.gx=out.gy=out.breath=out.dx=out.dy=0;
      const v=s.viewer,t=Math.max(0,dt);
      const spot=this.spot,point=this.followLight&&!s.quiet&&this.lightTarget;
      if(point){
        const u=spot.weight<.001?1:-Math.expm1(-t*19);
        spot.x+=(clamp(point[0],-2,2)-spot.x)*u;
        spot.y+=(clamp(point[1],-1.5,1.5)-spot.y)*u;
      }
      spot.weight+=((point?1:0)-spot.weight)*-Math.expm1(-t*(point?12:8));
      if(!point&&spot.weight<.001)spot.weight=0;
      this.tone+=((this.profile==='calm'?.61:1)-this.tone)*-Math.expm1(-t*7.5);
      this.phase+=t*(.88+.12*this.tone);
      if(this.cue?.id==='spoken-turn'){
        if(!speak(this.cue,s,out,this.acting,t))this.cue=null;
        return out;
      }
      const acting=this.cue&&Acting.has(this.cue.id);
      const touching=v.contact&&v.contact.phase!=='release';
      const steering=this.cue?.route&&touching&&Number.isFinite(v.contact.startYaw);
      if((touching&&!steering)||(this.cue?.route&&blocksTurn(s.action))||(acting&&
          ((s.action&&s.action!==this.cue.action)||s.motion||v.motion?.name||
            (v.conversation&&v.conversation.state!=='idle')))){
        if(acting&&s.action&&s.action===this.cue.action)s.stopGesture();
        this.cue=null;
      }
      const cue=this.cue;
      if(cue&&acting){
        cue.elapsed+=t*(s.settings.tempo||1);
        this.acting.direct(cue,s,out,t);
        if(cue.elapsed>=cue.duration)this.cue=null;
        return out;
      }
      const free=!cue&&!s.quiet&&s.settings.idle&&!s.action&&!s.motion&&!v.contact&&
        !v.pointer?.leftDown&&!v.pointer?.rightDown&&!v.motion?.name;
      if(free&&(v.presence?.phase==='listening'||v.presence?.phase==='thinking')){
        this.acting.attend(v.presence,out,t,this.tone);
        return out;
      }
      this.acting.follow(null,t);
      if(cue?.route){
        // Advance on arrival, so a drag can borrow the head clock without
        // skipping a destination. Only the two extremes ever take a breath.
        const a=s.stance,tempo=s.settings.tempo||1;
        const target=a.constructor.directions[cue.route[0]];
        const dwell=cue.route.length===1?.52:cue.id==='pivot'?.98:.23;
        cue.dwell=!steering&&Math.abs(a.yaw-target)<.00001?cue.dwell+t*tempo:0;
        if(cue.dwell>=dwell){
          cue.route.shift();
          cue.dwell=0;
        }
        if(!cue.route.length){this.cue=null;return out;}
        out.facing=cue.route[0];
        out.pace=.73*tempo;
        // Small pitch and counter-roll driven by travel, not a second timer.
        const moving=clamp(Math.abs(a.rate)/117);
        out.y=moving*2.25;
        out.z=-a.rate*.009*this.tone;
        return out;
      }
      if(!cue){
        const music=v.playerPose;
        if(music&&!s.quiet&&!v.contact){
          const {phase:r,level:w}=music;
          out.bz=2.35*w*sin(r*.25);
          out.bx=-.65*out.bz;out.x=-1.45*out.bz;
          out.z=2.7*w*sin(r*.25-.46);out.y=-1.32*w*sin(r-.28);
          out.breath=.29*w*sin(r*.125-.55);
          if(music.vocal){
            const lift=w*music.pitch;
            out.y+=lift*3.4;
            out.breath+=w*(.28-music.energy*.52);
            out.z-=lift*.58;
            const phrase=music.phrase;
            if(phrase){
              const {inhale,sustain,arc,side}=phrase;
              out.breath+=w*(.78*inhale-.22*sustain);
              out.x+=side*w*arc*2.9;
              out.y+=w*(2.8*sustain-1.8*inhale);
              out.z+=side*w*sustain*1.35;
            }
          }
        }
        // Short ballistic eye motion is independent of the slow head drift.
        if(free&&(!v.conversation||v.conversation.state==='idle')&&v.rigOptions?.gaze!==false){
          const cycle=this.phase/3.73,seed=Math.floor(cycle),a=cycle-seed;
          const f=fade((a-.21)/.016)*fade((.326-a)/.036);
          out.gx=this.tone*f*.095*sin(8.77*seed+1.34);
          out.gy=this.tone*f*.052*cos(6.91*seed);
        }
        return out;
      }
      cue.elapsed+=t*(.74+.26*this.tone);
      const q=clamp(cue.elapsed/cue.duration);
      const arc=sin(Math.PI*q)**2,roll=sin(Math.PI*2*q);
      const impulse=(a,b)=>fade((q-a)/(b-a));
      const scale=.58+.42*this.tone;
      if(cue.id==='posture'){
        out.bz=scale*roll*3.5*fade(arc*3);
        out.bx=-out.bz*.56;out.x=-out.bz*1.83;
        out.z=scale*arc*5.2;out.y=arc*3;out.breath=arc*.56;
        out.gx=scale*(impulse(.07,.09)-impulse(.304,.332))*.27;
      }else if(cue.id==='volume'){
        // Pull and let go using exactly the dynamics of the physical grip.
        out.dx=.78*impulse(.038,.213)*(1-impulse(.33,.36));
        out.dy=-.92*impulse(.031,.21)*(1-impulse(.33,.36));
        out.breath=.48*arc;
      }else if(cue.id==='hair'||cue.id==='jewels'){
        const a=impulse(.02,.215)-1.85*impulse(.24,.43)+.85*impulse(.475,.75);
        out.x=scale*a*19;out.z=-scale*a*(cue.id==='hair'?8.2:12);
        out.bz=scale*a*2.15;out.gx=scale*a*.32;out.y=arc*2;
      }
      if(q>=1)this.cue=null;
      return out;
    }
    step(s,st,dt){
      this.acting.apply(st,s.viewer,dt);
      const elegant=this.profile==='calm',c=st.contact;
      const active=s.viewer.toggles?.physics!==false&&s.viewer.rigOptions?.cloth!==false;
      const k=active?clamp((st.pCloth||0)*3,0,1)*this.intensity:0;
      const drag=(s.settings.drag||1)*(elegant?.76:1);
      const grip=active&&c&&(c.part==='armor'||c.part==='waist')&&c.phase!=='release';
      const demo=active&&!grip&&this.cue?.id==='volume';
      const weight=grip?clamp(c.weight||0,0,1)*(c.part==='waist'?.45:1):0;
      const dx=demo?this.delivery.dx:grip?Math.tanh((c.dx||0)*8*drag)*weight:0;
      const dy=demo?this.delivery.dy:grip?Math.tanh((c.dy||0)*8*drag)*weight:0;
      const t=Math.min(Math.max(dt,0),.1),ready=this.prev!==null;
      // The frontal face stops rotating at the temple. Continue driving
      // secondary motion from the head's remaining travel to the side.
      const profile=st.profile||0;
      st.sideTravel=Math.sign(profile)*fade(Math.abs(profile));
      const angle=(st.faceX||0)*.67+st.sideTravel*.58+(st.faceZ||0)*.90+(st.bodyZ||0)*.42+(st.bodyX||0)*.1;
      const speed=ready&&t>0?clamp((angle-this.prev)/t,-3.7,3.7):0;
      this.prev=angle;
      st.articulation=this.tone;st.wave=this.wave;
      const gentle=elegant?.72:1,omega=(elegant?18:20)/Math.sqrt(s.settings.softness||1);
      if(!active)this.rx.reset(),this.ry.reset();
      const held=grip||(demo&&Math.abs(dy)>.01);
      const sway=this.rx.step(dx*22,held?32:omega,held?.91:elegant?.73:.60,t,!held);
      const rise=this.ry.step(dy*17,held?31:omega*.96,held?.92:elegant?.73:.60,t,!held);
      const breath=clamp(st.breathAnchor||0,-1,1)*this.breath*gentle;
      this.air+=(breath-this.air)*-Math.expm1(-t*12);
      this.x=k*(sway+clamp((st.bodyX||0)*6,-5,5)*gentle);
      this.y=k*(rise-this.air*10);
      this.expand=k*(this.air*.026-Math.abs(rise)*.00088);
      this.bend=k*clamp((st.bodyZ||0)*.09,-.024,.024);
      for(let i=0;i<2;i++){
        if(s.viewer.toggles?.physics===false)this.ear[i].reset();
        else this.ear[i].step(-speed*gentle*(i?.18:.16)-(st.faceZ||0)*.16,13+i*.75,elegant?.68:.49,t);
      }
    }
    // Shared deformation field for skin, satin, seam, tie and knit. Keep
    // the clavicle and waistband fixed. The two sides never oscillate apart.
    offset(u,v,out,i){
      const t=fade((v*1536-667)/108)*fade((1090-v*1536)/170);
      if(!t)return;
      const x=u*1024-512;
      out[i]+=t*(this.x+x*this.expand-(v*1536-828)*this.bend)/1024;
      out[i+1]+=t*(this.y+x*this.bend)/1536;
    }
    accessory(stage,gl,l,st){
      const flower=l.jewel==='spray',right=l.jewel==='earR',dir=right?1:-1;
      const parent=stage.viewer.layers.find(q=>q.id===(flower?'front_hair':'head_base'));
      if(!parent?.visible){l.opacity=0;return;}
      const a=follow(parent,flower?636:514+dir*116,flower?339:right?494:495,this.shift);
      const turn=(st.faceX||0)*dir;
      const rot=flower?-.26+st.faceZ*.8:clamp(this.ear[+right].x,-.56,.56)+dir*.065;
      const cs=cos(rot),sn=sin(rot),w=flower?93:24,h=flower?87:56;
      const {baseUV:uv,deformedPos:v,posBuf}=l.mesh;
      l.opacity=flower?1-fade(((st.faceX||0)-.73)/.52)*.43:1-fade((turn-.27)/.50);
      if(st.sidePose){
        const p=st.sidePose,n=flower||right?1:-1;
        const target=l.profilePin||=[0,0],cap=stage.byId.profile_cap;
        if(p.hair>0&&stage.viewer.hasStencil)
          follow(...root.DailyProfile.marker(cap,flower?434:358,flower?264:440),target);
        else root.DailyProfile.point(p,514-p.dir*(flower?83:26),flower?366:501,target,0);
        if(n!==p.dir){
          if(flower){
            // The frontal pin sits above the temple, the side pin is on
            // the braid. Let it follow the skull between them rather than
            // sliding diagonally between two independently moving UVs.
            const q=l.templePin||=[0,0];
            root.DailyProfile.point(p,514+84+19*p.orbit,330+36*fade((p.t-.02)/.63),q,0);
            const enter=fade(p.t/.204),exit=fade((p.t-.532)/.39);
            for(let i=0;i<2;i++){
              a[i]+=(q[i]-a[i])*enter;
              a[i]+=(target[i]-a[i])*exit;
            }
          }else{
            a[0]+=(target[0]-a[0])*p.hair;a[1]+=(target[1]-a[1])*p.hair;
          }
          l.opacity+=(1-l.opacity)*p.hair;
        }else{
          // A far ornament rolls out of sight with its own temple. It
          // must not slide across the forehead to the opposite ear.
          // The far pin tucks behind the crown before the last frontal
          // highlights. Its backing must not float beyond the new hairline.
          l.opacity*=flower?1-fade((p.t-.202)/.097):1-fade((p.t-.226)/.152);
        }
      }
      // A far flower turns edge-on as its stem disappears. Foreshorten
      // both the petals and the outer end of the pin about that stem.
      const edge=flower&&st.sidePose?.dir===1?fade((st.sidePose.t-.044)/.24):0;
      l.clipFace=!flower;
      for(let j=0;j<uv.length;j+=2){
        const x=(uv[j]-.5)*w*(flower?1-.14*Math.max(0,st.faceX):1)*(1-.69*edge)-9*edge;
        const y=(uv[j+1]-(flower?.52:.106))*h;
        v[j]=(a[0]+cs*x-sn*y)/1024;v[j+1]=(a[1]+sn*x+cs*y)/1536;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER,posBuf);gl.bufferSubData(gl.ARRAY_BUFFER,0,v);
    }
  }
  DailyPerformance.Spring=Spring;DailyPerformance.follow=follow;
  if(typeof module==='object')module.exports=DailyPerformance;
  else root.DailyPerformance=DailyPerformance;
})(globalThis);
