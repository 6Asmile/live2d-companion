import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rigAt,require,ids,dist,near,arc,press} from './daily-harness.mjs';

require('../viewer/assets/asuna/daily/profile/registration.js');
require('../viewer/assets/asuna/daily/profile/views.js');

const views=['profile-left','oblique-left','front','oblique-right','profile-right'];
function actor(face,side,hz,gear='celeste'){
  const stage=rigAt('bust'),stance=stage.stance,arm=stage.arms[side],dt=1/hz;
  stage.quiet=false;
  stage.equip(gear,false);
  stage.settings.hold=false;
  stage.settings.tempo=1;
  stance.face(face);
  function advance(n=1,contact=null){
    for(let i=0;i<n;i++){
      stance.direct(dt,1,!!stage.action);
      stage.advance(dt);
      stage.clock+=dt;
      const look=stage.look(),w=look?.w||0;
      stage.step(dt,{time:stage.clock,contact,bodyX:stance.head*6.25/15,
        faceX:stance.head*24.5/30,faceY:(look?.y||0)*w/30,faceZ:(look?.z||0)*w*Math.PI/180,
        bodyZ:(look?.bz||0)*w*Math.PI/180,waistX:0,waistZ:0,breath:0,bounceY:0,
        pCloth:.25,smile:0,blush:0,eyeL:1,eyeR:1,browLiftL:0,browLiftR:0});
    }
  }
  advance(2*hz);
  return {stage,arm,advance};
}

function checkBones(arm,label){
  near(dist(arm.E,arm.S),arm.length[0]);
  near(dist(arm.W,arm.E),arm.length[1]);
  assert.ok(arm.bend<=ArmControl.limits.elbow+1e-6,label);
  assert.ok(Math.abs(arc(arm.gamma-arm.beta))<=ArmControl.limits.wrist+1e-6,label);
}

test('the palm passes in front on the way to the hair and on the way down at all five views',()=>{
  for(const hz of [30,60,144])for(const side of ids)for(const face of views)for(const tempo of [1,1.45]){
    const {stage,arm,advance}=actor(face,side,hz);
    stage.settings.tempo=tempo;
    stage.gesture('braid',side);
    const frames=stage.action.duration*hz/tempo,scale=arm.length[1];
    let passages=0,inside=false,g=arm.gamma;
    for(let i=1;i<=Math.ceil(frames);i++){
      advance();
      const tag=[face,side,hz,tempo,i].join('/');
      const {S,E,W,sign,palm:P}=arm,t=i/frames;
      checkBones(arm,tag);
      assert.ok(arm.sign*(P[0]-S[0])<.72*scale,tag+' outside shoulder');
      assert.ok(E[1]-S[1]>.35*arm.length[0],tag+' high elbow');
      assert.ok(Math.abs(arc(g-arm.gamma))*hz<13,tag+' abrupt wrist');
      g=arm.gamma;
      // Both inbound and outbound horizontal passages must point toward
      // the torso. A mirrored hand or a reversed turn fails here even if
      // the fingertip is perfectly aligned on the held pose.
      const level=Math.abs(W[1]-E[1])<.21*scale;
      if(level){
        assert.ok(sign*(W[0]-E[0])<-.25*scale,tag+' backwards forearm');
        assert.ok(W[2]>E[2]+.52*scale,tag+' missing depth');
        if(!inside)passages++;
      }
      inside=level;
      if(t>.405&&t<.60){
        assert.equal(arm.shape,'comb');
        assert.ok(arm.templeDistance<15,tag+' lost hair contact');
      }
    }
    assert.equal(passages,2,[face,side,hz,tempo].join('/'));
  }
});

