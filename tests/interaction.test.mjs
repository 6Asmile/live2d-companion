import test from 'node:test';
import assert from 'node:assert/strict';
import input from '../viewer/interaction.js';
import motion from '../viewer/motion.js';

const {Contact,reaction}=input;
function begin(part='crown',side='L',pointerType='mouse',previous=null){
  const uv={u:.45,v:.32};
  return new Contact({...uv,part,side,grabU:.44,grabV:.35,pin:{
    indices:[0,2,4],weights:[.25,.4,.35]}},
    {clientX:0,clientY:0,timeStamp:0,pointerId:42,pointerType},1350,2/3,{},previous);
}

test('tap, hold and drag consume one target with device-specific slop',()=>{
  for(const [type,dx,want] of [['mouse',4,'tap'],['mouse',7,'drag'],['touch',7,'tap'],['touch',12,'drag']]){
    const c=begin('cheek','R',type);
    c.move(dx,0,70);
    assert.equal(c.finish(100).kind,want);
    assert.ok(!c.update(.65));
  }
  const hold=begin();
  for(let i=0;i<40;i++)hold.update(.016);
  assert.equal(hold.phase,'hold');
  assert.equal(hold.finish(650).kind,'hold');
  assert.ok(hold.weight>.4);
});

test('horizontal and vertical drags retain unrelated manual controls',()=>{
  for(const direction of ['x','y']){
    const c=begin();
    const locks=new Set(['faceX','faceY','mouth','gazeY']);
    c.move(direction==='x'?40:4,direction==='y'?40:4,32);
    c.claimAxes(locks);
    assert.deepEqual([...locks],[direction==='x'?'faceY':'faceX','mouth','gazeY']);
    c.move(40,40,70);
    c.claimAxes(locks);
    assert.deepEqual([...locks],['mouth','gazeY']);
  }
});

test('the contact remains on the captured triangle when the mesh moves',()=>{
  const c=begin('cheek');
  c.attach({deformedPos:[0,0,.8,0,0,.6]});
  assert.ok(Math.abs(c.liveU-.32)<1e-6&&Math.abs(c.liveV-.21)<1e-6);
  assert.equal(c.u,.45);
  assert.equal(c.v,.32);
});

test('strokes use the principal direction and large sweeps cannot turn into petting',()=>{
  for(const [x,y] of [[1,0],[0,1],[.7,.7],[-.7,.7]]){
    const c=begin(),f=begin();
    f.move(130,40,15);
    for(let i=0;i<6;i++){
      const s=i%2?-30:30;
      for(const p of [c,f])p.move(s*x,s*y,(i+1)*160);
    }
    assert.equal(c.finish(1050).kind,'stroke');
    assert.equal(f.finish(1050).kind,'drag');
    assert.ok(reaction(c).smile>0);
    assert.equal(reaction(f).smile,0);
  }
});

test('left/right reactions are asymmetric, bounded, and never set speech articulation',()=>{
  let c=null;
  for(let i=0;i<10;i++){
    c=begin('cheek','L','mouse',c);
    c.update(.07);
    const l=reaction(c);
    assert.ok(l.left>l.right && l.gx<0 && l.x>0 && !('mouth' in l));
    c.finish(84);
    c.update(.035);
    assert.ok(c.weight<=1);
  }
  const r=reaction(begin('cheek','R'));
  assert.ok(r.right>r.left&&r.gx>0&&r.x<0);
  const lock=begin('sideHair','L');
  lock.move(-32,4,60);
  assert.equal(lock.finish(80).kind,'drag');
  assert.equal(input.head(lock.part),false);
});

test('quick releases inherit bounded momentum, pauses remove it',()=>{
  const results=[];
  for(const hz of [30,60,120,165]){
    const c=begin();
    for(let i=1;i<=hz;i++)c.move(112*i/hz,0,1000*i/hz);
    assert.ok(c.velocity(1000)[0]>.08);
    assert.deepEqual(c.velocity(1110),[0,0]);
    c.finish(1000);
    const body=new motion.BodyMotion(),p={faceX:18,faceY:3,bodyX:3,bodyZ:1};
    body.vx=97;
    body.startRelease(c);
    for(let i=0;i<Math.round(.6*hz);i++){
      body.head(p,new Set(),0,0,1/hz);
      body.lower(p,1/hz,false);
      assert.ok(p.faceX<22);
    }
    assert.ok(p.faceX<.15 && body.waistX>0 && body.waistX<p.bodyX);
    results.push(p.faceX);
  }
  assert.ok(Math.max(...results)-Math.min(...results)<.06);
});

test('motion envelopes start and finish at rest with a distinct accent',()=>{
  assert.equal(motion.accent(0),0);
  assert.ok(motion.accent(.1)<0 && motion.accent(.4)>.96);
  assert.ok(Math.abs(motion.accent(1))<1e-12);
});
