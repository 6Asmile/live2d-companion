import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {dist,near,require,rigAt,tick} from './daily-harness.mjs';
import Profile from '../viewer/daily/profile.js';
import Head from '../viewer/head-rig.js';
import Portrait from '../viewer/daily/portrait.js';
import Ground from '../viewer/daily/ground.js';
import Scene from '../viewer/daily/scenes.js';
require('../viewer/assets/asuna/daily/profile/registration.js');
require('../viewer/assets/asuna/daily/profile/views.js');
require('../viewer/assets/asuna/daily/portrait/registration.js');
require('../viewer/assets/asuna/daily/relief.js');
const file=name=>readFileSync(new URL('../'+name,import.meta.url));
const hash=data=>createHash('sha256').update(data).digest('hex');

test('profile crops and their surface maps come from the registered Asuna sheet and Flow skin',()=>{
  assert.equal(hash(file('source/asuna_refined/source/reference.png')),ProfileArt.reference);
  assert.equal(hash(file('source/asuna_refined/parts/face.png')),ProfileArt.clean);
  assert.deepEqual(ProfileArt.origin,[1870,300]);
  const layers=Profile.descriptors();
  assert.equal(new Set(layers.map(l=>l.src)).size,4);
  const cap=layers.find(l=>l.id==='profile_cap'),nape=layers.find(l=>l.id==='profile_nape');
  assert.equal(cap.src,nape.src);
  near(cap.clipUV[3],nape.clipUV[1]);
  for(const l of layers){
    const png=file('viewer/'+l.src),[a,b,c,d]=l.boundsOnSheet;
    assert.equal(hash(png),ProfileArt.crops[l.profile].sha256);
    assert.equal(png.readUInt32BE(16),c-a);
    assert.equal(png.readUInt32BE(20),d-b);
    const {kind,rect:[x,y,w,h]}=DailyRelief[l.src];
    assert.equal(kind,l.profile==='cheek'?'profile':'hair');
    assert.ok(x>0&&y>0&&w>0&&h>0&&x+w<1&&y+h<1);
  }
});

test('all four full-resolution Flow views feed independent registered texture tiles',()=>{
  const source=JSON.parse(file('source/asuna_refined/profiles/prompts.json'));
  assert.equal(hash(file(source.source)),source.sourceSha256);
  assert.deepEqual([source.width,source.height],[1752,2336]);
  assert.deepEqual(ProfileViews.order,['P55-L','P55-R','P90-L','P90-R']);
  assert.equal(new Set(Object.values(ProfileViews.files)).size,4);
  for(const [idx,id] of ProfileViews.order.entries()){
    const view=source.views[id];
    assert.equal(view.file,id+'.jpg');
    assert.equal(view.sha256,ProfileViews.files[id]);
    const jpg=file('source/asuna_refined/profiles/'+view.file);
    assert.equal(hash(jpg),ProfileViews.files[id]);
    const {start,step,rows}=ProfileArt.bridge;
    const outline=ProfileViews.edges[idx];
    assert.equal(outline.length,rows.length);
    for(let j=1;j<rows.length;j++){
      const height=start+j*step,delta=outline[j]-outline[j-1];
      assert.ok(Number.isFinite(delta)&&Math.abs(delta)<5,id+' profile step at '+height);
      if(height>=552)assert.ok(delta<=.5&&delta>=-2.8,id+' chin at '+height);
    }
    const peak=outline[(488-start)/step];
    assert.ok(id.startsWith('P55')?peak>139&&peak<145:peak>161&&peak<170);
  }
  const layers=Profile.descriptors();
  assert.equal(new Set(layers.map(l=>l.pigment)).size,4);
  for(const l of layers){
    assert.ok(l.viewAtlas&&l.pigment!==l.src);
    const png=file('viewer/'+l.pigment),[a,b,c,d]=l.boundsOnSheet;
    assert.equal(hash(png),ProfileViews.tiles[l.profile].sha256);
    assert.equal(png.readUInt32BE(16),(c-a)*2*ProfileViews.density);
    assert.equal(png.readUInt32BE(20),(d-b)*2*ProfileViews.density);
    assert.ok(Math.max(png.readUInt32BE(16),png.readUInt32BE(20))<=4096);
  }
});

test('the picker samples the same side and angle as the animated pigment, including the crown',()=>{
  const read=(_,x,y)=>1+Number(x>=.5)+2*Number(y>=.5);
  for(const dir of [-1,1]){
    const l={flipProfile:dir>0};
    for(const u of [.03,.5,.97])for(const v of [.02,.44,.98]){
      let previous=0;
      for(let angle=55;angle<=90;angle++){
        l.turnKey=(angle-27)/63;
        const value=Profile.sample(read,l,u,v);
        assert.ok(value>=previous);
        if(angle===55||angle===90)near(value,1+Number(dir>0)+2*Number(angle===90));
        previous=value;
      }
    }
  }
});

