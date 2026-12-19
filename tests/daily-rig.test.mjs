import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {rigAt,tick,dist,near,arc,ids,press,fitting,require} from './daily-harness.mjs';
import {GESTURES,normalizeSegments,ConversationDirector} from '../viewer/conversation-director.mjs';

const rad=Math.PI/180;
const parts=DailyArt.parts,catalog=DailyMotion.catalog;
const names=Object.keys(catalog);
const figure=gear=>{const s=rigAt();s.equip(gear,false);tick(s,1/60,45);return s;};
const enforce=(s,trace)=>{
  for(const arm of Object.values(s.arms)){
    near(dist(arm.S,arm.E),arm.length[0]);
    near(dist(arm.E,arm.W),arm.length[1]);
    assert.ok(arm.shoulderAngle>=-23*rad-1e-9&&arm.shoulderAngle<=139*rad+1e-9,trace);
    assert.ok(arm.bend<=142*rad+.0001,trace+' elbow '+arm.bend);
    assert.ok(Math.abs(arm.wristAngle)<=34*rad+.0001,trace);
    assert.ok(Math.abs(arm.drape)<=1.641);
    assert.ok(s.byId['hand_'+arm.side+'_'+arm.shape],trace+' missing hand '+arm.shape);
    assert.ok([...arm.plate,...arm.fore,...arm.cap,...arm.W,...arm.hand].every(Number.isFinite),trace);
  }
  for(const leg of s.legs.sides){
    near(dist(leg.H,leg.K),LegRig.fit.upper);
    near(dist(leg.K,leg.A),LegRig.fit.lower);
    assert.ok([...leg.heel,...leg.ball,...leg.toe,...leg.knee,...leg.shin,...leg.thigh].every(Number.isFinite),trace);
    assert.ok(Math.max(leg.heel[1],leg.ball[1],leg.toe[1])<=leg.floor+.0001);
    if(leg.plant)near(Math.max(leg.heel[1],leg.ball[1],leg.toe[1]),leg.floor);
  }
  assert.ok(s.legs.sides.some(l=>l.plant),trace+' both feet airborne');
};
test('registered sheets, exact pixel hashes, both palms and all cut patterns',()=>{
  assert.deepEqual(DailyArt,require('../source/asuna_daily/bindings.json'));
  assert.equal(Object.keys(parts).length,102);
  for(const [key,entry] of Object.entries(parts)){
    const bytes=readFileSync(new URL('../viewer/assets/asuna/daily/'+key+'.png',import.meta.url));
    assert.equal(createHash('sha256').update(bytes).digest('hex'),entry.hash,key);
    assert.equal(bytes.readUInt32BE(16),entry.w);assert.equal(bytes.readUInt32BE(20),entry.h);
  }
  assert.equal(Object.keys(DailyPatterns).length,79);
  const s=figure('knight');
  for(const [key,m] of Object.entries(DailyPatterns)){
    assert.ok([...s.viewer.layers,...s.extras].some(l=>l.src===m.src),key);
    const buf=readFileSync(new URL('../viewer/'+m.src,import.meta.url));
    assert.equal(fitting.inspectPNG(key,new Uint8Array(buf).buffer),m);
  }
  for(const side of ids){
    assert.equal(s.extras.filter(e=>e.slot==='hand'&&e.side===side).length,24);
    // Atlas open is the subject's right palm with the thumb on image right.
    assert.equal(AsunaStageParts.parts['hand_'+side+'_open'].flip,side==='R');
    assert.equal(AsunaStageParts.parts['hand_'+side+'_back'].flip,side==='L');
    for(const [,,shape,anatomy] of DailyArt.handSpecs){
      const entry=s.byId['hand_'+side+'_'+shape];
      assert.equal(entry.mirror,anatomy===side?-1:1,side+shape);
      assert.ok(entry.meta.origin[1]>entry.meta.h*.79);
    }
  }
});
test('every daily gesture runs on either side with a real palm and fixed-length limbs',()=>{
  assert.deepEqual(['hand','body','feet'].map(k=>Object.values(catalog).filter(m=>m.group===k).length),[10,10,10]);
  for(const side of ids){
    const s=figure('knight');
    for(const [index,name] of names.entries()){
      assert.equal(s.gesture(name,side),true);
      const rate=index%3===0?30:index%3===1?60:165,dt=1/rate;
      const set=['knight','sport','sailor'][index%3];s.equip(set,false);
      let maxLift=0;
      for(let i=0;i<(catalog[name].duration+.25)*rate;i++){
        const eyes=tick(s,dt);
        maxLift=Math.max(maxLift,...s.legs.sides.map(l=>l.lift));
        assert.ok([eyes.eyeL,eyes.eyeR,eyes.smile,eyes.blush].every(Number.isFinite));
        enforce(s,side+name);
        if(i%10===0){
          const order=s.order(s.viewer.layers);
          assert.ok(order.every(Boolean),name);
          assert.equal(order.filter(e=>e.slot==='hand').length,2);
          assert.equal(order.filter(e=>e.role==='shoe').length,2);
        }
      }
      assert.equal(s.action,null);
      if(['walk','backstep','forward','ankle','knee','step','tap'].includes(name))assert.ok(maxLift>43,name);
      tick(s,dt,rate);
      for(const leg of s.legs.sides){
        near(leg.world[0],LegRig.CX+leg.sign*.12*LegRig.SPAN,.1);
        near(leg.lift,0);
      }
    }
  }
});
test('continuous circles over the head, reversal and mid-gesture interruptions cannot spin the shoulder',()=>{
  for(const side of ids)for(const part of ['shoulder','upper','forearm','hand','wrist','elbow']){
    const s=figure('sailor'),dt=1/90;
    s.gesture('salute',side);tick(s,dt,70);
    const c=press(s,part,side),a=s.arms[side],sign=a.sign;
    for(let i=0;i<=300;i++){
      const phase=Math.PI*2*(i<=150?i:300-i)/83;
      const r=part==='shoulder'?375:820;
      c.dx=(a.S[0]+sign*r*Math.sin(phase))/1024-c.grabU;
      c.dy=(a.S[1]+r*Math.cos(phase))/1536-c.grabV;
      const [start,beta,prior]=[a.shoulderAngle,a.beta,a.control.q.slice()];
      tick(s,dt,1,c);
      assert.ok(Math.abs(a.shoulderAngle-start)<=7.1*dt+.00001);
      assert.ok(Math.abs(arc(prior[1]-a.control.q[1]))<=9.6*dt+.00001,JSON.stringify({i,part,side,beta,b2:a.beta,prior,q:a.control.q}));
      enforce(s,side+part);
    }
    assert.equal(s.action,null);s.release(c,true);tick(s,dt,104);
    near(a.shoulderAngle,a.rest[0],.055);
    assert.equal(a.shape,'hang');assert.equal(a.grip,null);
  }
});
test('arm animation keeps custom hold until released, yields to hand drag and protects manual poses',()=>{
  const s=figure('sport');s.settings.hold=true;
  assert.ok(!s.gesture('__proto__','L'));
  assert.ok(s.gesture('peace','L'));tick(s,1/30,150);
  near(s.action.t,catalog.peace.duration*.5);
  assert.equal(s.arms.L.shape,'peace');assert.equal(s.arms.R.shape,'hang');
  assert.equal(s.gesture('wave','R','conversation'),false);
  s.settings.hold=false;tick(s,1/30,68);assert.equal(s.action,null);
  s.gesture('shift','L','idle');assert.ok(s.gesture('thumb','L','conversation'));
  const c=press(s,'wrist','R');c.dx=.32;c.dy=-.57;tick(s,1/60,60,c);
  assert.equal(s.action.name,'thumb');assert.equal(s.arms.L.shape,'thumb');
  s.release(c,false);tick(s,1/60,100);
  assert.equal(s.action,null);
  assert.ok(s.gesture('thumb','R','conversation'));
  const same=press(s,'wrist','R');same.dx=.32;same.dy=-.57;tick(s,1/60,60,same);
  assert.equal(s.action,null);s.release(same,false);tick(s,1/60,60);
  assert.equal(s.arms.R.drag,0);
});
test('leg drags keep the support foot planted and let go without a floor jump',()=>{
  for(const side of ids)for(const part of ['thigh','knee','shin','shoe']){
    const s=figure('knight'),c=press(s,part,side),m=side==='L'?0:1;
    const lead=s.legs.sides[m],support=s.legs.sides[1-m],anchor=[...support.world];
    for(let i=0;i<130;i++){
      c.dx=Math.cos(i*.09)*1.3;c.dy=-Math.sin(i*.03);
      tick(s,1/60,1,c);enforce(s,part);
      assert.equal(support.plant,true);near(dist(support.world,anchor),0);
      assert.ok(lead.lift<=342);
    }
    c.dy=-1;tick(s,1/60,24,c);
    assert.ok(lead.lift>330);
    const ankle=[...lead.world];s.release(c,false);tick(s,1/60);
    assert.ok(dist(ankle,lead.world)<8);
    tick(s,1/60,100);assert.equal(lead.plant,true);near(lead.world[0],LegRig.CX+lead.sign*.12*LegRig.SPAN,.1);
  }
});
test('waist pull turns first, foot targets update during swing, second foot follows and stops',()=>{
  for(const side of ids)for(const rate of [30,60,165]){
    const s=figure('sport'),c=press(s,'belt',side),dir=side==='R'?1:-1;
    const m=dir===1?1:0,lead=s.legs.sides[m],support=s.legs.sides[1-m];
    const anchor=lead.world[0],other=support.world[0],dt=1/rate;
    c.dx=dir*.054;tick(s,dt,Math.round(rate*.10),c);
    assert.ok(dir*s.look().x>3);assert.ok(s.shift[0]*dir>7);
    near(lead.world[0],anchor);near(support.world[0],other);
    const swings=[];
    for(let i=0;i<Math.ceil(1.73*rate);i++){
      c.dx=dir*Math.min(.257,.054+i*dt*.86);tick(s,dt,1,c);enforce(s,'torso');
      const up=s.legs.sides.find(l=>l.lift>9);
      if(up&&swings.at(-1)!==up.id)swings.push(up.id);
    }
    assert.deepEqual(swings,[side,side==='R'?'L':'R']);
    s.release(c,false);tick(s,dt,rate);
    near(lead.world[0]-anchor,dir*.257*1024*.94,8);
    near(support.world[0]-other,lead.world[0]-anchor,.1);
    near(s.shift[0],lead.world[0]-anchor,.25);
    assert.equal(s.locomotion.track,null);
  }
});

