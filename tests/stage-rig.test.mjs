import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';

const require=createRequire(import.meta.url);
const load=name=>require('../viewer/'+name);
Object.assign(globalThis,{
  window:globalThis,location:{search:''},CHARACTERS:[],matchMedia:()=>({matches:false}),
  document:{body:{dataset:{}},querySelectorAll:()=>[]},
  ArmRig:load('arm-rig'),LegRig:load('leg-rig'),SoloStudy:load('stage-motion')
});
for(const file of ['asuna','assets/asuna/stage/parts','assets/asuna/stage/score','stage-rig'])load(file);
const {MotionPlayer,timing,voiceEnergy}=load('motion-player');
const data=AsunaScore,rig=AsunaStageParts;
const dist=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
const near=(a,b,tolerance=1e-6)=>assert.ok(Math.abs(a-b)<tolerance,String(a)+' differs from '+b);
function rigAt(mode='full'){
  const viewer={currentChar:CHARACTERS[0],rigOptions:{cloth:true},cameraMode:mode,
    canvas:{clientHeight:1094,clientWidth:1488}};
  return new AsunaStageRig(viewer,[]);
}
function update(s,t,dt){
  s.advance(dt);
  const q=s.look();
  s.step(dt,{time:t,waistZ:0,waistX:0,bodyX:(q?.bx||0)/15,bodyZ:(q?.bz||0)*Math.PI/180,
    breath:0,bounceY:0,pCloth:.31,smile:0,blush:0,browLiftL:0,browLiftR:0});
}
function checkBones(s){
  for(const arm of Object.values(s.arms)){
    near(dist(arm.S,arm.E),arm.length[0]);
    near(dist(arm.E,arm.W),arm.length[1]);
    assert.ok(rig.parts['hand_'+arm.side+'_'+arm.shape]);
  }
  for(const l of s.legs.sides){
    near(dist(l.H,l.K),LegRig.UPPER);
    near(dist(l.K,l.A),LegRig.LOWER);
    assert.ok(l.ball[1]<=l.floor+1);
    assert.ok([l.toe,l.heel,l.ball].flat().every(Number.isFinite));
    if(l.plant)near(l.ball[1],l.floor);
  }
  assert.ok(s.legs.sides.some(l=>l.plant),'at least one support foot');
}

test('source manifests, rig attachments, hand atlases and package hashes agree',()=>{
  assert.deepEqual(rig,require('../source/asuna_stage/rig.json'));
  assert.deepEqual(data,load('assets/asuna/stage/score.json'));
  assert.equal(Object.keys(rig.parts).length,24);
  for(const p of Object.values(rig.parts)){
    const bytes=readFileSync(new URL('../viewer/assets/asuna/stage/'+p.id+'.png',import.meta.url));
    assert.equal(createHash('sha256').update(bytes).digest('hex'),p.hash);
    assert.equal(bytes.readUInt32BE(16),p.w);assert.equal(bytes.readUInt32BE(20),p.h);
  }
  for(const side of ['L','R'])assert.equal(Object.keys(rig.joints.hands[side].poses).length,6);
  for(const l of rigAt().legs.sides)assert.equal(rig.joints.legs[l.id].ball[1],rig.space.floor);
});

test('a dragged arm keeps both lengths across its shoulder, midline and reach limit',()=>{
  for(const a of Object.values(rigAt().arms)){
    const [u,f]=a.length;
    for(let radius of [0,1,25,160,410,605,685,1000,4000]){
      let last;
      for(let k=0;k<=720;k++){
        const t=k*Math.PI/360,goal=[a.S[0]+radius*Math.cos(t),a.S[1]+radius*Math.sin(t),0];
        const {elbow,wrist}=ArmRig.solve(a.S,goal,u,f,a.sign);
        near(dist(a.S,elbow),u);near(dist(elbow,wrist),f);
        if(last)assert.ok(dist(last,elbow)<8,'no elbow branch change');
        last=elbow;
      }
    }
  }
});

test('half portrait wave clears the shoulder with two separate wrist oscillations',()=>{
  for(const side of ['L','R']){
    const s=rigAt('bust'),dt=1/120;
    update(s,0,dt);
    const a=s.arms[side],idle=a.W[1]-a.S[1],peaks=[];
    const gamma=[];
    assert.ok(s.gesture('wave',side));
    assert.equal(s.gesture('present',side,'conversation'),false);
    for(let i=1;i<=360;i++){
      update(s,i*dt,dt);checkBones(s);
      if(i>=65&&i<=181){
        assert.ok(a.palm[1]<a.S[1]);
        assert.ok(idle-(a.W[1]-a.S[1])>.6*360);
        gamma.push(Math.sin(a.gamma));
      }
    }
    for(let i=1;i+1<gamma.length;i++)if(gamma[i]>gamma[i-1]&&gamma[i]>gamma[i+1])peaks.push(i);
    assert.ok(peaks.length>=2);assert.equal(s.action,null);
  }
});