test('the shared pick strip has an exact, disjoint pair of rows for each profile atlas',()=>{
  const {picker,tiles}=ProfileViews;
  const png=file('viewer/assets/asuna/daily/profile/'+picker.file);
  assert.equal(hash(png),picker.sha256);
  assert.equal(png.readUInt32BE(16),320);
  assert.equal(picker.width,320);
  assert.equal(png.readUInt32BE(20),picker.height);
  let offset=0;
  for(const [part,{y,rows}] of Object.entries(tiles)){
    const [l,t,r,b]=ProfileArt.crops[part].bounds;
    assert.equal(y,offset);
    assert.equal(rows,2*Math.round(160*(b-t)/(r-l)));
    offset+=rows;
  }
  assert.equal(offset,picker.height);
});

test('both profile stops have a continuous path through front at 24, 60 and 144 Hz',()=>{
  for(const fps of [24,60,144]){
    const s=rigAt('portrait'),a=s.stance;
    assert.equal(a.face('toString'),false);
    for(const [name,end] of [['profile-left',-90],['profile-right',90],['front',0],['left',-27],['right',27]]){
      assert.ok(a.face(name));
      let nearFront=false,blinks=0;
      const start=a.yaw;
      for(let i=0;i<fps*2;i++){
        const before=a.yaw;
        a.direct(1/fps,1);
        if(a.turnBlink)blinks++;
        assert.ok(Math.abs(a.yaw-before)<=166/fps+1e-6);
        if(Math.abs(a.yaw)<5)nearFront=true;
        if(Math.abs(a.yaw)<=27)near(a.profile,0);
        assert.ok(Math.abs(a.profile)<=1);
        assert.ok(Math.abs(a.gaze)<=.83);
        assert.ok(Math.abs(end-a.yaw)<=Math.abs(end-before));
      }
      near(a.yaw,end);
      if(start*end<0)assert.ok(nearFront);
      near(a.profile,Math.abs(end)===90?Math.sign(end):0);
      assert.equal(blinks,Math.max(Math.abs(start),Math.abs(end))===90?1:0);
    }
  }
});

test('a hand can reach the temple, a drag can take over and the chosen stance returns',()=>{
  const s=rigAt('bust'),a=s.stance;
  a.face('profile-right');
  for(const [weight,temple,expected] of [[1,false,90],[1,true,90],[0,false,0],[1,false,90]]){
    for(let i=0;i<120;i++)a.direct(1/60,weight,temple);
    near(a.yaw,expected);
    assert.equal(a.aim,'profile-right');
  }
});

test('the two 55-degree stops are exact and turn timing is stable across frame rates',()=>{
  const sample=new Map();
  for(const hz of [24,30,60,144]){
    const a=new DailyStance();
    for(const [key,end] of [['oblique-left',-55],['profile-left',-90],
                             ['profile-right',90],['oblique-right',55],['front',0]]){
      assert.equal(a.face(key),true);
      const sign=Math.sign(end-a.yaw);
      for(let i=1;i<=2*hz;i++){
        const prev=a.yaw;
        a.direct(1/hz,1);
        assert.ok(sign*(a.yaw-prev)>=0&&sign*(end-a.yaw)>=0);
        if(i%(hz/6)===0){
          const row=key+'/'+(i*6/hz);
          if(!sample.has(row))sample.set(row,a.yaw);
          near(a.yaw,sample.get(row));
        }
        if(key==='profile-right'&&Math.abs(prev)>48&&Math.abs(prev)<60)
          assert.ok(Math.abs(a.yaw-prev)*hz<103);
      }
      assert.equal(a.yaw,end);
      near(a.profile,Math.sign(end)*Math.max(0,(Math.abs(end)-27)/63));
    }
    a.face('oblique-right');
    for(let i=0;i<hz;i++)a.direct(1/hz,1,true);
    near(a.yaw,55);
    for(let i=0;i<hz;i++)a.direct(1/hz,1);
    near(a.yaw,55);
  }
});

test('a sweep passes through 55 without parking, visits both profiles and restores the saved direction',()=>{
  for(const initial of ['front','profile-left','oblique-right','profile-right']){
    const s=rigAt('portrait'),a=s.stance,p=s.performance;
    const advance=()=>{
      const d=p.direct(s,1/60);
      a.direct(1/60,1,false,null,d.facing,d.pace);
      assert.equal(a.aim,initial);
    };
    a.face(initial);
    for(let i=0;i<120;i++)advance();
    p.play('turn',s);
    const path=[a.yaw];
    for(let i=0;i<500&&p.cue;i++){
      advance();
      path.push(a.yaw);
    }
    assert.equal(p.cue,null);
    for(const key of [-90,90])assert.ok(path.includes(key),initial+'/'+key);
    for(const sign of [-1,1]){
      const crossing=path.findIndex((y,i)=>i>0&&Math.abs(sign*y-55)<1&&
        Math.abs(path[i-1]-y)>.8);
      assert.ok(crossing>0,initial+'/'+sign);
      const moving=path.slice(crossing-2,crossing+3);
      for(let n=1;n<moving.length;n++)assert.ok(Math.abs(moving[n]-moving[n-1])>.8);
    }
    near(a.yaw,DailyStance.directions[initial]);
    p.play('turn',s);
    for(let i=0;i<96;i++)advance();
    s.viewer.contact={phase:'drag'};
    advance();
    assert.equal(p.cue,null);
    assert.equal(p.delivery.facing,null);
  }
});

