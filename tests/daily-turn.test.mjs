import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rigAt,ids,near,press} from './daily-harness.mjs';

// Run the route, stance, articulated arms and ground solver on one clock.
// No browser interpolation or automatic blinks to hide a discontinuity.
function controller(hz=60,tempo=1,side='L',look='celeste'){
  const s=rigAt('full'),a=s.stance,p=s.performance,dt=1/hz;
  s.equip(look,false);
  s.quiet=false;
  Object.assign(s.settings,{side,tempo});
  function tick(){
    s.advance(dt);s.clock+=dt;
    const d=p.direct(s,dt),c=s.viewer.contact;
    const weight=1-Math.min(1,Math.abs(s.locomotion.turn)*2);
    const atTemple=['salute','braid'].includes(s.action?.name);
    a.direct(dt,weight,atTemple,c?.phase==='release'?null:c,d.facing,d.pace);
    s.step(dt,{bodyX:a.head*6.25/15,faceX:a.head*24.5/30,bodyZ:0,faceY:d.y/30,
      faceZ:d.z*Math.PI/180,waistZ:0,waistX:0,bounceY:0,time:s.clock,smile:0,
      blush:0,breath:0,pCloth:.25,eyeL:1,eyeR:1,browLiftL:0,browLiftR:0});
  }
  for(let n=0;n<hz;n++)tick();
  return {s,a,p,tick};
}

test('cardigan side seams roll behind the ribs without turning a mesh triangle inside out',()=>{
  for(const side of ids){
    const {s,a,tick}=controller(60,1,side);
    const panel=s.byId['celeste_panel_'+side],{cols,rows,bbox}=panel;
    const [x,y,x1,y1]=bbox,stride=(cols+1)*2;
    const uv=new Float32Array(stride*(rows+1)),pos=new Float32Array(uv.length);
    for(let i=0;i<=rows;i++)for(let j=0;j<=cols;j++){
      const k=i*stride+j*2;
      uv[k]=x+(x1-x)*j/cols;uv[k+1]=y+(y1-y)*i/rows;
    }
    const area=(mesh,a,b,c)=>(mesh[b]-mesh[a])*(mesh[c+1]-mesh[a+1])-
      (mesh[c]-mesh[a])*(mesh[b+1]-mesh[a+1]);
    s.settings.hold=true;s.gesture('stretch',side);
    for(const target of ['profile-left','profile-right','front']){
      a.face(target);
      for(let i=0;i<165;i++){
        tick();
        if(i%6)continue;
        pos.set(uv);
        for(let k=0;k<pos.length;k+=2){
          s.tailoring.vertex(panel,uv[k],uv[k+1],pos,k);
          a.cloth(uv[k],uv[k+1],pos,k);
        }
        const k=23*stride,span=pos[k+cols*2]-pos[k],mid=pos[k+cols];
        const reverse=pos.slice();
        s.tailoring.wrap({cols,rows,baseUV:uv,deformedPos:pos});
        near(pos[k+cols],mid);
        if(a.deep>.95)assert.ok(pos[k+cols*2]-pos[k]<.9*span);
        const extent=s.tailoring.wrap({cols,rows,baseUV:uv,deformedPos:reverse},true);
        near(reverse[k+cols],mid);
        const edge=a.chest>0?k:k+cols*2,other=a.chest>0?k+cols*2:k;
        near(reverse[other],pos[other]);
        if(a.deep>.95)assert.ok((pos[edge]-reverse[edge])*Math.sign(a.chest)*1024>30);
        for(let j=0;j<pos.length;j+=2)assert.ok(Math.abs(reverse[j]-pos[j])<=extent+1e-6);
        for(const mesh of [pos,reverse])for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){
          const i=r*stride+c*2;
          if(Math.min(area(mesh,i,i+2,i+stride),area(mesh,i+stride+2,i+stride,i+2))<=0)
            assert.fail([mesh===pos?'trim':'side panel',side,target,a.yaw,c,r].join('/'));
        }
      }
      const paint=s.order(s.viewer.layers).map(l=>l.id),index=paint.indexOf(panel.id);
      assert.ok(index>=0&&index<paint.indexOf('celeste_upper_'+side));
      if(target!=='front')assert.equal(index<paint.indexOf('celeste_top'),target.endsWith(side==='L'?'left':'right'));
    }
    for(const look of ['silk','knight']){
      s.equip(look,false);tick();
      assert.ok(!s.order(s.viewer.layers).some(l=>l.part==='celeste_panels'));
    }
  }
});

