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
let localRevision=0;
export function roomState(){
  return {scene:scene(),light:rig()?.stage?.performance?.light,objects:Object.keys(spots[scene()]||{}),
    revision:window.DailyPanel.roomRevision+localRevision};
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
export async function applyTool({tool,target:name},snapshot,signal){
  const current=()=>!signal.aborted&&roomState().revision===snapshot.revision&&scene()===snapshot.scene;
  const result=ok=>({ok,...roomState()});
  if(!current())return result(false);
  if(tool==='play_gesture'){
    const v=rig(),stage=v?.stage;
    if(!GESTURES.includes(name)||!stage?.daily||stage.quiet||v.contact||v.pointer?.leftDown||
       stage.motion?.active||stage.action&&!['idle','conversation'].includes(stage.action.source))return result(false);
    if(stage.action?.source==='conversation')stage.stopGesture();
    return result(v.playConversationGesture(name,.76,1.25)===true);
  }
  if(tool==='read_scene')return result(true);
  if(tool==='set_light'&&['moon','dusk','candle','original'].includes(name)){
    window.DailyPanel.lamp(name);
    return result(roomState().light===name);
  }
  if(tool==='focus_object')return result(focus(name));
  if(tool!=='change_scene'||!window.DailyScenes.valid(name)||name==='plain')return result(false);
  const img=new Image();
  img.src='assets/asuna/daily/scenes/'+(window.DailyScenes.options[name].file||'bg_'+name+'.webp');
  try{await img.decode();}catch{return result(false);}
  if(!current())return result(false);
  window.DailyPanel.selectScene(name);
  const epoch=roomState().revision,start=performance.now();
  while(!signal.aborted&&roomState().revision===epoch&&performance.now()-start<3200){
    if(scene()===name&&rig().stage.performance.scene===name&&$('daily-environment').lastElementChild?.naturalWidth>0){
      const first=roomState().objects[0];
      if(first)focus(first);
      return result(true);
    }
    await new Promise(resolve=>setTimeout(resolve,32));
  }
  return result(false);
}