test('a side view keeps the far brush on its own side and delays opening the near salute',()=>{
  for(const side of ids)for(const name of ['braid','salute']){
    const right=(name==='braid')===(side==='R');
    const {stage,arm,advance}=actor(right?'profile-right':'profile-left',side,60,'sailor');
    stage.gesture(name,side);
    const n=stage.action.duration*60,passes=[0,0];
    for(let i=1;i<n;i++){
      advance();
      const t=i/n,label=[name,side,i].join('/');
      const {palm,S,E,W,sign,length}=arm;
      checkBones(arm,label);
      if(t>.405&&t<.60)assert.ok(arm.templeDistance<12,label+' missed temple');
      if(Math.abs(W[1]-E[1])>.19*length[1])continue;
      ++passes[t<.5?0:1];
      const dx=sign*(palm[0]-S[0]);
      if(name==='braid')assert.ok(dx>-.28*length[1],label+' crossed near strap');
      else{
        assert.ok(sign*(E[0]-S[0])<.51*length[0],label+' elbow behind shoulder');
        assert.ok(dx<-.11*length[1],label+' palm pointing back');
      }
    }
    assert.ok(passes.every(n=>n>0));
  }
});

test('high greetings pass through the front on the way up and down, even in profile',()=>{
  for(const name of ['wave','thumb','promise'])for(const side of ids)for(const face of views){
    const {stage,arm,advance}=actor(face,side,60,'sailor');
    stage.gesture(name,side);
    const frames=stage.action.duration*60,passes=[0,0];
    const scale=arm.length[1],profile=-arm.sign*stage.stance.yaw;
    for(let i=1;i<frames;i++){
      advance();
      const tag=[name,face,side,i].join('/');
      const {S,E,W,palm,sign}=arm,t=i/frames;
      checkBones(arm,tag);
      const out=sign*(palm[0]-S[0]);
      if(Math.abs(W[1]-E[1])<.18*scale){
        passes[t<.5?0:1]++;
        assert.ok(sign*(W[0]-E[0])<-.2*scale,tag+' elbow reversed');
        assert.ok(W[2]-E[2]>.45*scale,tag+' flat forearm');
      }
      if(t<.38||t>.66)continue;
      if(profile===90)assert.ok(out<-.70*scale,tag+' behind the shoulders');
      if(profile===-90)assert.ok(out>.3*scale,tag+' far hand crossed the torso');
      if(name==='wave'&&profile===55)assert.ok(palm[1]>S[1]-.13*scale,tag+' hand over face');
      if(name==='wave'&&!profile)assert.ok(out>.35*scale,tag+' cramped wave');
    }
    assert.ok(passes.every(n=>n>0),[name,face,side]);
  }
});

test('a held greeting follows a reversal of the torso without snapping at the centre',()=>{
  for(const name of ['thumb','promise','wave'])for(const side of ids)for(const hz of [30,60,144]){
    const near=side==='L'?'profile-right':'profile-left';
    const far=side==='L'?'profile-left':'profile-right';
    const {stage,arm,advance}=actor(far,side,hz);
    stage.settings.hold=true;
    stage.gesture(name,side);
    advance(hz*2);
    for(const face of [near,far]){
      stage.stance.face(face);
      for(let i=0;i<hz*2;i++){
        const prev=arm.palm.slice(),g=arm.gamma;
        advance();
        const tag=[name,side,hz,face,i].join('/');
        checkBones(arm,tag);
        assert.ok(Math.hypot(arm.palm[0]-prev[0],arm.palm[1]-prev[1])*hz<1800,tag+' palm speed');
        assert.ok(Math.abs(arc(arm.gamma-g))*hz<2.1,tag+' wrist speed');
      }
      const heading=face===near?-arm.sign:arm.sign;
      assert.ok(heading*(arm.palm[0]-arm.S[0])>135,[name,face,side,hz]);
    }
  }
});