test('a knight turn foreshortens only the far badge and swings the train behind the pleats',()=>{
  const {s,a,tick}=controller(60,1,'L','knight');
  const t=s.tailoring;
  for(const dir of [-1,1,0]){
    a.face(dir<0?'profile-left':dir?'profile-right':'front');
    for(let i=0;i<180;i++)tick();
    const nearPlate=s.arms[dir<0?'R':'L'],farPlate=s.arms[dir<0?'L':'R'];
    const front=[],back=[],pin=[];
    t.skirt(0,390,true,front);
    t.train(0,900,1,back);
    t.train(0,0,1,pin);
    near(pin[0],0);near(pin[1],0);
    if(!dir){
      near(farPlate.plateWidth,1);near(nearPlate.plateWidth,1);
      near(back[0],0,.01);near(front[0],0,.01);
      continue;
    }
    assert.ok(farPlate.plateWidth>.78&&farPlate.plateWidth<.94);
    assert.ok(nearPlate.plateWidth>=1&&nearPlate.plateWidth<1.06);
    assert.ok(front[0]*dir>30&&back[0]*dir< -30);
    // Moving the hem must leave the waist attachment on both sides.
    for(const side of [-1,1]){
      const pivot=[],again=[],twist=t.twist;
      t.train(110*side,0,side,pivot);
      t.twist=.12*dir;
      t.train(110*side,0,side,again);
      assert.deepEqual(again,pivot);
      t.twist=twist;
    }
  }
});

test('pleat delay follows the hip, never the draw rate or a disabled spring',()=>{
  for(const hz of [24,60,144]){
    const {s,a,tick}=controller(hz);
    const t=s.tailoring,point=y=>{const q=[];t.skirt(90,y,false,q);return q};
    a.face('profile-left');
    let lag=0;
    for(let i=0;i<hz*2;i++){
      tick();
      lag=Math.max(lag,t.twist);
      const belt=point(0),hem=point(580),delay=t.twist;
      t.twist=0;
      assert.deepEqual(point(0),belt);
      if(delay>.01)assert.ok(Math.hypot(...point(580).map((v,i)=>v-hem[i]))>.25);
      t.twist=delay;
    }
    assert.ok(lag>.02&&lag<.2);
    near(t.twist,0,.001);
    a.face('profile-right');for(let i=0;i<hz*.42;i++)tick();
    assert.ok(t.twist<-.01);
    s.viewer.toggles={physics:false};tick();near(t.twist,0);
  }
});

function contacts(s,tick){
  const legs=s.legs.sides;
  const origin=legs.map(l=>[l.world[0],l.world[2]]);
  const lifts=[];
  let excursion=0;
  return {
    lifts,
    step(){
      const before=legs.map(l=>[l.plant,l.world[0],l.world[2],l.toe[0]]);
      tick();
      assert.ok(legs.some(l=>l.plant),'both feet in the air');
      assert.ok(Math.abs(s.stance.relative)<=51*Math.PI/180+1e-6);
      const mid=(legs[0].world[0]+legs[1].world[0])/2;
      for(const [i,l] of legs.entries()){
        assert.ok(l.K.every(Number.isFinite)&&l.floor>=l.toe[1]-.001);
        const [support,x,z,toe]=before[i];
        if(support&&l.plant){
          near(l.world[0],x,.11);near(l.world[2],z,.11);
          near(l.toe[0],toe,.36);
        }
        if(support&&!l.plant){
          assert.ok(l.sign*(514+s.shift[0]-mid)<-5,'lift before transferring weight');
          lifts.push(l.id);
        }
        excursion=Math.max(excursion,Math.abs(l.world[0]-origin[i][0]));
      }
    },
    home(){
      for(const [i,l] of legs.entries()){
        assert.ok(l.plant);
        near(l.world[0],origin[i][0],.1);near(l.world[2],origin[i][1],.1);
      }
      return excursion;
    }
  };
}