const neutralL=['L',-12,0,5],neutralR=['R',12,0,5];
const trials={
  '站立换重':[['R',12,0,0],['L',-12,0,0]],
  '左右侧步':[['L',-34,0,6],neutralL,['R',34,0,6],neutralR],
  '并步':[['R',26,0,6],['L',10,1,5],neutralL,neutralR],
  '交叉点地':[['L',24,24,10],neutralL,['R',-24,24,10],neutralR],
  '小踢':[['L',-26,23,17],neutralL,['R',26,23,17],neutralR],
  '轻鞠躬':[null,null,null,null]
};
for(const [name,steps] of Object.entries(trials)){
  test('isolated leg trial · '+name,()=>{
    const study=structuredClone(data);
    const counts=study.tracks[0].phrases.flatMap(p=>p.counts);
    counts.forEach((r,i)=>{
      Object.assign(r,{step:steps[i-58]||null,dip:name==='轻鞠躬'&&i===62?7:0,yaw:0,arms:['rest','rest']});
    });
    const track=SoloStudy.compile(study,0);
    const s=rigAt(),dt=1/120;s.tracks[0]=track;s.danceWeight=1;
    const anchors=[null,null];let crossed=false,peak=0,min=Infinity,max=-Infinity,bow=0;
    for(let i=0;i<=7*120;i++){
      const t=57+i*dt;
      s.setBeat(0,t);update(s,t,dt);checkBones(s);
      const [l,r]=s.legs.sides;
      crossed||=l.A[0]>r.A[0];peak=Math.max(peak,l.lift,r.lift);
      min=Math.min(min,s.shift[0]);max=Math.max(max,s.shift[0]);
      bow=Math.max(bow,s.shift[1]);
      for(const [k,leg] of s.legs.sides.entries()){
        if(leg.plant&&anchors[k])near(dist(leg.ball,anchors[k]),0);
        anchors[k]=leg.plant?leg.ball:null;
      }
    }
    if(name==='交叉点地')assert.ok(crossed);
    if(name==='小踢')assert.ok(peak>200);
    if(name==='站立换重')assert.ok(max-min>90);
    if(name==='轻鞠躬')assert.ok(bow>68);
    for(const leg of s.legs.sides)near(leg.world[0],LegRig.CX+leg.sign*.12*LegRig.SPAN);
    s.leaveDance();
    for(let k=0;k<90;k++)update(s,64+k*dt,dt);
    assert.equal(s.motion,null);assert.deepEqual(s.shift,[0,0]);
  });
}

test('both scores are distinct, stay planted and preserve arm/leg lengths at half speed',()=>{
  for(const i of [0,1]){
    const s=rigAt('stage'),dt=1/60;
    const song=s.tracks[i],anchors=[null,null];
    let cross=0,kick=0;
    assert.equal(song.entries.length,64);
    assert.equal(song.track.phrases.length,8);
    s.danceWeight=1;
    const frames=Math.ceil(64*120/song.track.bpm/dt);
    for(let k=0;k<=frames;k++){
      const t=Math.min(k*dt*song.track.bpm/120,64);
      s.setBeat(i,t);update(s,k*dt,dt);checkBones(s);
      const [l,r]=s.legs.sides;
      if(l.ball[0]>r.ball[0]){
        assert.ok(Math.abs(l.depth-r.depth)>120);
        assert.equal(s.legs.front,l.depth>r.depth?'L':'R');
        cross++;
      }
      for(const [j,leg] of s.legs.sides.entries()){
        if(leg.plant&&anchors[j]){
          near(dist(anchors[j].toe,leg.toe),0);near(dist(anchors[j].heel,leg.heel),0);
        }
        anchors[j]=leg.plant?{heel:leg.heel,toe:leg.toe}:null;
        kick=Math.max(kick,leg.lift);
      }
    }
    if(i===0){assert.ok(kick>230);assert.equal(cross,0);}
    else {assert.ok(cross>70);assert.ok(kick<170);}
  }
});

test('beat mapping round-trips variable timing, including an offset first downbeat',()=>{
  const map=timing(132,'0, 1.2\n8, 5.1\n32, 16.2\n64, 31.2');
  near(map.start,1.2);near(map.duration,30);
  for(let n=0;n<=640;n++)near(map.beat(map.at(n/10)),n/10);
  for(const x of ['0 1\n64 1','0 0\n63 35','0 not_a_time\n64 32','1 2\n64 29','0 1\n0 2\n64 32'])
    assert.throws(()=>timing(120,x));
});

test('the half-tempo position only stretches instrument time, not speech',()=>{
  const p=Object.assign(Object.create(MotionPlayer.prototype),{intro:3.5,tempo:timing(120),outro:35.5,rate:.5});
  near(p.wall(1),1);near(p.wall(35.5),67.5);near(p.wall(37.5),69.5);
  for(let i=0;i<=380;i++)near(p.source(p.wall(i/10)),i/10);
});

test('a failed AudioBufferSource.start does not leak or mask its own exception',()=>{
  const node={connect(){},start(){throw new RangeError('fixture schedule');},disconnect(){this.gone=true;}};
  const p=Object.assign(Object.create(MotionPlayer.prototype),{anchor:0,when:1,sources:new Set(),
    started:0,peak:0,mix:{},ctx:{createBufferSource:()=>node}});
  assert.throws(()=>p.schedule({duration:1},'speech',0,1),/fixture schedule/);
  assert.doesNotThrow(()=>p.clearAudio());
  assert.ok(node.gone);assert.equal(p.sources.size,0);assert.equal(p.started,0);
});

test('custom spoken cues produce a 20ms envelope with silence on both sides',()=>{
  const pcm=new Float32Array(4800);
  for(let k=960;k<3740;k++)pcm[k]=.35*Math.sin(k*.5);
  const e=voiceEnergy({sampleRate:24000,getChannelData:()=>pcm});
  assert.equal(e.rate,50);assert.equal(e.frames.length,10);
  assert.equal(e.frames[0],0);assert.equal(e.frames[9],0);assert.ok(e.frames[3]>.85);
});
