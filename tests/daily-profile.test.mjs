import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {near,require,rigAt,tick} from './daily-harness.mjs';
import Profile from '../viewer/daily/profile.js';
import Ground from '../viewer/daily/ground.js';
import Scene from '../viewer/daily/scenes.js';
require('../viewer/assets/asuna/daily/profile/registration.js');
require('../viewer/assets/asuna/daily/relief.js');
const file=name=>readFileSync(new URL('../'+name,import.meta.url));
const hash=data=>createHash('sha256').update(data).digest('hex');

test('profile crops and their surface maps come from the registered Asuna sheet and Flow skin',()=>{
  assert.equal(hash(file('source/asuna_refined/source/reference.png')),ProfileArt.reference);
  assert.equal(hash(file('source/asuna_refined/parts/face.png')),ProfileArt.clean);
  assert.deepEqual(ProfileArt.origin,[1870,300]);
  const layers=Profile.descriptors();
  assert.equal(new Set(layers.map(l=>l.src)).size,4);
  const cap=layers.find(l=>l.id==='profile_cap'),nape=layers.find(l=>l.id==='profile_nape');
  assert.equal(cap.src,nape.src);
  near(cap.clipUV[3],nape.clipUV[1]);
  for(const l of layers){
    const png=file('viewer/'+l.src),[a,b,c,d]=l.boundsOnSheet;
    assert.equal(hash(png),ProfileArt.crops[l.profile].sha256);
    assert.equal(png.readUInt32BE(16),c-a);
    assert.equal(png.readUInt32BE(20),d-b);
    const {kind,rect:[x,y,w,h]}=DailyRelief[l.src];
    assert.equal(kind,l.profile==='cheek'?'profile':'hair');
    assert.ok(x>0&&y>0&&w>0&&h>0&&x+w<1&&y+h<1);
  }
});

test('both profile stops have a continuous path through front at 24, 60 and 144 Hz',()=>{
  for(const fps of [24,60,144]){
    const s=rigAt('portrait'),a=s.stance;
    assert.equal(a.face('toString'),false);
    for(const [name,end] of [['profile-left',-90],['profile-right',90],['front',0],['left',-27],['right',27]]){
      assert.ok(a.face(name));
      let nearFront=false,blinks=0;
      const start=a.yaw;
      for(let i=0;i<fps*2;i++){
        const before=a.yaw;
        a.direct(1/fps,1);
        if(a.turnBlink)blinks++;
        assert.ok(Math.abs(a.yaw-before)<=166/fps+1e-6);
        if(Math.abs(a.yaw)<5)nearFront=true;
        if(Math.abs(a.yaw)<=27)near(a.profile,0);
        assert.ok(Math.abs(a.profile)<=1);
        assert.ok(Math.abs(a.gaze)<=.83);
        assert.ok(Math.abs(end-a.yaw)<=Math.abs(end-before));
      }
      near(a.yaw,end);
      if(start*end<0)assert.ok(nearFront);
      near(a.profile,Math.abs(end)===90?Math.sign(end):0);
      assert.equal(blinks,Math.max(Math.abs(start),Math.abs(end))===90?1:0);
    }
  }
});

test('a hand can reach the temple, a drag can take over and the chosen stance returns',()=>{
  const s=rigAt('bust'),a=s.stance;
  a.face('profile-right');
  for(const [weight,temple,expected] of [[1,false,90],[1,true,27],[0,false,0],[1,false,90]]){
    for(let i=0;i<120;i++)a.direct(1/60,weight,temple);
    near(a.yaw,expected);
    assert.equal(a.aim,'profile-right');
  }
});

