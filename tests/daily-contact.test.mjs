import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rigAt,require,near,dist} from './daily-harness.mjs';
import Profile from '../viewer/daily/profile.js';
import Ground from '../viewer/daily/ground.js';
import {liveExpression} from '../viewer/daily/voice.mjs';

require('../viewer/assets/asuna/daily/profile/registration.js');
require('../viewer/assets/asuna/daily/profile/views.js');

function face(yaw,open=0,shape=0){
  const profile=Math.sign(yaw)*(Math.abs(yaw)-27)/63;
  return Profile.pose({body:q=>q},{profile,faceX:Math.sign(yaw)*.81,
    faceY:0,faceZ:0,bodyZ:0,jawOpen:open,lipOpen:open,speechShape:shape});
}

test('one nose survives the handoff and the jaw never goes translucent',()=>{
  for(const sign of [-1,1]){
    let last=0;
    for(let angle=40;angle<=62;angle+=.125){
      const p=face(sign*angle),amount=Profile.noseBlend(sign*angle);
      assert.ok(amount>=last&&amount-last<.045);
      last=amount;
      if(angle<=45)near(amount,0);
      if(angle>=50)near(amount,1);
      const base=Profile.coverage(p,{deformType:'head_base'});
      assert.ok((1-p.skin)*(1-base)<.01,'thin edge at '+angle);
      if(angle>=57)near(base,0);
      if(angle<=55)near(Profile.coverage(p,{deformType:'eye_iris',side:sign>0?'R':'L'}),1);
    }
  }
});

test('mouth corners pass through the moving silhouette in both directions',()=>{
  for(const sign of [-1,1])for(const shape of [-1,0,1]){
    const p=face(sign*90,.85,shape),m=p.mouth;
    const x=[];
    for(const d of [-16,0,16]){
      const u=(516+sign*d)/1024,v=541/1536,xy=[u,v];
      Profile.project(p,{deformType:'mouth_open'},u,v,xy,0);
      x.push((xy[0]*1024-514)*sign);
    }
    assert.ok(x[0]<x[1]&&x[1]<x[2]);
    assert.ok(x[0]<m.seam+Profile.rimShift(m,484)&&x[2]>m.seam+Profile.rimShift(m,484));
    assert.ok(Profile.rimShift(m,484)<-4);
    assert.ok(Profile.rimShift(m,484-m.height)>0&&Profile.rimShift(m,484+m.height)>0);
    near(Profile.rimShift(m,430),0);
    near(Profile.rimShift(face(sign*90).mouth,484),0);
    near(Profile.rimShift(face(sign*55,.85).mouth,484),0);
  }
});

test('a held salute and hair stroke follow both temples, including a reversal without dropping the hand',()=>{
  for(const gesture of ['salute','braid'])for(const id of ['L','R']){
    const s=rigAt('bust'),a=s.stance,arm=s.arms[id],dt=1/60;
    for(const layer of Profile.descriptors())s.byId[layer.id]=layer;
    s.equip('celeste',false);s.settings.hold=true;
    const advance=n=>{
      let st;
      for(let j=0;j<n;j++){
        a.direct(dt,1,!!s.action);
        s.advance(dt);s.clock+=dt;
        st={time:s.clock,faceX:a.head*24.5/30,faceY:.09,faceZ:.023,bodyX:a.head*6.25/15,bodyZ:.012,
          eyeL:1,eyeR:1,blush:0,smile:0,pCloth:.3,bounceY:0,breath:.1,waistX:0,waistZ:0};
        s.step(dt,st);
        near(dist(arm.S,arm.E),arm.length[0]);
        near(dist(arm.E,arm.W),arm.length[1]);
        assert.ok(arm.bend<=ArmControl.limits.elbow+1e-6);
        assert.ok(Math.abs(arm.wristAngle)<=ArmControl.limits.wrist);
      }
      return st;
    };
    a.face('profile-right');advance(110);
    s.gesture(gesture,id);
    for(const [direction,angle] of [['profile-right',90],['oblique-right',55],
        ['front',0],['oblique-left',-55],['profile-left',-90],['profile-right',90]]){
      a.face(direction);
      const st=advance(148);
      near(a.yaw,angle);
      assert.equal(s.action.name,gesture);
      const tag=[gesture,id,direction].join('/');
      assert.ok(arm.templeDistance<12,tag+' missed by '+arm.templeDistance);
      // Independently transform the fingertip from the hand mesh frame.
      const m=arm.hand,x=gesture==='braid'?-arm.sign*45.5*DailyShoulder.scale(arm,s):0;
      const y=gesture==='braid'?-152:-169;
      const tip=[m[0]+x*m[2]+y*m[3],m[1]+x*m[4]+y*m[5]];
      assert.ok(dist(tip,arm.templeGoal)<12,tag);
      if(gesture==='braid')assert.ok(st.brush?.w>.9,tag+' missed hair');
      if(angle){
        const order=s.order(s.viewer.layers),face=order.findIndex(l=>l.id==='profile_cheek');
        const finger=order.findIndex(l=>l.slot==='hand'&&l.side===id);
        assert.ok(face>=0&&finger>=0);
        assert.equal(finger<face,arm.sign*angle>0,tag+' depth');
      }
    }
    s.stopGesture();advance(90);
    assert.equal(arm.templeGoal,null);
  }
});

