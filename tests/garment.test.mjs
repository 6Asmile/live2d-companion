import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import GarmentRig from '../viewer/garment.js';

const source=fs.readFileSync(process.env.GARMENT_TEST_CONFIG || new URL('../viewer/asuna.js',import.meta.url),'utf8');
const cfg=JSON.parse(source.slice(source.indexOf('(')+1,source.lastIndexOf(')')));
const g=cfg.garmentRig;
const layers=cfg.layers.filter(l=>l.deformType==='body_base');
const layer=(material,side)=>layers.find(l=>l.material===material && l.side===side);
const torso=layer('torso');
const H=1094*cfg.camera.bust.zoom, W=H*cfg.aspect;
const standard={faceX:0,bodyX:0,bodyZ:0,waistX:0,waistZ:0,pCloth:cfg.defaults.physCloth,wind:0,time:0};
const dist=(p,q)=>Math.hypot((p[0]-q[0])*W,(p[1]-q[1])*H);
function rigid(x,y,p,z) {
  const origin=cfg.landmarks.bodyPivot;
  const u=(x-origin.x)*cfg.aspect, v=y-origin.y, a=z*.45;
  return [origin.x+(u*Math.cos(a)-v*Math.sin(a))/cfg.aspect+p*.028,
          origin.y+u*Math.sin(a)+v*Math.cos(a)];
}
function point(rig,l,st,{x,y},i=0) {
  const out=rigid(x,y,st.bodyX,st.bodyZ);
  rig.deform(l,st,i,x,y,out,0);
  return out;
}
function residual(rig,l,st,m) {
  return dist(point(rig,l,st,m),point(rig,l,{...st,pCloth:0,contact:null},m));
}
function grab(part,side,m) {
  return {part,side,u:m.x,v:m.y,weight:1,dx:(side==='L'?-68:68)/W,dy:-61/H,phase:'drag'};
}

test('chest plate and collar stay with the shoulders, buckle stays rigid with the waist',()=>{
  const rig=new GarmentRig(cfg);
  const st={...standard,bodyX:.29,bodyZ:.13,waistX:-.12,waistZ:-.05,wind:.9};
  rig.step(1/60,st);
  for(const m of [g.armor,g.collar,g.armorBottom,g.beltTop,g.buckle,g.beltBottom]){
    const lower=m.y>=g.beltTop.y;
    for(const dx of [0,-.08,.08]){
      const pt={x:m.x+dx,y:m.y};
      const expected=rigid(pt.x,pt.y,lower?st.waistX:st.bodyX,lower?st.waistZ:st.bodyZ);
      assert.ok(dist(expected,point(rig,torso,st,pt))<.001);
    }
  }
});

test('inward drags overcome the initial outward press bias',()=>{
  const rig=new GarmentRig(cfg);
  for(const side of ['L','R'])for(const material of ['shoulder','sleeve']){
    const l=layer(material,side);
    const m=material==='shoulder'?g[side].ornamentTip:g[side].elbow;
    const contact=grab(material,side,m);
    const sample=sign=>point(rig,l,{...standard,pCloth:0,
      contact:{...contact,dx:contact.dx*sign,dy:contact.dy*sign}},m)[0];
    const dir=side==='L'?-1:1;
    assert.ok(dir*(sample(0)-m.x)*W>1);
    assert.ok(dir*(sample(1)-m.x)*W>2);
    assert.ok(dir*(sample(-1)-m.x)*W < -2);
  }
});

test('press, direct drag, secondary motion and release stay local on either side',()=>{
  for(const side of ['L','R']){
    for(const material of ['shoulder','sleeve']){
      const rig=new GarmentRig(cfg);
      const other=side==='L'?'R':'L', key=material==='shoulder'?'ornamentTip':'elbow';
      const l=layer(material,side), st={...standard,contact:grab(material,side,g[side][key])};
      const marker=g[side][key];
      rig.step(1/60,standard);
      rig.step(1/60,st);
      const first=residual(rig,l,st,marker);
      assert.ok(first>1.5,material+' had no local response on press');
      for(let j=0;j<17;j++)rig.step(1/60,st);
      const active=residual(rig,l,st,marker);
      const limits=material==='shoulder'?[2,6]:[1,4];
      assert.ok(active>=limits[0] && active<=limits[1],material+' drag '+active);
      assert.ok(residual(rig,l,{...st,pCloth:0},marker)>1.5);
      assert.equal(residual(rig,layer(material,other),st,g[other][key]),0);
      assert.equal(residual(rig,layer('shoulder',side),st,g[side].ornament),0);
      assert.equal(residual(rig,layer('sleeve',side),st,g[side].armpit),0);
      rig.step(1/60,standard);
      assert.ok(residual(rig,l,standard,marker)>.1);
      for(let j=0;j<75;j++)rig.step(1/60,standard);
      assert.ok(residual(rig,l,standard,marker)<.02);
      rig.reset();
      assert.equal(residual(rig,l,standard,marker),0);
    }
  }
});

