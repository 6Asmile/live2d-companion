import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import motion from '../viewer/motion.js';
import speech from '../viewer/speech.js';
import input from '../viewer/interaction.js';

const read=path=>fs.readFileSync(new URL('../viewer/'+path,import.meta.url),'utf8');
const source=read('asuna.js');
const cfg=JSON.parse(source.slice(source.indexOf('(')+1,source.lastIndexOf(')')));
const envelope=JSON.parse(read('assets/asuna/demo-envelope.json'));
const near=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,`${a} != ${b}`);

test('screen-space gaze follows the face across viewports and camera scales',()=>{
  for(const s of [.7,1.45,2.12])for(const zoom of [.55,1.7,3.6]){
    const cam={x:.11,y:.14,zoom},offset={x:-.26,y:-.18};
    const {faceCenter:m,faceRx:r}=cfg.landmarks;
    const h=r*cfg.aspect*zoom;
    const point=(u,v)=>motion.sightLine({
      nx:2*(cam.x+offset.x+(m.x-.5)*cfg.aspect*zoom+h*u)/s,
      ny:2*(-cam.y-offset.y+(m.y-.5)*zoom+h*v)
    },s,cam,offset,cfg);
    const center=point(0,0);
    Object.values(center).forEach(v=>near(v,0));
    const q=point(1,-1),w=point(-1,1);
    assert.ok(q.eyeX>q.headX&&q.headX>0&&q.eyeY<q.headY&&q.headY<0);
    for(const k of Object.keys(q))near(q[k],-w[k]);
  }
});

test('repeated wheel impulses preserve the projected pivot throughout easing',()=>{
  const cam={x:.36,y:-.23,zoom:1.12}, target={...cam}, p={x:.25,y:.02};
  const x=-.06,y=.31;
  const position=()=>[(x-cam.x-p.x)/cam.zoom,(y-cam.y-p.y)/cam.zoom];
  const initial=position();
  for(const factor of [1.09,1.09,1.09,1.09,4,.9,.9,.07,1.8]){
    motion.zoomAt(target,cam,p,x,y,factor);
    assert.ok(target.zoom>=.55&&target.zoom<=3.6);
    for(let i=0;i<7;i++){
      for(const k in cam)cam[k]+=(target[k]-cam[k])*.102;
      position().forEach((v,j)=>near(v,initial[j]));
    }
  }
});

test('tap to drag releases only the touched expression, including rapid retaps',()=>{
  const response=new input.ExpressionResponse(),step=c=>response.step(c,1/60);
  const tap={part:'cheek',side:'L',weight:1,phase:'press',elapsed:.12};
  let prev;
  for(let i=0;i<18;i++)prev=step(tap);
  assert.ok(prev.left>.6&&prev.right<.1);
  let pose=step({...tap,side:'R'});
  assert.ok(pose.left>pose.right&&pose.right>prev.right);
  prev=pose;
  pose=step({...tap,phase:'drag'});
  assert.ok(pose.left>0 && pose.left<prev.left && pose.smile>0);
  assert.equal(pose.x,0);
  for(let i=0;i<90;i++)pose=step(null);
  assert.equal(response.active,false);
  assert.ok(Object.values(pose).every(v=>v===0));
  response.reset();
  assert.deepEqual(input.reaction(null),pose);
});

test('breathing has a continuous turnaround and slower exhalation',()=>{
  const y=Array.from({length:1200},(_,i)=>motion.breath(i/60));
  near(y[0],0);
  assert.ok(Math.max(...y)>.72&&Math.min(...y)<-.72);
  const d=y.slice(1).map((v,i)=>v-y[i]);
  assert.ok(Math.max(...d.map(Math.abs))<.035);
  const ratio=d.filter(x=>x>0).length/d.length;
  assert.ok(ratio>.36&&ratio<.46);
});

test('vowel anchors are ordered, bounded, continuous and tied to the installed clip',()=>{
  const {cues}=cfg.speechRig;
  assert.ok(cues.length>=25);
  assert.ok(cues.at(-1)[0]<=envelope.duration);
  for(const [i,[t,v]] of cues.entries()){
    assert.ok(!i||cues[i-1][0]<t);
    assert.ok(Math.abs(v)<=1);
    near(speech.cueAt(cues,t),v);
  }
  assert.equal(speech.cueAt([],3),0);
  const a=speech.sentenceCues('我，是。',2.7);
  assert.ok(a[0][1]<0&&a[1][1]===0&&a[2][1]>0&&a[3][1]===0&&a.at(-1)[0]<2.7);
  assert.deepEqual(speech.sentenceCues('',2.7),[]);
  assert.deepEqual(speech.sentenceCues('我',Infinity),[]);
});

test('lips open before the jaw, use one contour and reset fully',()=>{
  const l=new speech.Articulation();
  l.update(1/60,1,-1);
  assert.ok(l.jaw>0 && l.jaw<l.aperture);
  assert.ok(l.shape<0);
  for(const [shape,id] of [[-1,'o'],[0,'a'],[1,'e']]){
    for(let i=0;i<30;i++)l.update(1/60,1,shape);
    assert.ok(l.jaw<=1&&l.jaw>.75);
    const q=speech.lips(cfg.speechRig,l.shape,l.aperture);
    assert.equal(q.selected,id);
    near(q.rx,cfg.speechRig[id][2],.00001);
    near(q.ry,cfg.speechRig[id][3],.00001);
  }
  for(let i=0;i<45;i++)l.update(1/60,0,0);
  assert.equal(l.jaw,0);
  assert.equal(l.aperture,0);
  l.reset();
  assert.equal(l.shape,0);
});

test('no-boundary voice continues past a late system voice and respects punctuation',()=>{
  const u=new speech.Utterance('我，认真听。');
  assert.ok(u.sample(.1).open>.5);
  assert.equal(u.sample(.23).open,0);
  const tail=Array.from({length:120},(_,i)=>u.sample(2+i/60).open);
  assert.ok(Math.max(...tail)>.38&&Math.min(...tail)<.02);
  const v=new speech.Utterance('🙂慢慢聊');
  assert.equal(v.sample(.02).open,0);
  v.boundary(3,.67);
  assert.ok(v.sample(.765).open>.4);
  v.boundary(2,.83);
  v.boundary(88,.88);
  assert.equal(v.boundaryIndex,3);
});

test('six measured phrases drive bounded gesture beats, not individual samples',()=>{
  const spans=speech.phrases(envelope);
  assert.equal(spans.length,6);
  assert.deepEqual(speech.phrases(null),[]);
  assert.deepEqual(speech.phrases({rate:50,frames:[[0],[0]]}),[]);
  for(const [start,end] of spans){
    assert.ok(end-start>.4);
    let peak=0;
    for(let t=start;t<=end;t+=1/120){
      const p=motion.performanceAt(spans,t);
      peak=Math.max(peak,Math.abs(p.pitch));
      assert.ok(Math.abs(p.roll)<5&&Math.abs(p.sway)<2&&Math.abs(p.eye)<.16);
    }
    assert.ok(peak>1&&peak<5);
  }
  assert.ok(Object.values(motion.performanceAt(spans,9)).every(x=>x===0));
});
