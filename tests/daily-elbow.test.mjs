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

test('a grip on an already raised palm stays on its original elbow branch',()=>{
  for(const face of views)for(const side of ids)for(const name of ['braid','salute','cheer','peace','ok']){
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
    stage.release(c,false);
    let g=arm.gamma;
    for(let k=0;k<92;k++){
      advance();
      checkBones(arm,tag);
      assert.ok(Math.abs(arc(g-arm.gamma))<.26,tag+' angular seam');
      g=arm.gamma;
      const x=arm.sign*(arm.palm[0]-arm.S[0]);
      assert.ok(x<arm.length[1],tag+' wide release '+x);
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