test('at startup only the equipped turning shoes are prepared, keeping fixed feet lazy',()=>{
  for(const look of ['celeste','knight','sport']){
    const {s}=controller();
    s.equip(look,false);
    const calls=[];
    for(const l of s.extras)l.prepare=()=>{calls.push(l.id);l.prepare=null;};
    for(const [quiet,planted,baseOnly] of [[true,false,false],[false,true,false],[false,false,true]]){
      s.quiet=quiet;s.settings.planted=planted;s.baseOnly=baseOnly;
      DailyForms.prepareShoes(s);
    }
    assert.deepEqual(calls,[]);
    s.baseOnly=false;
    DailyForms.prepareShoes(s);
    DailyForms.prepareShoes(s);
    const views=look==='sport'?['side']:['turn','side'];
    assert.deepEqual(calls,views.flatMap(id=>['L','R'].map(side=>s.gear.shoes+'_'+id+'_'+side)));
  }
});

test('a requested step prepares just the lead shoe over two frontal frames',()=>{
  for(const facing of ['profile-left','profile-right','oblique-left','pinned','quiet']){
    const {s,a,tick}=controller();
    s.settings.planted=facing==='pinned';
    s.quiet=facing==='quiet';
    const order=[];
    for(const layer of s.extras.filter(l=>l.role==='shoe')){
      layer.prepare=()=>{order.push([layer.id,a.yaw]);layer.prepare=null;};
    }
    a.face(s.quiet||s.settings.planted?'profile-right':facing);
    for(let i=0;i<60;i++){
      tick();
      const n=order.length;
      DailyForms.prepareStep(s);
      assert.ok(order.length-n<=1);
    }
    const id=facing==='profile-left'?'L':'R';
    const expected=facing.startsWith('profile-')?['turn','side'].map(view=>s.gear.shoes+'_'+view+'_'+id):[];
    assert.deepEqual(order.map(([name])=>name),expected);
    assert.ok(order.every(([,yaw])=>Math.abs(yaw)<27));
  }
});

test('a sustained sweep shifts weight, takes six supported steps and returns to its anchors',()=>{
  for(const hz of [24,30,60,120,144])for(const speed of [.5,1,1.45]){
    const {s,p,a,tick}=controller(hz,speed);
    const trace=contacts(s,tick);
    p.play('turn',s);
    const pivot=s.locomotion.pivot;
    let lean=pivot.lean,rate=0,peak=0;
    for(let i=0;i<hz*(7/speed+1);i++){
      const before=trace.lifts.length;
      trace.step();
      const next=(pivot.lean-lean)*hz;
      peak=Math.max(peak,Math.abs(next-rate)*hz);
      lean=pivot.lean;rate=next;
      if(trace.lifts.length>before){
        const support=trace.lifts.at(-1)==='L'?1:-1;
        assert.ok(lean*support>48,'load the supporting foot before take-off');
      }
    }
    // Limit the change of velocity at take-off, landing and reversal
    // in artboard units per second squared, independently of refresh.
    assert.ok(peak<8500*Math.min(1.22,speed)**2,[hz,speed,peak].join('/'));
    assert.equal(p.cue,null);assert.equal(a.yaw,0);
    assert.deepEqual(trace.lifts,['L','R','R','L','L','R']);
    assert.ok(trace.home()>60);
  }
});

test('the unweighted knee softens after landing, followed by the shoulders without toe drift',()=>{
  for(const hz of [24,60,144])for(const dir of [-1,1]){
    const {a,s,tick}=controller(hz);
    const p=s.locomotion.pivot;
    a.face(dir<0?'profile-left':'profile-right');
    const free=s.legs.sides[dir>0?0:1];
    let inAir=0,planted,delayed=false;
    for(let i=0;i<3*hz;i++){
      tick();
      if(s.legs.sides.some(l=>!l.plant))inAir++;
      if(!p.settled)continue;
      assert.ok(inAir>0&&s.legs.sides.every(l=>l.plant));
      if(!planted)planted=free.world.slice();
      near(free.world[0],planted[0],.11);
      near(free.world[2],planted[2],.11);
      if(dir*p.settled>.4&&a.release<.3)delayed=true;
    }
    assert.ok(delayed&&dir*p.settled>.995&&a.release>.99);
    assert.ok(free.cue.pole>.045);
    a.face('front');
    for(let i=0;i<3*hz;i++)tick();
    near(p.settled,0);near(a.release,0);
  }
});