test('a vertical drag keeps the profile and a horizontal drag has two bounded stops',()=>{
  for(const sign of [-1,1]){
    const s=rigAt('portrait'),a=s.stance;
    a.face(sign<0?'profile-left':'profile-right');
    const drag={part:'cheek',width:1000,deadZone:6,phase:'drag',dy:.12,dx:0};
    for(let i=0;i<120;i++)a.direct(1/60,1);
    s.press(drag);
    near(drag.startYaw,sign*90);
    for(const [dx,yaw] of [[.003,90],[-.106,46.4],[.31,90],[-.52,-90]]){
      drag.dx=dx*sign;
      for(let i=0;i<140;i++)a.direct(1/60,0,false,drag);
      near(a.yaw,sign*yaw);
    }
    for(let i=0;i<140;i++)a.direct(1/60,1);
    near(a.yaw,sign*90);
  }
});

test('profile hand contacts follow the mouth or chin on both sides, preserving joint limits',()=>{
  for(const name of ['smile','thinking'])for(const side of ['L','R'])for(const sign of [-1,1]){
    const s=rigAt('bust');
    s.equip('celeste',false);s.settings.hold=true;tick(s,1/60,40);
    s.stance.face(sign<0?'profile-left':'profile-right');
    for(let i=0;i<120;i++)s.stance.direct(1/60,1);
    s.gesture(name,side);
    const arm=s.arms[side],smile=name==='smile';
    for(let i=0;i<160;i++){
      s.advance(1/60);s.clock+=1/60;
      const st={time:s.clock,bodyX:sign*.41,bodyZ:.015,faceX:sign*.816,faceY:.09,faceZ:-sign*.024,
        waistZ:0,waistX:0,breath:.25,bounceY:0,pCloth:.31,smile:0,blush:0,browLiftL:0,browLiftR:0,eyeL:1,eyeR:1};
      s.step(1/60,st);
      assert.ok(arm.bend<=ArmControl.limits.elbow+1e-6);
      assert.ok(Math.abs(arm.wristAngle)<=ArmControl.limits.wrist);
      if(i<126)continue;
      const m=arm.hand,x=-arm.sign*(smile?-14:65)*DailyShoulder.scale(arm,s),y=smile?-128:-121;
      const target=[];
      Profile.point(Profile.pose(s,st),514+sign*(smile?119:98),smile?547:595,target,0);
      const distance=Math.hypot(m[0]+x*m[2]+y*m[3]-target[0],m[1]+x*m[4]+y*m[5]-target[1]);
      assert.ok(distance<6,JSON.stringify({name,side,sign,i,distance}));
    }
  }
});

function pose(profile,y=0,open=0,roll=0){
  const stage={body:q=>q};
  const st={profile,faceX:.81*Math.sign(profile),faceY:y,faceZ:roll,bodyZ:0,jawOpen:open};
  return Profile.pose(stage,st);
}

test('only one eye, brow and front lock remain visible in profile, with a single stable cheek',()=>{
  for(const side of [-1,1]){
    const p=pose(side),nearSide=side>0?'L':'R';
    for(const l of CHARACTERS[0].layers){
      const f=Profile.coverage(p,l);
      if(l.deformType.startsWith('eye_')||l.deformType==='eyebrows')
        assert.equal(f,Number(l.side===nearSide),l.id);
      else if(['head_base','front_hair','blush'].includes(l.deformType))near(f,0);
    }
    for(let j=1;j<=180;j++){
      const turning=pose(side*j/180);
      for(const [deformType,newLayer] of [['head_base',turning.skin],['front_hair',turning.lock]]){
        const old=Profile.coverage(turning,{deformType,side:nearSide});
        assert.ok(1-(1-old)*(1-newLayer)>.94,'coverage dip at '+j+' '+deformType);
      }
    }
  }
});

test('the braid emerges behind the temple before the bangs with no transparent seam',()=>{
  const old={id:'front_hair',deformType:'front_hair'},next={profile:'cap'};
  for(const dir of [-1,1])for(let i=320;i<=590;i++){
    const p=pose(i/1000*dir);
    for(let a=-210;a<=210;a+=3){
      const x=p.neckX+dir*a;
      const out=Profile.coverage(p,old)*Profile.visible(p.sweep,old,x,357);
      const incoming=p.cap*Profile.visible(p.sweep,next,x,357);
      assert.ok(1-(1-out)*(1-incoming)>.99);
    }
    if(i===455){
      near(Profile.visible(p.sweep,next,p.neckX-dir*135,357),1);
      near(Profile.visible(p.sweep,next,p.neckX+dir*135,357),0);
    }
  }
});

