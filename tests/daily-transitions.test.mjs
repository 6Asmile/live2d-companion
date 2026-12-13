import { test } from 'node:test';
import assert from 'node:assert/strict';
import {rigAt,tick,dist,near,ids,press} from './daily-harness.mjs';

const names=Object.keys(DailyMotion.catalog);
const visible=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const drags=[[0,0],[-.35,-.24],[-.2,-.05],[.7,-.25],[.19,-.40],[.04,-.12],[.45,0],[.2,.02],[.1,-.27]];
test('dragging stays inside a useful projection at three simulation rates; palm and sole are supported',()=>{
  const s=rigAt(),stats={paths:0,upper:1,forearm:1,palm:1,thigh:1,shin:1,maxFootRoll:0,firstPalm:0,firstFoot:0};
  for(const fps of [30,60,144]){
    const dt=1/fps;
    for(const part of ['hand','elbow','forearm','shoulder','knee','thigh','shoe']){
      for(const id of ids)for(const [x,y] of drags){
        s.stopGesture();s.locomotion.reset();tick(s,dt,Math.ceil(.85*fps));
        const c=press(s,part,id);c.dx=x*(id==='L'?-1:1);c.dy=y;
        const a=s.arms[id],leg=s.legs.sides[id==='L'?0:1];
        for(let i=0;i<Math.ceil(.75*fps);i++){
          tick(s,dt,1,c);
          stats.upper=Math.min(stats.upper,visible(a.E,a.S)/a.length[0]);
          stats.forearm=Math.min(stats.forearm,visible(a.W,a.E)/a.length[1]);
          stats.palm=Math.min(stats.palm,visible(a.W,a.palm)/96);
          stats.thigh=Math.min(stats.thigh,visible(leg.K,leg.H)/LegRig.fit.upper);
          stats.shin=Math.min(stats.shin,visible(leg.A,leg.K)/LegRig.fit.lower);
          stats.maxFootRoll=Math.max(stats.maxFootRoll,Math.abs(leg.roll)*180/Math.PI);
          assert.ok(s.legs.sides.some(l=>l.plant));
          assert.ok(a.bend<=ArmControl.limits.elbow+.0001);
          near(dist(a.W,a.E),a.length[1]);near(dist(leg.A,leg.K),LegRig.fit.lower);
        }
        const startPalm=a.palm.slice(),startFoot=leg.world.slice();
        s.release(c,false);tick(s,dt);
        stats.firstPalm=Math.max(stats.firstPalm,visible(startPalm,a.palm));
        stats.firstFoot=Math.max(stats.firstFoot,visible(startFoot,leg.world));
        stats.paths++;
      }
    }
  }
  console.log('dragging',JSON.stringify(stats));
  assert.equal(stats.paths,378);
  assert.ok(Math.min(stats.upper,stats.forearm,stats.thigh,stats.shin)>.73);
  assert.ok(stats.palm>.95&&stats.maxFootRoll<13);
  assert.ok(stats.firstPalm<10&&stats.firstFoot<4);
});

test('stopping or replacing a gesture does not reset the face, shoulders or feet on the first frame',()=>{
  const s=rigAt(),dt=1/60;
  const snapshot=(st)=>({
    eyes:[st.eyeL,st.eyeR],mouth:[st.smile,st.blush],
    shoulders:ids.map(side=>s.arms[side].S.slice()),
    hands:ids.map(side=>s.arms[side].palm.slice()),
    feet:s.legs.sides.map(l=>l.heel.slice())
  });
  const max={trials:0,eyes:0,mouth:0,shoulders:0,hands:0,feet:0};
  for(const [i,name] of names.entries())for(const id of ids)for(const t of [.24,.38,.51,.66]){
    s.stopGesture();s.locomotion.reset();tick(s,dt,36);s.gesture(name,id);
    const before=snapshot(tick(s,dt,Math.floor(s.action.duration*t/dt)));
    if(t===.38)s.stopGesture();
    else s.gesture(names[(i*7+5)%names.length],id==='L'?'R':'L');
    const after=snapshot(tick(s,dt));
    for(const k of ['eyes','mouth'])max[k]=Math.max(max[k],visible(before[k],after[k]));
    for(const k of ['shoulders','hands','feet'])for(const j of [0,1])
      max[k]=Math.max(max[k],visible(before[k][j],after[k][j]));
    for(let n=0;n<19;n++){
      tick(s,dt);
      assert.ok(s.legs.sides.some(l=>l.plant),name+' lost floor support');
    }
    max.trials++;
  }
  console.log('interruptions',JSON.stringify(max));
  assert.equal(max.trials,240);
  assert.ok(max.eyes<.015&&max.mouth<.015&&max.shoulders<1&&max.hands<4&&max.feet<1.5);
});