test('a turn is shared between the neck, chest and pelvis, including a reversal en route',()=>{
  const rad=Math.PI/180;
  for(const fps of [24,60,144]){
    const s=rigAt('bust'),a=s.stance,dt=1/fps;
    s.equip('celeste',false);tick(s,dt,30);
    const feet=s.legs.sides.map(l=>l.world.slice());
    for(const [key,seconds] of [['profile-left',2],['profile-right',.38],
      ['profile-left',.62],['profile-right',2],['profile-left',2],['front',3]]){
      a.face(key);
      for(let n=0;n<seconds*fps;n++){
        const prior=a.chest;
        a.direct(dt,1);
        s.advance(dt);s.clock+=dt;
        const st={bodyX:a.head*6.25/15,faceX:a.head*24.5/30,bodyZ:0,faceY:0,waistZ:0,
          waistX:0,bounceY:0,time:s.clock,smile:0,blush:0,breath:0,pCloth:.25,
          eyeL:1,eyeR:1,browLiftL:0,browLiftR:0};
        s.step(dt,st);
        assert.ok(Math.abs(a.yaw-st.torsoYaw/rad)<=51.001);
        assert.ok(Math.abs(a.chest-prior)<=dt*4.8);
        if(Math.abs(a.yaw)>51)assert.equal(Math.sign(a.yaw),Math.sign(a.chest));
        for(const [i,l] of s.legs.sides.entries())near(dist(l.world,feet[i]),0);
      }
      if(seconds<1)continue;
      if(key==='front'){near(a.chest,0);near(a.hip,0);continue;}
      const sign=Math.sign(a.yaw);
      assert.ok(a.chest*sign>48*rad&&a.chest*sign<54*rad);
      assert.ok(a.hip*sign>21*rad&&a.hip*sign<26*rad);
      assert.ok(s.legs.sides[0].H[2]*sign>35&&s.legs.sides[1].H[2]*sign<-35);
      const order=s.order(s.viewer.layers).map(l=>l.id);
      const far=sign<0?'L':'R',close=sign<0?'R':'L';
      assert.ok(order.indexOf('celeste_upper_'+far)<order.indexOf('celeste_top'));
      assert.ok(order.indexOf('celeste_upper_'+close)>order.indexOf('celeste_top'));
    }
  }
});

test('the far eye is present through 55 degrees and leaves the face as the nose reaches the contour',()=>{
  for(const dir of [-1,1]){
    const eye={side:dir>0?'R':'L',deformType:'eye_iris'};
    for(const degrees of [39,43,46,49,52,55])near(Profile.coverage(pose(dir*(degrees-27)/63),eye),1);
    for(const degrees of [64,76,90])near(Profile.coverage(pose(dir*(degrees-27)/63),eye),0);
  }
});

test('the eye occlusion plane follows the bridge through pitch, roll and both turn directions',()=>{
  for(const dir of [-1,1])for(const pitch of [-1,0,1])for(const roll of [-.43,.43]){
    const p=pose(dir*28/63,pitch,0,roll),q=[];
    let plane=null;
    const v={profileSweep:p.sweep,profileAmount:p.t,uniforms:{eyePlane:'eye'},
      gl:{uniform4f(){},uniform3f(key,...n){assert.equal(key,'eye');plane=n;}}};
    for(const deformType of ['eye_sclera','eye_lash','eye_iris','eye_closed','eyebrows']){
      const far={side:dir<0?'L':'R',deformType},close={side:p.near,deformType};
      Profile.bind(v,far);
      for(const lateral of [114,137]){
        Profile.point(p,514+dir*lateral,441,q,0);
        const depth=plane[0]*q[0]+plane[1]*q[1]+plane[2];
        const visible=Number(lateral<120);
        near(Profile.visible(p.sweep,far,...q),visible);
        assert.equal(depth>0,!!visible);
        near(Profile.visible(p.sweep,close,...q),1);
      }
      Profile.bind(v,close);
      assert.deepEqual(plane,[0,0,0]);
    }
  }
});

test('the side and front jaw share one moving neck throughout a breath',()=>{
  for(const dir of [-1,1])for(const keys of [true,false]){
    const s=rigAt('bust'),a=s.stance;
    a.face(dir>0?'profile-right':'profile-left');
    for(let i=0;i<60;i++)a.direct(1/60,56/90);
    for(const breath of [-.45,0,.45])for(const faceY of [-.68,0,.68]){
      const st={time:1,bodyX:0,bodyZ:0,waistZ:0,waistX:0,bounceY:.0015,breath,
        faceX:dir*24.5/30,faceY,faceZ:0,smile:0,blush:0,eyeL:1,eyeR:1,browLiftL:0,browLiftR:0,pCloth:0};
      s.advance(1/60);s.step(1/60,st);
      const p=Profile.pose(s,{...st,head:{keys}});
      assert.ok(p.skin>0&&p.skin<1);
      const frontalY=608+1536*(st.bounceY-.0045*breath-.0055*breath+a.neckY-
        .004*(keys?Math.min(0,faceY):faceY));
      near(p.neckY,frontalY);
      near(p.neckX,514+1024*(a.neckX+st.faceX*.007));
    }
  }
});

