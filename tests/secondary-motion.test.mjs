import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import HairRig from '../viewer/hair.js';
import HeadRig from '../viewer/head-rig.js';

const text=fs.readFileSync(new URL('../viewer/asuna.js',import.meta.url),'utf8');
const cfg=JSON.parse(text.slice(text.indexOf('(')+1,text.lastIndexOf(')')));
const height=1094*cfg.camera.bust.zoom;
const baseline=()=>({faceX:0,faceY:0,faceZ:0,bodyX:0,bodyZ:0,wind:0,pHair:.55});
const layerById=id=>cfg.layers.find(l=>l.id===id);

// Interpolate at the same three vertices used by WebGL, excluding the static
// head projection and camera. All thresholds below are CSS px at DPR=1.
function displacement(rig,id,st,[u,v]){
  const l=layerById(id);
  const [x0,y0,x1,y1]=l.bbox;
  const col=(u-x0)/(x1-x0)*l.cols,row=(v-y0)/(y1-y0)*l.rows;
  const x=Math.floor(col),y=Math.floor(row),s=col-x,t=row-y;
  const offset=[0,0];
  const vertex=(i,j,k)=>{
    const p=[0,0];
    rig.deform(l,st,i+j*(l.cols+1),x0+(x1-x0)*i/l.cols,y0+(y1-y0)*j/l.rows,p,0);
    offset[0]+=k*p[0]*height*cfg.aspect;
    offset[1]+=k*p[1]*height;
  };
  if(s+t<=1){
    vertex(x,y,1-s-t);vertex(x+1,y,s);vertex(x,y+1,t);
  }else{
    vertex(x+1,y+1,s+t-1);vertex(x,y+1,1-s);vertex(x+1,y,1-t);
  }
  return offset;
}

test('the rear curtain follows the nearer scapula, pins the nape and settles after a reversal',()=>{
  for(const sign of [-1,1]){
    const rig=new HairRig(cfg),dt=1/90;
    rig.profile('soft');
    const st={...baseline(),daily:{},torsoYaw:0,arms:{L:{control:{lift:0}},R:{control:{lift:0}}}};
    const at=v=>displacement(rig,'back_center',st,[.5,v]);
    rig.step(dt,st);
    st.torsoYaw=sign*.87;
    for(let i=0;i<7;i++)rig.step(dt,st);
    assert.ok(sign*at(.68)[0]<-2);
    assert.deepEqual(at(.28),[0,0]);
    for(let i=0;i<140;i++)rig.step(dt,st);
    assert.ok(Math.abs(at(.68)[0])<.01);
    st.arms[sign>0?'R':'L'].control.lift=42;
    for(let i=0;i<40;i++)rig.step(dt,st);
    assert.ok(Math.abs(at(.51)[1])<.01);
    st.arms[sign>0?'L':'R'].control.lift=42;
    for(let i=0;i<40;i++)rig.step(dt,st);
    assert.ok(at(.51)[1]<-2);
    assert.deepEqual(at(.28),[0,0]);
    st.torsoYaw=-sign*.87;
    for(let i=0;i<8;i++)rig.step(dt,st);
    assert.ok(sign*at(.68)[0]>2);
    st.torsoYaw=0;
    for(let i=0;i<150;i++)rig.step(dt,st);
    assert.ok(Math.hypot(...at(.68))<.01);
  }
});

test('a lifted shoulder raises its own lock first, leaving the temple pinned',()=>{
  for(const side of ['L','R']){
    const rig=new HairRig(cfg),st={...baseline(),daily:{},arms:{[side]:{control:{lift:42}}},pHair:.96};
    rig.profile('soft');
    const id='front_side_'+side,u=side==='L'?.38:.62;
    rig.step(1/60,st);
    assert.ok(rig.chains[id].shoulderLift>.18);
    assert.equal(rig.chains[id].drape,0);
    for(let i=0;i<36;i++)rig.step(1/60,st);
    assert.deepEqual(displacement(rig,id,st,[u,.29]),[0,0]);
    assert.ok(displacement(rig,id,st,[u,.46])[1]<-4);
    assert.ok(displacement(rig,id,st,[u,.62])[1]<-2);
    assert.deepEqual(displacement(rig,side==='L'?'front_side_R':'front_side_L',st,[1-u,.46]),[0,0]);
    st.arms[side].control.lift=0;
    for(let i=0;i<90;i++)rig.step(1/60,st);
    assert.ok(Math.hypot(...displacement(rig,id,st,[u,.62]))<.01);
  }
});