test('a third hand request waits for the current pair, and reversal keeps the last visible weights',()=>{
  const arm={shape:'edge'};
  DailyForms.advance(arm,0);arm.shape='soft';DailyForms.advance(arm,.044);
  const a={...arm.view};
  arm.shape='open';DailyForms.advance(arm,0);
  assert.deepEqual(arm.view,a);
  arm.shape='edge';DailyForms.advance(arm,0);
  near(arm.view.t,1-a.t);
  assert.equal(arm.view.from,a.to);assert.equal(arm.view.to,a.from);
  arm.shape='peace';
  for(let i=0;i<15;i++)DailyForms.advance(arm,1/60);
  assert.equal(arm.view.from,'peace');assert.equal(arm.view.to,'peace');
});

test('lifting a sleeve brings the top seam with it; the belt and rigid plate stay supported',()=>{
  const s=rigAt(),dt=1/60;
  tick(s,dt,50);
  const sample=(layer,x,y)=>{
    const v=[0,0];s.tailoring.vertex(layer,x,y,v,0);return [v[0]*1024,v[1]*1536];
  };
  const jacket=s.byId.sport_top;
  s.gesture('stretch','L');tick(s,dt,Math.floor(s.action.duration*.47/dt));
  const shoulder=sample(jacket,.332,.462);
  assert.ok(shoulder[1]<-7&&shoulder[1]>-40,shoulder);
  assert.ok(Math.abs(sample({id:'body_base'},.332,.462)[1])<4.5);
  near(dist(sample(jacket,.3,.75),[0,0]),0);
  near(dist(sample(jacket,.5,.41),[0,0]),0);
  s.stopGesture();tick(s,dt,94);
  const press={part:'armor',dx:.12,dy:.07,weight:1,grabU:.55};
  tick(s,dt,26,press);
  const left=sample(jacket,.41,.603),right=sample(jacket,.59,.603);
  assert.ok(left[0]>5&&right[0]>5);
  near(dist(sample(s.byId.base_core,.59,.603),[0,0]),0,.1);
  tick(s,dt,75);
  near(dist(sample(jacket,.59,.603),[0,0]),0,.5);
});

test('leg overrides are independent, and pre-segment outfits retain the original silhouette',()=>{
  const s=rigAt();tick(s);
  const legacy={...DailyWardrobe.presets.knight};
  delete legacy.thigh;delete legacy.knee;
  const old=DailyWardrobe.validate(legacy);
  assert.equal(DailyWardrobe.current(old),'knight');
  assert.deepEqual(DailyWardrobe.legParts(old),{thigh:'knight',knee:'knight'});
  assert.equal(DailyWardrobe.validate({...legacy,knee:'constructor'}),null);
  assert.equal(DailyWardrobe.validate({...legacy,thigh:'unsupported'}),null);
  const keys=k=>Object.keys(DailyWardrobe.slots[k][1]);let count=0;
  for(const thigh of keys('thigh'))for(const knee of keys('knee'))
    for(const socks of keys('socks'))for(const shoes of keys('shoes')){
      assert.ok(s.equip({...old,thigh,knee,socks,shoes},false));
      const layers=s.order(s.viewer.layers);
      for(const side of ids){
        const has=k=>layers.some(q=>q.id===k+'_'+side);
        const want=thigh==='auto'?socks:thigh;
        assert.equal(has('boot_thigh'),want==='knight');
        assert.equal(has('sock_thigh'),want==='tights');
        assert.equal(has('knee'),(knee==='auto'?socks:knee)==='knight');
        assert.ok(has(socks==='knight'?'shin':'sock_'+socks));
        assert.ok(has(shoes+'_front'));
        for(const part of ['thigh','knee','shin','foot'])assert.ok(has('base_'+part));
      }
      count++;
    }
  assert.equal(count,504);
});