// Same smooth turn, hold and 140 ms reversal, sampled at four rates.
// These are normalized pose inputs, not end-to-end browser measurements.
function replay(hz,strength=standard.pCloth) {
  const rig=new GarmentRig(cfg);
  const ramp=t=>.5-.5*Math.cos(Math.PI*Math.min(1,Math.max(0,t)));
  let plate=0,sleeve=0,hem=0;
  const x=t=>ramp(t/.30)-2*ramp((t-.87)/.14);
  for(let i=0;i<=hz*1.6;i++){
    const t=i/hz, st={...standard,time:t,pCloth:strength,
      bodyX:.19*x(t-.12),faceX:.73*x(t),waistX:.10*x(t-.25)};
    rig.step(1/hz,st);
    plate=Math.max(plate,residual(rig,layer('shoulder','L'),st,g.L.ornamentTip));
    sleeve=Math.max(sleeve,residual(rig,layer('sleeve','L'),st,g.L.elbow));
    hem=Math.max(hem,residual(rig,torso,st,{x:.28,y:.92}));
  }
  return {plate,sleeve,hem};
}

test('zero wind inertia changes with intensity, remains stable across refresh rates',()=>{
  const ref=replay(120);
  const off=replay(120,0), strong=replay(120,1);
  for(const key of ['plate','sleeve','hem']){
    assert.equal(off[key],0);
    assert.ok(strong[key]>ref[key] && ref[key]>1,key+' '+ref[key]);
  }
  assert.ok(ref.plate>=2 && ref.plate<=6,'plate '+ref.plate);
  assert.ok(ref.sleeve<=4,'sleeve '+ref.sleeve);
  for(const hz of [30,60,165]){
    const p=replay(hz);
    for(const key of Object.keys(p))assert.ok(Math.abs(p[key]/ref[key]-1)<.10,key+' '+hz);
  }
});

test('material masks preserve the orientation of all triangles during alternating drags',()=>{
  const rig=new GarmentRig(cfg);
  const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
  for(let j=0;j<24;j++){
    const dir=j%2?1:-1, side=dir>0?'R':'L';
    const part=['shoulder','sleeve','hem'][j%3];
    const marker=part==='hem'?{x:.5+dir*.191,y:.905}:g[side][part==='shoulder'?'ornamentTip':'elbow'];
    const st={...standard,bodyX:.37*dir,bodyZ:.21*dir,waistX:-.15*dir,waistZ:-.06*dir,
      wind:1.3,time:j*.15,pCloth:2,contact:grab(part,side,marker)};
    rig.step(j===7?.22:1/60,st);
    for(const l of layers){
      const {cols,rows,bbox:[x0,y0,x1,y1]}=l;
      const grid=[];
      for(let y=0;y<=rows;y++)for(let x=0;x<=cols;x++){
        const pt={x:x0+(x1-x0)*x/cols,y:y0+(y1-y0)*y/rows};
        const k=grid.length;
        grid.push(point(rig,l,st,pt,k));
        if(!x||!y)continue;
        const a=grid[k-cols-2],b=grid[k-cols-1],c=grid[k-1],d=grid[k];
        assert.ok(cross(a,b,c)>0 && cross(d,c,b)>0,l.id+' '+j);
      }
    }
  }
});

test('breathing residual holds the belt and softens lower-arm rise while preserving shoulder joints',()=>{
  const rig=new GarmentRig(cfg);
  for(const a of [-1,-.45,0,.45,1]){
    const st={...standard,breathAnchor:a};
    const residual=(l,m)=>point(rig,l,st,m)[1]-m.y;
    for(const m of [g.collar,g.armor,g.armorBottom])assert.ok(Math.abs(residual(torso,m))<1e-7);
    for(const m of [g.beltTop,g.buckle,g.beltBottom,g.hemBottom]){
      assert.ok(Math.abs(residual(torso,m)-a*.01)<1e-7);
    }
    for(const side of ['L','R']){
      const sleeve=layer('sleeve',side);
      assert.ok(Math.abs(residual(sleeve,g[side].armpit))<1e-7);
      assert.ok(Math.abs(residual(sleeve,g[side].cuff)-a*.0055)<1e-7);
    }
  }
});

test('dragging the same elbow up or down makes opposite local folds',()=>{
  const rig=new GarmentRig(cfg);
  for(const side of ['L','R']){
    const arm=g[side],l=layer('sleeve',side);
    for(const dy of [-.07,.07]){
      const contact={...grab('sleeve',side,arm.sleeve),dx:0,dy};
      const st={...standard,pCloth:0,contact};
      const shift=point(rig,l,st,arm.sleeve)[1]-arm.sleeve.y;
      assert.ok(Math.sign(shift)===Math.sign(dy)&&Math.abs(shift)*H>1.8);
      for(const m of [arm.shoulder,arm.cuff]){
        assert.ok(dist(point(rig,l,st,m),[m.x,m.y])<.01);
      }
    }
  }
});