test('a grip on an already raised palm stays on its original elbow branch',()=>{
  for(const face of views)for(const side of ids)for(const name of ['braid','salute','cheer','peace','ok','wave','thumb','promise']){
    const {stage,arm,advance}=actor(face,side,60);
    stage.settings.hold=true;
    stage.gesture(name,side);
    advance(148);
    const tag=[name,face,side].join('/'),c=press(stage,'hand',side);
    const p=arm.palm.slice(),e=arm.E.slice(),shape=arm.shape;
    for(let k=1;k<=38;k++){
      const t=Math.min(1,k/16);
      c.dx=arm.sign*.012*t;c.dy=-.009*t;
      advance(1,c);
      checkBones(arm,tag);
      assert.equal(arm.shape,shape,tag);
      assert.ok(dist(arm.E,e)<.23*arm.length[0],tag+' elbow jumped');
      const miss=Math.hypot(arm.palm[0]-p[0]-c.dx*1024,arm.palm[1]-p[1]-c.dy*1536);
      assert.ok(miss<21,tag+' drift '+miss);
    }
    assert.equal(stage.action,null);
    const lifted=arm.sign*(arm.palm[0]-arm.S[0]);
    stage.release(c,false);
    let g=arm.gamma;
    for(let k=0;k<92;k++){
      advance();
      checkBones(arm,tag);
      assert.ok(Math.abs(arc(g-arm.gamma))<.26,tag+' angular seam');
      g=arm.gamma;
      const x=arm.sign*(arm.palm[0]-arm.S[0]);
      // A wave can start slightly wider than the forearm. It should
      // still fold back from its starting position on release.
      const limit=name==='wave'?Math.max(lifted+24,arm.length[1]):arm.length[1];
      assert.ok(x<limit,tag+' wide release '+x);
    }
    assert.equal(arm.shape,'hang');
    assert.equal(arm.control.blend,null);
  }
});

test('a sleeve grip preserves the grab offset and moves the elbow itself',()=>{
  for(const side of ids)for(const face of ['front',side==='L'?'profile-right':'profile-left']){
    const {stage,arm,advance}=actor(face,side,60,'sport');
    const x=arm.E[0]+arm.sign*22,y=arm.E[1]+8;
    const c={part:'elbow',side,grabU:x/1024,grabV:y/1536,phase:'drag',kind:'drag',
      elapsed:.16,weight:1,dx:arm.sign*.041,dy:-.029};
    const origin=arm.E.slice();
    stage.press(c);advance(32,c);
    assert.equal(arm.grip.task.f,0);
    near(c.liveU*1024-x,arm.E[0]-origin[0]);
    near(c.liveV*1536-y,arm.E[1]-origin[1]);
    assert.ok(Math.hypot(c.liveU*1024-x-c.dx*1024,c.liveV*1536-y-c.dy*1536)<12);
    stage.release(c,false);advance(65);
    checkBones(arm,side);
  }
});

test('a high drag towards the back meets a soft stop when facing sideways',()=>{
  for(const side of ids){
    const {stage,arm,advance}=actor(side==='L'?'profile-right':'profile-left',side,60);
    const c=press(stage,'wrist',side);
    for(let i=0;i<96;i++){
      const t=Math.min(1,i/62);
      c.dx=arm.sign*.51*t;c.dy=-.53*t;
      advance(1,c);
      checkBones(arm,side);
    }
    assert.ok(arm.sign*(arm.W[0]-arm.E[0])<0,side+' wrist behind elbow');
    assert.ok(arm.E[1]>arm.S[1]+80,side+' elbow above shoulder');
    stage.release(c,false);
  }
});

// Sample each stretch of a continuous drag. Keep using the original
// shoulder frame after the torso and scapula start following the hand.
function dragFrom(side,raised,hz){
  const {stage,arm,advance}=actor('front',side,hz,'sailor');
  if(raised){
    stage.settings.hold=true;
    stage.gesture('braid',side);
    advance(2*hz);
  }
  const c=press(stage,'hand',side),p=[c.grabU*1024,c.grabV*1536],s=arm.S.slice();
  let x=p[0],y=p[1],rotation=0,lo=0,hi=0;
  const label=[side,raised?'raised':'rest',hz].join('/');
  function move(dx,dy,seconds){
    const tx=s[0]+arm.sign*dx,ty=s[1]+dy,n=Math.round(hz*seconds);
    for(let i=1;i<=n+Math.round(hz*.34);i++){
      const k=(1-Math.cos(Math.min(1,i/n)*Math.PI))*.5;
      c.dx=(x+(tx-x)*k-p[0])/1024;c.dy=(y+(ty-y)*k-p[1])/1536;
      const prev=arm.beta;
      advance(1,c);
      checkBones(arm,label);
      rotation+=arc(arm.beta-prev);
      lo=Math.min(lo,rotation);hi=Math.max(hi,rotation);
      assert.ok(hi-lo<Math.PI*1.92,label+' full revolution');
      assert.ok(Math.abs(arc(arm.beta-prev))*hz<9.2,label+' elbow snapped');
      assert.ok(!['easy/drape','drape/easy'].includes(arm.view.from+'/'+arm.view.to),label+' thumb reversal');
    }
    x=tx;y=ty;
    const miss=Math.hypot(arm.palm[0]-x,arm.palm[1]-y);
    assert.ok(miss<42,label+' missed '+[dx,dy]+' by '+miss);
  }
  return {arm,move,label};
}

