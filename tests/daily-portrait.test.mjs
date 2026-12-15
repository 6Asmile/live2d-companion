import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {runInNewContext} from 'node:vm';
import {rigAt,require,near,ids,dist,tick} from './daily-harness.mjs';
import Scene from '../viewer/daily/scenes.js';
import Portrait from '../viewer/daily/portrait.js';
import Head from '../viewer/head-rig.js';
require('../viewer/assets/asuna/daily/portrait/registration.js');
require('../viewer/assets/asuna/daily/relief.js');
const file=path=>readFileSync(new URL('../'+path,import.meta.url));
const cfg=CHARACTERS[0];
const head=Portrait.register(cfg.layers);

test('each backdrop and preview matches the pinned Forge blob exactly',()=>{
  const source=JSON.parse(file('source/asuna_daily/forge/scenes.json'));
  assert.equal(source.revision,'8fd18e6f23bdf958601f1f5d784545f619697630');
  assert.equal(Object.keys(source.files).length,10);
  const forge=Object.keys(Scene.options).filter(scene=>scene!=='plain'&&!Scene.options[scene].file);
  assert.equal(forge.length,5);
  for(const scene of forge){
    for(const prefix of ['bg_','thumb_']){
      const name=prefix+scene+'.webp',data=file('viewer/assets/asuna/daily/scenes/'+name);
      assert.equal(data.toString('ascii',8,12),'WEBP');
      const key=createHash('sha1').update('blob '+data.length+'\0').update(data).digest('hex');
      assert.equal(key,source.files[name]);
    }
  }
});
test('the classroom plate is the original full-resolution library PNG',()=>{
  const data=file('viewer/assets/asuna/daily/scenes/'+Scene.options.classroom.file);
  assert.equal(createHash('sha256').update(data).digest('hex'),'445b4f524cce6bd7ad17c33e5cffe940a34deafdae252868ed6dde7997ae80cb');
  assert.deepEqual([data.readUInt32BE(16),data.readUInt32BE(20)],[1280,720]);
});
test('only local scene IDs are admitted and manual light survives scene changes',()=>{
  const manual={light:'moon',lux:.45};
  for(const key of ['constructor','__proto__','../evil','https://invalid/',null]){
    assert.equal(Scene.valid(key),false);
    assert.equal(Scene.resolve(manual,key,true).scene,'atelier');
  }
  for(const [id,r] of Object.entries(Scene.options)){
    assert.equal(Scene.resolve(manual,id,true).light,r.lamp);
    assert.equal(Scene.resolve(manual,id,false).light,'moon');
    assert.equal(Scene.resolve(manual,id,true).lux,.45);
    assert.ok(r.strength>0&&r.strength<=1);
  }
});
test('slow scene decodes cannot undo a newer choice, a retry or a chroma background',async()=>{
  const pending=[],elements={};
  function element(){
    return {style:{removeProperty(){}},dataset:{},children:[],addEventListener(){},
      append(...nodes){this.children.push(...nodes);},
      setAttribute(key,value){this[key]=value;},
      replaceChildren(...nodes){this.children=nodes;this.lastElementChild=nodes.at(-1);},
      remove(){}};
  }
  const env={
    document:{createElement:element,getElementById:id=>elements[id]??=element()},
    Image:class{
      decode(){return new Promise((ok,fail)=>pending.push({ok,fail}));}
      remove(){}
    },
    matchMedia:()=>({matches:true})
  };
  runInNewContext(file('viewer/daily/scenes.js').toString(),env);
  const show=env.DailyScenes.mount(()=>{}),first=show({scene:'atelier'});
  const next=show({scene:'observatory'});
  pending[1].ok();await next;pending[0].ok();await first;
  const bg=elements['daily-environment'],status=elements['scene-message'];
  assert.equal(elements.app.dataset.environment,'observatory');
  assert.ok(bg.lastElementChild.src.endsWith('/bg_observatory.webp'));
  await show({scene:'observatory',lux:.3});
  assert.equal(pending.length,2);
  const slow=show({scene:'balcony'});
  await show({scene:'balcony'},{bgMode:2});
  pending[2].fail();await slow;
  assert.equal(elements['scene-name'].textContent,'绿幕');
  assert.equal(bg.children.length,0);assert.equal(status.hidden,true);
  const missing=show({scene:'rain_study'});pending[3].fail();await missing;
  assert.equal(status.hidden,false);
  const retry=show({scene:'rain_study'});pending[4].ok();await retry;
  assert.equal(status.hidden,true);assert.equal(elements.app.dataset.environment,'rain_study');
  await show({scene:'plain'});assert.equal(bg.children.length,0);
});
test('all 18 facial registrations are byte-identical to the original Flow layers',()=>{
  const src=JSON.parse(file('source/asuna_refined/parts/rig_manifest.json'));
  assert.equal(head.filter(l=>l.pigment).length,18);
  for(const l of head){
    const old=cfg.layers.find(x=>x.id===l.id);
    if(!l.pigment){assert.equal(l,old);continue;}
    const name=l.pigment.split('/').at(-1);
    const original=src.layers.find(d=>d.file===name);
    const bytes=file('viewer/'+l.pigment);
    assert.deepEqual(bytes,file('source/asuna_refined/parts/'+name));
    near(bytes.readUInt32BE(16),(l.bbox[2]-l.bbox[0])*1752);
    near(bytes.readUInt32BE(20),(l.bbox[3]-l.bbox[1])*1536*2336/1365);
    for(let i=0;i<4;i++){
      const position=i%2?(l.bbox[i]*1536-85)/1365:l.bbox[i];
      near(position,original.bbox[i]);
    }
    if(l.reliefRect){
      const initial=DailyRelief[old.src].rect;
      for(const t of [.01,.23,.5,.89,.97])for(let i=0;i<2;i++){
        const rest=l.bbox[i]+(l.bbox[i+2]-l.bbox[i])*t;
        const oldT=(rest-old.bbox[i])/(old.bbox[i+2]-old.bbox[i]);
        near(initial[i]+oldT*initial[i+2],l.reliefRect[i]+t*l.reliefRect[i+2],1e-9);
      }
    }
  }
});
test('pupil response is bounded and the actual left/right iris layers stay independent',()=>{
  const p={time:0,smile:0};
  assert.ok(Portrait.pupil(p,2,1)>Portrait.pupil(p,1,1));
  assert.ok(Portrait.pupil(p,0,1,'curious')>Portrait.pupil(p,0,1,'surprised'));
  for(const name of ['left','right']){
    const s=name==='left'?-1:1;
    const channel=id=>Portrait.kind(head.find(l=>l.id==='eye_'+name+'_'+id));
    assert.equal(channel('iris'),s*2);assert.equal(channel('sclera'),s*3);
    assert.equal(channel('closed'),0);
  }
  for(const smile of [-1,1])for(let i=0;i<140;i++)for(const mood of ['curious','surprised']){
    const size=Portrait.pupil({time:i*.2,smile},i%4,1,mood);
    assert.ok(size>=.90&&size<=1.17);
  }
});
test('smiles and yaw soften the far eyelid without reopening a wink or overriding controls',()=>{
  for(const sign of [-1,1]){
    const far=sign>0?'eyeR':'eyeL',close=sign>0?'eyeL':'eyeR';
    const st={faceX:sign,smile:.65,eyeL:1,eyeR:1};
    Portrait.lids(st,new Set());
    assert.ok(.8<st[far]&&st[far]<st[close]&&st[close]<1);
    st[far]=.37;st[close]=0;
    Portrait.lids(st,new Set([far]));
    near(st[far],.37);near(st[close],0);
  }
});
test('holding a finger heart or V sign freezes a full wink, then both lids recover',()=>{
  for(const id of ids)for(const action of ['heart','peace']){
    const s=rigAt('bust');s.settings.hold=true;s.gesture(action,id);
    const eye='eye'+id,other=id==='L'?'eyeR':'eyeL';
    const pause=tick(s,1/60,170);
    assert.ok(pause[eye]<.1&&pause[other]>.9);
    s.settings.hold=false;
    const rest=tick(s,1/60,175);
    assert.equal(s.action,null);near(rest.eyeL,1);near(rest.eyeR,1);
  }
});
test('HD head, hair, eyes and mouth retain positive winding at combined angle limits',()=>{
  for(const l of head.filter(l=>l.pigment)){
    const {cols,rows,bbox:[x,y,r,b]}=l;
    const uv=[];
    for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++)uv.push(x+(r-x)*i/cols,y+(b-y)*j/rows);
    const bind=Head.bind(cfg,{...l,mesh:{baseUV:uv,vertCount:uv.length/2}});
    const out=new Float32Array(uv.length),stride=2*(cols+1);
    const area=(a,b,c)=>(out[b]-out[a])*(out[c+1]-out[a+1])-(out[b+1]-out[a+1])*(out[c]-out[a]);
    for(const faceX of [-1,-.82,-.5,0,.5,.82,1])for(const faceY of [-1,-.55,0,.55,1]){
      const pose=Head.pose(cfg,{faceX,faceY,jawOpen:.95});
      for(let i=0;i<uv.length;i+=2)Head.project(bind,pose,i/2,uv[i],uv[i+1],out,i);
      for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
        const k=j*stride+i*2;
        if(area(k,k+2,k+stride)<=0||area(k+stride+2,k+stride,k+2)<=0)
          assert.fail(JSON.stringify({id:l.id,faceX,faceY,i,j}));
      }
    }
  }
});
function step(s,dt){
  const stance=s.stance.direct(dt,1);
  s.advance(dt);s.clock+=dt;
  const st={bodyX:stance.head*6.25/15,bodyZ:0,waistZ:0,waistX:0,
    faceX:stance.head*24.5/30,time:s.clock,eyeL:1,eyeR:1,browLiftL:0,browLiftR:0,
    smile:0,blush:0,breath:0,pCloth:.31,bounceY:0,contact:null};
  s.step(dt,st);
}
test('gaze leads the head, the shoulder girdle leads the waist and both shoes stay planted',()=>{
  for(const rate of [24,60,144])for(const dir of ['left','right']){
    const s=rigAt('portrait');s.equip('celeste',false);
    for(let i=0;i<rate;i++)step(s,1/rate);
    const feet=s.legs.sides.map(l=>l.world.slice());
    const sign=dir==='left'?-1:1,p=s.stance;
    assert.ok(!p.face('bogus'));p.face(dir);step(s,1/rate);
    assert.ok(sign*p.gaze>sign*p.head&&sign*p.head>sign*p.chest&&sign*p.chest>sign*p.hip);
    for(let i=0;i<2*rate;i++){
      step(s,1/rate);
      for(let j=0;j<2;j++){
        const a=s.arms[ids[j]];
        near(dist(a.S,a.E),a.length[0]);near(dist(a.E,a.W),a.length[1]);
        near(dist(feet[j],s.legs.sides[j].world),0);
      }
    }
    near(p.chest*sign,.485667,.0001);near(p.hip*sign,.21369,.0001);
    assert.ok(sign*s.arms.L.S[2]>75&&sign*s.arms.R.S[2]<-75);
    assert.ok(s.arms.R.S[0]-s.arms.L.S[0]<310);
    p.face('front');
    for(let i=0;i<rate*3;i++)step(s,1/rate);
    near(p.chest,0);near(p.hip,0);
    for(const side of ids)near(dist(s.arms[side].S,[...s.arms[side].art.shoulder,0]),0,.01);
  }
});
test('the yoke, bodice and all sewn ornaments use a common non-inverting turn surface',()=>{
  const s=rigAt();const p=s.stance;
  for(const id of ['left','right']){
    p.face(id);for(let i=0;i<120;i++)step(s,1/60);
    for(let y=578;y<=1410;y+=8){
      let last=-Infinity;
      for(let x=211;x<809;x+=8){
        const v=[x/1024,y/1536];p.cloth(v[0],v[1],v,0);
        assert.ok(v[0]>last);last=v[0];
        p.at(x,y);near(v[0]*1024,x+p.dx);near(v[1]*1536,y+p.dy);
      }
    }
    for(const side of ids){
      const a=s.arms[side],v=[a.art.shoulder[0]/1024,a.art.shoulder[1]/1536];
      p.cloth(v[0],v[1],v,0);
      near(a.S[0]-s.frame[0]+s.px,v[0]*1024,.1);
      near(a.S[1]-s.frame[1]+s.py,v[1]*1536,.1);
    }
  }
});
test('shoulder skin joins under straps, mirrors both sides and honours hidden layers',()=>{
  const s=rigAt();
  for(const gear of ['silk','celeste','satin','knight','jade']){
    s.equip(gear,false);tick(s,1/60,42);
    const view=()=>s.order(s.viewer.layers).map(l=>l.id);
    const order=view(),bridge=order.indexOf('collar_bridge');
    assert.ok(bridge>=0);
    assert.ok(bridge<order.indexOf(gear==='knight'?'body_base':s.gear.top+'_top'));
    for(const side of ids){
      const id='base_upper_'+side;
      assert.ok(order.indexOf(id)>=0&&order.indexOf(id)<bridge);
      s.hiddenParts=new Set([id]);assert.ok(!view().includes(id));s.hiddenParts.clear();
      const x=.50+(side==='L'?-.164:.164);
      assert.equal(DailyWardrobe.region(s.byId.collar_bridge,x,.454,side).part,'shoulder');
    }
    for(const gesture of ['wave','stretch','heart','open_arms']){
      s.gesture(gesture,'L');s.stance.face(gesture==='wave'?'left':'right');
      for(let n=0;n<94;n++){
        step(s,1/60);
        for(const side of ids){
          const a=s.arms[side],f=DailyShoulder.socket(a,s);
          const [x,y,c,d,e,h]=a.cap;
          near(c,f.c);near(e,f.sn);
          const width=f.width,stretch=DailyShoulder.capScale(c);
          for(const [u,v] of [[-.1,-40],[34,70],[-28,80],[26,347]]){
            const taper=1-.14*DailyMotion.fade((v-118)/160);
            const X=u*width*taper,Y=v<0?v*stretch:v;
            const dx=x+c*X+d*Y-f.x,dy=y+e*X+h*Y-f.y;
            near((dx*c+dy*e)/width/taper,u);
            const along=(-dx*e+dy*c)/f.length;
            near(along<0?along/stretch:along,v);
          }
        }
      }
    }
  }
});
test('the cardigan follows its slipping sleeve without unfolding the neckline or moving the brooch',()=>{
  const s=rigAt();s.equip('celeste',false);
  const l=s.byId.celeste_right;
  const project=(x,y,layer=l)=>{
    const u=x/1024,v=y/1536,out=[u,v];
    s.tailoring.vertex(layer,u,v,out,0);
    s.stance.cloth(u,v,out,0);
    return [out[0]*1024,out[1]*1536];
  };
  tick(s,1/60,60);near(s.tailoring.placket,0);
  s.gesture('stretch','R');s.stance.face('right');
  for(let i=0;i<121;i++){
    step(s,1/60);
    if(i%8)continue;
    for(let y=630;y<=940;y+=12)for(let x=632;x<=785;x+=12){
      const a=project(x,y),b=project(x+12,y),c=project(x,y+12);
      assert.ok((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])>0);
      assert.deepEqual(a,project(x,y,s.byId.celeste_top));
    }
  }
  assert.ok(s.tailoring.placket>.91);
  const button=project(694,730),bow=project(512,758);
  // Isolate the placket contribution on the very same frame. Equipping a
  // different outfit also resets the entire spring / breath simulation.
  s.tailoring.placket=0;
  const neutral=project(694,730);
  assert.ok(button[0]>neutral[0]+38&&button[1]<neutral[1]-18);
  near(dist(bow,project(512,758)),0);
  s.equip('silk',false);tick(s);near(s.tailoring.placket,0);
});
test('portrait bleeds to both edges but the face stays centred between the actual panels',()=>{
  for(const [width,height,left,right] of [[1100,805,362,356],[1100,805,362,0],[812,375,379,0],[390,419,0,0]]){
    const s=rigAt('portrait',width,height);
    const room=width-left-right;
    const reserved=rigAt('portrait',room,height).camera('portrait');
    s.viewer.frameWidth=room;s.viewer.frameShift=(left-right)/2/height;
    const close=s.camera('portrait');
    near(close.zoom,reserved.zoom);near(close.y,reserved.y);
    near(width/2+close.x*height,left+room/2);
  }
});
test('a close camera reserves chin and collar space, and a wide hand gesture fits the bust',()=>{
  for(const [w,h] of [[360,804],[390,406],[610,720],[892,772],[402,805],[1120,960]]){
    const s=rigAt('portrait',w,h);tick(s);
    const c=s.camera('portrait'),y=py=>h*(.5-c.y+(py-768)*c.zoom/1536);
    assert.ok(y(192)>0&&y(705)<h-36);
    assert.ok(c.zoom>s.camera('bust').zoom);
    s.viewer.cameraMode='bust';
    const rest=s.camera('bust');
    for(const side of ids){
      s.gesture('wave',side);
      const b=s.camera('bust'),arm=s.arms[side];
      assert.ok(b.zoom>=.82*rest.zoom&&b.zoom<=rest.zoom);
      for(let n=0;n<156;n++){
        tick(s);
        const x=x=>w/2+h*b.x+(x-512)*h*b.zoom/1536;
        const endpoint=arm.W[0]+Math.sin(arm.gamma)*180;
        for(const [pos,margin] of [[arm.E[0],62],[arm.palm[0],80],[endpoint,42]]){
          const edge=x(pos+arm.sign*margin);
          assert.ok(edge>0&&edge<w,[w,h,side,n,edge]);
        }
      }
    }
  }
});
