import test from 'node:test';
import assert from 'node:assert/strict';
import {rigAt,near,tick} from './daily-harness.mjs';
import Head from '../viewer/head-rig.js';
import Portrait from '../viewer/daily/portrait.js';
import Acting from '../viewer/daily/acting.js';

const cfg=CHARACTERS[0],lm=cfg.landmarks;
test('an emerging finger owns its contour before the next painting becomes dominant',()=>{
  // The fourth frame of a 12-step hand change has a 15.625% shape
  // contribution, but only a 3.3% colour contribution from the new cel.
  const layer=(ink,edge)=>({slot:'hand',mesh:{baseUV:[0,0,1,0,0,1]},
    alphaMap:{w:1,h:1,alpha:[ink],signedEdge:[edge]}});
  const pin={indices:[0,2,4],weights:[.5,.25,.25]};
  for(const t of [.25,.75]){
    const a=layer(3,120),b=layer(252,214);
    const mix=DailyForms.compose(t<.5?a:b,t<.5?b:a,DailyMotion.fade(t));
    assert.ok(DailyForms.coverage(mix,.25,.25,pin)>.92);
    a.alphaMap.signedEdge[0]=86;
    near(DailyForms.coverage(mix,.25,.25,pin),0);
  }
});

test('silent reactions lead with the gaze, follow the selected tempo and release the arm',()=>{
  for(const id of ['welcome','listen','comfort'])for(const fps of [24,60,120]){
    const s=rigAt(),p=s.performance,v=s.viewer,dt=1/fps;
    s.settings.hold=true;s.settings.tempo=.72;s.quiet=false;
    s.settings.side=fps===60?'R':'L';
    p.play(id,s);
    const total=p.cue.duration;
    const cue=p.cue,arm=s.action;
    let passed=0,maxLift=0;
    for(let frame=0;frame<7*fps;frame++){
      if(frame===fps)s.settings.tempo=1.45;
      passed+=dt*s.settings.tempo;
      s.advance(dt);
      const live=p.direct(s,dt);
      if(arm&&s.action)near(arm.t+(id==='welcome'?.38:.61),passed);
      if(id==='welcome'&&passed>.14&&passed<.18){
        assert.ok(Math.abs(live.gx)>.39&&Math.abs(live.x)<.3);
        assert.equal(arm.weight,0);
      }
      maxLift=Math.max(maxLift,s.action?.weight||0);
      if(passed<total-.0001)assert.equal(p.cue,cue);
      if(passed>total+.0001)assert.equal(p.cue,null);
    }
    assert.equal(maxLift,id==='listen'?0:1);
    assert.equal(s.action,null);
    assert.ok(Object.values(p.acting.face).every(x=>Math.abs(x)<1e-4));
    // A direct drag releases only the sample. A new manual gesture wins.
    p.play('welcome',s);v.contact={phase:'drag'};p.direct(s,dt);
    assert.equal(p.cue,null);assert.equal(s.action,null);
    v.contact=null;p.play('comfort',s);s.gesture('salute');p.direct(s,dt);
    assert.equal(p.cue,null);assert.equal(s.action.name,'salute');
  }
});
test('curious and surprised pupils follow the active face through a gradual, frame-independent transition',()=>{
  for(const fps of [24,60,120]){
    const actor=new Acting(),v={activeExpr:'curious'},dt=1/fps;
    const advance=n=>{
      let st;
      for(let i=0;i<n;i++){
        st={time:0,smile:0,blush:0,eyeL:1,eyeR:1};
        actor.apply(st,v,dt);
      }
      return Portrait.pupil(st,0,1);
    };
    const start=advance(1);
    assert.ok(start>1&&start<1.018);
    near(advance(fps-1),1+.055*(1-Math.exp(-6.7)),1e-7);
    v.conversation={emotion:'surprised'};
    assert.ok(advance(1)>1);
    near(advance(fps-1),.935,.0002);
    v.activeExpr='normal';v.conversation=null;
    near(advance(fps),1,.0001);
  }
});
test('phrase response follows a voiced attack and pause without moving a manual eye',()=>{
  const actor=new Acting(),v={manualOverride:new Set(['eyeL'])};
  const drive=(n,level)=>{
    let st;
    for(let i=0;i<n;i++){
      st={eyeL:1,eyeR:1,voiced:true,lipOpen:level,smile:0,blush:0};
      actor.apply(st,v,1/60);
    }
    return st;
  };
  assert.ok(drive(7,.89).browLiftL>.16);
  drive(19,.82);
  const rest=drive(8,0);
  assert.equal(rest.eyeL,1);assert.ok(rest.eyeR<.9);
  assert.ok(drive(120,0).eyeR>.999);
});
// Samples on the actual ink of face.png, starting at the inside of each
// ear. Compare tangents in artwork pixels, not the non-square UV space.
const jaw=[
  [[66,426],[84,467],[95,497],[105,513],[115,525],[135,543],[155,556],[175,569],[195,581],[215,591],[235,601]],
  [[426,426],[409,467],[397,496],[386,513],[375,525],[355,543],[335,558],[315,571],[295,583],[275,594],[255,603]]
];
test('the cheek rounds into the chin through lateral turns, pitch and an open jaw',()=>{
  for(const [side,marks] of jaw.entries()){
    const sign=side===0?1:-1;
    const uv=marks.flatMap(([x,y])=>[(633+x)/1752,(85+(265+y)*1365/2336)/1536]);
    const b=Head.bind(cfg,{deformType:'head_base',mesh:{vertCount:marks.length,baseUV:uv}});
    for(const yaw of [.65,.82,1])for(const faceY of [-1,-.83,-.46,0,.4,.8,1])for(const jawOpen of [0,.95]){
      const pose=Head.pose(cfg,{faceX:sign*yaw,faceY,jawOpen}),out=[];
      let last;
      for(let i=0;i<uv.length;i+=2){
        Head.project(b,pose,i/2,uv[i],uv[i+1],out,i);
        if(!i)continue;
        const dx=(out[i]-out[i-2])*sign*1024,dy=(out[i+1]-out[i-1])*1536;
        assert.ok(dx>0 && dy>0);
        const slope=Math.atan2(dy,dx)*180/Math.PI;
        if(last!==undefined)assert.ok(Math.abs(slope-last)<16.5,JSON.stringify({side,yaw,faceY,jawOpen,i,slope,last}));
        last=slope;
      }
    }
  }
});
test('lids meet on both sides and retain lash thickness through the blink',()=>{
  for(const lead of ['L','R'])for(const slow of [0,.85,1]){
    const curves=['L','R'].map(side=>Array.from({length:361},(_,k)=>Portrait.blink(k/1000,side,lead,slow)));
    assert.ok(curves[0].some((val,i)=>val===0&&curves[1][i]===0));
    for(const curve of curves){
      near(curve[0],1);near(curve.at(-1),1);
      assert.ok(curve.every(v=>v>=0&&v<=1));
    }
    assert.ok(curves[lead==='L'?0:1][48]<curves[lead==='L'?1:0][48]);
  }
  for(const eye of [lm.eyeL,lm.eyeR])for(const smile of [0,.5,1])for(const gaze of [-1,0,1]){
    for(let i=0;i<=100;i++){
      const y=(kind,x,v)=>Portrait.lidY(kind,eye,eye.x+x*eye.rx,eye.y+v*eye.ry,i/100,smile,gaze);
      for(const x of [-.85,-.4,0,.45,.87]){
        assert.ok(y('eye_lash',x,-.63)>y('eye_lash',x,-.85));
        const gap=y('eye_sclera',x,.74)-y('eye_sclera',x,-.66);
        if(i<=10)near(gap,0);
        else assert.ok(gap>0);
      }
    }
  }
});
test('rounded and spread lip motion preserves lip order and a closed neutral pose',()=>{
  const m=lm.mouth;
  const point=(x,y,state)=>{
    const out=[];Portrait.articulate(out,0,m,m.x+x,m.y+y,state);return out;
  };
  assert.deepEqual(point(.01,-.002,{}),[m.x+.01,m.y-.002]);
  for(const smile of [-.81,0,.9])for(const lipOpen of [.1,.45,1]){
    const face={smile,lipOpen,browLiftL:.34,browLiftR:-.25};
    assert.ok(point(.021,0,{...face,speechShape:-1})[0]<point(.021,0,{...face,speechShape:1})[0]);
    for(const x of [-.02,-.005,0,.012,.02]){
      const top=point(x,-.01,face),bottom=point(x,.01,face);
      near(top[0],bottom[0]);
      assert.ok(bottom[1]-top[1]>.02);
    }
  }
});
test('narrow portrait follows the sustained turn with room for the leading cheek',()=>{
  const s=rigAt('portrait',390,844);tick(s);
  const front=s.camera('portrait');
  for(const side of [-1,1]){
    s.stance.head=side;
    const target=s.camera('portrait');
    assert.ok((front.x-target.x)*844*side>40);
    near(front.zoom,target.zoom);
    s.viewer.autoPortrait=true;s.advance(1/60);
    near(s.viewer.camTarget.x,target.x);
    s.viewer.autoPortrait=false;s.viewer.camTarget.x=.2;s.advance(1/60);
    near(s.viewer.camTarget.x,.2);
  }
});

