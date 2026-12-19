import {GESTURES} from '../conversation-director.mjs';
// Anchors are in the unprojected room illustration, never the avatar atlas.
const spots={
  atelier:{window:[.136,.338,.08,.238],telescope:[.278,.625,.057,.061],book:[.23,.709,.066,.026]},
  observatory:{moon:[.319,.146,.042,.054],telescope:[.192,.59,.087,.068]},
  rain_study:{window:[.134,.34,.079,.22],book:[.229,.709,.063,.032]},
  conservatory:{window:[.214,.45,.16,.23]}
};
const labels={window:'窗外',telescope:'望远镜',moon:'月亮',book:'桌上的书'};
const $=id=>document.getElementById(id);
const scene=()=>$('app').dataset.environment||'plain';
const rig=()=>window.avatar;
const revision=()=>(window.DailyPanel?.roomRevision||0)+localRevision;
let localRevision=0,activePerformance=null;
const slots={set_view:'views',set_facing:'facings',set_expression:'expressions',set_outfit:'outfits',
  change_scene:'scenes',set_light:'lights',play_gesture:'gestures'};
const head=name=>name==='nod'||name==='tilt';
const domList=(attr)=>Array.from(document.querySelectorAll?.('button[data-'+attr+']:not([hidden])')||[],b=>b.dataset[attr]);
function abilities(v){
  const s=v?.stage,daily=s?.daily,controls=window.DailyPanel;
  const catalog=window.DailyMotion?.catalog;
  return {
    views:daily?domList('view'):[],
    facings:daily&&s.stance?Object.keys(window.DailyStance?.directions||{}):[],
    expressions:daily?domList('expr'):[],
    outfits:daily?Object.keys(window.DailyWardrobe?.presets||{}):[],
    scenes:daily?Object.keys(window.DailyScenes?.options||{}):[],
    gestures:daily&&!s.quiet?GESTURES.filter(n=>!catalog||head(n)||Object.hasOwn(catalog,n)):[],
    lights:daily&&controls?['dusk','moon','candle','original','auto']:[]
  };
}
function stopCommand(v){
  if(v?.stage?.action?.source==='command')v.stage.stopGesture();
  if(v?.conversationGesture?.source==='command')v.conversationGesture=null;
}
export function cancelPerformance(){
  activePerformance?.abort();
  activePerformance=null;
  const v=rig();
  stopCommand(v);
  v?.releaseStageExpression?.();
}
export function roomState(){
  const v=rig(),s=v?.stage,p=s?.performance,action=v?.conversationGesture||s?.action;
  const mood=v?.conversation?.emotion;
  const preset=({neutral:'normal',happy:'joy',caring:'concerned'})[mood]||mood||'normal';
  return {scene:scene(),light:p?.light,objects:Object.keys(spots[scene()]||{}),revision:revision(),
    view:v?.cameraMode,viewLocked:!!s?.settings?.viewLocked,facing:s?.stance?.aim,mood,
    gestureSide:action?.side==='L'?'right':action?.side==='R'?'left':'auto',
    gestureProgress:action?.duration?Math.max(0,Math.min(100,Math.round(action.t*100/action.duration))):0,
    expression:v?.stageExpression?.name||(v?.activeExpr==='conversation'?preset:v?.activeExpr),
    gesture:action?.name||'none',outfit:s?.outfit,autoLight:!!p?.autoLight,quiet:!!s?.quiet,
    held:!!(action?.hold||v?.stageExpression?.hold),capabilities:abilities(v)};
}
export function project(rect,aspect,fit,pos,spot){
  const [u,v,rx,ry]=spot;
  let w=rect.width,h=rect.height;
  if(fit==='cover'){w=Math.max(w,h*aspect);h=w/aspect;}
  return {x:rect.left+(rect.width-w)*pos[0]+u*w,y:rect.top+(rect.height-h)*pos[1]+v*h,rx:w*rx,ry:h*ry};
}
export function target(name){
  const img=$('daily-environment').lastElementChild,spot=spots[scene()]?.[name];
  if(!img?.naturalWidth||!Array.isArray(spot))return;
  const css=getComputedStyle(img);
  return project(img.getBoundingClientRect(),img.naturalWidth/img.naturalHeight,css.objectFit,
    css.objectPosition.split(' ').map(x=>parseFloat(x)/100),spot);
}
function focus(name){
  const pos=target(name),v=rig();
  if(!pos||v.contact||v.pointer.leftDown||v.stage?.quiet)return false;
  const {u,v:y}=v.screenToCharUV(pos.x,pos.y);
  const limit=x=>Math.min(1,Math.max(-1,x));
  v.roomInterest={x:limit((u-.5)*4),y:limit((.31-y)*3),start:performance.now()};
  if(name==='window'&&v.stage.performance?.autoLight){
    const light=[(u*1024-512)/625,(y*1536-715)/1060];
    v.stage.performance.lightTarget=light;
    setTimeout(()=>{if(v.stage.performance?.lightTarget===light)v.stage.performance.lightTarget=null;},1600);
  }
  if(name==='telescope'&&v.cameraMode==='full'&&!v.stage.action)
    v.stage.gesture('present',u<.5?'L':'R','conversation');
  localRevision++;
  return true;
}
export function mountRoom(){
  const canvas=$('gl-canvas'),holder=$('room-objects');
  let press=null;
  // A direct manipulation wins even when Pi is still deciding, before an
  // actual command exists. Never synthesize DOM clicks from an agent.
  function manual(){
    localRevision++;
    cancelPerformance();
  }
  window.addEventListener('avatar-manual-control',manual);
  window.addEventListener('avatar-loaded',manual);
  document.addEventListener('click',e=>{
    if(e.target.closest('button[data-view],button[data-facing],button[data-gesture],button[data-scene],button[data-lamp],button[data-object],button[data-cue],button[data-outfit],#stop-gesture,#daily-reset,#btn-reset-view'))manual();
  },true);
  document.addEventListener('change',e=>{
    if(e.target.closest('#stage-reduced,#match-scene,#daily-viewLocked,#daily-hold,#daily-slots,#base-only,#fit-check'))manual();
  },true);
  canvas.addEventListener('pointerdown',manual,{capture:true,passive:true});
  canvas.addEventListener('wheel',manual,{passive:true});

  function refresh(){
    rig().roomInterest=null;
    holder.replaceChildren(...roomState().objects.map(name=>{
      const button=document.createElement('button');
      button.type='button';button.textContent='看向'+labels[name];button.dataset.object=name;
      button.onclick=()=>{if(focus(name))window.DailyDrawer?.closeIfCompact();};
      return button;
    }));
  }
  new MutationObserver(refresh).observe($('app'),{attributes:true,attributeFilter:['data-environment']});
  refresh();
  canvas.addEventListener('pointerdown',e=>{
    press=null;
    if(e.button!==0||rig().contact||rig().pointer.dragMode!=='move_char')return;
    for(const key of roomState().objects){
      const p=target(key);
      if(!p||Math.hypot((e.clientX-p.x)/p.rx,(e.clientY-p.y)/p.ry)>1)continue;
      press={id:e.pointerId,x:e.clientX,y:e.clientY,key,room:scene()};break;
    }
  });
  canvas.addEventListener('pointermove',e=>{
    if(press&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>6)press=null;
  });
  canvas.addEventListener('pointercancel',()=>{press=null;});
  canvas.addEventListener('pointerup',e=>{
    const p=press;press=null;
    if(p&&p.id===e.pointerId&&scene()===p.room)queueMicrotask(()=>focus(p.key));
  });
}