test('a grip never accumulates a full turn in body space, including reverse circles through the head',()=>{
  for(const side of ids)for(const direction of [-1,1]){
    const s=figure('knight'),a=s.arms[side],c=press(s,'hand',side);
    let wrist=a.control.q[1],max=wrist,min=wrist,total=a.shoulderAngle;
    for(let i=0;i<361;i++){
      const angle=i*direction*Math.PI/45;
      c.dx=(a.art.shoulder[0]+a.sign*Math.sin(angle)*520)/1024-c.grabU;
      c.dy=(a.art.shoulder[1]+Math.cos(angle)*520)/1536-c.grabV;
      tick(s,1/60,2,c);
      wrist+=arc(a.control.q[1]-wrist);
      total+=arc(a.shoulderAngle-total);
      min=Math.min(min,wrist);max=Math.max(max,wrist);
      assert.ok(Math.abs(total)<140*rad);
      assert.ok(max-min<348*rad,'unwrapped forearm path '+(max-min)/rad);
      assert.ok(a.handDepth>=.56&&a.handDepth<=1.001);
    }
  }
});
test('taps and holds keep the selected anatomical side across arm and foot bindings',()=>{
  const s=figure('sailor');
  for(const [part,kind,expected] of [
    ['hand','tap','wave'],['hand','hold','promise'],['wrist','hold','thumb'],
    ['knee','tap','knee'],['shoe','tap','tap'],['shoe','hold','ankle'],
    ['shoulder','tap','salute'],['waist','hold','hip'],['sideHair','tap','braid'],
    ['hem','tap','bow'],['shin','hold','backstep']
  ])for(const side of ids){
    const c=press(s,part,side);c.kind=kind;c.phase='release';s.release(c,false);
    assert.equal(s.action.name,expected);assert.equal(s.action.side,side);
    tick(s,1/60,28);s.stopGesture();
  }
  s.viewer.rigOptions.touch=false;
  const c=press(s,'hand');c.kind='tap';s.release(c,false);
  assert.equal(s.action,null);
});
test('cuff pinch follows the moving opposite wrist and both guide directions',()=>{
  for(const side of ids){
    const s=figure('knight');s.gesture('sleeve',side);
    const src=s.arms[side],helper=s.arms[side==='L'?'R':'L'];
    const err=[];
    for(let i=0;i<140;i++){
      tick(s,1/60);
      if(!s.action||s.action.t/s.action.duration<.394||s.action.t/s.action.duration>.617)continue;
      const g=helper.gamma,h=helper.sign;
      const x=helper.W[0]+h*65*Math.cos(g)+114*Math.sin(g);
      const y=helper.W[1]-h*65*Math.sin(g)+114*Math.cos(g);
      const dx=x-src.W[0],dy=y-src.W[1];
      const along=-(dx*src.f[0]+dy*src.f[1])/src.fScale**2;
      const offset=Math.hypot(dx+src.f[0]*along,dy+src.f[1]*along);
      err.push(offset);
      assert.ok(along>=-18&&along<93,side+' pinch below cuff '+along);
    }
    assert.ok(err.length>38);assert.ok(Math.max(...err)<33,side+' error '+Math.max(...err));
  }
});
test('independent body, clothes and equipment passes exist for every full combination',()=>{
  const s=figure('knight');
  const slots=Object.values(DailyWardrobe.slots).map(row=>Object.keys(row[1]));
  let combinations=0;
  for(const top of slots[0])for(const sleeves of slots[1])for(const lower of slots[2])
  for(const socks of slots[3])for(const shoes of slots[4])for(const cape of [true,false])for(const plates of [true,false]){
    const gear={top,sleeves,lower,socks,shoes,cape,plates};
    assert.ok(s.equip(gear,false));
    const order=s.order(s.viewer.layers),visible=order.map(l=>l.id);
    assert.equal(new Set(visible).size,visible.length,'duplicate layer');
    for(const id of ['collar_bridge','cover'])assert.ok(visible.includes(id));
    const coat=top==='knight'?'body_base':top+'_top';
    assert.ok(visible.indexOf(coat)>visible.indexOf('collar_bridge'));
    assert.ok(visible.indexOf(lower==='knight'?'skirt_both':lower==='training'?'practice_shorts':lower+'_skirt')>visible.indexOf('cover'));
    for(const side of ids){
      const n=k=>visible.indexOf(k+'_'+side);
      for(const k of ['upper','lower','thigh','knee','shin','foot'])assert.ok(n('base_'+k)>=0);
      assert.ok(n('base_thigh')<n(socks==='knight'?'boot_thigh':'sock_'+socks));
      assert.ok(n('base_shin')<n(socks==='knight'?'shin':'sock_'+socks));
      assert.ok(n('base_foot')<n(shoes+'_front'));
      assert.equal(n('tail')!==-1,cape);
      assert.equal(visible.includes('shoulder_'+(side==='L'?'left':'right')),plates);
    }
    combinations++;
  }
  assert.equal(combinations,162624);
});
test('wear presets persist without changing bones; malformed files and paths never become URLs',()=>{
  const s=figure('sailor');
  const m=s.arms.R;
  assert.ok(s.equip('sport'));assert.deepEqual(s.gear,DailyWardrobe.read());
  assert.equal(s.equip({shoes:'unknown'}),false);assert.equal(s.equip({shoes:'constructor'}),false);
  assert.equal(m,s.arms.R);
  const file=readFileSync(new URL('../viewer/'+DailyPatterns.sport_top.src,import.meta.url));
  const png=new Uint8Array(file).buffer;
  assert.deepEqual(fitting.parseLook({version:1,wear:s.gear}),{wear:s.gear});
  const obj={version:2,wear:s.gear,name:'织物测试',pieces:{sport_top:fitting.serialize(png)}};
  const copy=fitting.parseLook(obj);assert.deepEqual(new Uint8Array(copy.pieces.sport_top),new Uint8Array(png));
  assert.throws(()=>fitting.parseLook({...obj,pieces:{'../sport_top':'data'}}));
  assert.throws(()=>fitting.parseLook({...obj,pieces:{sport_top:'file:///abc'}}));
  assert.throws(()=>fitting.inspectPNG('base_foot',png));
  assert.throws(()=>fitting.inspectPNG('knee',png));
  assert.throws(()=>fitting.plan(['sailor_top','sport_top'],s.gear));
  assert.throws(()=>fitting.plan(['__proto__'],s.gear));
  assert.equal(fitting.plan(['sailor_upper','sailor_lower'],s.gear).sleeves,'sailor');
  assert.equal(fitting.plan(['sailor_lower','sailor_upper'],s.gear).sleeves,'sailor');
});
test('conversation accepts only the registered motions and two head gestures',()=>{
  assert.deepEqual(new Set(GESTURES),new Set(['nod','tilt',...names]));
  for(const name of names)assert.equal(normalizeSegments([{text:'好呀',gesture:name}])[0].gesture,name);
  assert.equal(normalizeSegments([{text:'嗯',gesture:'__proto__'}])[0].gesture,'none');
  const called=[],director=new ConversationDirector({setConversation(){},playConversationGesture(k){called.push(k);}},()=>10);
  for(const gesture of ['thumb','wave','heart'])director.beginSegment({gesture,emotion:'happy',intensity:.65,requested:gesture==='heart'});
  assert.deepEqual(called,['thumb','heart']);
});