test('a salute reaches the temple and a comforting hand rests on the upper sternum through a turn',()=>{
  for(const name of ['salute','hand_to_heart'])for(const yaw of [-.82,0,.82])for(const side of ['L','R']){
    const s=rigAt('bust');
    s.equip('celeste',false);s.settings.hold=true;
    tick(s,1/60,45);s.gesture(name,side);
    let state;
    for(let k=0;k<124;k++){
      s.advance(1/60);s.clock+=1/60;
      state={time:s.clock,waistZ:0,waistX:0,bodyX:yaw*.45,bodyZ:0,faceX:yaw,faceY:0,faceZ:0,
        breath:0,bounceY:0,pCloth:.31,smile:0,blush:0,browLiftL:0,browLiftR:0,eyeL:1,eyeR:1};
      s.step(1/60,state);
    }
    const salute=name==='salute',a=s.arms[side],pin=salute?ArmControl.temple(s,state,a):s.body([512,742]);
    const d=(salute?169:96)*a.handDepth;
    const error=Math.hypot(a.W[0]+Math.sin(a.gamma)*d-pin[0],a.W[1]+Math.cos(a.gamma)*d-pin[1]);
    assert.ok(error<(salute?16:8),[name,yaw,side,error].join('/'));
    assert.ok(a.bend<=ArmControl.limits.elbow);
    assert.ok(a.control.lift>(salute?24:10)&&a.control.lift<=44);
  }
});

