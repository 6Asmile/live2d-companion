import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {rigAt,tick,near,require,fitting} from './daily-harness.mjs';
const Performance=globalThis.DailyPerformance;

test('the ten original Celeste patterns still match the pinned model',()=>{
  const info=require('../source/asuna_daily/forge/layers.json');
  assert.equal(info.sha256,'a97c0ba0f6e4c746d11fd527dab717783a7c9a42b44d87f9a66e07327012c267');
  for(const [id,x] of Object.entries(info.layers)){
    const file=readFileSync(new URL('../source/asuna_daily/forge/'+id+'.webp',import.meta.url));
    assert.equal(createHash('sha256').update(file).digest('hex'),x.sha256);
  }
  assert.equal(info.layers.camisole.name,'topwear_base');
  const s=rigAt(),g=DailyWardrobe;
  const all=Object.keys(DailyPatterns).filter(k=>k.startsWith('celeste_')&&k!=='celeste_panels');
  assert.equal(all.length,10);
  assert.equal(g.current(fitting.plan(all,s.gear)),'celeste');
  assert.equal(g.current(fitting.plan(['celeste_top','celeste_skirt'],s.gear)),'silk');
  const old=s.gear.lower;
  assert.equal(fitting.plan(['celeste_top'],s.gear).lower,old);
});

test('the two Flow side pieces are registered to the same cardigan and replaceable as one pattern',()=>{
  const model=require('../source/asuna_daily/flow/cardigan.json');
  const digest=path=>createHash('sha256').update(readFileSync(new URL('../'+path,import.meta.url))).digest('hex');
  assert.equal(digest(model.reference),model.referenceSha256);
  assert.equal(digest('source/asuna_daily/flow/'+model.file),model.sha256);
  const {parts}=require('../source/asuna_daily/bindings.json');
  const p=parts.celeste_panels,template=DailyPatterns.celeste_panels,s=rigAt();
  assert.equal(digest('viewer/'+template.src),p.hash);
  assert.equal(p.sourceHash,model.sha256);
  assert.deepEqual([p.w,p.h],[template.width,template.height]);
  assert.equal(fitting.plan(['celeste_panels'],s.gear).sleeves,'celeste');
  for(const [name,side,half] of [['left','L',0],['right','R',.5]]){
    const panel=s.byId['celeste_panel_'+side];
    assert.equal(panel.src,template.src);
    assert.deepEqual(panel.clipUV,[half,0,half+.5,1]);
    assert.equal(panel.bbox,s.byId.celeste_top.bbox);
    assert.equal(panel.sewn,true);
    let lastY=-1;
    for(const [row,y,inside,outside] of p.seams[name]){
      assert.ok(row<model.height&&y>lastY);
      for(const x of [inside,outside])assert.ok(x>=207+608*half&&x<=207+608*(half+.5));
      assert.equal(outside<inside,side==='L');
      lastY=y;
    }
  }
});

test('the panel load pins the clavicle and belt, settles after one return',()=>{
  for(const rate of [24,30,60,120,165])for(const profile of ['calm','lively']){
    const s=rigAt();s.equip('celeste',false);
    const p=s.performance;p.profile=profile;
    const sample=y=>{const pos=[0,0];p.offset(.5,y/1536,pos,0);return pos.map((v,i)=>v*(i?1536:1024));};
    const c={weight:1,part:'armor',phase:'drag',layerId:'celeste_bow',dx:.25,dy:-.2};
    s.press(c);assert.equal(c.onPanel,true);assert.ok(!s.locomotion.grip);
    tick(s,1/rate,rate,c);
    assert.deepEqual(sample(635),[0,0]);assert.deepEqual(sample(1110),[0,0]);
    assert.ok(sample(790)[0]>14&&sample(790)[1]<-11);
    let last=1,turns=0;
    for(let i=0;i<rate;i++){
      tick(s,1/rate);
      const signal=sample(810)[0];
      if(Math.abs(signal)>.01){const next=Math.sign(signal);if(last!==next)turns++;last=next;}
    }
    assert.equal(turns,1);
    near(sample(810)[0],0,.012);near(sample(810)[1],0,.012);
    assert.equal(s.locomotion.base,0);
  }
});
test('outfit changes and disabled physics cannot leak a residual spring',()=>{
  const s=rigAt();s.equip('silk',false);
  tick(s,1/60,8,{part:'armor',phase:'drag',dx:.1,dy:.12,weight:1});
  const p=s.performance;assert.ok(p.rx.x>5);
  s.equip('celeste',false);assert.equal(p.rx.x,0);
  s.viewer.toggles={physics:false};tick(s,1/60,8,{part:'armor',dx:.18,dy:.1,weight:1});
  assert.equal(p.x,0);assert.equal(p.y,0);
  for(const enabled of [true,false]){
    p.jewels=enabled;
    const order=s.order(s.viewer.layers).map(l=>l.id);
    assert.equal(order.includes('celeste_necklace'),enabled);
    assert.equal(order.includes('celeste_earR'),enabled);
    assert.ok(order.includes('celeste_top')&&order.includes('celeste_bow'));
  }
});
test('traced jewel anchors agree on both triangles and the diagonal',()=>{
  const l={bbox:[0,0,1,1],mesh:{cols:1,rows:1,deformedPos:[0,0,1,0,0,1,1,1]}};
  for(const [x,y] of [[10,32],[512,768],[703,1199]]){
    const a=Performance.follow(l,x,y,[]);
    near(a[0],x);near(a[1],y);
  }
});
test('secondary motion is invariant to subdivisions for a constant target',()=>{
  const a=new Performance.Spring(),b=new Performance.Spring();
  for(let i=0;i<60;i++)a.step(12,18,.61,1/60);
  for(let i=0;i<165;i++)b.step(12,18,.61,1/165);
  near(a.x,b.x);near(a.v,b.v);
});
