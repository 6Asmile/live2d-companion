/* Art registration and depth sorting for the full figure. The head renderer
 * stays in its native coordinate system, even below v=1 and beyond x=0..1. */
((root)=>{
  'use strict';
  const {Arm,frame,names,duration,clamp,lerp,fade}=ArmRig;
  const {sin,cos,abs,PI}=Math;
  const parts=AsunaStageParts.parts,base='assets/asuna/stage/',ids=['L','R'];
  const query=new URLSearchParams(location.search);
  const point=(m,x,y)=>[m[0]+m[2]*x+m[3]*y,m[1]+m[4]*x+m[5]*y];
  const preset=(cfg)=>cfg.id==='asuna'&&cfg.rigVersion===2&&cfg.bodyRig?.version===1&&!query.has('classic');
  function floorShade(){
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=96;
    const c=canvas.getContext('2d'),r=c.createRadialGradient(48,48,0,48,48,48);
    r.addColorStop(0,'rgba(0,0,0,1)');r.addColorStop(.45,'rgba(0,0,0,.75)');r.addColorStop(1,'rgba(0,0,0,0)');
    c.fillStyle=r;c.fillRect(0,0,96,96);
    return canvas;
  }
  function descriptors(layers){
    const extra=[];
    function add(slot,side,part,cols,rows,pose=null){
      const id=slot+'_'+(side||'both')+(pose?'_'+pose:'');
      const meta=parts[part];
      extra.push({id,part,slot,side,meta,pose,cols,rows,bbox:[0,0,1,1],visible:true,
         cropped:true,src:meta?base+part+'.png':'',deformType:'stage',procedural:meta?null:'floor'});
    }
    for(const side of ids){
      const parent=layers.find(l=>l.id==='front_side_'+side);
      for(const strand of [0,1]){
        extra.push({...parent,id:'wisp_'+side+'_'+strand,slot:'wisp',strand,
          parentId:parent.id,clipUV:[parent.bbox[0],.365,parent.bbox[2],parent.bbox[3]],
          deformType:'stage',cropped:true});
      }
      add('shadow',side,'floor',2,2);
      add('tail',side,side==='L'?'tail':'tail_R',16,34);
      add('thigh',side,'thigh',8,18);
      add('shin',side,'shin',8,18);
      add('knee',side,'knee',6,8);
      add('shoe',side,'shoe',8,12);
      add('sleeve',side,'sleeve_'+side,18,46);
      // The sleeve shares the old full-canvas UV convention with the upper
      // arm. The same attachment coordinates feed both material solvers.
      const arm=layers.find(l=>l.material==='sleeve'&&l.side===side);
      Object.assign(extra.at(-1),{bbox:arm.bbox,material:'sleeve'});
      for(const pose of ['open','angle','relax','point','hold','back'])add('hand',side,'hand_'+side+'_'+pose,16,22,pose);
    }
    add('skirt',null,'skirt',32,20);
    return root.DailyWardrobe?DailyWardrobe.descriptors(layers,extra):extra;
  }
  function enabledLayers(layers){
    const prepared=layers.map(l=>{
      const part=l.id==='body_base'?'tunic':l.material==='sleeve'?'upper_'+l.side:null;
      return part?{...l,src:base+part+'.png'}:l;
    });
    return root.DailyWardrobe?DailyWardrobe.layers(prepared):prepared;
  }
  // The moving hand can be farther from the spine on the approach than
  // in the hero pose. Bounds cover the sweep, including the fingertips.
  const sweepRadius={
    wave:935,peace:849,heart:795,thumb:778,ok:875,point:1073,present:903,
    promise:744,salute:896,cheer:910,open_arms:1115,braid:886,stretch:1048,
    breath:787,step:962,heel:776,knee:881,ankle:834,backstep:793
  };
  // Half-length greetings bend forward first (DailyMotion.posture). Use
  // their own reach including the approach, not the full-stage backswing.
  const bustReach={
    wave:692,peace:720,heart:652,thumb:646,ok:751,point:825,present:668,
    promise:635,salute:696,cheer:679,open_arms:876,braid:715,breath:726
  };
  function camera(viewer,mode,atRest=false){
    if(viewer.stage?.daily&&mode!=='stage'){
      const cv=viewer.canvas,h=Math.max(1,cv.clientHeight),w=cv.clientWidth;
      const small=window.innerWidth<=680;
      const top=small?Math.min(86,h*.23):Math.min(h*.13,54);
      const bottom=small?Math.min(h*.19,57):Math.min(h*.2,72);
      const bust=mode==='bust',feet=mode==='feet',hand=mode==='hands';
      if(mode==='portrait'){
        // Include the crown, the clavicles and the earrings with room for
        // the near lock to swing. Use the same support foot as full view.
        const inset=small?Math.min(top,49):top;
        const clear=Math.max(1,viewer.frameWidth||w);
        const stance=viewer.stage.stance;
        // Hold framing through a left-to-right turn. The profile extends
        // behind the ear as well as in front of the nose on narrow screens.
        const wide=viewer.stage.performance?.cue?.route||stance?.aim.startsWith('profile-');
        const side=wide?1:fade(Math.abs(stance?.profile||0)*1.53);
        const z=Math.min((h-inset-bottom)/595,clear/(492+154*side));
        const mid=445+clamp(((h-inset-bottom)/z-595)*.32,0,146);
        // Reserve space in front of the eyes at the end of a turn. Only
        // follow the sustained pose, never chase the gaze or a cheek drag.
        const lead=(stance?.head||0)*(26+38*fade((800-clear/z)/300)*(1-side)-16*side);
        // Follow the planned change of support through the camera's own
        // easing. A close-up should not sway by an entire stride, nor
        // chase the small shifts of an idle shoulder.
        const gait=viewer.stage.locomotion;
        const balance=(gait?.pivot?.center||0)*.84;
        return {x:(viewer.frameShift||0)-((gait?.base||0)+balance+lead)*z/h,
          y:(bottom-inset)*.5/h+(mid-768)*z/h,zoom:z*1536/h};
      }
      if(mode==='fabric'){
        // Fit the highest collar and longest hem. Reserve space for the view
        // buttons and keep the two shoulder seams visible on a narrow phone.
        const safe=h-bottom,z=Math.min(safe/1440,w/1104);
        const center=512+(viewer.stage.locomotion?.base||0);
        // When width limits the scale, show the whole head if there is
        // enough room. Otherwise frame from the collar down.
        const upper=safe/z>=1860?Math.max(20,1290-safe/(2*z)-135):544;
        const mid=upper+safe/(2*z);
        return {x:(512-center)*z/h,y:bottom*.5/h+(mid-768)*z/h,zoom:z*1536/h};
      }
      let head=feet?1244:hand?460:bust?143:118;
      const foot=feet?2725:hand?1550:bust?1355:2697;
      const stage=viewer.stage,action=atRest?null:stage.action;
      if((mode==='full'||bust)&&action?.name==='stretch')head=-84;
      let mid=(head+foot)*.5,cx=512;
      if(hand){
        const side=action?.source==='command'?action.side:stage.settings.side;
        const a=stage.arms[side];
        const palm=a.palm||a.W;
        cx=.26*512+.74*palm[0];mid=.22*824+.78*palm[1];
      }
      let span=hand?839:feet?1136:bust?926:w<500?1376:1780;
      if((mode==='full'||bust)&&action&&sweepRadius[action.name]){
        const side=action.side==='L'?-1:1;
        const extent=(bust&&bustReach[action.name])||sweepRadius[action.name];
        const limit=w*(foot-head)/(h-top-bottom);
        const twoArms=['open_arms','stretch','breath','heel','knee','step','cheer','ankle','backstep'].includes(action.name);
        const reserve=bust?432:584;
        const pan=twoArms?0:clamp(extent-Math.max(span,limit)/2,0,Math.min(190,(extent-reserve)/2));
        cx+=side*pan;
        span=Math.max(span,(extent-pan)*2);
      }
      cx+=stage.locomotion?.base||0;
      const z=Math.min((h-top-bottom)/(foot-head),w/span);
      if(bust&&z>0)mid+=clamp(((h-top-bottom)/z-(foot-head))*.36,0,256);
      return {x:(512-cx)*z/h,y:(bottom-top)*.5/h+(mid-768)*z/h,zoom:z*1536/h};
    }
    if(mode==='bust'&&window.innerWidth>980)return viewer.currentChar.camera.bust;
    if(mode==='bust'){
      const cv=viewer.canvas,h=Math.max(1,cv.clientHeight),w=cv.clientWidth;
      const z=Math.min(1.16,w/h*1.22);
      return {x:0,y:.5-Math.min(.30,92/h)+(.135-.5)*z,zoom:z};
    }
    const h=Math.max(1,viewer.canvas.clientHeight),w=viewer.canvas.clientWidth;
    const wide=mode==='stage';
    const mobile=window.innerWidth<=680&&h<window.innerHeight*.9;
    const compact=window.innerWidth<=680||h<=520;
    const narrow=w<640;
    // Cover the calibrated work envelope of both dances, including fingertips
    // at full extension. Reserve controls and subtitles in actual CSS pixels.
    const head=wide?-214:130, foot=wide?2638:2610;
    const top=compact?Math.min(.34,90/h):narrow?Math.min(.31,141/h):.038;
    const transport=wide&&viewer.performancePlayer?.busy;
    const bottom=mobile?(transport?Math.min(.39,121/h):.117):
      transport?Math.min(.38,(compact?118:159)/h):.055;
    const zoom=Math.min((1-top-bottom)*1536/(foot-head),w/h*1536/(wide?3000:1880));
    const y=(bottom-top)*.5+((foot+head)*.5/1536-.5)*zoom;
    return {x:0,y,zoom};
  }
  class Stage{
    constructor(viewer,extras){
      this.viewer=viewer;this.extras=extras;
      this.byId=Object.fromEntries(extras.map(l=>[l.id,l]));
      this.arms={L:new Arm('L',AsunaStageParts.arms.L),R:new Arm('R',AsunaStageParts.arms.R)};
      this.legs=new LegRig.Legs();
      this.daily=!!(root.DailyWardrobe&&root.ArmControl&&root.DailyMotion&&root.DailyGait);
      if(this.daily){
        this.locomotion=new DailyGait.Locomotion();
        if(root.DailyStance)this.stance=new root.DailyStance();
        if(root.DailyPressure)this.pressure=new root.DailyPressure();
        if(root.DailyPerformance)this.performance=new root.DailyPerformance();
        if(root.DailyTailoring)this.tailoring=new root.DailyTailoring();
        this.settings={side:'L',hold:false,tempo:1,drag:1,softness:1};
        this.gear=DailyWardrobe.read();
        DailyWardrobe.equip(this,this.gear,false);
      }
      this.shift=[0,0];this.motion=null;this.danceWeight=0;this.action=null;this.jump=false;
      this.quiet=matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.tracks=root.AsunaScore?.tracks.map((t,i)=>SoloStudy.compile(AsunaScore,i))||[];
      this.drawList=null;this.frame=[0,0,1,0,0,1];
    }
    static preset=preset;
    static layers=enabledLayers;
    static descriptors=descriptors;
    static shade=floorShade;
    camera(mode,atRest=false){return camera(this.viewer,mode,atRest);}
    fitFullBodyPan(){
      const v=this.viewer;
      if(!this.daily||v.cameraMode!=='full'||!v.autoFit||!v.charPosTarget||v.pointer?.leftDown||v.pointer?.rightDown)return;
      // Left-drag remains 1:1 while grabbed. Release under auto framing
      // settles back above the toolbar. An explicit zoom/right-pan opts out.
      const h=Math.max(1,v.canvas.clientHeight),z=v.camTarget.zoom/1536;
      const gutter=Math.min(h*.21,window.innerWidth<=680?55:68)/h;
      const crown=this.action?.name==='stretch'?-84:150;
      const top=Math.min(.18,(window.innerWidth<=680?49:12)/h);
      const lo=(2697-768)*z-.5+gutter-v.camTarget.y;
      const hi=(crown-768)*z+.5-top-v.camTarget.y;
      v.charPosTarget.y=clamp(v.charPosTarget.y,Math.min(0,lo),Math.max(0,hi));
    }
    equip(value,save=true){return this.daily&&DailyWardrobe.equip(this,value,save);}
    // The arm solver already blends each wrist back from its recorded
    // grip. Preserve the other limb's clock unless both hands must meet.
    canShareContact(name,side,c){
      if(!this.daily||!c)return false;
      const spec=DailyMotion.catalog[name];
      if(!spec)return false;
      if(['hand','wrist','elbow','upper','shoulder','forearm','sleeve'].includes(c.part)){
        if(name==='sleeve'||name==='thinking')return false;
        return spec.group==='feet'||(side!==c.side&&!spec.companion);
      }
      if(['shoe','ankle','knee','thigh','shin'].includes(c.part))return spec.group!=='feet';
      return ['sideHair','hair','hem'].includes(c.part);
    }
    gesture(name,side=this.settings?.side||'R',source='manual',delay=0){
      const i=names.indexOf(name);
      const custom=this.daily&&Object.hasOwn(DailyMotion.catalog,name)?DailyMotion.catalog[name]:null;
      if((i<0&&!custom)||this.motion?.active||!ids.includes(side))return false;
      if(source==='conversation'&&((this.action&&this.action.source!=='idle')||
         this.viewer.contact&&!this.canShareContact(name,side,this.viewer.contact)))return false;
      // An inward lift can reach the same upright forearm on either side
      // of the angle seam. Test its direction in the image.
      const stayUp=this.daily&&custom?.group==='hand'&&custom.pose[1]>102&&
        this.action?.side===side&&Math.cos(this.arms[side].beta)<Math.cos(1.84)&&delay<=0;
      if(this.action){
        this.action.interrupted=true;
        if(this.daily)DailyMotion.interrupt(this);
        this.locomotion?.interrupt(this.action);
        for(const arm of Object.values(this.arms))arm.interrupt();
      }
      this.action={name,t:-clamp(delay,0,.7),side,source,stayUp,weight:0,duration:custom?.duration||duration[i]};
      return true;
    }
    stopGesture(){
      if(this.action){
        this.action.interrupted=true;
        if(this.daily)DailyMotion.interrupt(this);
        this.locomotion?.interrupt(this.action);
        for(const arm of Object.values(this.arms))arm.interrupt();
      }
      this.action=null;
    }
    press(c){
      if((c.part==='cheek'||c.part==='crown')&&
         (this.stance?.profile||this.stance?.turn||this.performance?.cue?.route))
        c.startYaw=this.stance.yaw;
      const limb=['hand','wrist','elbow','upper','shoulder','forearm','sleeve'];
      if((this.daily?limb:['hand','wrist']).includes(c.part))this.arms[c.side]?.press(c);
      // The outfit's upper panel has a local, clavicle-pinned drag. The
      // waist and belt still transfer weight and initiate a follow step.
      c.onPanel=c.part==='armor'&&this.byId[c.layerId]?.sewn===true;
      if(!c.onPanel)this.locomotion?.press(c);
      this.pressure?.press(this,c);
      if(this.daily&&['shoe','hand','wrist'].includes(c.part)){
        // Grip is anchored in bone space. A new shoe angle or palm cel
        // can replace the original hit mesh while the pointer is down.
        const a=this.arms[c.side],leg=this.legs.sides[c.side==='L'?0:1];
        const isFoot=c.part==='shoe',joint=isFoot?leg.A:a.W;
        const angle=isFoot?leg.roll:a.gamma;
        const x=c.grabU*1024-joint[0],y=c.grabV*1536-joint[1];
        c.local=[x*cos(angle)-y*sin(angle),(x*sin(angle)+y*cos(angle))/(isFoot?1:a.handDepth||1)];
      }
    }
    release(c,cancel){
      for(const a of Object.values(this.arms))a.release();
      this.locomotion?.release(c,cancel);
      this.pressure?.release(c,cancel);
      if(cancel||!c||c.onPanel)return;
      if(this.daily&&c.kind==='hold'&&this.viewer.rigOptions.touch){
        const hold={hand:'promise',wrist:'thumb',shoulder:'stretch',shoe:'ankle',knee:'knee',shin:'backstep',
                    belt:'hip',waist:'hip',sideHair:'braid',cheek:'smile',armor:'breath'};
        if(hold[c.part])this.gesture(hold[c.part],c.side,'touch');
        return;
      }
      if(c.kind!=='tap')return;
      if(!this.daily){
        if(['hand','wrist'].includes(c.part))this.gesture('wave',c.side,'touch');
        return;
      }
      const actions={hand:c.repeat?'heart':'wave',wrist:'promise',upper:'stretch',shoulder:'salute',
        elbow:'sleeve',forearm:'sleeve',shoe:c.repeat?'shoe':'tap',shin:'forward',knee:'knee',thigh:'shift',
        armor:'hand_to_heart',belt:'shift',waist:'step',sideHair:'braid',cheek:'smile',hem:'bow'};
      if(actions[c.part]&&this.viewer.rigOptions.touch)this.gesture(actions[c.part],c.side,'touch');
    }
    setBeat(track,t,active=true,jump=false){
      const compiled=this.tracks[track],pose=compiled.pose(t);
      compiled.projected||=ArmRig.projectTrack(compiled);
      this.motion={track,pose,active,projected:compiled.projected,entry:compiled.entries[pose.beat]};
      this.jump=jump;
    }
    leaveDance(){
      if(this.motion)this.motion.active=false;
      this.cue=null;
      this.jump=false;
    }
    advance(dt){
      if(this.daily)DailyMotion.advanceBlend(this,dt);
      const a=this.action;
      if(a){
        const hold=a.source==='command'?a.hold:this.settings?.hold&&a.source==='manual';
        const key=a.duration*(this.daily?DailyMotion.holdPhase[a.name]||.5:.5);
        // Let a new arm gesture start immediately. A second foot cue must
        // not move its support while the previous shoe is still landing.
        const waitForSole=this.locomotion?.handoff?.returnStep&&(a.footwork||DailyMotion.catalog[a.name]?.group==='feet');
        if(a.voiceStart!=null){
          // A local voiced gesture must follow buffering and pauses too.
          a.t=Math.max(0,(this.viewer.voice?.currentTime||0)-a.voiceStart);
        }else if(a.speechClock&&!a.speechClock.ended&&!waitForSole){
          // Follow decoded time. Bound the catch-up after a hidden tab or
          // missed frame so the elbow cannot jump through its return arc.
          a.t+=clamp(a.speechClock.time-a.speechDelay-a.t,0,1.55*dt);
        }else if(!waitForSole&&(!hold||a.t<key)){
          a.t+=dt*(this.settings?.tempo||1);
          if(hold)a.t=Math.min(a.t,key);
        }
        if(a.t<0){a.weight=0;}else a.weight=fade(a.t/.38)*fade((a.duration-a.t)/.48);
        if(a.t>=a.duration)this.action=null;
      }
      if(this.daily&&this.action){
        const a=this.action;
        for(const arm of Object.values(this.arms)){
          const contact=arm.grip?.contact;
          if(contact?.phase==='drag'&&!this.canShareContact(a.name,a.side,contact)){this.stopGesture();break;}
        }
      }
      this.locomotion?.preview(this,dt);
      if(this.daily){
        const v=this.viewer,free=!this.action&&!this.performance?.cue&&!this.quiet&&!this.speaking&&!v.contact&&!this.motion&&!v.motion?.name;
        if(free&&this.settings.idle&&!v.pointer?.leftDown){
          this.idleWait=(this.idleWait||0)+dt;
          if(this.idleWait>(this.idleNext||18)){
            const sequence=['shift','breath','braid','shift','thinking','stretch'];
            const n=this.idleIndex||0;
            this.gesture(sequence[n%sequence.length],n%2?'R':'L','idle');
            this.idleIndex=n+1;this.idleWait=0;this.idleNext=20+Math.sin(n*41)*6;
          }
        }else this.idleWait=0;
        if(!this.settings.viewLocked&&(v.autoFit&&v.cameraMode==='full'||v.autoBust&&v.cameraMode==='bust')&&
            this.framed!==this.action&&!v.pointer?.leftDown&&!v.pointer?.rightDown){
          this.framed=this.action;
          Object.assign(v.camTarget,this.camera(v.cameraMode));
        }
        if(!this.settings.viewLocked)this.fitFullBodyPan();
        if(!this.settings.viewLocked&&v.autoPortrait&&v.cameraMode==='portrait'&&!v.pointer?.leftDown&&!v.pointer?.rightDown)
          Object.assign(v.camTarget,this.camera('portrait'));
        if(!this.settings.viewLocked&&v.cameraMode==='hands'&&v.autoHand&&!v.pointer?.leftDown&&!v.pointer?.rightDown){
          const target=this.camera('hands');
          v.camTarget.x=target.x;v.camTarget.y=target.y;
        }
      }
      if(this.activeName!==(this.action?.name||'')){
        this.activeName=this.action?.name||'';
        document.body.dataset.gesture=this.activeName;
        document.querySelectorAll('button[data-gesture]').forEach(b=>b.classList.toggle('active',b.dataset.gesture===this.activeName));
      }
      const line=this.cue;
      this.accent=this.cueTwist=this.cueLift=0;
      if(line){
        const {time:t,progress:u,phase}=line;
        const ease=sin(PI*u)**2;
        this.accent=ease;
        this.cueTwist=ease*(phase?-.65:.85)*cos(3.7*t-.35);
        this.cueLift=ease*(phase?.89:1.15)*sin(4.1*t-.86);
      }
      const active=this.motion?.active;
      this.danceWeight=clamp(this.danceWeight+(active?1:-1)*dt/.30);
      if(!active&&!this.danceWeight)this.motion=null;
      this.speaking=this.viewer.conversation?.state==='speaking'||(this.viewer.voice&&!this.viewer.voice.paused);
    }
    look(){
      const p=this.motion?.pose;
      if(!p)return this.daily?DailyMotion.bodyLook(this):null;
      const lead=p.look,phase=p.t*PI,fan=this.motion.track===1;
      const cue=this.cueTwist||0,lift=this.cueLift||0;
      const accent=this.accent||0;
      const sway=(p.weightR-.5);
      return {w:fade(this.danceWeight),x:clamp(lead[0]*33*(1-.72*accent)+cue*5.6,-25,25),
        y:clamp(lead[1]*48+2.7*cos(phase*2)-lift*4.3,-24,20),
        z:sway*10+sin(phase)*(fan?4:2.5)-cue*4,bx:clamp(p.yaw*18+cue*3,-13,13),
        bz:sway*17+sin(phase-.6)*(fan?3.5:4.8)+cue*4.5,
        gx:clamp(lead[0]*.9*(1-accent),-.68,.68),gy:.09+lead[1]+.1*lift};
    }
    body([x,y]){
      const p=point(this.frame,x-this.px,y-this.py);
      if(this.stance&&y<1060)this.stance.joint(x,y,p);
      return p;
    }
    step(dt,st){
      if(this.motion&&this.danceWeight>0){
        const p=this.motion.pose,w=this.danceWeight;
        st.smile=clamp(st.smile+w*(.21+.08*cos(p.t*PI/2)+this.accent*.19),-1,1);
        st.blush=clamp(st.blush+w*.11);
        st.browLiftL=clamp(st.browLiftL+w*.12*sin(p.t*PI/2)+this.cueLift*.18,-1,1);
        st.browLiftR=clamp(st.browLiftR+w*.09*sin(p.t*PI/2+.45)+this.cueLift*.18,-1,1);
      }else if(this.action&&!this.daily)st.smile=clamp(st.smile+this.action.weight*.27,-1,1);
      if(this.daily)DailyMotion.faceState(this,st);
      const pivot=this.viewer.currentChar.landmarks.bodyPivot;
      this.px=pivot.x*1024;this.py=pivot.y*1536;
      const theta=st.bodyZ*.45;
      this.frame=frame([this.px+st.bodyX*.028*1024,this.py+(st.bounceY-st.breath*.01)*1536],-theta,0,1);
      this.stance?.step(st,dt,this.locomotion?.pivot?.settled);
      this.legs.step(this,st,dt);
      // Solve the hand at the chin first. Its elbow is the other hand's
      // contact target on this same tick, regardless of handedness.
      const support=this.daily&&this.action?.name==='thinking'&&this.action.side==='R';
      for(const s of support?['R','L']:ids){
        const i=s==='L'?0:1;
        const a=this.arms[s];
        a.step(dt,st,this,this.motion?.pose.limbs[i]);
        if(this.daily)root.DailyForms.advance(a,dt);
        const joint=this.body(a.art.shoulder);
        const base=a.sign*a.rest[0]-theta;
        const delta=Math.atan2(sin(a.alpha-base),cos(a.alpha-base));
        // The shoulder piece is attached to the collar by a short strap,
        // not welded to the humerus. Let the free end follow with a lag.
        const target=this.daily?clamp(delta*(.84+fade((abs(delta)-.28)/1.18)*.13),-1.64,1.64):delta*.82;
        a.drape=lerp(a.drape??target,target,1-Math.exp(-dt*(this.daily?27:16)));
        const ornamental=base+(this.daily?a.drape:target);
        const recede=a.sign*(this.stance?.sine||0);
        a.plateWidth=1-(this.stance?.deep||0)*recede*(recede>0?.206:.054)*
          (1-.74*fade((abs(delta)-.24)/1.24));
        const length=this.daily?Math.max(.64,a.uScale*(1-.054*fade((abs(delta)-.54)/1.38))):1;
        a.plate=frame([a.S[0],lerp(joint[1],a.S[1],.68)],ornamental,a.sign*a.rest[0],length);
      }
      const c=st.contact;
      if(c?.local){
        const a=this.arms[c.side],leg=this.legs.sides[c.side==='L'?0:1],isFoot=c.part==='shoe';
        const angle=isFoot?leg.roll:a.gamma,root=isFoot?leg.A:a.W;
        const [x,distal]=c.local;
        const y=distal*(isFoot?1:a.handDepth||1);
        c.liveU=(root[0]+x*cos(angle)+y*sin(angle))/1024;
        c.liveV=(root[1]+y*cos(angle)-x*sin(angle))/1536;
      }
      this.performance?.step(this,st,dt);
      this.tailoring?.step(this,st,dt);
      this.pressure?.step(this,dt);
      st.arms=this.arms;st.daily=this.settings;
      if(this.daily&&this.action?.name==='braid'){
        const t=DailyMotion.phase(this.action);
        const a=this.arms[this.action.side],contact=1-fade((a.templeDistance-12)/48);
        if(contact>0)st.brush={side:a.side,w:contact*DailyMotion.envelope(t,.245,.363,.6,.758),u:fade((t-.33)/.39)};
      }
      st.travelX=this.shift[0]/1536*.41;
      st.travelY=this.shift[1]/1536*.35;
      this.jump=false;
    }
    // Reapply the material offset in local coordinates. This keeps the
    // garment physics on the arm without moving the shoulder joint twice.
    upper(layer,u,v,out,k){
      const a=this.arms[layer.side],sx=a.art.shoulder[0],sy=a.art.shoulder[1];
      const plate=layer.material==='shoulder',m=plate?a.plate:a.upp,x=u*1024,y=v*1536;
      const dx=x-this.px,dy=y-this.py,q=this.frame;
      const fx=out[k]*1024-(q[0]+q[2]*dx+q[3]*dy),fy=out[k+1]*1536-(q[1]+q[4]*dx+q[5]*dy);
      // Project the badge in the plate's own frame. The trim keeps its
      // length as the far plate turns away and its width foreshortens.
      const width=plate&&this.daily?a.plateWidth:1;
      const across=(x-sx+fx)*width;
      out[k]=(m[0]+m[2]*across+m[3]*(y-sy+fy))/1024;
      out[k+1]=(m[1]+m[4]*across+m[5]*(y-sy+fy))/1536;
      if(this.daily&&plate){
        const f=fade((y-sy+49)/119);
        this.stance?.at(x,y);
        const tx=q[0]+q[2]*dx+q[3]*dy+(this.stance?.dx||0),ty=q[1]+q[4]*dx+q[5]*dy+(this.stance?.dy||0);
        out[k]=lerp(tx/1024,out[k],f);
        const lifted=fade((a.shoulderAngle-83*PI/180)/.94);
        const tuck=fade((y-sy+33)/231);
        out[k+1]=lerp(ty/1536,out[k+1]-.047*lifted*tuck*a.uScale,f);
      }
    }

    order(layers){
      if(this.daily)return DailyWardrobe.order(this,layers);
      const q=this.byId,ordered=[],face=[],upper=[],front=[],sleeves=[];
      const near=this.legs.front,depth=near==='R'?['L','R']:['R','L'];
      for(const s of ids)ordered.push(q['shadow_'+s]);
      for(const l of layers){
        if(l.deformType==='back_hair')ordered.push(l);
        else if(l.deformType==='neck'||l.deformType==='body_base')upper.push(l);
        else {
          if(this.viewer.hairRig?.soft&&l.deformType==='front_hair'&&l.side&&l.visible){
            face.push(q['wisp_'+l.side+'_0'],q['wisp_'+l.side+'_1']);
          }
          face.push(l);
        }
      }
      for(const s of ids)ordered.push(q['tail_'+s]);
      for(const s of depth)for(const id of ['thigh','shin','knee','shoe'])ordered.push(q[id+'_'+s]);
      ordered.push(q.skirt_both);
      ordered.push(...upper);
      const armOrder=this.arms.L.W[2]>this.arms.R.W[2]?['R','L']:['L','R'];
      for(const s of armOrder){
        const arm=this.arms[s],dest=arm.front?front:sleeves;
        if(layers.some(l=>l.material==='sleeve'&&l.side===s&&l.visible)){
          dest.push(q['hand_'+s+'_'+arm.shape],q['sleeve_'+s]);
        }
      }
      ordered.push(...sleeves,...face,...front);
      this.drawList=ordered;
      return ordered;
    }
    // The two narrow secondary locks use the same traced material coordinates
    // as the main lock. Their separate guide chains move the tips. Width
    // changes across a row, never along a shared seam at the temple.
    wisp(gl,l,st){
      const parent=this.viewer.layers.find(p=>p.id===l.parentId);
      if(parent.opacity===0&&!st.contact){l.opacity=0;return;}
      const rig=this.viewer.hairRig,main=rig.chains[parent.id],guide=rig.strands[parent.id][l.strand];
      const side=main.side,inner=l.strand===1;
      const {mesh}=l,src=parent.mesh.deformedPos,dest=mesh.deformedPos;
      const lines=side<0?[64,79,87,92,89,79,66,54,51,54,65,87]:[60,53,47,39,41,52,63,78,87,87,75,52];
      const [x0,,x1]=l.bbox;
      const gain=clamp(st.pHair,0,1.25),d=inner?-1:1;
      const stride=2*(mesh.cols+1);
      let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
      for(let r=0;r<=mesh.rows;r++){
        const f=r/mesh.rows,j=f*(lines.length-1),idx=r*stride;
        const px=lerp(lines[Math.floor(j)],lines[Math.ceil(j)],j%1);
        const col=clamp(px/((x1-x0)*1024))*mesh.cols;
        const a=idx+2*Math.floor(col),b=idx+2*Math.ceil(col);
        const cx=lerp(src[a],src[b],col%1),cy=lerp(src[a+1],src[b+1],col%1);
        const knot=main.vertices[idx/2];
        const sample=g=>lerp(g.links[knot.j-1].x,g.links[knot.j].x,knot.t);
        const lag=this.daily?(main.trail-main.pullX)*.4:0;
        const bend=clamp((sample(guide)-sample(main))*gain+lag*(inner?.43:1),-.039,.039);
        const w=fade((f-.31)/.62);
        const free=side*d*(inner?17:29)*(.91+.18*sin(f*5.5+(inner?0:2)));
        const dx=w*(free/1024+bend*1.12);
        const dy=-w*(inner?56:21)/1536;
        const taper=inner?.21:.36;
        for(let k=idx;k<idx+stride;k+=2){
          const x=cx+dx+(src[k]-cx)*taper,y=cy+dy+(src[k+1]-cy)*taper;
          dest[k]=x;dest[k+1]=y;
          minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);
        }
      }
      l.opacity=parent.opacity;
      const r=l.bounds||=new Float32Array(4);
      r[0]=minX;r[1]=minY;r[2]=maxX;r[3]=maxY;
      gl.bindBuffer(gl.ARRAY_BUFFER,mesh.posBuf);gl.bufferSubData(gl.ARRAY_BUFFER,0,dest);
    }
    deform(gl,l,st){
      if(l.slot==='jewel')return this.performance.accessory(this,gl,l,st);
      if(l.slot==='bodice')return this.viewer.deformGarment(l,st);
      if(l.slot==='wisp')return this.wisp(gl,l,st);
      const {baseUV:uv,deformedPos:out,posBuf}=l.mesh,{slot,side,meta}=l;
      const a=this.arms[side],leg=this.legs.sides[side==='L'?0:1],s=leg.sign;
      const c=st.contact,pressed=c?.layerId===l.id&&this.viewer.rigOptions.cloth?c.weight:0;
      const width=meta?.w||96,height=meta?.h||96;
      let ox=meta?.origin?.[0]||0,oy=meta?.origin?.[1]||0,sx=1,sy=1;
      if(meta?.bindScale){sx=meta.bindScale[0];sy=meta.bindScale[1];}
      let m=leg[slot],minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
      l.opacity=l.overBodice?this.stance.deep:1;
      switch(slot){
        case 'liner':m=frame(leg.H,leg.alpha,0,leg.thighScale);break;
        case 'cap':m=a.cap;break;
        case 'fore':m=a.fore;break;
        case 'hand':m=a.hand;sx=sy=meta.scale;break;
        case 'sleeve':m=a.low;ox=a.art.elbow[0]-a.art.bounds[0];oy=a.art.elbow[1]-a.art.bounds[1];break;
        case 'shadow':
          sx=2.72;sy=.57;ox=oy=48;l.opacity=leg.contactShade;break;
        case 'skirt':
          m=frame(this.legs.waist,-this.legs.lean,0,1);break;
        case 'tail':{
          const hook=AsunaStageParts.joints['tail_'+side],anchor=this.body(hook);
          if(this.tailoring)this.stance.joint(hook[0],hook[1],anchor);
          m=frame(anchor,-this.legs.lean,0,1);break;
        }
      }
      if(l.mirror)sx*=l.mirror;
      if(this.daily&&!this.baseOnly&&!this.hiddenParts?.has('arm_'+(side==='L'?'left':'right'))&&l.part==='base_lower'&&['sport','knight','sailor','iris','amber','celeste'].includes(this.gear.sleeves))sx*=.79;
      if(this.daily&&!this.baseOnly&&l.part==='base_shin'&&this.gear.socks!=='crew'&&!this.hiddenParts?.has(this.gear.socks==='knight'?'shin_'+side:'sock_'+this.gear.socks+'_'+side))sx*=this.gear.socks==='knight'?.79:.94;
      if(this.daily&&!this.baseOnly&&l.part==='base_thigh'&&this.legwear.thigh==='tights'&&!this.hiddenParts?.has('sock_thigh_L'))sx*=.91;
      if(this.daily&&!this.baseOnly&&!this.hiddenParts?.has('knee_L')&&l.part==='base_knee'&&this.legwear.knee==='knight')sx*=.81;
      const style=this.gear?.sleeves;
      const sleeved=l.part==='base_upper'&&!this.baseOnly&&['sport','short','sailor','iris','amber'].includes(style)&&
        !this.hiddenParts?.has((style==='short'?'sailor':style)+'_upper_'+side);
      const footSkin=l.role==='foot',bareAnkle=footSkin&&
        this.hiddenParts?.has('instep_white_'+side)&&this.hiddenParts?.has('instep_dark_'+side);
      const ankleJoin=l.role==='ankle'||l.part==='practice_sock'||footSkin;
      const cloth=this.viewer.rigOptions.cloth?clamp(st.pCloth*3*(this.settings?.softness||1),0,1.65):0;
      const flex=slot==='sleeve'?Math.min(1,abs(sin((a.beta-a.alpha)*.5))):0;
      const lat=slot==='hand'?a.fingers-a.spread:0;
      const digits=slot==='hand'&&this.daily&&root.DailyDigits?.offsets(l,a);
      const stocking=slot==='shin'&&l.part.startsWith('sock_');
      const sleeve=slot==='sleeve'&&this.viewer.rigOptions.cloth&&this.viewer.garmentRig;
      const narrowUnderPlate=this.daily&&!this.baseOnly&&l.part==='base_thigh'&&this.legwear.thigh==='knight'&&!this.hiddenParts?.has('boot_thigh_L');
      const xy=l.mesh.jointXY,blend=l.mix;
      // Only a V-sign folds two fingers into the palm. Applying this
      // correction to a relaxed hand rolling open can turn its thumb inside out.
      const folding=blend&&(l.pose==='peace'||blend.b.pose==='peace');
      const fold=folding&&(l.mesh.fold||blend.b.mesh.fold);
      const closing=fold?fade((l.mesh.fold?blend.w:1-blend.w)*1.72):0;
      const other=slot==='hand'&&blend?root.DailyDigits?.offsets(blend.b,a):null;
      // The hem travels on the second, slower spring already used for the
      // tails. It shares the same history during a costume change. The
      // embroidered brocade is heavier and keeps its shape longer.
      const silk=l.silk&&this.viewer.toggles?.physics!==false?cloth:0;
      const satin=l.part==='satin_skirt';
      const pleats=this.tailoring&&(l.part==='celeste_skirt'||l.id==='skirt_both');
      const drift=silk?clamp(this.legs.tail/1.32-this.legs.swing,-88,88)*silk:0;
      const hem=silk&&this.tailoring?.border?.id===l.id?this.tailoring.border:null;
      const flow=drift+.26*this.legs.swing*silk;
      l.sheen=silk?clamp((flow+(hem?.pullX||0)*.46+(hem?.lagX||0)*.55)/98,-1,1)
        *(satin?1:.74):0;
      const delta=this.fabricDelta||=[0,0];
      const depthScale=this.stance&&['cap','fore','sleeve','hand'].includes(slot)?
        root.DailyShoulder.scale(a,this):1;
      const deltoid=l.part==='base_upper'&&root.DailyShoulder?.exposed(this)?
        root.DailyShoulder.capScale(a.cap[2]):1;
      const seat=l.part==='base_upper'&&this.daily?root.DailyShoulder.elbowScale(a,this):1;
      const foreSeat=l.part==='base_lower'&&this.daily?root.DailyShoulder.forearmSeat(a,this):1;
      const elbowPanel=this.daily&&root.DailyShoulder?.sleeveFrame(l,a,cloth);
      for(let k=0;k<uv.length;k+=2){
        const u=uv[k],v=uv[k+1];
        let x=(u*width-ox)*sx,y=(v*height-oy)*sy;
        if(xy){
          x=xy[k];y=xy[k+1];
          if(blend){
            const {b,c,w,z}=blend,turn=b.mesh.jointXY,flex=c.mesh.jointXY;
            x+=(turn[k]-x)*w+(flex[k]-x)*z;
            y+=(turn[k+1]-y)*w+(flex[k+1]-y)*z;
            if(fold){
              const weight=closing*(l.mesh.fold?1-w:w);
              x+=fold[k]*weight;y+=fold[k+1]*weight;
            }
          }
        }
        if(this.daily&&leg.perspective){
          // The moving leg advances slightly in scale. Weight the effect
          // from the pelvis down and leave the distance to the sole fixed.
          const z=leg.perspective;
          if(slot==='thigh')x*=1+.051*z*fade((y+430)/406);
          if(slot==='knee')x*=1+.051*z;
          if(slot==='shin')x*=1+(.051+.027*fade(y/532))*z;
          if(slot==='shoe'){
            x*=1+.078*z;
            y+=z*.048*(y-175)*fade((y+20)/124);
          }
        }
        if(stocking)x*=1-.159*fade((y-481)/105);
        if(narrowUnderPlate){
          x*=1-.319*fade((y+463)/113);
        }
        if(this.daily&&slot==='liner'){
          // The upper seam stays under the yoke. The lower band pivots
          // with the femur, not with the skirt or the ankle.
          x*=1-.06*fade((-y+43)/78);
          if(!this.baseOnly)y*=.94;
        }
        if(this.daily&&l.part==='base_shin'&&this.gear.socks==='rose'&&!this.baseOnly)x*=1-.17*fade((y-314)/98);
        if(this.daily&&l.part==='base_shin'&&(this.baseOnly||this.gear.socks==='crew')&&!this.hiddenParts?.has('sock_crew_L'))x*=1-.19*fade((y-385)/55);
        if(slot==='sleeve'){
          x=u*1024-a.art.elbow[0];y=v*1536-a.art.elbow[1];
          if(sleeve){
            delta[0]=delta[1]=0;
            sleeve.deform(l,st,k/2,u,v,delta,0);
            // Both the elbow and the cuff are sewn to the arm. Bias
            // secondary motion to the fabric between those anchors.
            const t=this.daily?.12+.63*fade((y-7)/85)*(1-fade((y-180)/103)):1;
            x+=delta[0]*1024*t;y+=delta[1]*1536*t;
          }
          const elbow=Math.exp(-(y*y)/4900);
          const tip=fade((y-166)/172);
          x+=a.cuff*(this.daily?11:32)*tip*cloth;
          y+=cloth*elbow*(flex*7*sin((y+12)/33)+.09*x*flex);
          if(pressed&&c.part==='forearm'){
            const f=pressed*cloth*Math.exp(-((u-c.u)**2/.0028+(v-c.v)**2/.003));
            x+=f*clamp(c.dx*230,-16,16);y+=f*(clamp(c.dy*142,-13,13)-4);
          }
        }else if(slot==='cap'||slot==='fore'){
          const fore=slot==='fore',fabric=!l.part.startsWith('base_');
          const flex=Math.sin(a.beta-a.alpha);
          if(fabric){
            const free=fade((v-.08)/.55)*(1-fade((v-.61)/.26));
            const drift=(a.cuff*29+st.wind*3.8*sin(st.time*2.6+v*4+s))*free*cloth;
            x+=drift;
            if(elbowPanel){
              root.DailyShoulder.sleevePoint(elbowPanel,x,y,delta);
              x=delta[0];y=delta[1];
            }else{
              const fold=Math.exp(-(((fore?y:y-a.length[0])/74)**2));
              x+=fold*flex*7;
              y+=fold*(sin(y/28)*7+flex*x*.10)*cloth;
            }
          }else if(!fore){
            if(sleeved){
              const cover=1-fade((y-50)/137);
              x*=1-.19*cover;if(y<0)y*=.69;
            }
            if(y<0)y*=deltoid;
            x*=1-.14*fade((y-118)/160);
            if(y>a.length[0])y=a.length[0]+(y-a.length[0])*seat;
          }else if(y<0)y*=foreSeat;
        }else if(slot==='shoe'&&l.role){
          if(footSkin&&(!leg.shoeHidden||leg.sockVisible)){
            // Compress the hidden toe box before weighting yaw. Otherwise
            // the ball can swing outside the sock when the foot turns.
            const exposed=bareAnkle&&!leg.sockVisible;
            x*=exposed?.84:.59;y=y>0?y*(exposed?.60:.27):y;
          }
          // The articulated ankle follows the tibia. The shoe and toe
          // box move as one registered body, including heel contact.
          // Bound residual perspective to a few art units.
          const forward=Math.max(0,x*s);
          const foot=fade((y-23)/127);
          const sock=leg.shoeHidden;
          const guide=leg.heelLift-Math.max(0,-leg.tip)*24;
          if(l.role==='shoe'||sock){
            const pivot=clamp(1-leg.yaw*.33+forward*.0035,.67,1);
            y+=foot*(guide*pivot-leg.ankleFlex*(1-foot)*7);
            const turn=sock?leg.yaw*.046:leg.yaw*.033;
            const a=s*turn*fade((y+7)/83);
            const X=x*cos(a)+y*sin(a);
            y=y*cos(a)-x*sin(a);x=X;
          }
          if(l.role==='foot'&&leg.shoeHidden)x*=.91;
          if(l.role==='ankle'&&['mary','butterfly','latte'].includes(this.gear.shoes)){
            // Only the overlap behind the sewn stocking is visible.
            // A compressed but monotone bridge does not fold on itself.
            x*=.75;
            if(y>0)y*=.26;
          }
          if(l.role==='ankle'&&this.gear.shoes==='loafer'){
            y-=fade((y-41)/69)*24;
          }
        }else if(slot==='hand'){
          const fingerV=blend?lerp(v,blend.b.mesh.baseUV[k+1],blend.w):v;
          const digit=fade((.61-fingerV)/.53);
          if(!xy&&meta.wrist)x*=lerp(1,22.4/meta.wrist,fade((v-.70)/.193));
          const twist=sin(3.7*st.time+s*.8)*(.35+.42*a.spread);
          x+=digit*(s*(lat*3.6+twist)-a.cuff*4);
          x*=1+digit*(.027*(a.fingers-.6)+.026*lat);
          y+=digit*digit*abs(x)*.013*twist;
          if(digits||other){
            const w=blend?.w||0;
            x+=(digits?.[k]||0)*(1-w)+(other?.[k]||0)*w;
            y+=(digits?.[k+1]||0)*(1-w)+(other?.[k+1]||0)*w;
          }
        }else if(slot==='tail'||slot==='skirt'){
          const skirt=slot==='skirt',f=fade((v-.08)/.88),edge=skirt?Math.min(1,Math.abs(x)/247):1;
          const shorts=l.part==='pearl_skirt'||l.part==='sport_skirt'||l.part==='practice_shorts'||l.role==='cover';
          const swing=cloth*(skirt?this.legs.swing*(shorts?.26:.81):this.legs.tail*1.2);
          if(shorts){
            // A short trouser leg is supported by a single thigh. Separate
            // the centre seam and the three stitched boundaries from the
            // loose edge so a diagonal tug cannot invert the opposite leg.
            const right=x>0,side=right?1:-1;
            const on=this.legs.sides[right?1:0];
            const fwd=fade((y-42)/259),zone=fade((abs(x)-9)/85);
            const room=on.K[0]-on.H[0];
            const pull=clamp(room,-340,340)*(.15+.21*zone)*fwd;
            x+=pull*fade((abs(x)+5)/51)+swing*fwd*.36;
            y-=fwd*(on.lift*(.049+.1*zone)+abs(pull)*.085);
            if(pressed&&l.role!=='cover'&&c.side===(right?'R':'L')){
              const reach=this.settings?.drag||1;
              const fold=fade((v-.17)/.735)*fade((abs(x)-1)/160)*pressed;
              const arc=Math.exp(-(((u-c.u)/.25)**2));
              const tug=fold*(.63+.37*arc);
              const lift=clamp(-c.dy*1004*reach,-19,87);
              x+=tug*(clamp(c.dx*420*reach,-23,23)-side*lift*.085);
              y-=tug*lift;
              x+=side*fold*clamp(lift/47)*4.5*sin(24*v+u*3);
            }
          }else{
            const open=skirt?(u<.5?-1:1)*edge*this.legs.open*.53:s*Math.max(leg.clearance,this.legs.open*.32);
            const wave=cloth*(clamp(st.wind,0,1.4)*10+Math.abs(swing)*.047)*sin(st.time*1.77+(skirt?u*8:s)+v*3);
            x+=f*(swing+open+wave);
            y-=f*(Math.abs(swing)*.105+(skirt?this.legs.open*(.20+.28*edge):leg.lift*.09)+wave*.46);
            if(silk){
              // Keep the band pinned, move the skirt train and curl the
              // loose edge. No independent oscillation while at rest.
              const free=fade((v-.37)/.61),ruffle=fade((v-.69)/.29);
              const flutter=(hem?.lagX||0)*.4;
              const load=clamp((drift+.3*swing+flutter)/86,-1,1);
              const phase=sin(u*(satin?39:29)+v*5-1.4*load);
              x+=free*drift*(satin?.41:.25)+ruffle*phase*load*(satin?4.2:2.4);
              y+=ruffle*load*((u-.5)*18+phase*(satin?8:4.2));
              if(hem){
                const lateral=Math.exp(-((u-hem.u)**2)/.092);
                const below=fade((v-hem.v+.04)/Math.max(.26,1-hem.v));
                const loose=free*lateral*(.12+.40*below)*fade((hem.v-.12)/.46);
                x+=loose*hem.lagX;
                y+=loose*hem.lagY;
              }
              if(l.part==='jade_skirt'){
                // The jade tassel is part of the embroidery drawing. Ease
                // its distal strands without moving the knot or waistband.
                const t=fade((v-.18)/.41)*fade((.74-v)/.15);
                const line=.300-.042*t;
                x+=t*Math.exp(-((u-line)**2)/.0064)*clamp((flow+flutter)*.19,-11,11);
              }
            }
            if(pressed){
              const local=f*pressed*Math.exp(-((u-c.u)**2/.065+(v-c.v)**2/.108));
              const reach=this.settings?.drag||1;
              const dx=clamp(c.dx*1180*reach,-165,165),dy=clamp(c.dy*776*reach,-80,89);
              const limit=l.silk?Math.max(1,Math.hypot(dx/137,dy/87)):1;
              x+=local*dx/limit;
              y+=local*dy/limit;
            }
          }
        }
        x*=depthScale;
        if(this.tailoring&&slot==='tail'){
          this.tailoring.train((u*width-ox)*sx,(v*height-oy)*sy,s,delta);
          x+=delta[0];y+=delta[1];
        }else if(pleats){
          this.tailoring.skirt((u*width-ox)*sx,(v*height-oy)*sy,l.id==='skirt_both',delta);
          x+=delta[0];y+=delta[1];
        }else if(slot==='skirt'&&this.stance){
          const f=1-.66*fade((y-30)/360);
          const a=this.stance;
          y-=x*a.hipSin*.078*f;
          x+=f*(x*(a.hipCos-1)+a.hipSin*(30-44*fade(abs(x)/221)));
        }
        let X=(m[0]+x*m[2]+y*m[3])/1024,Y=(m[1]+x*m[4]+y*m[5])/1536;
        if(ankleJoin&&y<65){
          const w=1-fade((y+6)/71),c=cos(leg.beta),d=sin(leg.beta);
          X=lerp(X,(leg.A[0]+x*c+y*d)/1024,w);
          Y=lerp(Y,(leg.A[1]-x*d+y*c)/1536,w);
        }
        if(this.daily&&slot==='hand'&&y>-38){
          const t=fade((y+38)/40),c=cos(a.beta),d=sin(a.beta);
          X=lerp(X,(a.W[0]-x*c-y*d)/1024,t);
          Y=lerp(Y,(a.W[1]+x*d-y*c)/1536,t);
        }
        out[k]=X;out[k+1]=Y;
        minX=Math.min(minX,X);maxX=Math.max(maxX,X);minY=Math.min(minY,Y);maxY=Math.max(maxY,Y);
      }
      const r=l.bounds||=new Float32Array(4);
      r[0]=minX;r[1]=minY;r[2]=maxX;r[3]=maxY;
      this.pressure?.apply(l);
      const clip=this.clip;
      l.outside=!!clip&&(maxX<clip[0]||minX>clip[2]||maxY<clip[1]||minY>clip[3]);
      if(!l.outside){gl.bindBuffer(gl.ARRAY_BUFFER,posBuf);gl.bufferSubData(gl.ARRAY_BUFFER,0,out);}
    }
  }
  root.AsunaStageRig=Stage;
})(globalThis);
