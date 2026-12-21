/* Daily poses use degrees measured outwards from the vertical on each side.
   A pose is [upper, forearm, palm, upperDepth, foreDepth, hand, shoulderLift].
   Camera-space L is the character's right. */
((root)=>{
  'use strict';
  const {sin,cos,abs,PI}=Math;
  const rad=PI/180,clamp=(n,a=0,b=1)=>Math.min(b,Math.max(a,n));
  const fade=n=>clamp(n)**2*(3-2*clamp(n));
  const mix=(a,b,t)=>a+(b-a)*t;
  const sign=id=>id==='L'?-1:1;
  const spec=(label,duration,pose,companion=null,look=[0,-1,2,0],group='hand')=>({label,duration,pose,companion,look,group});
  const foot=(label,duration,arm,companion,look)=>spec(label,duration,arm,companion,look,'feet');
  const catalog={
    wave:spec('挥手',2.58,[59,179,183,10,15,'open',19],null,[6,2,-5,3]),
    peace:spec('比耶',2.51,[45,211,194,26,22,'peace',16],null,[8,1,-6,3]),
    heart:spec('比心',2.76,[32,220,200,32,23,'heart',13],null,[6,0,-5,2]),
    thumb:spec('点赞',2.26,[28,166,178,31,39,'thumb',14],null,[4,2,2,3]),
    ok:spec('没问题',2.38,[48,198,184,18,15,'ok',11],null,[8,2,-3,3]),
    point:spec('指向一旁',2.63,[51,102,98,14,13,'point',8],null,[19,0,3,6]),
    present:spec('请看',2.82,[32,116,112,13,34,'offer',8],null,[16,-5,4,5]),
    promise:spec('拉钩',2.65,[24,172,172,30,55,'promise',9],null,[5,1,3,4]),
    salute:spec('敬礼',2.82,[64,209,225,45,14,'flat',24],null,[3,2,1,2]),
    cheer:spec('加油',2.48,[40,196,196,24,27,'pep',20],[25,189,192,26,37,'pep',8],[5,2,-3,2]),
    hand_to_heart:spec('抚心',2.77,[19,-135,-139,17,19,'soft',13],null,[-5,-5,3,-3],'body'),
    open_arms:spec('展开双臂',3.18,[74,92,100,9,22,'open',16],[66,89,96,7,18,'offer',13],[4,4,2,2],'body'),
    thinking:spec('思考',3.74,[14,-139,-154,26,14,'pinch',9],[20,-89,-97,11,10,'drape',1],[10,5,5,4],'body'),
    braid:spec('拢头发',3.36,[39,202,183,53,15,'comb',18],null,[-11,-3,6,-3],'body'),
    smile:spec('掩笑',2.93,[15,-139,-148,46,17,'gather',10],null,[-7,-3,6,-2],'body'),
    stretch:spec('伸懒腰',3.94,[119,166,181,13,24,'easy',26],[111,164,177,10,17,'soft',23],[-5,9,6,-6],'body'),
    bow:spec('欠身致意',2.94,[14,-62,-50,13,20,'soft',4],[13,-52,-48,9,16,'flat',5],[0,-17,1,0],'body'),
    sleeve:spec('整理袖口',3.31,[21,-60,-42,8,22,'soft',5],[17,-74,-94,23,35,'pinch',6],[12,-12,-3,4],'body'),
    breath:spec('深呼吸',4.34,[35,42,33,23,14,'easy',17],[35,42,33,23,14,'easy',17],[0,7,0,0],'body'),
    hip:spec('单手叉腰',3.38,[46,-55,-30,9,43,'back',4],[12,12,6,5,19,'edge',0],[5,3,-5,5],'body'),
    shift:foot('换重心',3.52,[11,4,3,1,11,'hang',0],[13,8,4,3,12,'hang',0],[6,-1,2,-2]),
    step:foot('侧迈一步',3.22,[30,53,42,4,13,'soft',5],[17,22,19,12,27,'edge',2],[14,-4,3,6]),
    tap:foot('脚尖轻点',3.01,[23,32,24,7,9,'edge',0],null,[8,-10,4,2]),
    forward:foot('向前迈步',3.36,[12,8,4,-8,4,'hang',1],[13,6,4,13,20,'hang',2],[3,-1,1,-2]),
    heel:foot('轻踮脚',3.38,[36,39,25,10,13,'soft',5],[34,38,25,7,11,'soft',5],[4,5,0,1]),
    knee:foot('屈膝抬脚',3.18,[24,44,55,14,24,'soft',8],[36,45,37,18,28,'edge',6],[8,-11,-5,4]),
    walk:foot('原地走',4.61,[19,32,22,8,11,'edge',4],[18,27,19,6,10,'edge',4],[5,-1,-2,2]),
    backstep:foot('后撤一步',3.35,[13,6,5,14,19,'hang',2],[12,8,4,-8,5,'hang',0],[6,-4,-1,2]),
    ankle:foot('脚踝绕环',4.28,[31,36,26,14,17,'soft',7],[25,38,28,13,18,'edge',7],[9,-13,-4,3]),
    shoe:foot('看鞋尖',3.38,[20,25,13,19,12,'soft',2],[23,34,22,5,10,'edge',3],[11,-15,5,3])
  };
  const holdPhase={heel:.366,walk:.385,step:.51,forward:.505,backstep:.517,ankle:.447,braid:.515,cheer:.488};
  const envelope=(t,in0,in1,out0,out1)=>fade((t-in0)/(in1-in0))*fade((out1-t)/(out1-out0));
  // Zero velocity and acceleration at both ends. Move the upper arm
  // before the elbow bends, and let the wrist settle last on contact.
  function travel(t){
    const u=clamp(t);return u*u*u*(10+u*(6*u-15));
  }
  // Integrate a short cosine ramp at each end. A roughly constant mid-
  // stroke speed buys time for the palm to pass the camera-facing axis.
  function sweep(t){
    const ramp=.24,x=clamp(t),u=Math.min(x,1-x);
    const d=u<ramp?.5*(u-ramp/PI*sin(PI*u/ramp)):u-ramp*.5;
    const p=x<.5?d/(1-ramp):1-d/(1-ramp);
    // The forearm covers a larger projected arc as it turns past the
    // camera. Slow down here while keeping both ends at rest.
    const offset=.12*2*PI;
    return p+.061*(sin(2*PI*p-offset)+sin(offset));
  }
  function approach(t){
    return {
      lead:travel(t/.349)*travel((1-t)/.355),
      fold:travel((t-.023)/.334)*travel((.982-t)/.337),
      hand:travel((t-.066)/.305)*travel((.961-t)/.324)
    };
  }
  function phase(action){
    if(!action||action.t<=0||!catalog[action.name])return 0;
    return clamp(action.t/action.duration);
  }
  function requestedLook(stage){
    const a=stage.action,d=a&&catalog[a.name],g=stage.locomotion;
    if(g?.turn&&abs(g.turn)>.003){
      const u=g.turn;
      return {w:clamp(abs(u)*2),x:19*u,y:-2*abs(u),z:3*u,bx:13*u,bz:8*u,gx:u*.58,gy:-.11};
    }
    if(!d){
      const pose=g?.pose;
      const air=pose?pose.R.lift-pose.L.lift:0;
      if(Math.abs(air)>1){
        const dir=Math.sign(air),w=fade(Math.abs(air)/198);
        return {w,x:8*dir,y:-9,z:-3*dir,bx:-4*dir,bz:-6*dir,gx:dir*.28,gy:-.26};
      }
      return null;
    }
    const t=phase(a),s=sign(a.side),f=envelope(t,0,.225,.74,.985);
    let [x,y,z,r]=d.look;
    if(a.name==='shift'){
      const u=envelope(t,.12,.395,.574,.925);
      x*=u;y-=1.8*(1-u);z=3.8*u;r=-2.9*u;
    }else if(a.name==='forward'||a.name==='backstep'){
      const dir=a.name==='forward'?1:-1;
      const {lead,support,load}=root.DailyGait.transfer(t,dir);
      x*=lead*dir;y-=1.32*support;z=2.4*support-1.3*load;
      r=-5.4*lead;
    }
    if(a.name==='braid') y-=10*fade((t-.31)/.40);
    if(a.name==='cheer'||a.name==='thumb')y+=4.2*sin(PI*t*6)*f;
    if(a.name==='walk'){x+=3*sin(PI*t*8);z+=2*sin(PI*t*8+.6);}
    if(a.name==='thinking')x+=4*sin(PI*t*3);
    if(a.pageTurn){
      const track=fade((t-.36)/.26)*2-1;
      x=15+a.pageTurn*track*3;y=-13+2*sin(PI*t);z=3;r=5;
    }
    return {w:f,x:s*x,y,z:s*z,bx:s*r,bz:s*(r*.6-z*.38),gx:s*clamp(x/26,-.82,.82),gy:clamp(y/18,-.72,.56)};
  }
  // Cut only the contribution of the old gesture. Preserve live blink,
  // pointer, speech and gaze channels instead of holding an entire frame.
  function interrupt(stage){
    stage.poseBlend={age:0,look:stage.lastFocus,expression:stage.lastExpression};
  }
  function advanceBlend(stage,dt){
    const h=stage.poseBlend;
    if(h){
      h.age+=dt/(stage.viewer?.contact?.phase==='drag'?.196:.32);
      if(h.age>=1)stage.poseBlend=null;
    }
  }
  function bodyLook(stage){
    let target=requestedLook(stage);
    const prev=stage.poseBlend;
    if(prev){
      const t=fade(prev.age),a=(prev.look?.w||0)*(1-t),b=(target?.w||0)*t,w=a+b;
      if(w>.00001){
        const next={w};
        for(const k of ['x','y','z','bx','bz','gx','gy'])
          next[k]=(a*(prev.look?.[k]||0)+b*(target?.[k]||0))/w;
        target=next;
      }else target=null;
    }
    return stage.lastFocus=target;
  }
  function faceState(stage,st){
    const old=stage.poseBlend;
    const face={smile:0,blush:0,browLiftL:0,browLiftR:0,eyeL:1,eyeR:1};
    if(stage.action)face.smile=(stage.action.weight||0)*.27;
    const music=stage.viewer?.playerPose;
    if(music?.phrase&&music.level&&!stage.action&&!stage.quiet&&!stage.viewer.stageExpression){
      const {arc,sustain,inhale}=music.phrase;
      const weight=music.level;
      face.smile+=weight*(.18*arc+.09*sustain);
      face.browLiftL=face.browLiftR=weight*(.19*sustain+.14*inhale);
      face.eyeL=face.eyeR=1-weight*(.25*sustain+.15*inhale);
    }
    applyExpression(stage,face);
    if(old?.expression){
      const u=fade(old.age);
      for(const key in face)face[key]=mix(old.expression[key],face[key],u);
    }
    stage.lastExpression=face;
    st.smile=clamp(st.smile+face.smile,-1,1);st.blush=clamp(st.blush+face.blush);
    st.browLiftL+=face.browLiftL;st.browLiftR+=face.browLiftR;
    st.eyeL*=face.eyeL;st.eyeR*=face.eyeR;
  }
  function applyExpression(stage,st){
    const a=stage.action,t=phase(a),f=envelope(t,0,.22,.74,.95);
    if(!f)return;
    const s=sign(a.side);
    if(['smile','heart','peace','cheer','wave','thumb'].includes(a.name)){
      st.smile=clamp(st.smile+f*.45,-1,1);st.blush=clamp(st.blush+f*.16);
      st.browLiftL+=f*(s===1?.13:.26);st.browLiftR+=f*(s===1?.26:.13);
    }
    if(a.name==='peace'||a.name==='heart'){
      const eye=s===1?'eyeR':'eyeL';
      // The palm is held on its authored halfway key. Keep the eyelid
      // closed through that key instead of freezing a half-open iris.
      st[eye]*=1-.96*envelope(t,.328,.414,.516,.598);
    }else if(['smile','bow','breath','stretch'].includes(a.name)){
      const e=1-(a.name==='smile'?.68:.94)*envelope(t,.24,.34,.57,.70);
      st.eyeL*=e;st.eyeR*=e;
    }else if(a.name==='thinking'){
      st.browLiftL+=.38*f;st.browLiftR-=.24*f;st.smile-=.4*f;
    }
  }
  // Stagger clavicle, elbow and wrist. The forearm shortens in projection
  // during supination. Never interpolate through a full turn of the palm.
  function posture(stage,id,initial,rest,now,quiet){
    const act=stage.action,d=act&&catalog[act.name],primary=act?.side===id;
    const s=sign(id),idle=quiet?.16:1;
    const drift=idle*(sin(now*1.04+s)*1.25+.63*cos(now*1.45+s*.2));
    const step=stage.locomotion?.swing||0;
    const lead=quiet?0:s*(.68+.32*sin(now*.865));
    const neutral=stage.settings?.palm==='easy'?'easy':stage.settings?.palm==='drape'?'drape':'hang';
    const a0=rest[0]-.4+drift+s*step*5+lead*1.6,b0=rest[1]-7.2+drift*1.2+s*step*10-lead*5.4;
    const relaxed={a:a0,b:b0,g:b0-3.4+1.76*idle*sin(now*1.82+s*.85),z1:1+s*step*8-lead*2,z2:10+s*step*16+lead*7,
      shape:neutral,spread:.18,raise:0};
    if(!d||act.t<=0){
      const music=stage.viewer?.playerPose;
      if(music&&!quiet){
        const {phase:r,level:w}=music;
        const lift=w*(.5+.5*sin(r*.25+.75*s-.28));
        relaxed.a+=lift*6;relaxed.b+=lift*16;
        relaxed.g+=lift*13+w*3.2*sin(r-.44);
        if(music.vocal){
          const phrase=w*(.7+.3*music.pitch)*(id==='R'?1:.52);
          relaxed.b+=phrase*22;relaxed.g+=phrase*18;
          if(music.phrase){
            const {arc,side,sustain}=music.phrase;
            const reach=w*arc*(side===s?1:.25);
            relaxed.a+=reach*6;relaxed.b+=reach*(12+6*sustain);
            relaxed.g+=reach*(10+5*sustain);relaxed.spread+=reach*.15;
          }
        }
        relaxed.raise+=lift*3;relaxed.spread+=lift*.12;
      }
      // Counterbalance a lifted leg before it swings across the hand.
      // The supporting side opens slightly later and stays closer in.
      const feet=stage.locomotion?.pose;
      if(feet){
        const own=feet[id],other=feet[id==='L'?'R':'L'];
        const airborne=fade(own.lift/202),support=fade(other.lift/199);
        const reach=clamp(Math.abs(own.x-stage.locomotion.base)/300);
        relaxed.a+=airborne*(12+6*reach)+support*8;
        relaxed.b+=airborne*(18+8*reach)+support*12;
        relaxed.g+=airborne*(21+8*reach)+support*14;
        relaxed.raise+=support*3+airborne*6;
        relaxed.z2+=airborne*6;
      }
      return relaxed;
    }
    // Keep walking on one hand view for both arms. Pronation is carried
    // by the arm's depth and a small delayed wrist rotation.
    if(['shift','forward','backstep'].includes(act.name)){
      const t=phase(act),sign=primary?1:-1;
      const direction=act.name==='forward'?1:-1;
      const {swing,lead,support,load}=root.DailyGait.transfer(t,direction);
      const pivot=envelope(t,.087,.397,.619,.956);
      const step=act.name==='shift'?0:1;
      const rotate=step?sign*lead:0;
      const counter=step?sign*(support-load):sign*pivot;
      const rise=step?sign*swing:sign*.36*sin(PI*3*t)*pivot;
      return {
        a:relaxed.a-s*5*(stage.locomotion?.swing||0)+counter*2.1-rotate*.75,
        b:relaxed.b-s*10*(stage.locomotion?.swing||0)+counter*2.3+rotate*3.7-rise*2.3,
        g:relaxed.g-s*10*(stage.locomotion?.swing||0)+counter*2.1+rotate*1.36-rise*2.6,
        z1:1-rotate*14-rise*5+counter*2,z2:11-rotate*17-rise*6-counter*2,
        shape:neutral,spread:.20+Math.abs(rise)*.09,raise:counter*4+step*Math.abs(swing)*3
      };
    }
    const src=primary?d.pose:d.companion;
    const n=act.name,offset=primary?0:.082;
    const tick=clamp((act.t-offset)/act.duration);
    // Going directly from a wave to another high sign should not drop
    // the wrist or run through a resting hand en route. Return to the
    // shared body clock before the second half of the action.
    const t=act.stayUp&&primary?tick+.285*(1-fade(tick/.48)):tick;
    const touch=primary&&(n==='smile'||n==='thinking')?approach(t):null;
    const temple=primary&&(n==='salute'||n==='braid');
    const greeting=primary&&(n==='wave'||n==='thumb'||n==='promise');
    const foldIn=temple||greeting||n==='cheer'||(primary&&['peace','heart','ok'].includes(n));
    const u=envelope(t,.015,.278,.712,1),h=envelope(t,.115,.33,.674,.92);
    const v=touch?touch.fold:greeting?sweep(t/.362)*sweep((.997-t)/.355):
      foldIn?sweep(t/.345)*sweep((.997-t)/.33):envelope(t,.063,.298,.683,.963);
    if(!src){
      relaxed.a+=u*4.6;relaxed.b+=v*6.4;relaxed.g+=h*5.2;
      relaxed.z1+=u*3;relaxed.z2+=v*8;
      return relaxed;
    }
    let [a,b,g,z1,z2,shape,raise]=src;
    const live=sin(t*PI),ripple=sin(t*PI*5+.37),peak=envelope(t,.22,.34,.62,.775);
    const anticipation=envelope(t,0,.055,.064,.18);
    if(n==='wave'){
      const p=(t-.306)*PI*8.9;
      a+=3.5*sin(p*.56);
      b+=peak*10.3*sin(p);g+=peak*(29*sin(p-.62)-2.3*cos(2*p));
    }else if(n==='cheer'){
      // Both fists are seen from the knuckle side. The supporting elbow
      // folds closer to the body rather than presenting the wrist sideways.
      const beat=PI*8*t-(primary?0:.24);
      const pump=peak*(.5-.5*cos(beat-.07));
      a+=pump*(primary?18:12);
      b+=pump*(primary?-10:-6);
      raise+=pump*(primary?14:9);
      z1-=pump*5;z2+=4*peak*sin(beat-.32);
      g=b-2+peak*4*sin(beat-.48);
    }else if(n==='heart'||n==='thumb'||n==='peace'||n==='promise'){
      g+=peak*8*sin(PI*6.2*t);b+=peak*3.1*sin(PI*6.2*t+.64);
      z2+=9*peak*sin(PI*5*t);
    }else if(n==='braid'){
      // Brush from the temple down the outer lock. Keep the pads towards
      // the hair, with the same knuckle view throughout the stroke.
      const slip=fade((t-.325)/.346);
      a-=slip*16;b-=slip*5;z1-=28*slip;g-=slip*2;z2+=slip*12;
    }else if(n==='sleeve'){
      g+=ripple*(primary?3:7);b+=ripple*(primary?1.5:2);
    }else if(n==='hip'&&primary){
      b+=2.8*ripple;g+=5*ripple;
    }else if(n==='walk'){
      const stride=(primary?1:-1)*sin(PI*8*t);
      a+=stride*6;b+=stride*11;g+=stride*7;
      z1+=stride*17;z2+=stride*22;
    }else if(n==='stretch'){
      a+=peak*6.5*sin(PI*3*t);b+=peak*5.3*sin(PI*3*t-.3);
    }
    if(stage.viewer.cameraMode==='bust'){
      if(n==='wave'){a-=12;z1+=19;z2+=7;}
      else if(n==='open_arms'||n==='point'||n==='present'){a-=14;z1+=24;z2+=29;}
    }
    if(primary&&act.pageTurn){
      // Elbow leads, index lands flat, sweeps across the crease and
      // lifts off. Keep the wrist close to the forearm throughout.
      const q=fade((t-.355)/.274),sweep=(2*q-1)*act.pageTurn;
      const arc=sin(Math.PI*q);
      a=-4+8*sweep;
      b=83.4+4.6*arc+2.8*sweep;
      g=b-16-5*arc;
      z1=24;z2=49-7*sweep;raise=4;
      shape='point';
    }
    const via=sin(v*PI);
    // Change the fingers while the forearm turns. A sign with curled
    // fingers starts at a loose fist. Avoid the sideways pinch atlas for
    // neutral hands or the in-between frames of an open gesture.
    if(shape==='edge'||shape==='hang')shape=neutral;
    if(v<.19)shape=neutral;
    else if(v<.67){
      if(['pep','comb','gather','soft','back','flat'].includes(shape))shape='drape';
      else if(['peace','point','fist','pinch','heart','thumb','ok','promise'].includes(shape))shape='hold';
      else if(['open','offer'].includes(shape))shape='easy';
      else if(shape==='relax')shape='curled';
      else if(v<.36)shape=neutral;
    }
    if(touch)return {...relaxed,shape,approach:touch,raise:raise*touch.lead,spread:mix(.18,.62,touch.hand)};
    if(foldIn){
      const lift=sweep(t/.34)*sweep((1-t)/.344);
      const palm=travel((v-.53)/.47);
      // Follow the greeting's addressee while the collar catches up.
      // The two references have different easing during a large reversal.
      const torso=-s*(stage.stance?.sine||0)/.783;
      const turn=greeting?mix(torso,-s*(stage.stance?.yaw||0)/90,.68):torso;
      const near=clamp(turn);
      if(n==='wave'){
        // Take the near palm below the chin while it crosses the
        // neckline. At full profile show the fingers ahead of the nose.
        const cross=4*near*(1-near);
        a=mix(a,-22,near);
        z1=mix(z1,36,near)-16*cross;
        z2=mix(z2,20,near)+20*cross;
        const swing=mix(b,229+(b-179)*.32,near);
        g=swing+(g-b)*(1-.32*near)-13*near;
        b=swing;
      }else if(n==='thumb'||n==='promise'){
        // Keep a small sign near the chest. On the far side the forearm
        // must still clear the sleeve before the thumb or pinky unfolds.
        const hook=n==='promise',far=clamp(-turn);
        const forward=(hook?11:18)+(hook?41:37)*near-18*far;
        a=mix(a-(hook?4:8),-14,near)+6*far;
        b+=forward;g+=forward-6*near;
        z1=mix(z1,35,near);
        z2-=near*(hook?25:11);
      }else if(n==='braid'){
        a-=near*29;b-=near*6;g-=near*6;z1+=near*6;
      }else if(!temple){
        // In a turn, bring the near fist towards the forward shoulder.
        // Let the hand on the other side keep its silhouette.
        a-=near*(n==='cheer'?23:13);
        z1+=near*10;
        b+=near*5;g+=near*5;
      }
      const fold={end:[a*rad,b*rad,z1*rad,z2*rad],lift,progress:v,palm,turn,name:n,release:t>.6,
        roll:(g-b)*rad,brush:n==='braid'?fade((t-.325)/.346):null};
      return {...relaxed,shape,spread:mix(.18,n==='wave'?1:.65,palm),raise:raise*lift,
        fold,temple:temple?fold:null};
    }
    const lift=mix(a0,a,u)+2*live*sin(PI*t*3)-anticipation*3;
    const fore=mix(b0,b,v)+peak*ripple*1.35;
    const depth=Math.min(42,Math.abs(b-b0)*.22,67-z2*.63);
    return {a:lift,b:fore,g:fore+mix(-3.4,g-b,h)+via*(t<.5?-7:6),z1:mix(relaxed.z1,z1,u),
      z2:mix(relaxed.z2,z2,v)+via*depth,
      shape,spread:mix(.17,shape==='open'?1:.65,h),raise:raise*u+2*peak*ripple};
  }
  const api={catalog,holdPhase,phase,bodyLook,posture,faceState,interrupt,advanceBlend,envelope,sign,fade,clamp,mix,rad};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.DailyMotion=api;
})(globalThis);