test('a first touch during the turn cannot shift either rest cheek',()=>{
  const make=()=>({deformType:'head_base',mesh:{baseUV:new Float32Array([.452,.332,.556,.332])}});
  const warm=make(),touched=make();
  Profile.prepareFace(warm.mesh);
  for(const dir of [-1,1]){
    const p=pose(dir*.393);
    const draw=(l,shift=0)=>{
      const pos=l.mesh.baseUV.slice();
      for(let k=0;k<pos.length;k+=2)
        Profile.project(p,l,pos[k]+shift,pos[k+1]-(shift ? .002 : 0),pos,k);
      return pos;
    };
    draw(touched,dir*.005);
    assert.deepEqual(draw(touched),draw(warm));
  }
});

test('the same jaw surface remains oriented through the handoff with a nod and speech',()=>{
  const cfg=CHARACTERS[0];
  const l=Portrait.register(cfg.layers).find(l=>l.id==='head_base');
  const {cols,rows,bbox:[x,y,r,b]}=l,stride=(cols+1)*2;
  const uv=[];
  for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++)uv.push(x+(r-x)*i/cols,y+(b-y)*j/rows);
  l.mesh={baseUV:new Float32Array(uv),vertCount:uv.length/2};
  const binding=Head.bind(cfg,l),out=new Float32Array(uv.length);
  const area=(i,j,k)=>(out[j]-out[i])*(out[k+1]-out[i+1])-(out[j+1]-out[i+1])*(out[k]-out[i]);
  for(const dir of [-1,1])for(const faceY of [-1,0,1])for(const jawOpen of [0,1]){
    const src=Head.pose(cfg,{faceX:dir*24.5/30,faceY,jawOpen});
    for(const u of [.335,.35,.371,.389,.41,.437,.439,.46,.475,.491,.504,.52]){
      const p=pose(u*dir,faceY,jawOpen);
      for(let k=0;k<uv.length;k+=2){
        Head.project(binding,src,k/2,uv[k],uv[k+1],out,k);
        Profile.project(p,l,uv[k],uv[k+1],out,k);
      }
      for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
        const k=j*stride+i*2;
        if(!(area(k,k+2,k+stride)>0&&area(k+stride+2,k+stride,k+2)>0))
          assert.fail(JSON.stringify({dir,u,faceY,jawOpen,i,j}));
      }
    }
  }
});

test('a vertical drag keeps the profile and a horizontal drag has two bounded stops',()=>{
  for(const sign of [-1,1]){
    const s=rigAt('portrait'),a=s.stance;
    a.face(sign<0?'profile-left':'profile-right');
    const drag={part:'cheek',width:1000,deadZone:6,phase:'drag',dy:.12,dx:0};
    for(let i=0;i<120;i++)a.direct(1/60,1);
    s.press(drag);
    near(drag.startYaw,sign*90);
    for(const [dx,yaw] of [[.003,90],[-.106,46.4],[.31,90],[-.52,-90]]){
      drag.dx=dx*sign;
      for(let i=0;i<140;i++)a.direct(1/60,0,false,drag);
      near(a.yaw,sign*yaw);
    }
    for(let i=0;i<140;i++)a.direct(1/60,1);
    near(a.yaw,sign*90);
  }
});

test('profile hand contacts follow the mouth or chin on both sides, preserving joint limits',()=>{
  for(const name of ['smile','thinking'])for(const side of ['L','R'])for(const sign of [-1,1]){
    const s=rigAt('bust');
    s.equip('celeste',false);s.settings.hold=true;tick(s,1/60,40);
    s.stance.face(sign<0?'profile-left':'profile-right');
    for(let i=0;i<120;i++)s.stance.direct(1/60,1);
    s.gesture(name,side);
    const arm=s.arms[side],smile=name==='smile';
    for(let i=0;i<160;i++){
      s.advance(1/60);s.clock+=1/60;
      const st={time:s.clock,bodyX:sign*.41,bodyZ:.015,faceX:sign*.816,faceY:.09,faceZ:-sign*.024,
        waistZ:0,waistX:0,breath:.25,bounceY:0,pCloth:.31,smile:0,blush:0,browLiftL:0,browLiftR:0,eyeL:1,eyeR:1};
      s.step(1/60,st);
      assert.ok(arm.bend<=ArmControl.limits.elbow+1e-6);
      assert.ok(Math.abs(arm.wristAngle)<=ArmControl.limits.wrist);
      if(i<126)continue;
      const m=arm.hand,x=-arm.sign*(smile?-14:65)*DailyShoulder.scale(arm,s),y=smile?-128:-121;
      const target=[];
      Profile.point(Profile.pose(s,st),514+sign*(smile?119:98),smile?547:595,target,0);
      const distance=Math.hypot(m[0]+x*m[2]+y*m[3]-target[0],m[1]+x*m[4]+y*m[5]-target[1]);
      assert.ok(distance<6,JSON.stringify({name,side,sign,i,distance}));
    }
  }
});