test('training preview is nondestructive, keeps body chains and prevents hidden layers from capturing touches',()=>{
  const s=figure('sport'),before={...s.gear};
  s.baseOnly=true;
  const list=()=>s.order(s.viewer.layers).map(l=>l.id);
  const a=list();
  for(const key of ['collar_bridge','cover','base_foot_R','base_shin_L','base_thigh_R','practice_sock_L'])assert.ok(a.includes(key));
  for(const key of ['sport_top','sport_skirt','sport_upper_R','sport_lower_L','trainer_front_R','tail_L'])assert.ok(!a.includes(key));
  assert.deepEqual(s.gear,before);
  s.equip('knight',false);assert.equal(s.baseOnly,false);
  s.hiddenParts=new Set(['boot_front_L','boot_front_R','base_thigh_L']);
  assert.ok(list().includes('practice_sock_L'));assert.ok(!list().includes('base_thigh_L'));
  s.hiddenParts.clear();assert.ok(list().includes('boot_front_R'));
});
test('holding calf raise and walking captures the intended supporting pose',()=>{
  const s=figure('sailor');s.settings.hold=true;
  s.gesture('heel','R');tick(s,1/60,235);
  assert.ok(s.legs.sides.every(l=>l.plant&&l.heelLift>34));
  s.gesture('walk','L');tick(s,1/60,263);
  assert.ok(s.legs.sides.some(l=>l.plant)&&s.legs.sides.some(l=>l.lift>80));
});