test('the trailing foot does not spend its takeoff arc while waiting for the leading heel',()=>{
  const peaks=[];
  for(const rate of [30,60,90,120,165]){
    let worst=0;
    for(const id of ids){
      const s=rigAt(),dt=1/rate,sign=id==='L'?-1:1,g=s.locomotion;
      tick(s,dt,rate);
      const c=press(s,'belt',id),other=id==='L'?'R':'L';
      let started=false,landed=false,first=null;
      for(let i=0;i<rate*1.8;i++){
        c.dx=sign*Math.min(.32,.83*i*dt);
        const prev=g.pose;
        tick(s,dt,1,c);
        const p=g.pose;
        assert.ok(p.L.lift===0||p.R.lift===0);
        if(p[id].lift>5)started=true;
        if(started&&p[id].lift===0)landed=true;
        if(!first&&p[other].lift>0){
          assert.ok(landed);
          first=Math.abs(p[other].x-prev[other].x);
          assert.ok(first<10,[rate,id,first]);
        }
        for(const k of ids){
          const speed=visible([p[k].x,p[k].lift],[prev[k].x,prev[k].lift])*rate;
          worst=Math.max(worst,speed);
        }
      }
      assert.ok(first>0&&g.track===null&&worst<1840,[rate,id,first,worst]);
      peaks.push({rate,id,first,worst});
    }
  }
  console.log('takeoff '+JSON.stringify(peaks));
});

test('a high sign can switch directly to another without lowering the palm',()=>{
  for(const side of ids)for(const [from,to] of [['wave','peace'],['peace','wave'],['salute','wave']]){
    const s=rigAt(),dt=1/60;
    tick(s,dt,30);s.gesture(from,side);tick(s,dt,71);
    const a=s.arms[side],start=a.shape,finish=DailyMotion.catalog[to].pose[5];
    s.gesture(to,side);
    for(let i=0;i<60;i++){
      tick(s,dt);
      assert.ok([start,finish].includes(a.shape),[from,to,a.shape]);
      assert.ok(a.palm[1]<a.S[1],[from,to,side,a.palm,a.S]);
    }
    assert.equal(a.shape,finish);
  }
});

test('the boot keeps a single, unfolded surface at every angle and pressure sample',()=>{
  const positions=['front','turn','side','profile','flex','push'].map(pose=>{
    const key='boot_'+pose,m=DailyArt.parts[key];
    // Subdivision inside each registration patch is bilinear. Check the
    // actual tessellation as rendered instead of just the original guide.
    const uv=DailyFootwear.grid(key,24,30);
    assert.ok(uv.every(c=>c>=0&&c<=1));
    return Float64Array.from(uv,(u,k)=>u*(k%2?m.h:m.w));
  });
  const p=positions[0].slice();
  const cross=(a,b,c)=>(p[b]-p[a])*(p[c+1]-p[a+1])-(p[b+1]-p[a+1])*(p[c]-p[a]);
  let minimum=Infinity;
  for(let turn=0;turn<3;turn++)for(const flex of [4,5]){
    for(let i=0;i<=20;i++)for(let j=0;j<=20-i;j++){
      for(let k=0;k<p.length;k++){
        p[k]=(i*positions[turn][k]+j*positions[turn+1][k]+(20-i-j)*positions[flex][k])/20;
      }
      for(let row=0;row<30;row++)for(let col=0;col<24;col++){
        const k=2*(25*row+col);
        minimum=Math.min(minimum,cross(k,k+2,k+50),cross(k+52,k+50,k+2));
      }
    }
  }
  assert.ok(minimum>.8,minimum);
});