test('lifting a hand to the face has one bounded elbow arc on approach and on release',()=>{
  for(const fps of [30,60,144])for(const name of ['smile','thinking','salute','braid']){
    const dt=1/fps;
    for(const side of ['L','R'])for(const facing of ['profile-left','oblique-left','front','oblique-right','profile-right']){
      const s=rigAt('bust'),a=s.stance,arm=s.arms[side];
      s.equip('celeste',false);
      a.face(facing);
      const step=()=>{
        a.direct(dt,1,s.action&&(name==='salute'||name==='braid'));
        s.advance(dt);s.clock+=dt;
        s.step(dt,{bodyX:a.head*6.25/15,faceX:a.head*24.5/30,bodyZ:0,faceY:0,waistZ:0,
          waistX:0,bounceY:0,time:s.clock,smile:0,blush:0,breath:0,pCloth:.25,faceZ:0,
          eyeL:1,eyeR:1,browLiftL:0,browLiftR:0});
      };
      for(let i=0;i<fps*1.5;i++)step();
      let last=arm.E,previous=arm.bend,speed=0;
      s.gesture(name,side);
      const frames=Math.ceil(s.action.duration*fps);
      for(let i=0;i<frames;i++){
        step();
        const omega=(arm.bend-previous)/dt;
        const linear=Math.hypot(last[0]-arm.E[0],last[1]-arm.E[1])/dt;
        const contact=name==='smile'||name==='thinking';
        const tag=[name,side,facing,fps,i].join('/');
        assert.ok(linear<(contact?550:1210),tag+' elbow speed '+linear);
        assert.ok(Math.abs(omega)<4.6&&Math.abs(omega-speed)/dt<37,tag+' elbow acceleration');
        assert.ok(arm.bend<=ArmControl.limits.elbow+1e-6,tag);
        near(dist(arm.S,arm.E),arm.length[0]);near(dist(arm.E,arm.W),arm.length[1]);
        const order=s.order(s.viewer.layers);
        assert.equal(order.filter(l=>l.slot==='hand').length,2);
        if(contact&&i/frames>.44&&i/frames<.55){
          const m=arm.hand;
          const x=-arm.sign*(name==='smile'?-14:65)*DailyShoulder.scale(arm,s);
          const y=name==='smile'?-128:-121;
          const tip=[m[0]+x*m[2]+y*m[3],m[1]+x*m[4]+y*m[5]];
          assert.ok(dist(tip,arm.facePin)<3,tag+' finger contact');
        }
        last=arm.E;previous=arm.bend;speed=omega;
      }
    }
  }
});

test('the far forearm clears the bodice before supporting the near elbow and returns on release',()=>{
  for(const look of ['celeste','silk','knight'])for(const turn of ['oblique','profile'])for(const side of ['L','R']){
    const s=rigAt('bust'),a=s.arms[side];
    s.equip(look,false);
    s.stance.face(turn+(side==='L'?'-left':'-right'));
    const parts=['base_lower_'+side];
    if(look==='celeste')parts.push('celeste_lower_'+side);
    if(look==='knight')parts.push('sleeve_'+side);
    const advance=frames=>{
      for(let i=0;i<frames;i++){
        s.stance.direct(1/60,1);
        tick(s);
      }
      const order=s.order(s.viewer.layers);
      assert.equal(order.filter(l=>l.slot==='hand').length,2);
      const passes=s.paintPasses||order;
      const bodice=passes.findIndex(l=>l.id===(look==='knight'?'body_base':'celeste_top'));
      assert.ok(bodice>=0);
      return parts.map(id=>{
        const index=passes.findIndex(l=>l.id===id);
        assert.ok(index>=0,id);
        return index>bodice;
      });
    };
    assert.ok(advance(120).every(front=>!front));
    s.gesture('thinking',side==='L'?'R':'L');
    assert.ok(advance(82).every(Boolean));
    assert.ok(a.sign*(a.E[0]-a.W[0])>.8*a.length[1]);
    assert.ok(advance(64).every(Boolean));
    assert.ok(advance(116).every(front=>!front));
  }
});

test('a bent knitted elbow keeps its volume as the upper arm points at the lens',()=>{
  const s=rigAt('bust');
  s.equip('celeste',false);tick(s);
  for(const side of ['L','R'])for(const projection of [.47,.58,.72,.86,1]){
    const a=s.arms[side],point=[];
    a.bend=2.02;a.alpha=.06*a.sign;a.beta=-2.41*a.sign;
    a.uScale=a.fScale=projection;
    for(const key of ['upper','lower']){
      const f=DailyShoulder.sleeveFrame(s.byId['celeste_'+key+'_'+side],a,1);
      DailyShoulder.sleevePoint(f,0,f.fore?-55:f.elbow+52,point);
      const radius=Math.abs(point[1]-f.elbow)*projection;
      assert.ok(radius>=52&&radius<75,side+'/'+key+' elbow radius '+radius);
    }
  }
});

test('skin at the bent elbow uses the same extension on both sides of the seam',()=>{
  const s=rigAt('bust');
  let seat;
  const viewer={stage:s,lightMode:1,uniforms:{elbowSeat:'seat'},gl:{
    uniform3f(key,...v){if(key==='seat')seat=v;},
    uniform4f(){},uniform1i(){},activeTexture(){},bindTexture(){}
  }};
  for(const outfit of ['silk','sailor']){
    s.equip(outfit,false);tick(s);s.order(s.viewer.layers);
    for(const side of ['L','R'])for(const length of [.46,.65,.81,.97]){
      const arm=s.arms[side];
      arm.uScale=length;arm.bend=1.9;
      const scale=DailyShoulder.elbowScale(arm,s);
      near(length*scale,.91);
      seat=null;
      DailyShoulder.bind(viewer,s.byId['base_lower_'+side]);
      assert.ok(seat);near(seat[0],arm.length[0]);near(seat[1],scale);near(seat[2],1);
      const y=arm.length[0]+28*scale;
      near(seat[0]+(y-seat[0])/seat[1],arm.length[0]+28);
      arm.bend=.12;
      near(DailyShoulder.elbowScale(arm,s),1);
    }
  }
});

