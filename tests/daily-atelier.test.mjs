import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rigAt,tick,ids,near,dist,arc,press} from './daily-harness.mjs';

const other=side=>side==='L'?'R':'L';
test('three planted foot cues keep the same hand and load the requested foot, including at 1.45×',()=>{
  for(const side of ids)for(const tempo of [.5,1,1.45])for(const hz of [30,60,165]){
    const lead=side==='L'?0:1,sign=side==='L'?-1:1;
    for(const [name,direction] of [['shift',0],['forward',1],['backstep',-1]]){
      const s=rigAt(),dt=1/hz;
      s.settings.tempo=tempo;
      tick(s,dt,hz);
      const foot=s.legs.sides[lead],fixed=s.legs.sides[1-lead];
      const origin=foot.world.slice(),home=fixed.world.slice();
      const expected=s.arms[side].shape;
      s.gesture(name,side);
      let flight=0,loaded=0,steps=0,prev=0,highest=0;
      while(s.action&&steps++<hz*8){
        tick(s,dt);
        assert.equal(fixed.plant,true);
        near(fixed.world[0],home[0]);near(fixed.world[2],0);
        for(const id of ids){
          const arm=s.arms[id];
          assert.equal(arm.shape,expected);
          assert.equal(arm.view?.from,expected);
          assert.equal(arm.view?.to,expected);
          assert.ok(Math.abs(arm.wristAngle)<.24);
        }
        if(!direction){
          near(dist(foot.world,origin),0);
          highest=Math.max(highest,sign*s.shift[0]);
          continue;
        }
        assert.ok(foot.yaw<.28);
        assert.ok(direction*foot.world[2]>-1e-5);
        if(!foot.plant){
          flight++;
          if(!prev)assert.ok(sign*s.shift[0]<-12,'support before swing');
        }
        prev=foot.lift;
        if(direction*foot.world[2]>229&&foot.plant&&s.shift[0]*sign>46){
          loaded++;
          assert.ok(direction*(s.arms[other(side)].W[2]-s.arms[side].W[2])>105);
        }
      }
      assert.ok(!s.action);
      if(direction)assert.ok(flight>5&&loaded>2,[side,tempo,hz,name,flight,loaded].join(' '));
      else assert.ok(highest>71);
      tick(s,dt,hz);
      assert.ok(dist(foot.world,origin)<.01);
    }
  }
});

test('holding a step parks on the landing, never halfway through lifting a heel',()=>{
  for(const side of ids)for(const name of ['forward','backstep','shift']){
    const s=rigAt();s.settings.tempo=1.45;s.settings.hold=true;
    s.gesture(name,side);tick(s,1/60,169);
    const foot=s.legs.sides[side==='L'?0:1];
    assert.equal(foot.plant,true);assert.equal(foot.lift,0);
    // Weight moves through the planted ball of the trailing foot in
    // forward, allowing its heel to rise while the new heel lands.
    near(foot.heelLift,0);
    const trailing=s.legs.sides[side==='L'?1:0];
    near(trailing.heelLift,name==='forward'?12.48:0);
    for(const leg of s.legs.sides){
      assert.ok(leg.plant);near(leg.ball[1],leg.floor);
    }
    assert.ok((name==='shift'?Math.abs(foot.depth)<.01:
      (name==='forward'?1:-1)*foot.depth>232));
    assert.ok(s.shift[0]*(side==='L'?-1:1)>47);
  }
});

test('static, fist and hair cels stay on the anatomical side for the entire gesture',()=>{
  for(const side of ids)for(const name of ['cheer','braid']){
    const s=rigAt();s.settings.tempo=1.45;tick(s,1/60,60);
    const active=s.arms[side],previous={};
    s.gesture(name,side);
    let peak=0,ymin=Infinity,ymax=-Infinity;
    do{
      tick(s);
      const t=s.action?DailyMotion.phase(s.action):1;
      for(const id of ids){
        const a=s.arms[id],perform=id===side||name==='cheer';
        const cel=perform?(name==='cheer'?'pep':'comb'):'hang';
        assert.ok(['hang','drape',cel].includes(a.shape));
        if(t>.36&&t<.665){
          assert.equal(a.shape,cel);
          assert.equal(a.view.from,cel);assert.equal(a.view.to,cel);
          const sprite=s.byId['hand_'+id+'_'+cel];
          assert.equal(sprite.meta.anatomy,'R');
          assert.equal(sprite.mirror,id==='L'?1:-1);
          assert.equal(sprite.meta.view,perform?'dorsal':'radial');
          if(perform)assert.ok(a.palm[1]<a.W[1]-28);
        }
        if(previous[id]!=null)assert.ok(Math.abs(arc(a.gamma-previous[id]))<.32);
        previous[id]=a.gamma;
      }
      if(t>.36&&t<.665){peak++;ymin=Math.min(ymin,active.W[1]);ymax=Math.max(ymax,active.W[1]);}
    }while(s.action);
    assert.ok(peak>24&&ymax-ymin>(name==='cheer'?28:92));
    tick(s,1/60,40);
    for(const id of ids)assert.equal(s.arms[id].view.to,'hang');
  }
});