// Each request owns one set of controls. A promise resolves when the
// changed layer has been seen by the running renderer, not on dispatch.
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const fail=reason=>{throw Object.assign(Error(reason),{reason});};
function check(item,caps,nested=false){
  const {tool,target,expression,durationMs=0,side='auto',hold=false}=item||{};
  if(!Number.isInteger(durationMs)||durationMs<0||durationMs>20000||
     typeof hold!=='boolean'||!['left','right','auto'].includes(side))fail('invalid');
  if(tool==='play_sequence'){
    if(nested||!Array.isArray(item.steps)||!item.steps.length||item.steps.length>8)fail('invalid');
    for(const child of item.steps)check(child,caps,true);
  }else if(tool==='set_expression'&&target==='all'){
    if(nested||!caps.expressions.length)fail('invalid');
  }else if(tool==='focus_object'){
    if(!Object.hasOwn(labels,target))fail('unsupported');
  }else if(!['release_expression','stop_performance'].includes(tool)){
    if(!Object.hasOwn(slots,tool)||!caps[slots[tool]].includes(target))fail('unsupported');
    if(expression&&expression!=='none'&&!caps.expressions.includes(expression))fail('unsupported');
  }
}

class PerformanceRun{
  constructor(signal){
    this.signal=signal;
    this.v=rig();
    this.stage=this.v?.stage;
    this.epoch=revision();
    this.deadline=performance.now()+22000;
    this.controller=new AbortController();
  }
  ensure(){
    if(this.signal?.aborted||this.controller.signal.aborted)fail('interrupted');
    if(this.epoch!==revision()||this.v!==rig()||this.stage!==this.v?.stage)fail('stale');
    if(performance.now()>this.deadline)fail('timeout');
  }
  async wait(test,timeout=2400){
    const limit=performance.now()+timeout;
    for(;;){
      this.ensure();
      if(test())return;
      if(performance.now()>limit)fail('not_visible');
      await delay(26);
    }
  }
  async shown(test,ms=75){
    const v=this.v,start=v.time,began=performance.now();
    await this.wait(()=>test()&&(!v.canvas||(v.time>start&&performance.now()-began>=ms)),3600);
  }
  async view(name){
    const v=this.v;
    if(this.stage.settings?.viewLocked){
      if(v.cameraMode!==name)fail('view_locked');
      return;
    }
    v.applyCameraMode(name);
    await this.shown(()=>v.cameraMode===name&&['x','y','zoom'].every(k=>Math.abs(v.cam[k]-v.camTarget[k])<.03));
  }
  async faceInFrame(){
    if(['feet','hands','fabric'].includes(this.v.cameraMode))await this.view('bust');
  }
  async scene(name){
    const ready=name==='plain';
    if(!ready){
      const img=new Image();
      img.src='assets/asuna/daily/scenes/'+(window.DailyScenes.options[name].file||'bg_'+name+'.webp');
      let decoded;
      img.decode().then(()=>{decoded=true;},()=>{decoded=false;});
      await this.wait(()=>decoded!==undefined,3200);
      if(!decoded)fail('load_failed');
    }
    window.DailyPanel.selectScene(name);
    this.epoch=revision();
    await this.shown(()=>scene()===name&&this.stage.performance.scene===name&&
      (ready||$('daily-environment').lastElementChild?.naturalWidth>0),ready?50:360);
  }
  async expression(name,hold,ms,sequence){
    const v=this.v;
    await this.faceInFrame();
    if(!v.showStageExpression(name,hold))fail('unsupported');
    const current=v.stageExpression;
    await this.shown(()=>current===v.stageExpression&&v.activeExpr===name,225);
    if(sequence){
      const end=performance.now()+ms;
      await this.wait(()=>performance.now()>=end,ms+250);
      if(!hold&&v.stageExpression===current)v.releaseStageExpression();
    }else if(!hold||ms){
      setTimeout(()=>{if(v.stageExpression===current)v.releaseStageExpression();},ms||2600);
    }
  }
  async gesture(item,sequence){
    const {target:name,side,expression,hold,durationMs:ms=0}=item;
    const v=this.v,s=this.stage;
    const paired=expression&&expression!=='none';
    if(s.quiet)fail('quiet');
    if(v.contact||v.pointer?.leftDown||s.motion?.active||s.performance?.cue||
       s.action&&!['command','conversation','idle'].includes(s.action.source))fail('busy');
    if(head(name))await this.faceInFrame();
    else if(paired&&window.DailyMotion?.catalog[name]?.group==='feet'&&v.cameraMode==='feet')await this.view('full');
    else {
      if(paired)await this.faceInFrame();
      if(v.frameStageGesture?.(name)===false)fail('view_locked');
    }
    if(!head(name)&&v.canvas)await this.shown(()=>Math.abs(v.cam.zoom-v.camTarget.zoom)<.045,20);
    this.ensure();
    if(v.contact||v.pointer?.leftDown||s.action&&!['command','conversation','idle'].includes(s.action.source))fail('busy');
    stopCommand(v);
    if(s.action?.source==='conversation')s.stopGesture();
    v.conversationGesture=null;
    const actual=side==='right'?'L':side==='left'?'R':s.settings?.side||'R';
    const timed=ms>0;
    if(!v.playConversationGesture(name,.76,1.25,0,null,{side:actual,hold:hold||timed}))fail('busy');
    const current=head(name)?v.conversationGesture:s.action;
    if(!current&&!v.canvas)return;
    if(!current)fail('not_visible');
    if(paired&&!v.showStageExpression(expression,hold))fail('unsupported');
    const face=paired&&v.stageExpression;
    const still=()=>current===(head(name)?v.conversationGesture:s.action);
    const release=()=>{
      current.hold=false;
      if(face&&v.stageExpression===face)v.releaseStageExpression();
    };
    await this.wait(()=>{
      if(!still())fail('interrupted');
      return head(name)?current.t>.25:current.weight>.8&&current.side===actual;
    },3400);
    if(sequence){
      if(timed||hold){
        const end=performance.now()+(ms||850);
        await this.wait(()=>performance.now()>=end,ms+1100);
        if(!still())fail('interrupted');
        if(hold&&!ms)return;
        current.hold=false;
      }
      await this.wait(()=>!still(),Math.max(3800,2300*current.duration));
      if(face&&v.stageExpression===face)v.releaseStageExpression();
    }else if(timed||paired&&!hold){
      setTimeout(release,ms||current.duration*1000);
    }
  }
  async step(item,sequence){
    const {tool,target:name}=item;
    const v=this.v,s=this.stage,p=window.DailyPanel;
    this.ensure();
    switch(tool){
      case 'set_view': return this.view(name);
      case 'set_facing':
        await this.faceInFrame();
        p.facing(name);
        return this.shown(()=>s.stance.aim===name&&Math.abs(s.stance.yaw-window.DailyStance.directions[name])<2);
      case 'set_expression':
        return this.expression(name,item.hold,item.durationMs||(sequence?750:0),sequence);
      case 'release_expression':
        v.releaseStageExpression();
        return this.shown(()=>!v.stageExpression);
      case 'stop_performance':
        stopCommand(v);
        if(s.action?.source==='conversation')s.stopGesture();
        v.conversationGesture=null;v.releaseStageExpression();
        return this.shown(()=>!s.action&&!v.stageExpression);
      case 'play_gesture':return this.gesture(item,sequence);
      case 'change_scene':return this.scene(name);
      case 'set_light':
        if(name==='auto')p.matchScene(true);else p.lamp(name);
        this.epoch=revision();
        return this.shown(()=>name==='auto'?s.performance.autoLight:s.performance.light===name);
      case 'focus_object':
        if(!focus(name))fail('not_visible');
        this.epoch=revision();
        return this.shown(()=>!!v.roomInterest,155);
      case 'set_outfit':
        if(!['full','fabric','bust'].includes(v.cameraMode))await this.view('full');
        window.DailyFitting?.reset();
        if(!s.equip(name))fail('load_failed');
        return this.shown(()=>s.outfit===name&&s.drawList?.length>0,160);
      default: fail('unsupported');
    }
  }
}