test('the exposed forearm retains its rounded overlap without moving its wrist or a dressed cuff',()=>{
  const s=rigAt('bust');
  for(const gear of ['silk','sailor','celeste','sport']){
    s.equip(gear,false);tick(s);
    const arm=s.arms.L;
    for(const length of [.342,.47,.68,.86,1]){
      arm.fScale=length;arm.bend=1.9;
      const ratio=DailyShoulder.forearmSeat(arm,s);
      const visible=gear==='sailor'||gear==='silk';
      near(length*ratio,visible?Math.max(.73,length):length);
      arm.bend=.12;near(DailyShoulder.forearmSeat(arm,s),1);
    }
  }
});

test('the far lock and its wisps pass behind the cheek then the collar, keeping the near earring under the lock',()=>{
  const s=rigAt('portrait');
  s.equip('celeste',false);tick(s);
  s.viewer.hasStencil=true;
  s.viewer.hairRig={soft:true};
  for(const l of Profile.descriptors())s.byId[l.id]=l;
  for(const dir of [-1,1])for(const angle of [44,49,52,55,63,90]){
    const far=dir<0?'L':'R',close=dir<0?'R':'L';
    s.stance.profile=dir*(angle-27)/63;
    const ids=s.order(s.viewer.layers).map(l=>l.id);
    const index=id=>{assert.ok(ids.includes(id),id);return ids.indexOf(id);};
    for(const id of ['wisp_'+far+'_0','wisp_'+far+'_1','front_side_'+far]){
      assert.ok(index(id)<index('head_base'));
      if(angle<=55)assert.ok(index(id)>index('celeste_top'));
      else assert.ok(index(id)<index('collar_bridge'));
    }
    assert.ok(index('profile_cap')<index('celeste_ear'+close));
    assert.ok(index('celeste_ear'+close)<index('profile_lock'));
    assert.ok(index('profile_lock')<index('front_hair'));
  }
  s.stance.profile=0;
  const ids=s.order(s.viewer.layers).map(l=>l.id);
  for(const side of ['L','R'])assert.ok(ids.indexOf('front_side_'+side)>ids.indexOf('head_base'));
});

function pose(profile,y=0,open=0,roll=0){
  const stage={body:q=>q};
  const st={profile,faceX:.81*Math.sign(profile),faceY:y,faceZ:roll,bodyZ:0,jawOpen:open};
  return Profile.pose(stage,st);
}

test('only one eye, brow and front lock remain visible in profile, with a single stable cheek',()=>{
  for(const side of [-1,1]){
    const p=pose(side),nearSide=side>0?'L':'R';
    for(const l of CHARACTERS[0].layers){
      const f=Profile.coverage(p,l);
      if(l.deformType.startsWith('eye_')||l.deformType==='eyebrows')
        assert.equal(f,Number(l.side===nearSide),l.id);
      else if(['head_base','front_hair','blush'].includes(l.deformType))near(f,0);
    }
    for(let j=1;j<=180;j++){
      const turning=pose(side*j/180);
      for(const [deformType,newLayer] of [['head_base',turning.skin],['front_hair',turning.lock]]){
        const old=Profile.coverage(turning,{deformType,side:nearSide});
        assert.ok(1-(1-old)*(1-newLayer)>.94,'coverage dip at '+j+' '+deformType);
      }
    }
  }
});

test('fringe exposure is fixed to the skull through a nod, tilt and weight shift',()=>{
  for(const dir of [-1,1])for(let i=0;i<=28;i++){
    const profile=dir*(18+i*.25)/63;
    const neutral=pose(profile),moved=Profile.pose({body:([x,y])=>[x+47,y-38]},
      {profile,faceX:dir*.81,faceY:-.67,faceZ:dir*.185,bodyZ:-.11,jawOpen:.66});
    for(const l of [{id:'front_hair'},{profile:'cap'}]){
      for(let x=-92;x<155;x+=7)for(let y=246;y<=424;y+=17){
        const read=p=>{
          const pos=[];
          Profile.point(p,514+x*dir,y,pos,0);
          return Profile.visible(p.sweep,l,...pos);
        };
        near(read(moved),read(neutral));
      }
    }
  }
});

test('the braid emerges behind the temple before the bangs with no transparent seam',()=>{
  const old={id:'front_hair',deformType:'front_hair'},next={profile:'cap'};
  for(const dir of [-1,1])for(let i=155;i<=590;i++){
    const p=pose(i/1000*dir);
    for(const y of [194,277,357,435,503])for(let a=-210;a<=210;a+=3){
      const x=p.neckX+dir*a;
      const out=Profile.coverage(p,old)*Profile.visible(p.sweep,old,x,y);
      const incoming=p.cap*Profile.visible(p.sweep,next,x,y);
      assert.ok(1-(1-out)*(1-incoming)>.99);
    }
    if(i===225){
      const x=p.neckX-dir*87;
      assert.ok(Profile.visible(p.sweep,next,x,244)>Profile.visible(p.sweep,next,x,440));
    }
    if(i===333){
      near(Profile.visible(p.sweep,next,p.neckX-dir*135,357),1);
      near(Profile.visible(p.sweep,next,p.neckX+dir*135,357),0);
    }
    if(i===445)for(const side of [-1,1])
      near(Profile.visible(p.sweep,next,p.neckX+side*135,357),1);
  }
});