test('the rest pose and the shared curtain seam stay attached',()=>{
  const rig=new HairRig(cfg),st=baseline();
  for(let i=0;i<100;i++)rig.step(1/60,st);
  for(const g of rig.list){
    for(const mark of rig.markers[g.id]){
      assert.deepEqual(displacement(rig,g.id,st,mark),[0,0]);
    }
  }
  st.wind=1;
  for(let i=0;i<60;i++)rig.step(1/60,st);
  assert.ok(Math.hypot(...displacement(rig,'front_side_L',st,[.386,.64]))>1);
  for(const [id,u] of [['back_left',.477],['back_right',.528]]){
    for(const v of [.289,.385,.448,.53,.69,.775]){
      const a=displacement(rig,id,st,[u,v]);
      const b=displacement(rig,'back_center',st,[u,v]);
      assert.ok(Math.hypot(a[0]-b[0],a[1]-b[1])<.25);
    }
  }
  rig.reset();
  assert.deepEqual(displacement(rig,'front_side_L',st,[.385,.64]),[0,0]);
});

function reversal(hz,direction){
  const rig=new HairRig(cfg),st=baseline(),id=direction>0?'front_side_L':'front_side_R';
  const [root,mid,tip]=rig.markers[id];
  const follow=(from,to,tau)=>from+(to-from)*-Math.expm1(-1/hz/tau);
  const peak=[0,0],at=[0,0];
  let last=0;
  // The controlled WebGL test uses actual inputs. Here the fixed reference
  // head path isolates solver timing from future gesture-controller changes.
  for(let i=0;i<=hz*2.5;i++){
    const t=i/hz;
    const f=direction*(t<.3?t/.3:t<.87?1:t<=1.01?1-2*(t-.87)/.14:0);
    st.faceX=follow(st.faceX,f*22/30,.108);
    st.faceY=follow(st.faceY,(f?4:0)/30,.108);
    st.faceZ=follow(st.faceZ,-f*.022,.108);
    st.bodyX=follow(st.bodyX,f*3.52/15,.215);
    rig.step(1/hz,st);
    const p=displacement(rig,id,st,root);
    assert.ok(Math.hypot(...p)<.01,'root moved independently');
    if(t<.87)continue;
    for(const [j,uv] of [mid,tip].entries()){
      const d=Math.hypot(...displacement(rig,id,st,uv));
      if(d>peak[j]){peak[j]=d;at[j]=t;}
      if(j===1&&d>.5)last=t;
    }
  }
  return {tip:peak[1],lag:at[1]-at[0],settle:last-1.01};
}

test('inertia reaches a rooted lock in order at 30, 60, 120 and 165 Hz',()=>{
  for(const dir of [-1,1]){
    const trials=[30,60,120,165].map(hz=>reversal(hz,dir));
    for(const r of trials){
      assert.ok(r.tip>=5&&r.tip<=12,JSON.stringify(r));
      assert.ok(r.lag>=.029&&r.lag<=.121,JSON.stringify(r));
      assert.ok(r.settle>.46&&r.settle<1.2,JSON.stringify(r));
    }
    for(const key of ['tip','settle']){
      const samples=trials.map(t=>t[key]);
      assert.ok(Math.max(...samples)/Math.min(...samples)<1.10);
    }
  }
});

test('a grip affects the captured side with inertia muted and settles on release',()=>{
  for(const [id,other,part,uv] of [
    ['front_side_L','front_side_R','sideHair',[.377,.47]],
    ['back_left','back_right','backHair',[.2,.647]]
  ]){
    const rig=new HairRig(cfg),st={...baseline(),pHair:0};
    st.contact={part,side:'L',phase:'drag',weight:1,u:uv[0],v:uv[1],dx:-.055,dy:-.012,layerId:id};
    for(let i=0;i<24;i++)rig.step(1/60,st);
    const [x]=displacement(rig,id,st,uv);
    assert.ok(x<-8);
    assert.deepEqual(displacement(rig,other,st,[1-uv[0],uv[1]]),[0,0]);
    Object.assign(st.contact,{phase:'release',kind:'drag',speed:[-.8,.2]});
    rig.step(1/60,st);
    assert.ok(Math.abs(displacement(rig,id,st,uv)[0]-x)<4);
    st.contact=null;
    for(let i=0;i<90;i++)rig.step(1/60,st);
    assert.ok(Math.hypot(...displacement(rig,id,st,uv))<.02);
  }
});

