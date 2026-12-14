import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
export const require=createRequire(import.meta.url);
const load=name=>require('../viewer/'+name);
const saved=new Map();
Object.assign(globalThis,{
  window:globalThis,location:{search:''},innerWidth:1460,CHARACTERS:[],
  matchMedia:()=>({matches:false}),document:{body:{dataset:{}},querySelectorAll:()=>[]},
  localStorage:{getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v)},
  ArmRig:load('arm-rig'),LegRig:load('leg-rig'),DailyMotion:load('daily/motion'),
  DailyStance:load('daily/stance'),DailyShoulder:load('daily/shoulder'),
  DailyPerformance:load('daily/performance'),DailyDigits:load('daily/digits'),DailyTailoring:load('daily/tailoring'),DailyPressure:load('daily/pressure'),ArmControl:load('daily/arm-control'),DailyGait:load('daily/locomotion')
});
for(const file of ['asuna','assets/asuna/stage/parts','assets/asuna/daily/bindings','assets/asuna/daily/patterns',
   'daily/footwear','daily/forms','daily/wardrobe','stage-rig'])load(file);
export const fitting=load('daily/fitting');
export const ids=['L','R'];
export function rigAt(mode='full',width=763,height=921){
  const viewer={currentChar:CHARACTERS[0],rigOptions:{cloth:true,touch:true},cameraMode:mode,camTarget:{},
    canvas:{clientHeight:height,clientWidth:width}};
  const layers=AsunaStageRig.layers(CHARACTERS[0].layers).map(l=>({...l,visible:l.visible!==false}));
  viewer.layers=layers;
  const s=viewer.stage=new AsunaStageRig(viewer,AsunaStageRig.descriptors(layers));
  s.quiet=true;s.settings.idle=false;
  s.clock=0;
  return s;
}
export function tick(s,dt=1/60,count=1,contact=null){
  let state;
  for(let i=0;i<count;i++){
    s.advance(dt);s.clock+=dt;
    const q=s.look(),weight=q?.w||0;
    state={time:s.clock,waistZ:0,waistX:0,bodyX:(q?.bx||0)*weight/15,bodyZ:(q?.bz||0)*weight*Math.PI/180,
      breath:0,bounceY:0,pCloth:.31,smile:0,blush:0,browLiftL:0,browLiftR:0,eyeL:1,eyeR:1,contact};
    s.step(dt,state);
  }
  return state;
}
export const dist=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
export const near=(a,b,epsilon=1e-5)=>assert.ok(Math.abs(a-b)<epsilon,String(a)+' differs from '+b);
export const arc=a=>Math.atan2(Math.sin(a),Math.cos(a));
export const press=(s,part,side='L')=>{
  const arm=s.arms[side],leg=s.legs.sides[side==='L'?0:1];
  const point=({shoulder:arm.S,elbow:arm.E,wrist:arm.W,hand:arm.palm,thigh:leg.H,knee:leg.K,shin:leg.K,shoe:leg.A})[part]||[512,1060];
  const c={part,side,grabU:point[0]/1024,grabV:point[1]/1536,phase:'drag',dx:0,dy:0,weight:1,elapsed:.15,kind:'drag'};
  s.press(c);
  return c;
};