function layer(d){
  const uv=[];
  for(let j=0;j<=d.rows;j++)for(let i=0;i<=d.cols;i++)uv.push(i/d.cols,j/d.rows);
  return {...d,mesh:{baseUV:uv,deformedPos:new Float32Array(uv.length)}};
}
test('the short temple and longer nape finish inside their own cut, mirrored for picking',()=>{
  for(const flipProfile of [false,true]){
    const cap={profile:'cap',flipProfile};
    const pick=(u,v)=>Profile.visible(null,cap,0,0,flipProfile?1-u:u,v,1);
    near(pick(.537,.606),1);
    near(pick(.537,.71),0);
    near(pick(.90,.69),1);
    near(pick(.90,.86),0);
    for(const u of [.52,.76,.92]){
      let old=1;
      for(let i=600;i<900;i++){
        const now=pick(u,i/1000);
        assert.ok(now<=old&&old-now<.017);
        old=now;
      }
    }
  }
});
test('the new flyaway meets the moving painted root before the old tip is occluded',()=>{
  const l=layer(Profile.descriptors().find(d=>d.profile==='tail'));
  Object.assign(l.mesh,{cols:l.cols,rows:l.rows});
  const viewer={gl:{bindBuffer(){},bufferSubData(){}}};
  const back={bbox:[0,0,1,1],mesh:{cols:1,rows:1,deformedPos:[.02,.01,1.02,.01,.02,1.01,1.02,1.01]}};
  for(const t of [.13,.157,.174]){
    const p=pose(-t),old=Profile.visible(p.sweep,{id:'back_right'},0,0,710/1024,429/1536);
    p.backLayer=back;
    Profile.deform(viewer,l,{sidePose:p,pHair:0,time:0});
    assert.ok(l.opacity>0&&old===1);
    const knot=DailyPerformance.follow(...Profile.marker(l,544,230),[]);
    near(knot[0],674+1024*.02,.2);near(knot[1],355+1536*.01,.25);
  }
  for(let i=110;i<265;i++){
    const p=pose(-i/1000);
    const out=Profile.visible(p.sweep,{id:'back_right'},0,0,710/1024,429/1536);
    near(Math.max(out,p.tail),1);
  }
});
test('opposite crown paint orders agree with an isolated depth pass on every turn',()=>{
  const parts=Profile.descriptors().filter(d=>d.profile==='cap');
  const [front,back]=parts.map(layer);
  const viewer={gl:{bindBuffer(){},bufferSubData(){}}};
  for(const dir of [-1,1]){
    const st={sidePose:pose(dir*.51,dir*.35),pHair:1,time:.32};
    const [a,b]=dir<0?[front,back]:[back,front];
    Profile.deform(viewer,a,st);
    Profile.deform(viewer,b,st);
    const fresh=layer(parts.find(d=>d.id===b.id));
    Profile.deform(viewer,fresh,{...st,sidePose:pose(dir*.51,dir*.35)});
    assert.notEqual(a.mesh.deformedPos,b.mesh.deformedPos);
    assert.deepEqual(b.mesh.deformedPos,fresh.mesh.deformedPos);
    assert.deepEqual(b.bounds,fresh.bounds);
  }
});