test('a held hand rolls behind the fringe in both directions and never doubles the pick target',()=>{
  for(const id of ['L','R']){
    const s=rigAt('bust'),a=s.stance,arm=s.arms[id];
    for(const l of Profile.descriptors())s.byId[l.id]=l;
    s.equip('celeste',false);s.settings.hold=true;s.gesture('salute',id);
    const advance=()=>{
      const dt=1/120;
      a.direct(dt,1,true);s.advance(dt);s.clock+=dt;
      s.step(dt,{time:s.clock,faceX:a.head*24.5/30,faceY:0,faceZ:0,bodyX:a.head*6.25/15,
        bodyZ:0,eyeL:1,eyeR:1,blush:0,smile:0,pCloth:.3,bounceY:0,breath:0,waistX:0,waistZ:0});
    };
    for(let i=0;i<230;i++)advance();
    for(const direction of [1,-1]){
      a.face(direction<0?'front':id==='L'?'profile-left':'profile-right');
      let previous,frames=0,front=false,hidden=false;
      for(let i=0;i<140;i++){
        advance();
        const items=s.order(s.viewer.layers);
        const palm=items.filter(l=>l.slot==='hand'&&l.side===id);
        assert.equal(palm.length,1);
        const pass=s.paintPasses?.find(p=>p.originalLayer===palm[0]);
        if(!pass||Math.abs(pass.depthCut[2])!==3)continue;
        assert.ok(s.paintPasses.includes(s.templeBarrier));
        const edge=pass.depthCut[3];
        if(previous!==undefined){
          assert.ok((edge-previous)*direction>=0);
          assert.ok(Math.abs(edge-previous)<13);
        }
        const [x,y]=arm.templeGoal;
        assert.equal(DailyWardrobe.covered(pass,x-95*arm.sign,y),true);
        assert.equal(DailyWardrobe.covered(pass,x+150*arm.sign,y),false);
        if(DailyWardrobe.covered(pass,x,y))hidden=true;else front=true;
        previous=edge;frames++;
      }
      assert.ok(frames>22&&front&&hidden);
    }
  }
});

test('side hair reuses the travelling bend with a fixed root and a bounded tip',()=>{
  const nodes=[.01,-.012,.02,-.018];
  near(Profile.relayAt(nodes,0),0);
  assert.ok(Profile.relayAt(nodes,1/3)<0&&Profile.relayAt(nodes,2/3)>0);
  for(let i=0;i<=100;i++){
    const t=i/100;
    assert.ok(Math.abs(Profile.relayAt(nodes,t))<=.048);
    near(Profile.relayAt(nodes,t),Profile.relayAt(nodes,t+.00001),.00001);
  }
});

test('room fill is separate from floor bounce and disabled for manual and diagnostic views',()=>{
  for(const id of Object.keys(Ground.sites)){
    assert.deepEqual(Ground.room(id,true,0,1),Ground.illumination('full',id));
    assert.equal(Ground.room(id,false,0,1),null);
    assert.equal(Ground.room(id,true,2,1),null);
    for(const mode of [0,4,5,6,7])assert.equal(Ground.room(id,true,0,mode),null);
  }
  assert.equal(Ground.room('plain',true,0,1),null);
});

test('the ground strip follows both soles through pan, zoom, jumps and different floor depths',()=>{
  for(const [, , , ,depth] of Object.values(Ground.sites)){
    for(const [w,h] of [[320,710],[1366,846],[2560,1440]]){
      const ratio=Math.min(.67,1030/w,695/h),rows=Math.ceil(h*ratio);
      for(const zoom of [.16,.35,.9,1.6])for(const pan of [-50,52,h*.7,h*.9,h+86]){
        const left=2470,right=2514,y=pan-zoom*left;
        const [a,b]=Ground.shadowRows(left,right,-175,depth,zoom,y,ratio,rows);
        assert.ok(a>=0&&b<=rows&&a<b);
        for(const local of [left-91,left,left+64,right,right+depth*(right+175)+55]){
          const row=ratio*(y+zoom*local);
          if(row>=0&&row<rows)assert.ok(row>=a&&row<b);
        }
      }
    }
  }
});