function layer(d){
  const uv=[];
  for(let j=0;j<=d.rows;j++)for(let i=0;i<=d.cols;i++)uv.push(i/d.cols,j/d.rows);
  return {...d,mesh:{baseUV:uv,deformedPos:new Float32Array(uv.length)}};
}
test('registered meshes keep positive winding while turning, looking up, nodding and forming vowels',()=>{
  const layers=Profile.descriptors().map(layer);
  const viewer={gl:{bindBuffer(){},bufferSubData(){}}};
  for(const dir of [-1,1])for(const t of [.392,.416,.425,.46,.5,.6,.77,1])
    for(const y of [-1,0,1])for(const jaw of [0,1])for(const roll of [-.43,.43]){
      const p=pose(t*dir,y,jaw,roll);
      for(const l of layers){
        Profile.deform(viewer,l,{sidePose:p,time:.4,pHair:1,s:{hairBackY:{x:.1},hairFrontX:{x:-.1}}});
        if(!l.opacity)continue;
        const pos=l.mesh.deformedPos,stride=(l.cols+1)*2;
        assert.ok(pos.every(Number.isFinite));
        assert.equal(l.flipProfile,dir===1);
        const area=(a,b,c)=>(pos[b]-pos[a])*(pos[c+1]-pos[a+1])-(pos[b+1]-pos[a+1])*(pos[c]-pos[a]);
        for(let i=0;i<l.cols;i++)for(let j=0;j<l.rows;j++){
          const k=j*stride+2*i;
          if(area(k,k+2,k+stride)<=0||area(k+stride+2,k+stride,k+2)<=0)
            assert.fail(JSON.stringify({id:l.id,t,dir,y,jaw,roll,i,j}));
        }
      }
    }
});

test('every real scene has a floor in full and feet cameras and leaves the portrait lamp untouched',()=>{
  assert.deepEqual(Object.keys(Ground.sites).sort(),Object.keys(Scene.options).filter(id=>id!=='plain').sort());
  for(const id of Object.keys(Ground.sites)){
    assert.equal(Ground.illumination('full',id).length,3);
    assert.equal(Ground.illumination('feet',id).length,3);
    assert.ok(!Ground.illumination('portrait',id));
    for(const [w,h,c] of [[360,693,180],[390,844,195],[1280,770,821],[1580,660,831],[844,390,422],[2560,1080,1280]]){
      for(const detail of [false,true]){
        const feet=h*.892;
        const q=Ground.plate(id,w,h,c,feet,detail);
        assert.ok(q.w+q.left>=w&&q.h+q.top>=h&&q.top<=0);
        assert.ok(q.sourceY>.80&&q.sourceY<1);
        if(id==='classroom'){
          near((c-q.left)/q.w,q.anchor);
          assert.ok(q.anchor>.287&&q.anchor<.34);
        }else assert.ok(q.left<=0);
      }
    }
  }
  assert.ok(!Ground.illumination('full','plain'));
});
test('an extended arm does not move the reference plate and a lifted foot casts a softer footprint',()=>{
  const s=rigAt('full',390,780);
  const atRest=s.camera('full',true);
  s.gesture('stretch','L');
  tick(s,1/60,46);
  assert.deepEqual(s.camera('full',true),atRest);
  const foot=s.legs.sides[0],on=Ground.foot(foot);
  const off=Ground.foot({...foot,lift:225});
  const toe=Ground.foot({...foot,heelLift:40});
  assert.equal(on.y,foot.floor);
  assert.equal(on.y,off.y);
  assert.ok(off.opacity<on.opacity*.2&&off.rx>on.rx&&off.ry>on.ry);
  assert.ok(toe.opacity<on.opacity&&toe.rx<on.rx);
});