test('a lift up the torso keeps the elbow outside the wrist in both directions',()=>{
  for(const side of ids)for(const raised of [false,true])for(const hz of [30,60,144]){
    const {arm,move,label}=dragFrom(side,raised,hz);
    for(const y of [300,112,-130,120,310]){
      move(35,y,.58);
      assert.ok(arm.sign*(arm.W[0]-arm.E[0])<-.2*arm.length[1],label+' wrist pointing out');
    }
    move(125,660,.84);
  }
});

test('repeated lateral drags retrace the same elbow arc and keep the open palm at full reach',()=>{
  for(const side of ids)for(const raised of [false,true])for(const h of [175,246,300]){
    const {arm,move,label}=dragFrom(side,raised,60);
    move(0,h,.69);
    move(365,h,1.23);
    assert.equal(arm.view.to,'easy',label+' palm closed too early');
    move(0,h,1.24);
    move(300,h,1.21);
    move(-90,h,1.35);
    move(128,668,1.09);
  }
});

test('a mid-forearm grab follows a shorter arc than the palm without snapping across the elbow',()=>{
  for(const side of ids)for(const fraction of [.46,.59,.73,.90]){
    const {stage,arm,advance}=actor('front',side,60,'sailor');
    const start=arm.S.slice(),point=arm.E.map((x,i)=>x+fraction*(arm.W[i]-x));
    const c={side,part:'forearm',phase:'drag',kind:'drag',elapsed:.2,weight:1,
      dx:0,dy:0,grabU:point[0]/1024,grabV:point[1]/1536};
    stage.press(c);
    const label=side+'/'+fraction;
    let x=point[0],y=point[1];
    for(const [dx,dy,n] of [[10,233,43],[244,233,54],[60,233,40],[266,212,33],[40,210,39]]){
      const tx=start[0]+arm.sign*dx,ty=start[1]+dy;
      for(let k=1;k<=n+21;k++){
        const w=.5-.5*Math.cos(Math.PI*Math.min(1,k/n));
        c.dx=(x+(tx-x)*w-point[0])/1024;c.dy=(y+(ty-y)*w-point[1])/1536;
        advance(1,c);
        checkBones(arm,label);
        const err=Math.hypot((c.liveU-c.grabU-c.dx)*1024,(c.liveV-c.grabV-c.dy)*1536);
        assert.ok(err<(k===n+21?12:86),label+' grip error '+err);
      }
      x=tx;y=ty;
    }
  }
});

test('a manual wrist and an opposite single-arm gesture can coexist without giving up the grip',()=>{
  for(const side of ids){
    const {stage,arm,advance}=actor('front',side,60),other=side==='L'?'R':'L';
    const c=press(stage,'hand',side);
    stage.viewer.contact=c;
    c.dx=arm.sign*.04;c.dy=-.033;
    for(let i=0;i<50;i++)advance(1,c);
    const start=arm.palm.slice();
    assert.equal(stage.gesture('wave',side,'conversation'),false);
    assert.equal(stage.gesture('cheer',other,'conversation'),false);
    assert.equal(stage.gesture('wave',other,'conversation'),true);
    for(let i=0;i<60;i++){
      advance(1,c);checkBones(arm,side);
      assert.ok(dist(arm.palm,start)<20);
    }
    assert.equal(stage.action?.name,'wave');
    assert.equal(stage.action.side,other);
    assert.ok(stage.action.weight>.8);
  }
});