test('hand follow-through is independent, two-sided, bounded, leaves wrist fixed and keeps mesh winding',()=>{
  const s=figure('sailor');
  assert.equal(Object.keys(DailyDigits.joints).length,21);
  for(const side of ids){
    const arm=s.arms[side];
    arm.digits=undefined;arm.gamma=0;arm.spread=.88;arm.fingers=.25;
    const neutral=()=>DailyDigits.follow(arm,1/60,s,0);
    neutral();
    for(let i=0;i<8;i++){arm.gamma+=.15;neutral();}
    assert.notEqual(arm.digits.angles[0],arm.digits.angles[4]);
    const shapes=s.extras.filter(l=>l.slot==='hand'&&l.side===side);
    for(const l of shapes){
      const data=[],cols=l.cols,rows=l.rows;
      for(let r=0;r<=rows;r++)for(let c=0;c<=cols;c++)data.push(c/cols,r/rows);
      l.mesh={baseUV:Float32Array.from(data)};
      for(const direction of [-1,1]){
        arm.digits.angles.fill(.095*direction);arm.digits.curls.fill(.064);
        const d=DailyDigits.offsets(l,arm);
        if(!DailyDigits.joints[l.pose]){assert.equal(d,null);continue;}
        assert.ok(d.some(v=>Math.abs(v)>.1),l.id);
        const m=l.meta,w=m.w*m.scale,h=m.h*m.scale, mirror=l.mirror||1;
        assert.ok(d.every(Number.isFinite));
        const index=(r,c)=>2*(r*(cols+1)+c);
        const p=(r,c)=>{const k=index(r,c);return [c*w/cols+mirror*d[k],r*h/rows+d[k+1]];};
        for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){
          const k=index(r,c);
          if(r/rows>.765)assert.equal(Math.abs(d[k])+Math.abs(d[k+1]),0);
          const a=p(r,c),b=p(r,c+1),u=p(r+1,c),q=p(r+1,c+1);
          const area=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
          const margin=w*h/(cols*rows)*.15;
          assert.ok(area(a,b,u)>margin&&area(q,u,b)>margin,[l.id,direction,r,c,area(a,b,u),area(q,u,b),margin].join('/'));
        }
      }
    }
    arm.fingers=arm.spread;
    for(let i=0;i<76;i++)neutral();
    assert.ok(arm.digits.angles.every(a=>Math.abs(a)<1e-6));
  }
});
