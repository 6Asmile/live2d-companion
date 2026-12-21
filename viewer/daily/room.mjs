import {groupSteps} from './plan.mjs';
import {GESTURES} from '../conversation-director.mjs';
// These hit areas use the original plate's UV coordinates. The same
// catalog is read by Pi when planning steps in a not-yet-visible scene.
import spots from './scene-catalog.json' with {type:'json'};
import actions from './object-actions.json' with {type:'json'};
const handlers=new Map();
export function registerObject(name,operate,status){
  if(!Object.hasOwn(actions,name))throw new Error('Unknown scene object');
  handlers.set(name,{operate,status});
}
export function operations(sceneId){
  return Object.fromEntries(Object.keys(spots[sceneId]||{}).flatMap(name=>Object.entries(actions[name]||{})));
}
function objectFor(sceneId,op){
  return Object.keys(spots[sceneId]||{}).find(key=>Object.hasOwn(actions[key]||{},op));
}
const labels={window:'窗外',telescope:'望远镜',moon:'月亮',book:'桌上的书'};
const $=id=>document.getElementById(id);
const scene=()=>$('app').dataset.environment||'plain';
const rig=()=>window.avatar;
const revision=()=>(window.DailyPanel?.roomRevision||0)+localRevision;
let localRevision=0,activePerformance=null;
// Local revisions survive object spread by the agent but stay out of the
// JSON sent to the model. Moving a camera never claims an arm or a smile.
const controls=Symbol('manual control revisions');
const changed=Object.create(null);
const domains={
  set_accessory:'accessory',demonstrate:'gesture',follow_player:'player',vocal_control:'player',
  set_view:'view',set_expression:'expression',release_expression:'expression',
  set_facing:'facing',set_outfit:'outfit',play_gesture:'gesture',focus_object:'focus',use_object:'object',
  change_scene:'scene',set_light:'light'
};
function displaced(step,stamp){
  if(!stamp)return false;
  const drift=key=>changed[key]!==stamp[key];
  return drift(domains[step.tool])||step.tool==='play_gesture'&&
    step.expression&&step.expression!=='none'&&drift('expression');
}
const slots={set_accessory:'accessories',demonstrate:'demos',set_view:'views',set_facing:'facings',set_expression:'expressions',set_outfit:'outfits',
  change_scene:'scenes',set_light:'lights',play_gesture:'gestures'};