test('knitted elbows gather on the inside without pulling the cuff or inverting the panels',()=>{
  const s=rigAt('bust');s.equip('celeste',false);tick(s);
  for(const side of ['L','R'])for(const segment of ['upper','lower']){
    const panel=s.byId['celeste_'+segment+'_'+side],arm=s.arms[side];
    const {w,h,origin,bindScale}=panel.meta;
    for(const angle of [-3.14,-2.1,-1.14,0,.9,1.65,2.21,3.14]){
      arm.alpha=arm.sign*.8;arm.beta=arm.alpha+angle;arm.bend=Math.min(2.47,Math.abs(angle));
      const f=DailyShoulder.sleeveFrame(panel,arm,1.65);
      const point=(x,y)=>{const p=[];DailyShoulder.sleevePoint(f,x,y,p);return p;};
      const edge=f.fore?315:0;
      assert.deepEqual(point(31,edge),[31,edge]);
      const dx=w*bindScale[0]/panel.cols,dy=h*bindScale[1]/panel.rows;
      const firstX=-origin[0]*bindScale[0],firstY=-origin[1]*bindScale[1];
      for(let i=0;i<panel.cols;i++)for(let j=0;j<panel.rows;j++){
        const x=firstX+i*dx,y=firstY+j*dy;
        const a=point(x,y),b=point(x+dx,y),c=point(x,y+dy),d=point(x+dx,y+dy);
        const area=(p,q,r)=>(q[0]-p[0])*(r[1]-p[1])-(r[0]-p[0])*(q[1]-p[1]);
        assert.ok(Math.min(area(a,b,c),area(d,c,b))>.18*dx*dy,[side,segment,i,j,angle]);
      }
    }
  }
});
