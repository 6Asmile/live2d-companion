/* Bounded arm IK. Angles are stored in the body frame with positive
   elevation outwards. This removes the atan2 discontinuity at the head. */
((root)=>{
  'use strict';
  const {sin,cos,PI,abs,hypot,atan2,acos,asin}=Math;
  const {clamp,fade,mix,rad,phase,envelope}=typeof module==='object'?require('./motion.js'):root.DailyMotion;
  const head=typeof module==='object'?require('../head-rig.js'):root.HeadRig;
  const MAX_BEND=142*rad;
  const limits={upper:[-23*rad,139*rad],fore:[-153*rad,235*rad],wrist:34*rad,elbow:MAX_BEND};
  const arc=x=>atan2(sin(x),cos(x));
  const angle=(v,s)=>atan2(v[0]*s,v[1]);
  const storedFore=x=>x<limits.fore[0]?x+2*PI:x>limits.fore[1]?x-2*PI:x;
  function restrict(q){
    q[0]=clamp(q[0],...limits.upper);
    q[1]=clamp(q[1],...limits.fore);
    q[2]=clamp(q[2],-21*rad,64*rad);
    q[3]=clamp(q[3],-16*rad,70*rad);
    // Maximum *spatial* flexion. A foreshortened forearm may legitimately
    // cross the upper arm in XY, with its hand in front of the collar.
    const dot=()=>cos(q[0]-q[1])*cos(q[2])*cos(q[3])+sin(q[2])*sin(q[3]);
    if(dot()<cos(MAX_BEND)){
      let lo=q[3],hi=70*rad;
      for(let i=0;i<11;i++){q[3]=(lo+hi)/2;if(dot()<cos(MAX_BEND))lo=q[3];else hi=q[3];}
      q[3]=hi;
    }
    return q;
  }
  // A grip is a path in the arm's local coordinates. Opposite points on
  // the circle are different joint configurations even when atan2 wraps.
  // The rig is projected onto a single, mostly frontal painting. Past
  // these angles the joint would need a different view of the limb.
  // In a live drag, bend the elbow in the picture plane before using depth.
  const projection=[38*rad,41*rad];
  function reachLimits(task,q){
    // Stay on the same sheet of the angle circle for the lifetime of a
    // drag. A hand already at the temple can fold through -180 degrees.
    q[0]=clamp(q[0],task.low,task.high);
    const b=clamp(q[1],task.min,task.max);
    q[1]=storedFore(b);
    q[2]=Math.min(q[2],task.upperZ);
    q[3]=Math.min(q[3],task.foreZ);
    restrict(q);
    q[1]=b;
    return q;
  }
  function gripPoint(arm,c){
    const [upper,lower]=arm.length;
    const high=['shoulder','upper','sleeve'].includes(c.part);
    const elbow=c.part==='elbow',fore=c.part==='forearm';
    const projected=(joint,a,length)=>
      ((c.grabU*1024-joint[0])*sin(a)+(c.grabV*1536-joint[1])*cos(a))/Math.max(.42,length||1);
    const u=high?clamp(projected(arm.S,arm.alpha,arm.uScale)||216,152,upper):upper;
    const f=high||elbow?0:fore?clamp(projected(arm.E,arm.beta,arm.fScale)||86,35,lower):
      lower+clamp(projected(arm.W,arm.gamma,1)||0,0,150);
    // Keep an off-centre click on a knitted sleeve where it started.
    const point=i=>arm.S[i]+(arm.E[i]-arm.S[i])*u/upper+(arm.W[i]-arm.E[i])*f/lower;
    return {u,f,x:point(0),y:point(1),baseX:arm.S[0],baseY:arm.S[1],
      joint:high?'upper':elbow||fore?'elbow':'wrist'};
  }
  function foldsIn(arm){
    const q=arm.control?.q;
    return !!q&&(arm.control.inside||q[1]<-1.7||(cos(q[1])<-.5&&q[0]<PI/2&&arm.bend>.75));
  }
  function start(arm,c){
    const q=arm.control?.q.slice()||[arm.rest[0],arm.rest[1],rad,6*rad];
    const inside=foldsIn(arm);
    if(inside)q[1]=arc(q[1]);
    const anchor=arm.grip?.anchor||gripPoint(arm,c);
    return {...anchor,q,home:q.slice(),
      min:q[1]-326*rad,max:q[1]+326*rad,take:0,
      fore:q[1],roll:arm.control?.roll||0,lift:arm.control?.lift||0,inside,
      shape:arm.shape,depth:arm.handDepth||1};
  }
  // Always take the short arc. The travel window is relative to the
  // captured joint, including a wrist already raised past vertical.
  function gripHeading(task,b){
    const current=task.q[1],next=current+arc(b-current);
    return clamp(next,task.min,task.max);
  }
  // Reproject the pointer after the pose or the camera has moved. In
  // particular a held action can be interrupted while its torso and feet
  // are still unrolling. The grip must not inherit that extra displacement.
  function gripTarget(arm,stage,S,pose,theta){
    const {sign:s,control:state,grip:{task,contact:c}}=arm;
    let dx=c.dx*1024,dy=c.dy*1536;
    task.take=fade(hypot(dx,dy)/(task.inside?265:164));
    if(stage.viewer.screenToCharUV&&Number.isFinite(c.downX)){
      const point=stage.viewer.screenToCharUV(c.downX+c.dx*c.width,c.downY+c.dy*c.height);
      dx=(point.u-c.grabU)*1024;dy=(point.v-c.grabV)*1536;
    }
    let x=s*(dx-S[0])-(state.socketX||0);
    let y=dy-S[1]-pose.raise+(state.lift||0);
    // Determine which side of the elbow the pointer is reaching for
    // before adding the moving wrist lever. Otherwise rotating the palm
    // can itself switch the elbow solution under a stationary cursor.
    task.guideX=s*(c.grabU*1024+dx-task.baseX);
    task.guideY=c.grabV*1536+dy-task.baseY;
    if(c.local){
      // Register the exact point on the palm, allowing the palm and wrist
      // to have different orientations and different projected lengths.
      const [across,along]=c.local,distal=along*(arm.handDepth||1);
      const g=arm.gamma,lever=(task.f-arm.length[1])*cos(state.q[3]);
      x+=s*(c.grabU*1024-across*cos(g)-distal*sin(g)+lever*sin(arm.beta));
      y+=c.grabV*1536+across*sin(g)-distal*cos(g)+lever*cos(arm.beta);
    }else{
      x+=s*task.x;
      y+=task.y;
    }
    return [x*cos(theta)+s*y*sin(theta),y*cos(theta)-s*x*sin(theta)];
  }
  // When a bent arm crosses its own elbow horizontally, the projected
  // forearm can take either arc. Keep the elbow on the same side of
  // the hand's height for the whole crossing, including the way back.
  function traverse(task,x,y,x0,y0,vx,vy,dt,near,leverage){
    const {u,f,q}=task;
    const moving=abs(vx)+abs(vy);
    // A slightly diagonal path may hover around 45 degrees. Require a
    // clear change of direction before selecting another elbow path.
    if(moving>.14)task.across=abs(vx)>(task.across?.78:1.08)*abs(vy);
    // The palm can remain turned up after the elbow has left the
    // crossing corridor. Returning it early flips the thumb at full reach.
    const lateral=task.across?task.take*leverage*fade((.8-y0)/.17)*fade((y0+.11)/.19)*(1-near):0;
    task.reveal=mix(task.reveal||0,lateral,1-Math.exp(-dt*16));
    const active=lateral*fade((x0+.18)/.17)*fade((.52-x0)/.18);
    task.slide=mix(task.slide||0,active,1-Math.exp(-dt*22));
    if(task.slide<.005){task.over=null;return;}
    // For a high pass the elbow can stay below the palm. On a low one,
    // lead with the elbow in depth to keep the hand at pointer height.
    task.over??=y0*(u+f)<Math.max(.295*(u+f),Math.min(.70*u,.984*u-.36*f));
    const swing=fade((x0+.012)/.39);
    // A grab midway down a sleeve cannot sweep as far around the elbow
    // as a palm can. Keep the proposed elbow inside the circle described
    // by that shorter lever, reserving room for the vertical component.
    const across=clamp(mix(.64,-.038,swing)*u,x-.84*f,x+.84*f);
    const radius=Math.sqrt(Math.max(1,u*u-across*across));
    const center=1-fade(abs(x-across)/(.61*f));
    const depth=Math.sqrt(Math.max(1,f*f-(x-across)*(x-across)));
    const guide=task.over?radius*.986:mix(radius*.96,y-.39*f,center);
    const level=clamp(guide,y-depth,y+depth);
    const a=clamp(atan2(across,level),-.36,1.14);
    const z=acos(clamp(hypot(across,level)/u,.53,1));
    const dx=x-u*sin(a)*cos(z),dy=y-u*cos(a)*cos(z);
    const b=gripHeading(task,atan2(dx,task.over?Math.min(-35,dy):dy));
    const goal=[a,b,z,acos(clamp(hypot(dx,dy)/f,cos(70*rad),1))];
    const w=task.slide;
    for(let i=0;i<4;i++)q[i]=mix(q[i],goal[i],w);
    q[1]=clamp(q[1],task.min,task.max);
  }
  // Damped least squares with a small anatomical posture prior. Both
  // endpoint and Jacobian use the actual grip lever, including mid-sleeve.
  function solve(task,x,y,dt,near=0){
    const {u,f,q,home}=task;
    const reach=u+f;
    // In profile a pull towards the back must not become an overhead
    // forward bend reflected about the shoulder. Keep a soft end stop.
    if(near&&x>0){
      const slack=reach*(.093+.21*fade(y/(.75*reach)));
      x=mix(x,slack*Math.tanh(x/slack),near*task.take);
    }
    const r=hypot(x,y);
    const scale=Math.min(1,(reach-2)/Math.max(.001,r));
    x*=scale;y*=scale;
    const high=(1-fade((y+20)/reach)),across=fade((12-x)/(reach*.55));
    const folded=fade((reach-r)/(.7*reach));
    const start=task.take;
    const close=fade((f-100)/165)*fade((.86-y/reach)/.5)*fade((.43-x/reach)/.32);
    const acrossBody=fade((y/reach+.15)/.32)*fade((.69-y/reach)/.36);
    const tucked=acrossBody*fade((.265-abs(x/reach))/.17);
    // A lift up the front of the torso and a reach out to the side
    // use opposite elbow poles. Guide the elbow before the wrist can
    // pass it, including when a drag starts from a relaxed hand.
    // A grab just above the cuff has almost the same leverage as the
    // wrist. Blend into elbow control as the grab approaches the crease.
    // Otherwise two adjacent pixels on the sleeve can pick opposite poles.
    const palm=task.joint==='wrist',leverage=palm?1:fade((f-.12*u)/(.55*u));
    const rise=leverage*start*fade((1-y/reach)/.18);
    const x0=(task.guideX??x)/reach,y0=(task.guideY??y)/reach;
    // Project a diagonal lift to rib height. Delay until the direction
    // is unambiguous, then allow a small overlap between the two poles
    // so imprecise motion at the boundary cannot flick the elbow.
    const sample=(1-Math.exp(-dt*16))/Math.max(.001,dt);
    const vx=(x0-(task.smoothX??x0))*sample;
    const vy=(y0-(task.smoothY??y0))*sample;
    task.smoothX=(task.smoothX??x0)+vx*dt;
    task.smoothY=(task.smoothY??y0)+vy*dt;
    const slope=vy?clamp(vx/vy,-.72,.72)*fade((abs(vy)-.11)/.32)*fade((.4-y0)*Math.sign(vy)/.2):0;
    const lane=x0+clamp(.40-y0,-.45,.4)*slope;
    const turn=near>.65||lane<.186||lane<.232&&(task.tucked??task.inside);
    task.tucked=turn;
    const inward=turn?rise*fade((.32+x0)/.162)*fade((.43+y0)/.32):0;
    const pocket=(72+6*fade(-y/(.45*reach))-41*near-26*tucked*(1-near))*rad;
    const room=turn?rise*fade((.34+x0)/.18)*fade((y0+.12)/.22):0;
    task.low=mix(limits.upper[0],.017+.29*x/reach+.11*inward,room);
    task.low=Math.max(task.low,mix(limits.upper[0],-.24,rise*fade((x0-.18)/.10)));
    task.high=mix(limits.upper[1],mix(Math.max(home[0],pocket),pocket,start),close);
    const below=rise*fade((y/reach+.22)/.42)*fade((.78-x/reach)/.32);
    task.high=mix(task.high,Math.min(task.high,1.03),below);
    const fanOut=turn?0:rise*fade((y0+.286)/.31);
    const insideGrip=asin(clamp((x-.07*reach)/u,0,1));
    task.high=mix(task.high,Math.max(task.low,Math.min(task.high,insideGrip)),fanOut);
    task.upperZ=mix(Math.max(home[2],projection[0]),projection[0],start);
    task.foreZ=mix(Math.max(home[3],projection[1]),projection[1]+.46*close*mix(tucked,acrossBody,near),start);
    const raised=rise*fade((.72-y0)/.24)*fade((.23+y0)/.31)*fade((.292-abs(x0))/.039);
    task.foreZ=Math.max(task.foreZ,projection[1]+.50*raised);
    const out=clamp(x/reach,-1,1);
    const preferred=[mix(home[0],(.15+.75*Math.max(0,out)+high*(1-.78*across)*.73),start),
      mix(home[1],out*.7+high*(1-2*across)*1.6,start),
      mix(home[2],.055+folded*.29+across*.16,start),
      mix(home[3],.12+folded*.37+.09*high,start)];
    preferred[1]=gripHeading(task,preferred[1]);
    if(inward){
      const elevation=clamp(.35+high*.49+x/reach,.27,pocket);
      const heading=atan2(Math.min(-40,x-u*sin(elevation)),y-u*cos(elevation));
      preferred[0]=mix(preferred[0],elevation,inward);
      preferred[1]=mix(preferred[1],gripHeading(task,heading),inward);
    }
    if(!f){
      const up=fade((-y+15)/(.64*u));
      // Dragging behind the socket does not turn the back of the arm
      // through the head. Blend the unreachable arc into two soft stops.
      const a=atan2(Math.max(x,-.32*u),Math.max(y,34));
      q[0]=mix(clamp(a,...limits.upper),limits.upper[1],up*fade((x+u*.45)/(u*.54)));
      q[0]=Math.min(q[0],mix(limits.upper[1],.79,near*start));
      // A pull on the elbow moves the elbow. Keep a little gravity on
      // the free forearm instead of treating it as an extra lever.
      const free=.68*q[0]-.11*near+.12*up;
      q[1]=mix(home[1]+q[0]-home[0],free,start);
      q[2]=acos(clamp(r/u,cos(task.upperZ),1));
      q[3]=mix(home[3],.28+folded*.42+.18*up,start);
      return reachLimits(task,q);
    }
    // When a wrist circles above the head, the previous elbow pole may
    // reach a limit. Evaluate candidate upper-arm projections and the
    // matching forearm analytically. A continuity penalty keeps the elbow
    // on its current branch until it prevents reaching the target.
    let best=Infinity,candidate=null;
    const zPref=preferred[2],preferredA=preferred[0];
    const tryElbow=(a,z)=>{
      z=Math.min(z,task.upperZ);
      const X=x-u*sin(a)*cos(z),Y=y-u*cos(a)*cos(z);
      const b=atan2(X,Y);
      const distal=acos(clamp(hypot(X,Y)/f));
      const unwrapped=gripHeading(task,b);
      const v=reachLimits(task,[a,unwrapped,z,distal]);
      const dx=X-f*sin(v[1])*cos(v[3]),dy=Y-f*cos(v[1])*cos(v[3]);
      const posture=2860*(a-preferredA)**2+3220*(z-zPref)**2+4210*(v[3]-preferred[3])**2;
      const smooth=4950*((a-q[0])**2+.5*(v[1]-q[1])**2+.29*(z-q[2])**2+.34*(v[3]-q[3])**2);
      const cross=inward*Math.max(0,X+.122*f);
      const cost=dx*dx+dy*dy+posture+smooth+cross*cross;
      if(cost<best){candidate=v;best=cost;}
    };
    tryElbow(clamp(q[0],task.low,task.high),q[2]);
    for(let i=0;i<=12;i++){
      const a=task.low+(task.high-task.low)*i/12;
      for(const z of [0,.19,.39,.54,projection[0]])tryElbow(a,z);
    }
    const currentError=hypot(x-u*sin(q[0])*cos(q[2])-f*sin(q[1])*cos(q[3]),
      y-u*cos(q[0])*cos(q[2])-f*cos(q[1])*cos(q[3]));
    const gain=clamp(.03+fade((currentError-18)/175)*.76);
    for(let i=0;i<4;i++){
      q[i]=mix(q[i],candidate[i],gain);
    }
    reachLimits(task,q);
    // Warm-start the solve. Equivalent pull at 30, 60 and 165 Hz.
    const steps=clamp(Math.ceil(dt*420),4,24),prior=1-Math.exp(-dt*5.8/steps);
    const Jx=[],Jy=[];
    for(let pass=0;pass<steps;pass++){
      for(let i=0;i<4;i++){
        q[i]=mix(q[i],preferred[i],prior);
      }
      const a=q[0],b=q[1],su=sin(a),cu=cos(a),sf=sin(b),cf=cos(b);
      const U=u*cos(q[2]),F=f*cos(q[3]),du=-u*sin(q[2]),df=-f*sin(q[3]);
      Jx[0]=U*cu;Jx[1]=F*cf;Jx[2]=du*su;Jx[3]=df*sf;
      Jy[0]=-U*su;Jy[1]=-F*sf;Jy[2]=du*cu;Jy[3]=df*cf;
      const ex=x-U*su-F*sf,ey=y-U*cu-F*cf;
      let xx=2450,yy=2450,xy=0;
      for(let i=0;i<4;i++){xx+=Jx[i]*Jx[i];xy+=Jx[i]*Jy[i];yy+=Jy[i]*Jy[i];}
      const k=.84/(xx*yy-xy*xy);
      const vx=(ex*yy-ey*xy)*k,vy=(ey*xx-ex*xy)*k;
      for(let i=0;i<4;i++)q[i]+=clamp(Jx[i]*vx+Jy[i]*vy,-.145,.145);
      reachLimits(task,q);
    }
    // In a lateral reach the elbow leads below the shoulder-to-hand
    // chord. The other inverse solution puts the elbow above the wrist
    // and makes a raised hand hang from it. Use the anatomical pole in
    // this sector, blending it out near the sternum for cross-body poses.
    const fan=start*fade((x-mix(74,reach*.38,leverage))/mix(202,.28*reach,leverage))*fade((reach*.91-y)/(.465*reach));
    if(fan>0){
      const az=.075+.27*folded,bz=.155+.32*folded;
      const U=u*cos(az),F=f*cos(bz);
      const R=clamp(hypot(x,y),abs(U-F)+.1,U+F-.1);
      const angle=atan2(x,y);
      const shoulder=angle-acos(clamp((R*R+U*U-F*F)/(2*R*U),-1,1));
      const fore=angle+acos(clamp((R*R+F*F-U*U)/(2*R*F),-1,1));
      const open=reachLimits(task,[shoulder,gripHeading(task,fore),az,bz]);
      for(let i=0;i<4;i++)q[i]=mix(q[i],open[i],fan);
      reachLimits(task,q);
    }
    if(leverage)traverse(task,x,y,x0,y0,vx,vy,dt,near,leverage);
    return q;
  }
  const toward=(a,b,dt,speed,decay)=>a+clamp((b-a)*-Math.expm1(-decay*dt),-speed*dt,speed*dt);
  // A salute meets the temple, slightly above the outer end of the brow.
  // Attach the target to the same skull and collar frame as the face. No
  // screen position, camera scale or result of a previous draw is used.
  function temple(stage,st,arm,brush=null){
    const cfg=stage.viewer.currentChar,m=cfg.landmarks,side=arm.side;
    const x=m['eyeOuter'+side].x+.011*arm.sign,y=m['brow'+side].y-.003;
    const pin=arm.temple||=head.bind(cfg,{deformType:'head_base',mesh:{vertCount:1,baseUV:[x,y]}});
    const faceX=st.faceX||0,faceY=st.faceY||0;
    const pose=head.pose(cfg,{faceX,faceY},stage.viewer.rigOptions);
    const uv=[];
    head.project(pin,pose,0,x,y,uv,0);
    const pivot=m.headPivot,joint=stage.body([pivot.x*1024,pivot.y*1536]);
    const dx=(uv[0]-pivot.x)*1024,dy=(uv[1]-pivot.y)*1536;
    const roll=(st.faceZ||0)*.82+st.bodyZ*.35;
    const tx=joint[0]+dx*cos(roll)-dy*sin(roll)+faceX*7.168;
    const ty=joint[1]+dy*cos(roll)+dx*sin(roll)-Math.min(0,faceY)*6.144;
    const shift=brush===null?0:arm.sign*(26+brush*12);
    const drop=brush===null?0:12+brush*158;
    const goal=arm.templePin||=[0,0];
    let weight=0;
    if(st.profile){
      const view=profile||root.DailyProfile,p=view.pose(stage,st);
      view.templePoint(p,arm.side,brush,goal);
      weight=fade((p.t-.026)/.422);
    }
    goal[0]=mix(tx+shift*cos(roll)-drop*sin(roll),goal[0],weight);
    goal[1]=mix(ty+shift*sin(roll)+drop*cos(roll),goal[1],weight);
    return goal;
  }
  // Measure the forearm in an orthogonal frame carried by the humerus.
  // The two axes span lateral motion and forward flexion at the elbow.
  // Directions point outwards from each side, down and towards the lens.
  function hinge(q){
    const delta=q[1]-q[0],depth=cos(q[3]),up=sin(q[2]),down=cos(q[2]);
    const lateral=sin(delta)*depth;
    const forward=sin(q[3])*down-cos(delta)*depth*up;
    const axial=cos(delta)*depth*down+sin(q[3])*up;
    return [atan2(hypot(lateral,forward),axial),atan2(lateral,forward)];
  }
  function foldArm(target,end,key,roll){
    const {progress:t,lift,turn,release,palm,name}=key;
    if(!t&&!lift)return roll;
    const greeting=name==='wave'||name==='thumb'||name==='promise';
    const near=clamp(turn),far=name==='braid'||greeting?clamp(-turn):0;
    const [startFlex,startPole]=hinge(target),[flex,pole]=hinge(end);
    // The palm passes in front of the rib cage. The lower elbow can pass
    // the same screen heading twice without the bones trading sides.
    const arch=sin(PI*t);
    const inner=-.68-near*(name==='cheer'?.055:.19)-(release?.046:0)+.23*far;
    // The far wrist stays tucked until it passes the lower sleeve.
    const onset=.44+(greeting?.12*far:0);
    const swivel=mix(inner*fade(t/.38),pole,fade((t-onset)/(1-onset)));
    // Carry the small residual bend of a relaxed arm in the tangent
    // plane. Start towards the viewer before tucking the wrist inward.
    const relax=(1-fade(t/.28))*startFlex;
    const amount=mix(startFlex,flex,t)-relax;
    const x=amount*sin(swivel)+relax*sin(startPole);
    const y=amount*cos(swivel)+relax*cos(startPole);
    const bend=hypot(x,y),unit=bend>1e-6?sin(bend)/bend:1;
    // From the side, the far hand travels up its own side of the
    // collar. Keep it away from the near strap as the palm turns.
    // A salute needs the full reach at the brow, but the elbow only
    // opens out after the hand has passed the chest.
    const liftWeight=.43+.57*fade(t/.63)-(name==='salute'?.36*near*arch:0);
    const a=mix(target[0],end[0],lift*liftWeight)+(.018+far*(release?.277:.18))*arch;
    const z=mix(target[2],end[2],lift)+.048*arch;
    const side=x*unit,forward=y*unit;
    const along=cos(bend)*cos(z)-forward*sin(z);
    const depth=cos(bend)*sin(z)+forward*cos(z);
    target[0]=a;
    target[1]=storedFore(a+atan2(side,along));
    target[2]=z;
    target[3]=asin(clamp(depth,-1,1));
    return mix(roll,key.roll,palm)+arch*(release?-.055:.068);
  }
  // Solve at the pad between index and middle finger. Preserve the authored
  // approach and wrist roll. In a deep turn, share the extra reach between
  // two elevations and two depth angles rather than stretching the hand.
  function templeContact(stage,st,arm,S,key,pose,target,theta,restRoll){
    const {end,roll,brush}=key;
    const s=arm.sign,goal=temple(stage,st,arm,brush);
    arm.templeGoal=goal;
    const pad=arm.fingerPad||=[0,0];
    pad[0]=brush===null?0:45.5*root.DailyShoulder.scale(arm,stage);
    pad[1]=(brush===null?169:152)*(arm.handDepth||1);
    const x=s*(goal[0]-S[0])-(arm.control.socketX||0);
    const y=goal[1]-S[1]+(arm.control.lift||0)-pose.raise;
    const q=end.slice(),[u,f]=arm.length;
    const Jx=[],Jy=[];
    for(let n=0;n<6;n++){
      const a=q[0]-s*theta,b=q[1]-s*theta,g=b+roll;
      const U=u*cos(q[2]),F=f*cos(q[3]);
      const ax=U*sin(a),ay=U*cos(a);
      const bx=F*sin(b)+pad[1]*sin(g)+pad[0]*cos(g);
      const by=F*cos(b)+pad[1]*cos(g)-pad[0]*sin(g);
      const ex=x-ax-bx,ey=y-ay-by;
      if(ex*ex+ey*ey<.01)break;
      Jx[0]=ay;Jx[1]=by;Jx[2]=-u*sin(q[2])*sin(a);Jx[3]=-f*sin(q[3])*sin(b);
      Jy[0]=-ax;Jy[1]=-bx;Jy[2]=-u*sin(q[2])*cos(a);Jy[3]=-f*sin(q[3])*cos(b);
      let xx=510,yy=510,xy=0;
      for(let i=0;i<4;i++){xx+=Jx[i]*Jx[i];yy+=Jy[i]*Jy[i];xy+=Jx[i]*Jy[i];}
      const k=.9/(xx*yy-xy*xy);
      const vx=(ex*yy-ey*xy)*k,vy=(ey*xx-ex*xy)*k;
      for(let i=0;i<4;i++)q[i]+=clamp(Jx[i]*vx+Jy[i]*vy,-.18,.18);
      q[1]=clamp(q[1],165*rad,233*rad);
      restrict(q);
    }
    return foldArm(target,q,key,restRoll);
  }
  function heartContact(stage,arm,target,S,roll,theta){
    const amount=envelope(phase(stage.action),.19,.37,.61,.795);
    if(!amount)return;
    const s=arm.sign,[tx,ty]=stage.body([512,742]);
    const upper=arm.length[0]*cos(target[2]),fore=arm.length[1]*cos(target[3]);
    const tip=96,origin=target[0],elbow=target[1];
    let a=origin,b=elbow;
    for(let i=0;i<3;i++){
      const u=a-s*theta,f=b-s*theta,g=f+roll;
      const ax=upper*cos(u),ay=-upper*sin(u);
      const bx=fore*cos(f)+tip*cos(g),by=-fore*sin(f)-tip*sin(g);
      const dx=s*(tx-S[0])+ay+by,dy=ty-S[1]-ax-bx;
      const det=ax*by-bx*ay;
      if(Math.abs(det)<12000)break;
      a=clamp(a+(dx*by-dy*bx)/det,origin-.21,origin+.46);
      b=clamp(b+(dy*ax-dx*ay)/det,elbow-.24,elbow+.24);
    }
    target[0]=mix(origin,a,amount);target[1]=mix(elbow,b,amount);
  }
  // Sample the actual moving lip or chin. Frontal controls are in the
  // portrait's source UVs, while the side drawing pivots at the ear.
  const profile=typeof module==='object'?require('./profile.js'):null;
  function faceAnchor(stage,st,arm,smile){
    const sideView=profile||root.DailyProfile;
    const cfg=stage.viewer.currentChar,m=cfg.landmarks;
    const src=smile?m.mouth:m.chinTip,kind=smile?'mouth_closed':'head_base';
    const key=smile?'mouthPin':'chinPin';
    const skin=arm[key]||=head.bind(cfg,{deformType:kind,mesh:{vertCount:1,baseUV:[src.x,src.y]}});
    const pose=head.pose(cfg,{faceX:st.faceX||0,faceY:st.faceY||0,jawOpen:st.jawOpen||0},stage.viewer.rigOptions);
    const uv=arm.faceUV||=[0,0],pin=arm.facePin||=[0,0];
    head.project(skin,pose,0,src.x,src.y,uv,0);
    const p=sideView.pose(stage,{...st,profile:st.profile||0});
    if(p.t)sideView.project(p,{deformType:kind},src.x,src.y,uv,0);
    const dx=uv[0]*1024-514,dy=uv[1]*1536-608+(smile?7:3);
    const x=p.neckX+dx*p.cs-dy*p.sn,y=p.neckY+dx*p.sn+dy*p.cs;
    sideView.point(p,514+p.dir*((smile?119:98)-p.settle*(smile?11:21)),
      (smile?547:595)+p.open*12,pin,0);
    const turn=fade((p.t-.32)/.38);
    pin[0]=mix(x,pin[0],turn);pin[1]=mix(y,pin[1],turn);
    return pin;
  }
  // Solve one endpoint for the whole approach, instead of switching
  // from free motion to a different elbow solution near the mouth.
  function faceContact(stage,st,arm,target,S,roll,theta,pose){
    const {lead,fold,hand}=pose.approach;
    if(lead+fold+hand===0)return roll;
    const smile=stage.action.name==='smile',pin=faceAnchor(stage,st,arm,smile);
    const side=arm.sign,lateral=(smile?-14:65)*root.DailyShoulder.scale(arm,stage);
    const tip=(smile?128:121)*(arm.handDepth||1);
    const towardSide=fade((side*(pin[0]-S[0])+196)/247);
    const elbow=mix(smile?-140:-148,-151,towardSide)*rad;
    const depth=(smile?14+22*towardSide:15+27*towardSide)*rad;
    const wrist=(smile?-13:-23)*rad;
    const fore=elbow-side*theta,g=fore+wrist,length=arm.length[1]*cos(depth);
    const dx=side*(pin[0]-S[0])-(arm.control.socketX||0)-length*sin(fore)-tip*sin(g)-lateral*cos(g);
    const dy=pin[1]-S[1]+(arm.control.lift||0)-pose.raise-length*cos(fore)-tip*cos(g)+lateral*sin(g);
    const reach=hypot(dx,dy);
    const upper=clamp(atan2(dx,dy)+side*theta,-21*rad,46*rad);
    const lift=acos(clamp(reach/arm.length[0],cos(61*rad),cos(21*rad)));
    // Depth keeps the forearm clear of the chest without pulling the
    // elbow underneath the opposite shoulder. Delay the wrist slightly.
    const arc=sin(PI*fold);
    target[0]=mix(target[0],upper,lead);
    target[1]=mix(target[1],elbow,fold);
    target[2]=mix(target[2],lift,lead);
    target[3]=mix(target[3],depth,fold)+arc*mix(.52,.32,towardSide);
    return mix(roll,wrist,hand)-.079*arc;
  }
  // Place the padded part of the palm under the moving elbow. Reserve some
  // depth for the far arm, then solve both links in the projection plane.
  // Interpolate angles before the shared anatomical and velocity limits.
  function cradle(arm,stage,S,pose,target,roll,theta){
    const primary=stage.arms[stage.action.side];
    const w=envelope(phase(stage.action),.14,.349,.636,.823);
    if(!w||primary.grip)return roll;
    const s=arm.sign,far=fade(.5+s*(stage.stance?.sine||0)*.65);
    const z1=mix(13,26,far)*rad,z2=mix(4,26,far)*rad;
    const u=arm.length[0]*cos(z1),f=arm.length[1]*cos(z2);
    const angle=mix(-101,-92,far)*rad-s*theta;
    const length=96*(arm.handDepth||1);
    const pad=stage.gear.sleeves==='celeste'?68:stage.gear.sleeves==='knight'?60:48;
    const dx=s*(primary.E[0]-S[0])+13-length*sin(angle)-(arm.control.socketX||0);
    const dy=primary.E[1]-S[1]+pad-length*cos(angle)+(arm.control.lift||0)-pose.raise;
    const d=clamp(hypot(dx,dy),Math.abs(u-f)+1,u+f-1);
    const alpha=atan2(dx,dy)+acos(clamp((d*d+u*u-f*f)/(2*d*u),-1,1));
    const beta=atan2(dx-u*sin(alpha),dy-u*cos(alpha));
    target[0]=mix(target[0],alpha+s*theta,w);
    target[1]=mix(target[1],beta+s*theta,w);
    target[2]=mix(target[2],z1,w);
    target[3]=mix(target[3],z2,w);
    return mix(roll,angle-beta,w);
  }
  function apply(arm,st,stage,dt,S,pose,a,b,g,shape,spread){
    const {sign:s,grip:grab}=arm,theta=st.bodyZ*.45;
    const q=arm.control?.q||[arm.rest[0],arm.rest[1],rad,6*rad];
    const state=arm.control||={q,roll:0,carry:0,aim:0};
    let target=[angle(a,s)+s*theta,angle(b,s)+s*theta,asin(a[2]),asin(b[2])];
    // Reconstruct the authored, unwrapped forearm key at the ±180 seam.
    if(!stage.danceWeight)target[1]+=Math.round((pose.b*rad-target[1])/(2*PI))*2*PI;
    let roll=arc(g*s+s*theta-target[1]),holding=false;
    if(stage.stance?.deep&&!stage.danceWeight&&!grab){
      const low=1-fade((Math.max(abs(target[0]-.17),abs(target[1]-.18))-.18)/.56);
      const resting=stage.stance.resting(s);
      target[0]+=resting.upper*low;
      target[1]+=resting.fore*low;
    }
    arm.templeGoal=null;
    const dragging=grab?.contact.phase==='drag';
    if(pose.temple&&!dragging){
      roll=templeContact(stage,st,arm,S,pose.temple,pose,target,theta,roll);
    }else if(pose.fold&&!dragging){
      roll=foldArm(target,pose.fold.end,pose.fold,roll);
    }else if(stage.action?.name==='hand_to_heart'&&stage.action.side===arm.side&&!dragging)
      heartContact(stage,arm,target,S,roll,theta);
    if(pose.approach&&!dragging)
      roll=faceContact(stage,st,arm,target,S,roll,theta,pose);
    if(stage.action?.name==='thinking'&&stage.action.side!==arm.side&&!grab)
      roll=cradle(arm,stage,S,pose,target,roll,theta);
    // A pinch is a two-handed constraint. Aim the valley between thumb
    // and index at the moving cuff instead of pinning it to the screen.
    if(stage.action?.name==='sleeve'&&stage.action.side!==arm.side&&!grab){
      const t=phase(stage.action),amount=envelope(t,.265,.358,.634,.724);
      const other=stage.arms[stage.action.side];
      if(amount>0&&other.f){
        const d=40+23*cos(PI*(t-.34)*10);
        const reachX=other.W[0]-other.f[0]*d-(s*65*cos(g)+114*sin(g));
        const reachY=other.W[1]-other.f[1]*d-(-s*65*sin(g)+114*cos(g));
        const x=reachX-S[0]-arm.length[0]*a[0],y=reachY-S[1]-arm.length[0]*a[1];
        const dir=atan2(s*x,y)+s*theta;
        target[1]=mix(target[1],clamp(dir,-111*rad,-48*rad),amount);
        target[3]=mix(target[3],acos(clamp(hypot(x,y)/arm.length[1],.48,.998)),amount);
        roll=arc(g*s+s*theta-target[1]);
      }
    }
    if(grab){
      const c=grab.contact;
      if(c.phase==='drag'){
        if(!grab.dragging){
          grab.dragging=true;stage.viewer.performancePlayer?.pauseForHand();
          grab.task=start(arm,c);
        }
        const task=grab.task;
        const [x,y]=gripTarget(arm,stage,S,pose,theta);
        target=solve(task,x,y,dt,clamp(-s*(stage.stance?.sine||0)/.783));
        arm.drag=1;holding=true;
        // A relaxed wrist trails angular acceleration briefly, then
        // settles close to the forearm. Keep a stable three-quarter drawing
        // through direction changes. Fractional lag is time-, not frame-based.
        const raised=fade((abs(arc(q[1]))-.32)/1.41);
        state.aim=toward(state.aim,raised,dt,5.1,13);
        const cross=fade((-x-20)/282),reach=clamp(hypot(x,y)/(task.u+task.f));
        const palmLead=task.joint==='wrist',speed=state.angular||0;
        const faceOn=state.aim>(state.faceOn?.32:.72);
        state.faceOn=faceOn;
        const rest=stage.settings?.palm==='easy'?'easy':stage.settings?.palm==='drape'?'drape':'hang';
        const showPalm=(task.reveal||0)*fade((sin(q[1])-.21)/.58);
        task.palmUp=showPalm>(task.palmUp?.23:.51);
        shape=faceOn?(task.palmUp?'easy':'drape'):rest;
        const motion=clamp(abs(speed)*.23),ease=stage.settings?.softness??1;
        spread=.24+.30*state.aim+.13*reach-.093*motion;
        const gravity=-.1*sin(q[1])*(palmLead?.54:1);
        const lead=clamp(-.022*ease*speed,-.135,.135);
        const extension=clamp(arc(target[1]-target[0]),-1,1)*(.036+.05*reach);
        const attitude=mix(-.039,-.094,raised)+.032*cross+extension+gravity+.115*showPalm;
        roll=mix(task.roll,clamp(attitude+lead,-.26,.228),task.take);
        if(task.inside&&task.take<.44)shape=task.shape;
        state.held=shape;state.carry=.44;
      }else{
        // A sustained touch on the forearm must not curl the fingers
        // or invert a dorsal drawing which had already started opening.
        shape=arm.shape;
        roll-=.032*(c.weight||0);
      }
    }else if(state.carry>0){
      state.carry=Math.max(0,state.carry-dt);
      if(state.carry>.19)shape=state.held;
      else state.faceOn=false;
    }
    if(holding){
      const task=grab.task;
      roll=clamp(roll,task.min-.15-target[1],task.max+.15-target[1]);
      q[1]=task.fore;
    }else restrict(target);
    // Interpolate the pose before the existing velocity limit. Keep the
    // unwrapped elbow coordinate through vertical, including during release.
    if(holding)state.blend=null;
    const h=state.blend;
    let w=1;
    if(h){
      h.age+=dt;w=fade(h.age/h.duration);
      if(h.inside&&!stage.action&&cos(h.q[1])<-.33){
        // A cancellation is also a return stroke, even when triggered
        // by a mouse-up mid-lift. Never sweep the hand behind the ear.
        const remaining=1-w;
        roll=foldArm(target,h.q,{progress:remaining,lift:remaining,palm:remaining,
          turn:-s*(stage.stance?.sine||0)/.783,name:h.foldName,release:true,roll:h.roll},roll);
      }else{
        for(let i=0;i<4;i++){
          if(i===1&&(h.inside||pose.fold)){
            target[i]=storedFore(h.q[i]+arc(target[i]-h.q[i])*w);
          }else target[i]=mix(h.q[i],target[i],w);
        }
        roll=mix(h.roll,roll,w);
      }
      if(w<.46)shape=h.shape;
      if(w===1)state.blend=null;
    }
    const returning=!holding&&state.carry>0;
    const before=q[1];
    const decay=holding?31:returning?10:23;
    const speeds=holding?[6.9,8.9,4.7,5.2]:returning?[5.2,7.5,3.8,4.3]:[6.25,9.4,5.6,7.1];
    for(let i=0;i<4;i++){
      const goal=i===1&&!holding&&(h?.inside||pose.fold||!h&&!returning)?q[i]+arc(target[i]-q[i]):target[i];
      if(holding){
        const rate=i===0?24:i===1?32:decay;
        // Suppress the hard velocity corners of the two-link solution
        // as the elbow reaches extension and changes direction.
        const catchup=1-Math.exp(-dt*rate);
        q[i]+=speeds[i]*dt*Math.tanh((goal-q[i])*catchup/(speeds[i]*Math.max(dt,.0001)));
      }else q[i]=toward(q[i],goal,dt,speeds[i],decay);
    }
    if(holding){
      const task=grab.task;
      task.fore=q[1];
      task.min=Math.max(task.min,q[1]-326*rad);
      task.max=Math.min(task.max,q[1]+326*rad);
    }
    q[1]=storedFore(q[1]);
    state.inside=!!(holding?grab.task.inside:pose.fold);
    if(!holding)state.foldName=pose.fold?.name;
    restrict(q);
    const velocity=arc(q[1]-before)/Math.max(.001,dt);
    state.angular=mix(state.angular||0,holding?velocity:0,1-Math.exp(-dt*24));
    state.roll=toward(state.roll,clamp(roll,-limits.wrist,limits.wrist),dt,5.9,holding?15:23);
    // Raise the shoulder girdle progressively after the arm leaves the
    // flank. In a greeting, the upper arm points partly toward the viewer:
    // its screen angle alone would keep the clavicle nearly horizontal.
    const elevation=acos(clamp(cos(q[0])*cos(q[2]),-1,1));
    const shrug=fade((elevation-.34)/1.69);
    const overhead=fade((elevation-1.14)/1.07);
    const across=fade((-q[0]-.02)/.38);
    const intent=holding?fade((Math.abs(q[1])-.48)/1.41):0;
    const extend=holding?fade((q[0]-.22)/1.16):0;
    state.reach=mix(state.reach||0,extend,1-Math.exp(-dt*12));
    const liftTarget=Math.min(44,Math.max((pose.raise||0)*1.12,shrug*36)
      +6.8*shrug*(1-overhead)+across*6+intent*5);
    const request=h?mix(h.lift||0,liftTarget,w):holding?mix(grab.task.lift,liftTarget,grab.task.take):liftTarget;
    const current=state.lift||0;
    state.lift=toward(current,request,dt,173,request>current?20:14);
    const lift=state.lift;
    // The scapula rolls inward at the top. A reaching drag retains its
    // own lateral travel so the hand does not slide off its grip target.
    state.socketX=shrug*6-overhead*10-across*11+state.reach*6;
    S[0]+=s*state.socketX;
    S[1]+=pose.raise-lift;
    const dir=(a,z)=>[sin(a)*cos(z),cos(a)*cos(z),sin(z)];
    const upper=s*q[0]-theta,fore=s*q[1]-theta;
    arm.bend=acos(clamp(cos(q[0]-q[1])*cos(q[2])*cos(q[3])+sin(q[2])*sin(q[3]),-1,1));
    arm.shoulderAngle=q[0];arm.wristAngle=state.roll;
    // Only the digits curl. A short perspective correction keeps the
    // metacarpals rigid and in the same plane as the wrist.
    const foreshorten=holding?fade((q[3]-.72)/.46):state.inside?fade((q[3]-.54)/.59):0;
    const reach=1-.042*fade((q[3]-.19)/.57)-.20*foreshorten;
    arm.handDepth=toward(arm.handDepth||1,holding?mix(grab.task.depth,reach,grab.task.take):reach,dt,1.46,21);
    return {a:dir(upper,q[2]),b:dir(fore,q[3]),g:fore+s*state.roll,shape,spread};
  }
  const api={gripPoint,foldsIn,start,solve,restrict,apply,limits,projection,temple};
  if(typeof module==='object')module.exports=api;else root.ArmControl=api;
})(globalThis);