test('a gesture can take over a long step without dragging a loaded shoe home',()=>{
  for(const [hz,tempo] of [[30,1.45],[60,1],[144,.5]])for(const side of ids)
  for(const name of ['forward','backstep','step']){
    const {s,a,tick}=controller(hz,tempo,side);
    const [lead,fixed]=side==='L'?s.legs.sides:[...s.legs.sides].reverse();
    const home=lead.world.slice(),other=fixed.world.slice();
    s.settings.hold=true;
    s.gesture(name,side);
    for(let i=0;i<Math.ceil((s.action.duration*.54/tempo+.36)*hz);i++)tick();
    assert.ok(lead.plant&&Math.hypot(lead.world[0]-home[0],lead.world[2]-home[2])>200);
    const planted=lead.world.slice();
    a.face(side==='L'?'profile-right':'profile-left');
    s.gesture('braid',side);
    let lifted=false,landed=false;
    for(let i=0;i<Math.ceil(1.4*hz);i++){
      tick();
      assert.ok(fixed.plant&&s.action.t>0);
      near(fixed.world[0],other[0],.1);near(fixed.world[2],other[2],.1);
      if(!lead.plant){
        if(!lifted)assert.ok(lead.sign*s.shift[0]<-15,'weight on the wrong foot');
        lifted=true;
        assert.equal(landed,false);
      }else{
        landed=lifted;
        const target=landed?home:planted;
        near(lead.world[0],target[0],.3);near(lead.world[2],target[2],.3);
      }
    }
    assert.ok(landed&&s.action.name==='braid');
  }
});

test('changing the next step mid-return keeps one landing and starts the latest cue',()=>{
  const {s,tick}=controller(60,1,'L');
  s.settings.hold=true;
  s.gesture('forward','L');
  for(let i=0;i<128;i++)tick();
  s.gesture('step','R');
  const returning=s.locomotion.handoff.returnStep;
  assert.ok(returning);
  for(let i=0;i<23;i++){tick();near(s.action.t,0);}
  s.gesture('backstep','R');
  assert.equal(s.locomotion.handoff.returnStep,returning);
  for(let i=0;i<160;i++){
    tick();
    assert.ok(s.legs.sides.some(l=>l.plant));
    if(s.action.t>0)assert.ok(s.legs.sides[0].plant);
  }
  assert.equal(s.action.name,'backstep');
  assert.ok(s.legs.sides[1].plant&&s.legs.sides[1].depth<-230);
});

test('a side glance and a fixed or reduced-motion pivot remain grounded',()=>{
  for(const opt of ['quiet','planted','glance','short','pivot']){
    const {s,a,p,tick}=controller(60,1,'R');
    s.quiet=opt==='quiet';s.settings.planted=opt==='planted';
    const trace=contacts(s,tick);
    const manual=['short','glance'].includes(opt);
    if(!manual)p.play('pivot',s);
    let angle=0;
    for(let n=0;n<380;n++){
      if(opt==='glance'&&n%90===0)a.face(['left','oblique-left','right','oblique-right','front'][n/90]);
      if(opt==='short'&&n<300&&n%6===0)a.face(n%12?'profile-right':'profile-left');
      if(opt==='short'&&n===300)a.face('front');
      trace.step();angle=Math.max(angle,Math.abs(a.yaw));
    }
    if(!manual)assert.equal(angle,90);
    if(opt==='pivot'){
      assert.deepEqual(trace.lifts,['R','L','L','R']);
      assert.ok(trace.home()>60);
    }else{
      assert.equal(trace.home(),0,opt);
      assert.deepEqual(trace.lifts,[]);
    }
  }
});

test('pinning mid-step lands the lifted shoe and leaves the other grounded across tempo changes',()=>{
  for(const hz of [30,120])for(const side of ids){
    const {s,a,p,tick}=controller(hz,.5,side);
    const trace=contacts(s,tick);
    const step=()=>{
      const before=a.yaw;
      trace.step();
      assert.ok(Math.abs(a.yaw-before)*hz<=160.001);
    };
    p.play('pivot',s);
    for(let i=0;i<hz*3&&!trace.lifts.length;i++)step();
    assert.deepEqual(trace.lifts,[side]);
    s.settings.planted=true;
    s.settings.tempo=1.45;
    for(let i=0;i<hz*5;i++)step();
    assert.equal(p.cue,null);
    assert.equal(a.yaw,0);
    assert.deepEqual(trace.lifts,[side]);
    assert.ok(s.legs.sides.every(l=>l.plant));
    s.settings.planted=false;
    for(let i=0;i<hz*2;i++)step();
    assert.deepEqual(trace.lifts,[side,side]);
    assert.ok(trace.home()>60);
  }
});