test('upward pull and return have bounded wrist lag and symmetric palm selection',()=>{
  for(const side of ids){
    const s=rigAt();tick(s,1/60,60);
    const a=s.arms[side],w0=a.W.slice(),c=press(s,'hand',side),dir=side==='L'?-1:1;
    let opening=0,wrist=0,first=0;
    for(let i=0;i<105;i++){
      const u=Math.min(1,i/45);
      c.dx=dir*u*.38;c.dy=-u*.57;
      const old=a.gamma;
      tick(s,1/60,1,c);wrist=Math.max(wrist,Math.abs(a.wristAngle));
      assert.ok(Math.abs(arc(a.gamma-old))<.29);
      assert.ok(['hang','drape'].includes(a.shape));
      if(a.shape==='drape'){
        if(!opening)first=i;opening++;
      }
    }
    assert.ok(first>4&&opening>33);
    assert.ok(wrist>.045&&wrist<.30);
    assert.ok(a.W[1]<w0[1]-460);
    s.release(c,false);tick(s,1/60,88);
    assert.equal(a.shape,'hang');assert.ok(dist(a.W,w0)<15);
  }
});

test('registered shoe cages keep positive UV area through every interpolation',()=>{
  const idx=(row,col)=>2*(row*25+col);
  for(const id of ['mary','butterfly','latte']){
    const grids=['front','turn','side'].map(p=>DailyFootwear.grid(id+'_'+p,24,30));
    for(let j=0;j<2;j++)for(let i=0;i<=24;i++){
      const a=grids[j],b=grids[j+1],q=a.map((v,k)=>v+(b[k]-v)*i/24);
      const area=(x,y,z)=>(q[y]-q[x])*(q[z+1]-q[x+1])-(q[z]-q[x])*(q[y+1]-q[x+1]);
      for(let r=0;r<30;r++)for(let c=0;c<24;c++){
        const k=idx(r,c);
        assert.ok(area(k,k+2,k+50)>1e-6&&area(k+52,k+50,k+2)>1e-6,id+' '+[i,j,r,c]);
      }
    }
  }
});

test('ruffles lag behind a pull, pass through neutral, then stop under live garment changes',()=>{
  for(const name of ['satin','jade'])for(const hz of [30,60,165]){
    const s=rigAt(),dt=1/hz;
    s.equip(name,false);
    const c={part:'hem',layerId:name+'_skirt',phase:'drag',dx:.185,dy:-.11,u:.28,v:.68,weight:1,side:'L'};
    tick(s,dt,1,c);
    const a=s.tailoring.border;
    assert.ok(a.pullX>90&&a.x>0&&a.x<a.pullX*.35);
    assert.ok(a.pullY<0&&a.y<0);
    tick(s,dt,hz,c);
    near(a.x,a.pullX,.32);
    c.phase='release';
    let overshoot=0,lag=0;
    for(let i=0;i<2*hz;i++){
      const t=Math.min(1,(i+1)*dt/.34);
      c.weight=(1-t)**2*(1+2*t);
      tick(s,dt,1,t<1?c:null);
      overshoot=Math.min(a.x,overshoot);lag=Math.max(lag,a.lagX);
    }
    assert.ok(lag>15&&overshoot<-.2);
    assert.equal(s.tailoring.border,null);
    c.weight=1;c.phase='drag';
    tick(s,dt,5,c);assert.ok(s.tailoring.border);
    s.viewer.toggles={physics:false};tick(s,dt,1,c);
    assert.equal(s.tailoring.border,null);
    s.viewer.toggles.physics=true;tick(s,dt,5,c);
    assert.ok(s.tailoring.border);
    s.equip('sport',false);
    assert.equal(s.tailoring.border,null);
  }
});

test('open palm and V-sign change to an invitation through a relaxed palm',()=>{
  for(const [from,to] of [['open','offer'],['peace','offer'],['offer','comb']]){
    const a={shape:from};
    DailyForms.advance(a,0);
    a.shape=to;
    DailyForms.advance(a,.016);
    assert.equal(a.view.to,'easy');
    for(let i=0;i<30;i++)DailyForms.advance(a,1/60);
    assert.equal(a.view.from,to);
    assert.equal(a.view.to,to);
  }
});