test('link lengths survive direction changes and a suspended tab gives no impulse',()=>{
  const rig=new HairRig(cfg),st={...baseline(),wind:1.1};
  for(let i=0;i<150;i++){
    st.faceX=Math.sin(.3*i);
    rig.step(1/60,st);
    for(const g of rig.list){
      for(let j=1;j<g.links.length;j++){
        const q=g.links[j],p=g.links[j-1];
        assert.ok(Math.abs(Math.hypot(q.dx+q.x-p.x,q.dy+q.y-p.y)-(g.arc[j]-g.arc[j-1]))<1e-10);
        assert.ok(Math.abs(q.theta-p.theta)<=.111);
      }
    }
  }
  Object.assign(st,baseline(),{faceX:-1});
  rig.step(.5,st);
  assert.deepEqual(displacement(rig,'front_side_L',st,[.385,.64]),[0,0]);
});

test('hair grid remains oriented under simultaneous wind, contact and extreme yaw',()=>{
  const rig=new HairRig(cfg);
  const meshes=rig.list.map(g=>{
    const l=layerById(g.id),[x,y,r,b]=l.bbox,uv=[];
    for(let j=0;j<=l.rows;j++)for(let i=0;i<=l.cols;i++){
      uv.push(x+(r-x)*i/l.cols,y+(b-y)*j/l.rows);
    }
    return {l,uv,p:new Float32Array(uv.length),
      binder:HeadRig.bind(cfg,{...l,mesh:{baseUV:uv,vertCount:uv.length/2}})};
  });
  let seed=177;
  const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
  for(let n=0;n<880;n++){
    const sign=Math.sign(Math.sin(n*.27));
    const st={...baseline(),faceX:sign,faceY:Math.sign(Math.sin(n*.32)),faceZ:sign*.28,
      bodyX:sign*.38,bodyZ:sign*.1,pHair:4,wind:2.2};
    st.contact=n<40?{part:'crown',side:'L',u:.458,v:.226}:{part:'sideHair',side:'R',u:.625,v:.506};
    if(n>=80){
      const side=random()>.5?'L':'R';
      st.faceX=sign*(n%3===0?1:.5+.5*random());
      st.faceY=n%2?-1:1;
      st.faceZ=(random()-.5)*.85;
      st.contact=n%4!==2 ? {part:'crown',side,u:.405+.19*random(),v:.16+.107*random()}
        : {part:'sideHair',side,u:side==='R' ? .625 : .38,v:.315+random()*.32};
    }
    Object.assign(st.contact,{dx:.15*Math.cos(n*.32),dy:.13*Math.sin(n*.27),phase:'drag',weight:1});
    rig.step(n<80||n%3 ? 1/30 : 1/60,st);
    const pose=HeadRig.pose(cfg,st);
    for(const {l,uv,p,binder} of meshes){
      for(let k=0;k<uv.length;k+=2){
        HeadRig.project(binder,pose,k/2,uv[k],uv[k+1],p,k);
        rig.deform(l,st,k/2,uv[k],uv[k+1],p,k);
      }
      const d=2*(l.cols+1);
      const area=(i,j,k)=>(p[j]-p[i])*(p[k+1]-p[i+1])-(p[j+1]-p[i+1])*(p[k]-p[i]);
      for(let j=0;j<l.rows;j++)for(let i=0;i<l.cols;i++){
        const k=j*d+i*2;
        if(!(area(k,k+2,k+d)>0 && area(k+d+2,k+d,k+2)>0))assert.fail(l.id+' inverted at frame '+n+' cell '+i+','+j);
      }
    }
  }
});

test('local fringe pressure follows a travelling fingertip, settling at release',()=>{
  const rig=new HairRig(cfg),st={...baseline(),pHair:0};
  const c=st.contact={part:'crown',side:'L',u:.453,v:.223,dx:0,dy:.04,phase:'stroke',weight:1};
  const sample=u=>Math.hypot(...displacement(rig,'front_hair',st,[u,.244]));
  const [l,r]=[c.u,.543];
  for(let i=0;i<28;i++)rig.step(1/60,st);
  assert.ok(sample(l)>sample(r)*1.8&&sample(l)>.5,[sample(l),sample(r)]);
  c.u=r;
  for(let i=0;i<28;i++)rig.step(1/60,st);
  assert.ok(sample(r)>sample(l)*1.8&&sample(r)>.5,[sample(l),sample(r)]);
  st.contact=null;
  for(let i=0;i<90;i++)rig.step(1/60,st);
  assert.ok(sample(l)<.02&&sample(r)<.02);
});