export async function applyTool(item,snapshot,signal,onProgress){
  let done=0;
  const result=(ok,reason,status='completed')=>({ok,reason,status:ok?status:'rejected',completedSteps:done,...roomState()});
  if(signal?.aborted||revision()!==snapshot.revision||scene()!==snapshot.scene)return result(false,'stale');
  if(item.tool==='read_scene')return result(true);
  const caps=abilities(rig());
  const all=item.tool==='set_expression'&&item.target==='all';
  const sequence=all||item.tool==='play_sequence';
  let run;
  try{
    if(!rig()?.stage?.daily)fail('unsupported');
    if(rig().stage.quiet&&(sequence||item.tool==='play_gesture'))fail('quiet');
    check(item,caps);
    if(activePerformance)cancelPerformance();
    run=new PerformanceRun(signal);
    activePerformance=run.controller;
    const steps=all?caps.expressions.map(target=>({tool:'set_expression',target,durationMs:525})):
      sequence?item.steps:[item];
    for(const step of steps){
      run.ensure();
      if(sequence)onProgress?.({step:done+1,total:steps.length,tool:step.tool,target:step.target});
      await run.step(step,sequence);
      run.ensure();
      done++;
    }
    return result(true,undefined,!sequence&&['play_gesture','set_expression'].includes(item.tool)?'visible':'completed');
  }catch(e){
    if(run&&activePerformance===run.controller)cancelPerformance();
    return result(false,e.reason||'invalid');
  }finally{
    if(run&&activePerformance===run.controller)activePerformance=null;
  }
}