test('a reversal can cancel preparation, but lets a raised foot land before the other takes over',()=>{
  for(const airborne of [false,true]){
    const {s,a,tick}=controller();
    const trace=contacts(s,tick);
    a.face('profile-left');
    for(let n=0;n<80;n++){
      trace.step();
      if(airborne?s.legs.sides[0].lift>18:s.locomotion.pivot.active)break;
    }
    assert.ok(s.locomotion.pivot.active);
    const yaw=a.yaw;
    a.face('profile-right');trace.step();
    assert.ok(a.yaw<yaw,'brake before turning back');
    for(let i=0;i<210;i++)trace.step();
    assert.equal(a.yaw,90);
    assert.deepEqual(trace.lifts,airborne?['L','R','L']:['R','L']);
    a.face('front');
    for(let i=0;i<168;i++)trace.step();
    assert.ok(trace.home()>60);
  }
});

test('a held hand follows the chin or mouth while the supporting palm tracks the bent elbow',()=>{
  for(const hz of [30,60,144])for(const look of ['celeste','silk','knight'])
    for(const side of ids)for(const name of ['thinking','smile']){
      const {s,a,tick}=controller(hz,1,side,look);
      const arm=s.arms[side],support=s.arms[side==='L'?'R':'L'];
      const pad={celeste:68,silk:48,knight:60}[look],smile=name==='smile';
      s.settings.hold=true;
      s.gesture(name,side);
      for(let n=0;n<hz*2.6;n++)tick();
      for(let n=0;n<hz*7;n++){
        if(n===0)a.face('profile-left');
        if(n===hz*2)a.face('profile-right');
        if(n===hz*5)a.face('front');
        tick();
        for(const limb of [arm,support]){
          assert.ok(limb.bend<=ArmControl.limits.elbow+1e-6);
          assert.ok(Math.abs(limb.wristAngle)<=ArmControl.limits.wrist+1e-6);
        }
        const [x,y,xx,xy,yx,yy]=arm.hand;
        const u=-arm.sign*(smile?-14:65)*DailyShoulder.scale(arm,s),v=smile?-128:-121;
        const gap=Math.hypot(x+xx*u+xy*v-arm.facePin[0],y+yx*u+yy*v-arm.facePin[1]);
        assert.ok(gap<20);
        if(!smile){
          const offset=Math.hypot(support.palm[0]-arm.E[0]-support.sign*13,support.palm[1]-arm.E[1]-pad);
          assert.ok(offset<17);
        }
      }
    }
});

test('a newer gesture takes over a turn only if it needs the temple, hip or feet',()=>{
  for(const name of ['braid','salute','hip','step','knee','thinking','smile']){
    const compatible=name==='thinking'||name==='smile';
    const {s,a,p,tick}=controller();
    s.settings.hold=true;
    p.play('pivot',s);
    for(let i=0;i<90&&s.legs.sides[0].lift<20;i++)tick();
    assert.ok(s.legs.sides[0].lift>=20);
    s.gesture(name,'R');
    tick();
    assert.equal(p.cue?.id,compatible?'pivot':undefined,name);
    let peak=0,otherLift=0;
    for(let i=0;i<300;i++){
      tick();
      assert.ok(s.legs.sides.some(l=>l.plant));
      peak=Math.max(peak,Math.abs(a.yaw));
      otherLift=Math.max(otherLift,s.legs.sides[1].lift);
    }
    assert.equal(s.action.name,name);
    assert.equal(a.yaw,0);
    assert.equal(peak===90,compatible,name);
    if(name==='step'||name==='knee')assert.ok(otherLift>70);
    p.play('turn',s);
    assert.equal(s.action?.name,compatible?name:undefined);
    for(let i=0;i<440;i++)tick();
    assert.equal(p.cue,null);
    assert.equal(a.yaw,0);
    assert.ok(s.legs.sides.every(l=>l.plant));
    assert.deepEqual(s.locomotion.pivot.planted,{L:0,R:0});
  }
});

