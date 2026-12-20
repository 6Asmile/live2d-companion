/* Short, silent reactions on the daily rig. The eyes acquire a target
 * before the neck moves. The hand and face use one clock, including when
 * the user changes tempo mid-gesture. No timers, playback or network. */
((root)=>{
  'use strict';
  const {clamp,envelope,sign,catalog}=typeof module==='object'?require('./motion.js'):root.DailyMotion;
  const {pupilTarget}=typeof module==='object'?require('./portrait.js'):root.DailyPortrait;
  const detail={
    tsun:{smile:-.82,browTiltL:-.34,browTiltR:-.43},
    shy:{smile:.32,browTiltL:.46,browTiltR:.37},
    wink:{smile:.65,browArchL:.40,browLiftR:-.15},
    surprised:{smile:-.26,browArchL:.29,browArchR:.33},
    sleepy:{smile:.21,browTiltL:.26,browTiltR:.23},
    joy:{smile:.92,browArchL:.43,browArchR:.40},
    curious:{smile:.08,browLiftL:.58,browLiftR:-.23,browArchL:.46},
    concerned:{smile:-.78,browTiltL:.85,browTiltR:.79,browLiftL:.17},
    confident:{smile:.58,browTiltL:-.53,browTiltR:-.40,browLiftR:.31},
    hesitant:{smile:-.69,browTiltL:.49,browTiltR:.35,browLiftR:.51,browArchL:-.45},
    sad:{smile:-1,browTiltL:.92,browTiltR:.95,browArchL:-.34,browArchR:-.28},
    relieved:{smile:.62,browTiltL:.47,browTiltR:.32},
    expectant:{smile:.51,browArchL:.62,browArchR:.53,browLiftL:.17}
  };
  const takes={welcome:{gesture:'wave',lead:.38,tail:.56},
    listen:{duration:3.95},comfort:{gesture:'hand_to_heart',lead:.61,tail:.76}};
  const has=id=>Object.hasOwn(takes,id);
  function start(stage,id){
    const {gesture,lead,tail,duration}=takes[id],side=stage.settings.side||'R';
    if(gesture&&!stage.gesture(gesture,side,'sample',lead))return null;
    if(!gesture)stage.stopGesture();
    stage.idleWait=0;
    return {id,side,action:gesture?stage.action:null,elapsed:0,
      duration:duration||lead+catalog[gesture].duration+tail};
  }
  class Acting {
    constructor(){this.reset();}
    reset(){
      this.face={smile:0,tilt:0,liftL:0,liftR:0,close:0,warm:0};
      this.syllable=this.phrase=this.pupilBias=0;
    }
    direct(cue,stage,out,dt){
      const q=clamp(cue.elapsed/cue.duration),dir=sign(cue.side);
      const env=(a,b,c,d)=>envelope(q,a,b,c,d);
      const soft=stage.quiet?.46:stage.performance.tone;
      const face={};
      if(cue.id==='welcome'){
        const glance=env(.004,.049,.119,.30),turn=env(.045,.17,.30,.53);
        out.gx=dir*(.46*glance-.13*turn);out.x=dir*10.6*turn;
        out.y=2.8*turn-5.4*env(.49,.56,.58,.70);
        out.z=-dir*2.8*env(.13,.28,.53,.78);
        out.bx=dir*2.1*env(.09,.24,.31,.57);
        out.breath=.45*env(.02,.22,.35,.68);
        face.liftL=.39*glance;face.liftR=.51*glance;
        face.smile=.39*env(.065,.19,.69,.97);
        face.close=.23*env(.50,.565,.585,.70);
        face.warm=.12*env(.18,.37,.7,.98);
      }else if(cue.id==='listen'){
        const turn=env(.039,.235,.57,.93),attend=env(0,.081,.23,.43);
        const nod=env(.409,.51,.519,.628)+.44*env(.64,.703,.725,.848);
        out.gx=-dir*(.27*attend-.16*turn);out.gy=-.095*attend+.16*nod;
        out.x=-dir*6.4*turn;out.y=2.6*turn-10.3*nod;out.z=dir*8.5*turn;
        out.bz=dir*1.45*env(.14,.29,.54,.88);out.breath=.26*(turn-nod);
        face.tilt=.39*turn;face.liftL=.47*attend;face.liftR=.12*attend;
        face.smile=-.41*turn+.48*env(.43,.63,.79,.988);
        face.close=.79*env(.431,.481,.51,.595)+.13*nod;
      }else if(cue.id==='comfort'){
        const notice=env(0,.095,.19,.51),lean=env(.06,.31,.63,.93);
        const nod=env(.245,.39,.415,.586);
        out.gx=-dir*.17*notice;out.gy=-.14*notice+.116*nod;
        out.z=dir*3.5*lean;out.y=1.72*lean-6.6*nod;
        out.bz=dir*.97*lean;out.breath=.34*env(.12,.37,.455,.83);
        face.tilt=.76*notice+.23*lean;face.liftR=.22*notice;
        face.close=.21*lean+.65*nod;face.warm=.16*lean;
        face.smile=-.83*notice+.41*env(.38,.596,.77,.99);
      }
      for(const k of ['x','y','z','bx','bz','breath'])out[k]*=soft;
      this.follow(face,dt);
    }
    follow(pose,dt){
      for(const k in this.face){
        const rate=k==='close'?32:k==='warm'?6:k==='smile'?11:16;
        this.face[k]+=((pose?.[k]||0)-this.face[k])*-Math.expm1(-dt*rate);
      }
    }
    attend(presence,out,dt,scale){
      // Presence.elapsed is continuous across keystrokes. A long draft
      // receives a single acknowledgement, not a loop of repeated nods.
      const t=presence.elapsed,reading=presence.phase==='listening';
      const orient=envelope(t,.045,.54,1.09,2.36);
      const nod=reading?envelope(t,.97,1.29,1.34,1.79):0;
      out.z=(reading?2.9:-1.48)*orient*scale;
      out.y=(orient*.91-5.23*nod)*scale;
      out.bz=.62*out.z;out.breath=.17*orient*scale;
      this.follow({tilt:.19*orient,close:.26*nod,
        liftL:.15*orient,liftR:.05*orient,smile:reading?.16*nod:0},dt);
    }
    apply(st,viewer,dt){
      const a=this.face,manual=viewer.manualOverride;
      // Let both manual and spoken reactions settle through the same
      // light response. Re-drawing a pose never advances the pupil.
      // Idle conversation state can remain mounted while the drawer or a
      // timed command owns the eyes. Follow the visible face in that case.
      const tone=viewer.stageExpression?.name??(viewer.conversation?.state==='idle'&&
        viewer.activeExpr!=='conversation'?viewer.activeExpr:viewer.conversation?.emotion??viewer.activeExpr);
      const target=pupilTarget(tone);
      this.pupilBias+=(target-this.pupilBias)*-Math.expm1(-dt*6.7);
      st.pupilBias=this.pupilBias;
      // Follow the broad phrase envelope of the already playing speech.
      // Fast consonants should not make the eyebrows vibrate.
      const level=st.voiced?clamp(st.lipOpen):0;
      this.syllable+=(level-this.syllable)*-Math.expm1(-dt*12);
      this.phrase+=(this.syllable-this.phrase)*-Math.expm1(-dt*3.9);
      const rise=clamp(this.syllable-this.phrase)*.47;
      const pause=clamp(this.phrase-this.syllable)*.53;
      const beat=(viewer.conversation?.prosody?.beat||0)*(viewer.stage?.quiet?.15:1);
      const pitch=(viewer.conversation?.prosody?.pitch||0)*(viewer.stage?.quiet?.15:1);
      const lift=beat*(tone==='curious'?.19:tone==='surprised'?.15:.084)+pitch*.22;
      if(!manual?.has('brow')){
        st.browLiftL=clamp((st.browLiftL||0)+a.liftL+rise+lift,-1,1);
        st.browLiftR=clamp((st.browLiftR||0)+a.liftR+rise*.58+lift*.42,-1,1);
        for(const k of ['browTiltL','browTiltR'])st[k]=clamp((st[k]||0)+a.tilt,-1,1);
      }
      for(const k of ['eyeL','eyeR'])if(!manual?.has(k))st[k]*=1-clamp(a.close+pause);
      if(!manual?.has('mouth'))st.smile=clamp(st.smile+a.smile+(tone==='happy'?.115:0)*beat,-1,1);
      if(!manual?.has('blush'))st.blush=clamp(st.blush+a.warm);
    }
  }
  Object.assign(Acting,{detail,has,start});
  if(typeof module==='object')module.exports=Acting;
  else root.DailyActing=Acting;
})(globalThis);