test('atlas culling preserves both directions and both stops, with travel on the same mesh',()=>{
  for(const layer of Profile.descriptors()){
    const w=320,h=448,map={w,h,alpha:new Uint8Array(w*h)};
    for(const side of [0,1])for(const frame of [0,1]){
      map.alpha.fill(0);
      const u=side?.74:.24,v=frame?.8:.24;
      const x=Math.floor(u*w/2),y=Math.floor(v*h/2);
      map.alpha[(y+frame*h/2)*w+(side?w-1-x:x)]=1;
      const mask=Profile.atlasCells(layer,map);
      const i=Math.floor(v*layer.rows)*layer.cols+Math.floor(u*layer.cols);
      assert.equal(mask[i],1);
      assert.ok(mask.includes(0));
    }
    assert.equal(Profile.atlasCells(layer,null),null);
  }
});

test('voice onset stays neutral until the conversation supplies a cue',()=>{
  assert.equal(liveExpression('你好'),'neutral');
  assert.equal(liveExpression('我今天有点不开心',true),'caring');
  assert.equal(liveExpression('其实我并没有不开心',true),'neutral');
  assert.equal(liveExpression('我也不是很开心'),'sad');
  assert.equal(liveExpression('我知道你很难过，慢慢说。'),'caring');
  assert.equal(liveExpression("I am not upset."),'neutral');
  assert.equal(liveExpression('我也有点难过'),'sad');
  assert.equal(liveExpression('别担心，我在听。'),'caring');
  assert.equal(liveExpression('你想去哪里？'),'curious');
  assert.equal(liveExpression('太好了！'),'happy');
});

function localTake(side,quiet=false){
  const s=rigAt('bust'),v=s.viewer,p=s.performance;
  s.stance.face('oblique-left');
  s.quiet=quiet;
  Object.assign(s.settings,{side,hold:true,tempo:1.45});
  v.voicePhrases=require('../viewer/speech.js').phrases(require('../viewer/assets/asuna/demo-envelope.json'));
  v.voice={currentTime:0,ended:false};
  v.motion={name:'talk'};
  p.play('spoken-turn',s);
  function at(t){
    v.voice.currentTime=t;
    s.advance(1/60);
    return p.direct(s,1/60).facing;
  }
  return {s,v,p,at};
}
test('a spoken hair stroke follows the six local phrases, including a stalled media clock',()=>{
  for(const side of ['L','R']){
    const {s,v,p,at}=localTake(side);
    assert.equal(at(0),'front');
    assert.equal(at(.72),side==='L'?'profile-right':'profile-left');
    assert.equal(s.action,null);
    at(2.12);
    const raised=s.action;
    assert.equal(raised.side,side);
    assert.equal(raised.name,'braid');
    for(let i=0;i<90;i++)at(3.5);
    assert.equal(s.action,raised);
    near(s.action.t,3.5-v.voicePhrases[1][1]);
    s.settings.tempo=.5;
    assert.equal(at(5.12),side==='L'?'oblique-left':'oblique-right');
    near(s.action.t,5.12-v.voicePhrases[1][1]);
    at(5.4);assert.equal(s.action,null);
    assert.equal(at(7.55),'oblique-left');
    v.voice.ended=true;
    assert.equal(at(8.104),null);assert.equal(p.cue,null);
    assert.equal(s.stance.aim,'oblique-left');assert.equal(s.settings.hold,true);
  }
});
test('spoken-turn cancellation releases only its own hand and respects reduced motion',()=>{
  for(const reason of ['pointer','replace','end','quiet','quiet-at-start']){
    const {s,v,p,at}=localTake('R',reason==='quiet-at-start');
    at(3.3);
    if(reason==='pointer')v.contact={phase:'drag'};
    if(reason==='replace')s.gesture('wave','L');
    if(reason==='end')v.motion.name=null;
    if(reason==='quiet')s.quiet=true;
    assert.equal(at(3.4),null);
    if(reason==='replace')assert.equal(s.action.name,'wave');
    else assert.equal(s.action,null);
    if(reason.startsWith('quiet')){
      assert.ok(p.cue.voiceOnly);
      s.quiet=false;
      assert.equal(at(4.1),null);
      assert.equal(s.action,null);
    }else assert.equal(p.cue,null);
  }
});