test('a cheek drag pauses the route and an explicit foot cue or wrist drag takes priority',()=>{
  const {s,a,p,tick}=controller();
  p.play('turn',s);
  for(let i=0;i<16;i++)tick();
  const contact=s.viewer.contact=press(s,'cheek');
  assert.ok(contact.startYaw<0&&contact.startYaw>-27);
  Object.assign(contact,{width:900,deadZone:6,dx:.11});
  for(let i=0;i<170;i++)tick();
  near(a.yaw,contact.startYaw+(.11-6/900)*436,.01);
  assert.equal(p.cue.route[0],'profile-left');
  assert.ok(s.legs.sides.every(l=>l.plant));
  s.release(contact,true);s.viewer.contact=null;
  for(let i=0;i<100&&!s.legs.sides[0].lift;i++)tick();
  assert.ok(s.legs.sides[0].lift);
  const wrist=s.viewer.contact=press(s,'wrist','R');
  Object.assign(wrist,{dx:.025,dy:-.13});
  for(let i=0;i<60;i++)tick();
  assert.equal(p.cue,null);
  assert.equal(s.arms.R.grip.contact,wrist);
  s.release(wrist,true);s.viewer.contact=null;
  s.gesture('step','L');
  let stepped=false;
  for(let i=0;i<390;i++){
    tick();
    if(s.action){
      assert.equal(s.locomotion.pivot.active,null);
      stepped||=s.legs.sides[0].lift>35;
    }
    assert.ok(s.legs.sides.some(l=>l.plant));
  }
  assert.ok(stepped);
  assert.ok(s.legs.sides.every(l=>l.plant));
  assert.deepEqual(s.locomotion.pivot.planted,{L:0,R:0});
});

test('grabbing a shoe preserves a turned footprint and never bounces the opposite foot',()=>{
  for(const side of ids)for(const hz of [30,60,120]){
    const {s,a,p,tick}=controller(hz,1,side);
    const [lead,other]=side==='L'?s.legs.sides:[...s.legs.sides].reverse();
    a.face(side==='L'?'profile-left':'profile-right');
    for(let n=0;n<2*hz;n++)tick();
    for(const l of [lead,other]){
      const anchor=[...l.world],toe=l.toe[0];
      const c=s.viewer.contact=press(s,'shoe',l.id);
      for(let i=0;i<hz/5;i++){
        tick();
        near(l.world[0],anchor[0],.1);near(l.world[2],anchor[2],.1);
        near(l.toe[0],toe,.1);
      }
      s.release(c,false);s.viewer.contact=null;
      for(let n=0;n<hz;n++)tick();
    }
    a.face('front');
    for(let n=0;n<2*hz;n++)tick();
    p.play('pivot',s);
    for(let n=0;n<hz*2&&lead.lift<25;n++)tick();
    assert.ok(lead.lift>=25);
    const c=s.viewer.contact=press(s,'shoe',other.id);
    let landed=false;
    for(let i=0;i<hz;i++){
      c.dy=-Math.min(.085,(i+1)*.33/hz);
      tick();
      if(landed)assert.ok(lead.plant,'leading shoe lifted twice');
      if(lead.plant)landed=true;
      if(!landed)assert.ok(other.plant);
    }
    assert.ok(landed&&other.lift>100);
    s.release(c,true);s.viewer.contact=null;
    for(let n=0;n<hz*3;n++)tick();
    assert.ok(lead.plant&&other.plant);
    assert.deepEqual(s.locomotion.pivot.planted,{L:0,R:0});
  }
});

test('reversing during toe-off waits for support and lets the back hair settle',()=>{
  for(const hz of [30,60,120])for(const side of ids){
    const {s,a,tick}=controller(hz,1,side);
    const feet=()=>s.locomotion.pose;
    s.gesture('forward',side);
    for(let i=0;i<2*hz&&feet()[side].lift<15;i++)tick();
    assert.ok(feet()[side].lift>=15);
    const hip=a.hip;
    const dir=side==='L'?1:-1;
    a.face(dir>0?'profile-right':'profile-left');
    let wait=0,peak=0;
    for(let i=0;i<hz*6;i++){
      tick();
      if(a.waitingForFoot){
        wait++;
        assert.ok(Math.abs(a.hip-hip)<.01);
        assert.ok(Math.abs(a.yaw)<17);
      }
      assert.ok(Math.min(feet().L.lift,feet().R.lift)<.71);
      peak=Math.max(peak,Math.abs(a.followHair));
    }
    assert.ok(wait>0&&wait<2*hz);
    assert.ok(peak>.04&&peak<=.48);
    assert.ok(Math.abs(a.followHair)<.01);
    near(a.yaw,90*dir);
  }
});