test('the two profile pigments stay oriented and the picker samples their rendered triangles',()=>{
  const noop=()=>{};
  const gl={createBuffer:noop,bindBuffer:noop,bindVertexArray:noop,bufferData:noop,
    enableVertexAttribArray:noop,vertexAttribPointer:noop};
  const smooth=t=>t<=0?0:t>=1?1:t*t*(3-2*t);
  for(const d of Profile.descriptors()){
    const l=layer(d),{cols,rows}=l,m=l.mesh;
    Object.assign(m,{cols,rows,vertCount:m.baseUV.length/2});
    Profile.register(gl,l,m);
    if(!['cap','tail'].includes(l.profile)){
      assert.equal(m.viewFlow,undefined);
      continue;
    }
    const uv=m.baseUV,q=m.viewFlow;
    assert.ok(q.some(v=>v!==0));
    for(const flip of [0,1]){
      l.flipProfile=!!flip;
      const dir=flip?-1:1;
      const coord=(k,t)=>[flip+dir*uv[k*2]+q[k*4+flip*2]*t,
        uv[k*2+1]+q[k*4+flip*2+1]*t];
      for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
        const a=j*(cols+1)+i,b=a+cols+1;
        for(const tri of [[a,a+1,b],[b+1,b,a+1]]){
          for(const delta of [-1,-.75,-.5,-.25,0,.25,.5,.75,1]){
            const [[x,y],[u,v],[p,r]]=tri.map(k=>coord(k,delta));
            if(dir*((u-x)*(r-y)-(p-x)*(v-y))<=0)assert.fail([d.id,flip,i,j,delta].join('/'));
          }
          // At a triangle centroid the GPU averages the three vertex
          // attributes. Compare both samples and the final blend weight.
          if((i+j)%7)continue;
          const center=t=>tri.map(k=>coord(k,t)).reduce(([x,y],[u,v])=>[x+u/3,y+v/3],[0,0]);
          const [u,v]=center(0);
          for(const key of [28/63,.658,.701,1]){
            l.turnKey=key;
            const progress=smooth((key*63-28)/35);
            const mix=smooth((key+.13*(v-.46)+.11*(u-.5)-.616)/.148);
            const pick=Profile.sample((map,x,y)=>{
              const row=y>=.5?1:0;
              const [p,r]=center(row-progress);
              near(x,(p+flip)/2);near(y,(r+row)/2);
              return row;
            },l,u,v);
            near(pick,mix);
          }
        }
      }
    }
  }
});
test('registered meshes keep positive winding while turning, looking up, nodding and forming vowels',()=>{
  const layers=Profile.descriptors().map(layer);
  const viewer={gl:{bindBuffer(){},bufferSubData(){}}};
  for(const dir of [-1,1])for(const t of [.185,.22,.244,.285,.322,.392,.416,.425,.446,.46,.5,.6,.77,1])
    for(const y of [-1,0,1])for(const jaw of [0,1])for(const roll of [-.43,.43]){
      const p=pose(t*dir,y,jaw,roll);
      for(const l of layers){
        Profile.deform(viewer,l,{sidePose:p,time:.4,pHair:1,s:{hairBackY:{x:.1},hairFrontX:{x:-.1}}});
        if(!l.opacity)continue;
        const pos=l.mesh.deformedPos,stride=(l.cols+1)*2;
        assert.ok(pos.every(Number.isFinite));
        assert.equal(l.flipProfile,dir===1);
        const area=(a,b,c)=>(pos[b]-pos[a])*(pos[c+1]-pos[a+1])-(pos[b+1]-pos[a+1])*(pos[c]-pos[a]);
        for(let i=0;i<l.cols;i++)for(let j=0;j<l.rows;j++){
          const k=j*stride+2*i;
          if(area(k,k+2,k+stride)<=0||area(k+stride+2,k+stride,k+2)<=0)
            assert.fail(JSON.stringify({id:l.id,t,dir,y,jaw,roll,i,j}));
        }
      }
    }
});

test('every real scene has a floor in full and feet cameras and leaves the portrait lamp untouched',()=>{
  assert.deepEqual(Object.keys(Ground.sites).sort(),Object.keys(Scene.options).filter(id=>id!=='plain').sort());
  for(const id of Object.keys(Ground.sites)){
    assert.equal(Ground.illumination('full',id).length,3);
    assert.equal(Ground.illumination('feet',id).length,3);
    assert.ok(!Ground.illumination('portrait',id));
    for(const [w,h,c] of [[360,693,180],[390,844,195],[1280,770,821],[1580,660,831],[844,390,422],[2560,1080,1280]]){
      for(const detail of [false,true]){
        const feet=h*.892;
        const q=Ground.plate(id,w,h,c,feet,detail);
        assert.ok(q.w+q.left>=w&&q.h+q.top>=h&&q.top<=0);
        assert.ok(q.sourceY>.80&&q.sourceY<1);
        if(id==='classroom'){
          near((c-q.left)/q.w,q.anchor);
          assert.ok(q.anchor>.287&&q.anchor<.34);
        }else assert.ok(q.left<=0);
      }
    }
  }
  assert.ok(!Ground.illumination('full','plain'));
});
test('an extended arm does not move the reference plate and a lifted foot casts a softer footprint',()=>{
  const s=rigAt('full',390,780);
  const atRest=s.camera('full',true);
  s.gesture('stretch','L');
  tick(s,1/60,46);
  assert.deepEqual(s.camera('full',true),atRest);
  const foot=s.legs.sides[0],on=Ground.foot(foot);
  const off=Ground.foot({...foot,lift:225});
  const toe=Ground.foot({...foot,heelLift:40});
  assert.equal(on.y,foot.floor);
  assert.equal(on.y,off.y);
  assert.ok(off.opacity<on.opacity*.2&&off.rx>on.rx&&off.ry>on.ry);
  assert.ok(toe.opacity<on.opacity&&toe.rx<on.rx);
});

test('a slow turn through the front fringe has no abrupt exposure jump on either side',()=>{
  for(const dir of [-1,1]){
    const previous=new Map();
    for(let yaw=45;yaw<=52;yaw+=.25){
      const p=pose(dir*(yaw-27)/63);
      for(let d=5;d<=115;d+=5)for(let h=296;h<=378;h+=3){
        const pt=[];
        Profile.point(p,514+d*dir,h,pt,0);
        const a=Profile.visible(p.sweep,{id:'front_hair'},...pt);
        const b=Profile.visible(p.sweep,{profile:'cap'},...pt);
        const k=d*1000+h,prev=previous.get(k);
        if(prev)assert.ok(Math.max(Math.abs(a-prev[0]),Math.abs(b-prev[1]))<.2);
        assert.ok(1-(1-a)*(1-b)>.999);
        previous.set(k,[a,b]);
      }
    }
  }
});