const head=name=>name==='nod'||name==='tilt';
const domList=(attr)=>Array.from(document.querySelectorAll?.('button[data-'+attr+']:not([hidden])')||[],b=>b.dataset[attr]);
function abilities(v){
  const s=v?.stage,daily=s?.daily,controls=window.DailyPanel;
  const catalog=window.DailyMotion?.catalog;
  return {
    accessories:daily&&!s.baseOnly&&controls?.accessory?['on','off']:[],
    demos:daily&&!s.quiet&&controls?.demonstrate?['hair','volume','posture',...(!s.baseOnly?['jewels']:[])]:[],
    player:!!(daily&&window.dailyPlayer),
    vocal:daily&&window.dailyPlayer?.vocal?.state||'empty',
    songPicks:daily&&window.dailyPlayer?.vocal?.picks||[],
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
  activePerformance?.withdraw();
  activePerformance=null;
  const v=rig();
  stopCommand(v);
  v?.releaseStageExpression?.();
}
export function roomState(){
  const v=rig(),s=v?.stage,p=s?.performance,action=v?.conversationGesture||s?.action;
  const mood=v?.conversation?.emotion;
  const preset=({neutral:'normal',happy:'joy',caring:'concerned'})[mood]||mood||'normal';
  const status={};
  for(const key of Object.keys(spots[scene()]||{}))Object.assign(status,handlers.get(key)?.status());
  const wardrobe={outfits:[],lining:[]},outfitNames={};
  const presets=window.DailyWardrobe?.presets||{};
  const display=domList('outfit');
  for(const key of display.length?display:Object.keys(presets)){
    const fit=presets[key];
    if(!fit)continue;
    wardrobe[fit.lining?'lining':'outfits'].push(key);
    outfitNames[key]=fit.label;
  }
  return {wardrobe,outfitNames,jewels:!!(s&&!s.baseOnly&&(p?.jewels??s.gear?.top==='celeste')),player:window.dailyPlayer?.state,[controls]:{...changed},...status,scene:scene(),light:p?.light,objects:Object.keys(spots[scene()]||{}),revision:revision(),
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
export function focus(name){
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
  function manual(scope){
    if(!scope){
      localRevision++;
      cancelPerformance();
      return;
    }
    changed[scope]=(changed[scope]||0)+1;
    if(scope==='scene')localRevision++;
    if(scope==='focus')rig().roomInterest=null;
    if(scope==='gesture')rig().conversationGesture=null;
  }
  window.addEventListener('avatar-manual-control',e=>manual(e.detail?.scope));
  window.addEventListener('avatar-loaded',()=>manual());
  const actions=[
    ['#daily-reset,[data-cue]',null],
    ['#song-allow,#song-load,#round-load,#vocal-play,#vocal-stop,#vocal-clear,#vocal-badge,#vocal-seek,#vocal-file,#vocal-cues,#song-render','player'],
    ['button[data-view],#btn-reset-view,#btn-camera-mode','view'],
    ['button[data-facing]','facing'],['button[data-gesture],#stop-gesture','gesture'],
    ['button[data-scene],#btn-bg','scene'],['button[data-lamp]','light'],
    ['#window-air,#through-lens,#detail-reading button,[data-detail=reading]','object'],
    ['button[data-object]','focus'],['button[data-outfit]','outfit']
  ];
  document.addEventListener('click',e=>{
    for(const [selector,scope] of actions)if(e.target.closest(selector)){manual(scope);break;}
  },true);
  document.addEventListener('change',e=>{
    if(e.target.closest('#stage-reduced'))manual();
    else if(e.target.closest('#daily-jewels'))manual('accessory');
    else if(e.target.closest('#match-scene'))manual('light');
    else if(e.target.closest('#daily-viewLocked'))manual('view');
    else if(e.target.closest('#daily-hold'))manual('gesture');
    else if(e.target.closest('#daily-slots,#base-only,#fit-check'))manual('outfit');
  },true);
  canvas.addEventListener('wheel',()=>manual('view'),{passive:true});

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
    const v=rig(),c=v.contact;
    if(e.button===2||v.pointer.dragMode==='move_char')manual('view');
    if(e.button!==0)return;
    if(c){
      if(['crown','cheek','head'].includes(c.part)){
        manual('facing');manual('focus');
      }
      return;
    }
    if(v.pointer.dragMode!=='move_char')return;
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
    if(p&&p.id===e.pointerId&&scene()===p.room)queueMicrotask(()=>{
      if(scene()!==p.room)return;
      focus(p.key);
      if(p.key==='book'&&rig()?.stage?.daily)window.DailyDrawer?.select('lighting','reading');
    });
  });
}

// Each request owns one set of controls. A promise resolves when the
// changed layer has been seen by the running renderer, not on dispatch.
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const fail=reason=>{throw Object.assign(Error(reason),{reason});};
// Preflight the entire sequence before changing a single visible layer.
// Each step sees the destination of its predecessor. At playback we check
// once more against the plate and controls that actually reached the screen.
function check(item,caps,state,nested=false){
  const {tool,target,expression,durationMs=0,side='auto',hold=false}=item||{};
  if(!Number.isInteger(durationMs)||durationMs<0||durationMs>20000||
     typeof hold!=='boolean'||!['left','right','auto'].includes(side))fail('invalid');
  if(durationMs&&tool!=='set_expression'&&tool!=='play_gesture')fail('invalid');
  state.total+=durationMs;
  if(state.total>22000)fail('invalid');
  if(tool==='play_sequence'){
    if(nested||!Array.isArray(item.steps)||!item.steps.length||item.steps.length>8)fail('invalid');
    for(const child of item.steps){
      state.step++;
      check(child,caps,state,true);
    }
    return;
  }
  if(tool==='set_expression'&&target==='all'){
    if(nested||!caps.expressions.length)fail('invalid');
  }else if(tool==='vocal_control'){
    if(nested||!(caps.vocal==='playing'?['pause','stop']:caps.vocal==='paused'?['play','stop']:caps.songPicks||[]).includes(target))fail('unsupported');
  }else if(tool==='follow_player'){
    if(nested||!caps.player||!['start','stop'].includes(target))fail('unsupported');
  }else if(tool==='use_object'){
    if(typeof target!=='string'||!handlers.has(objectFor(state.scene,target)))fail('unsupported');
  }else if(tool==='focus_object'){
    if(!Object.hasOwn(labels,target)||!Object.hasOwn(spots[state.scene]||{},target))fail('unsupported');
  }else if(!['release_expression','stop_performance'].includes(tool)){
    if(!Object.hasOwn(slots,tool)||!caps[slots[tool]].includes(target))fail('unsupported');
    if(expression&&expression!=='none'&&!caps.expressions.includes(expression))fail('unsupported');
  }
  if(displaced(item,state.stamp))fail('interrupted');
  if(tool==='change_scene')state.scene=target;
  const before=state.view;
  const gesture=tool==='play_gesture',paired=gesture&&expression&&expression!=='none';
  const face=tool==='set_expression'||tool==='set_facing'||gesture&&(paired||head(target));
  if(face&&['hands','feet','fabric'].includes(state.view))state.view='bust';
  if(tool==='set_view')state.view=target;
  if(tool==='set_outfit'&&!['bust','fabric','full'].includes(state.view))state.view='full';
  if(gesture&&!head(target)){
    const feet=window.DailyMotion?.catalog[target]?.group==='feet';
    if(feet&&!['feet','full'].includes(state.view)||!feet&&state.view==='feet')state.view='full';
    else if(!feet&&state.view==='portrait')state.view='bust';
  }
  if(item.footwork){
    const feet=id=>window.DailyMotion?.catalog?.[id]?.group==='feet';
    if(!gesture||feet(target)||head(target)||!caps.gestures.includes(item.footwork)||!feet(item.footwork))fail('invalid');
    state.view='full';
  }
  if(tool==='demonstrate'&&['hands','feet','fabric','portrait'].includes(state.view))state.view='bust';
  if(before!==state.view){
    if(state.locked)fail('view_locked');
    if(state.stamp&&state.stamp.view!==changed.view)fail('interrupted');
  }
}

class PerformanceRun{
  constructor(signal,steps,stamp){
    this.steps=steps;
    this.stamp=stamp;
    this.index=0;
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
    for(let i=this.index;i<this.steps.length;i++)if(displaced(this.steps[i],this.stamp))fail('interrupted');
    if(performance.now()>this.deadline)fail('timeout');
  }
  withdraw(){
    this.controller.abort();
    if(this.cue)window.DailyPanel.cancelCue(this.cue);
    // A late timer or an interrupted step may release only what it started.
    if(this.gestureOwner&&this.gestureOwner===this.stage.action)this.stage.stopGesture();
    if(this.gestureOwner&&this.gestureOwner===this.v.conversationGesture)this.v.conversationGesture=null;
    if(this.faceOwner&&this.faceOwner===this.v.stageExpression)this.v.releaseStageExpression();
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
    const current=this.faceOwner=v.stageExpression;
    await this.shown(()=>current===v.stageExpression&&v.activeExpr===name,225);
    if(sequence){
      const duration=ms||750,end=performance.now()+duration;
      await this.wait(()=>{
        if(v.stageExpression!==current)fail('interrupted');
        return performance.now()>=end;
      },duration+250);
      if(!hold||ms)v.releaseStageExpression();
      this.faceOwner=null;
    }else if(!hold||ms){
      setTimeout(()=>{if(v.stageExpression===current)v.releaseStageExpression();},ms||2600);
    }
  }
  async gesture(item,sequence){
    const {target:name,side,expression,hold,durationMs:ms=0}=item;
    const v=this.v,s=this.stage;
    const paired=expression&&expression!=='none';
    if(s.quiet)fail('quiet');
    const actual=side==='right'?'L':side==='left'?'R':s.settings?.side||'R';
    const busy=()=>((v.contact||v.pointer?.leftDown)&&!s.canShareContact?.(name,actual,v.contact))||
      s.motion?.active||s.performance?.cue||s.action&&!['command','conversation','idle'].includes(s.action.source);
    if(busy())fail('busy');
    if(item.footwork&&v.cameraMode!=='full')await this.view('full');
    if(head(name))await this.faceInFrame();
    else if(paired&&window.DailyMotion?.catalog[name]?.group==='feet'&&v.cameraMode==='feet')await this.view('full');
    else {
      if(paired)await this.faceInFrame();
      if(v.frameStageGesture?.(name)===false)fail('view_locked');
    }
    if(!head(name)&&v.canvas)await this.shown(()=>Math.abs(v.cam.zoom-v.camTarget.zoom)<.045,20);
    this.ensure();
    if(busy())fail('busy');
    stopCommand(v);
    if(s.action?.source==='conversation')s.stopGesture();
    v.conversationGesture=null;
    const timed=ms>0;
    if(!v.playConversationGesture(name,.76,1.25,0,null,{side:actual,hold:hold||timed}))fail('busy');
    const current=this.gestureOwner=head(name)?v.conversationGesture:s.action;
    if(!current&&!v.canvas)return;
    if(!current)fail('not_visible');
    if(item.footwork)current.footwork=item.footwork;
    if(paired&&!v.showStageExpression(expression,hold))fail('unsupported');
    const face=this.faceOwner=paired&&v.stageExpression;
    const still=()=>current===(head(name)?v.conversationGesture:s.action);
    const release=()=>{
      current.hold=false;
      if(face&&v.stageExpression===face)v.releaseStageExpression();
    };
    await this.wait(()=>{
      if(!still())fail('interrupted');
      if(item.footwork&&current.t/current.duration<.31)return false;
      if(paired&&face!==v.stageExpression)fail('interrupted');
      return head(name)?current.t>.25:current.weight>.8&&current.side===actual;
    },3400);
    if(sequence){
      if(timed||hold){
        const end=performance.now()+(ms||850);
        await this.wait(()=>performance.now()>=end,ms+1100);
        if(!still())fail('interrupted');
        if(hold&&!ms){
          this.gestureOwner=this.faceOwner=null;
          return;
        }
        current.hold=false;
      }
      await this.wait(()=>!still(),Math.max(3800,2300*current.duration));
      if(current.interrupted)fail('interrupted');
      if(face&&v.stageExpression===face)v.releaseStageExpression();
      this.gestureOwner=this.faceOwner=null;
    }else if(timed||paired&&!hold){
      setTimeout(release,ms||current.duration*1000);
    }
  }
  async step(item,sequence){
    const {tool,target:name}=item;
    const v=this.v,s=this.stage,p=window.DailyPanel;
    this.ensure();
    check(item,abilities(v),{scene:scene(),view:v.cameraMode,locked:s.settings?.viewLocked,total:0,stamp:this.stamp},sequence);
    switch(tool){
      case 'vocal_control':{
        const vocal=window.dailyPlayer.vocal;
        const signal=this.signal?AbortSignal.any([this.signal,this.controller.signal]):this.controller.signal;
        if(!await vocal.command(name,signal))fail(signal.aborted?'interrupted':'load_failed');
        this.ensure();
        const expected=['pause','stop'].includes(name)?'paused':'playing';
        return this.shown(()=>vocal.state===expected);
      }
      case 'follow_player':{
        const ok=await window.dailyPlayer.follow(name==='start',this.signal);
        if(!ok)fail('player_missing');
        return;
      }
      case 'set_accessory':
        if(!p.accessory(name==='on'))fail('busy');
        return this.shown(()=>roomState().jewels===(name==='on'));
      case 'demonstrate':{
        if(s.action||v.contact||s.performance.cue)fail('busy');
        if(['hands','feet','fabric','portrait'].includes(v.cameraMode))await this.view('bust');
        this.cue=p.demonstrate(name);
        if(!this.cue)fail('busy');
        await this.shown(()=>s.performance.cue===this.cue&&this.cue.elapsed>0,160);
        await this.wait(()=>s.performance.cue!==this.cue,5200);
        if(this.cue.elapsed+.08<this.cue.duration)fail('interrupted');
        this.cue=null;
        return;
      }
      case 'set_view': return this.view(name);
      case 'set_facing':
        await this.faceInFrame();
        p.facing(name);
        return this.shown(()=>s.stance.aim===name&&Math.abs(s.stance.yaw-window.DailyStance.directions[name])<2);
      case 'set_expression':
        return this.expression(name,item.hold,item.durationMs||0,sequence);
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
      case 'use_object':{
        if(v.contact||v.pointer.leftDown)fail('busy');
        const verify=handlers.get(objectFor(scene(),name)).operate(name);
        if(!verify)fail('unsupported');
        this.epoch=revision();
        return this.shown(verify,170);
      }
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
  const plan={scene:scene(),view:rig()?.cameraMode,locked:rig()?.stage?.settings?.viewLocked,
    stamp:snapshot[controls]||{...changed},total:0,step:0};
  const all=item.tool==='set_expression'&&item.target==='all';
  const sequence=all||item.tool==='play_sequence';
  let run;
  try{
    if(!rig()?.stage?.daily)fail('unsupported');
    const staticPlan=item.tool==='play_sequence'&&Array.isArray(item.steps)&&
      item.steps.every(s=>['change_scene','set_view','set_light','set_outfit'].includes(s?.tool));
    if(rig().stage.quiet&&((sequence&&!staticPlan)||item.tool==='play_gesture'||item.tool==='use_object'))fail('quiet');
    check(item,caps,plan);
    const steps=all?caps.expressions.map(target=>({tool:'set_expression',target,durationMs:525})):
      sequence?item.steps:[item];
    const groups=groupSteps(steps);
    activePerformance?.withdraw();
    run=new PerformanceRun(signal,steps,plan.stamp);
    activePerformance=run;
    for(const group of groups){
      run.index=done;
      run.ensure();
      const start=done;
      const results=await Promise.allSettled(group.map(async(step,index)=>{
        const detail={step:start+index+1,total:steps.length,tool:step.tool,target:step.target};
        if(sequence)onProgress?.(detail);
        await run.step(step,sequence);
        run.ensure();
        done++;
      }));
      const failed=results.findIndex(r=>r.status==='rejected');
      if(failed>=0){
        run.failedStep=start+failed+1;
        throw results[failed].reason;
      }
    }
    return result(true,undefined,!sequence&&['play_gesture','set_expression'].includes(item.tool)?'visible':'completed');
  }catch(e){
    if(run&&activePerformance===run)run.withdraw();
    const error=result(false,e.reason||'invalid');
    if(sequence)error.failedStep=run?run.failedStep||done+1:plan.step||1;
    return error;
  }finally{
    if(run&&activePerformance===run)activePerformance=null;
  }
}
