import {roomState,focus,registerObject} from './room.mjs';
import scenes from './scene-catalog.json' with {type:'json'};

const $=id=>document.getElementById(id);
const clamp=x=>Math.max(.04,Math.min(.96,x));

export function mountRoomTools(){
  const wind=$('window-air'),lens=$('through-lens'),glass=$('sky-scope');
  const dial=$('lens-zoom'),ring=glass.querySelector('.lens-ring');
  let x,y,drag,open=false;
  function air(on){
    open=on;
    window.avatar.roomBreeze=on?1:0;
    wind.textContent=on?'关窗':'开窗通风';
    wind.setAttribute('aria-pressed',String(on));
    if(on)focus('window');
  }
  function update(){
    const power=Number(dial.value);
    $('lens-value').textContent=power+'×';
    // Sample the selected background at the window or moon, independently
    // of how much of the panorama the current camera crops away.
    const image=$('daily-environment').lastElementChild;
    const aspect=image?.naturalWidth/image?.naturalHeight||1.77;
    const width=power*aspect*1.6,height=power*1.6;
    const at=(u,w)=>100*(.5-u*w)/(1-w)+'%';
    ring.style.backgroundSize=(100*width)+'% '+(100*height)+'%';
    ring.style.backgroundPosition=at(x,width)+' '+at(y,height);
  }
  function telescope(on){
    glass.hidden=!on;
    lens.setAttribute('aria-pressed',String(on));
    lens.textContent=on?'收起镜筒':'透过望远镜';
    if(!on){drag=null;ring.style.backgroundImage='';return;}
    const id=roomState().scene,spot=scenes[id]?.moon||scenes[id]?.window;
    if(!spot)return telescope(false);
    [x,y]=spot;
    ring.style.backgroundImage='url("assets/asuna/daily/scenes/bg_'+id+'.webp")';
    update();focus('telescope');
    glass.scrollIntoView({block:'nearest'});
  }
  function refresh(){
    const {objects}=roomState(),daily=window.avatar?.stage?.daily;
    air(false);telescope(false);
    wind.hidden=!daily||!objects.includes('window');
    lens.hidden=!daily||!objects.includes('telescope');
  }
  registerObject('window',name=>{
    const on=name==='open_window';
    air(on);
    return ()=>open===on&&window.avatar.roomBreeze===Number(on);
  },()=>({windowOpen:open}));
  registerObject('telescope',name=>{
    const on=name==='use_telescope';
    if(on)window.DailyDrawer.select('lighting');
    telescope(on);
    return ()=>on?ring.getClientRects().length>0&&!glass.hidden:glass.hidden;
  },()=>({telescopeOpen:!glass.hidden&&ring.getClientRects().length>0}));
  wind.onclick=()=>air(!open);
  lens.onclick=()=>telescope(glass.hidden);
  dial.oninput=update;
  ring.onpointerdown=e=>{
    if(e.button!==0)return;
    ring.setPointerCapture(e.pointerId);drag={x,y,id:e.pointerId,px:e.clientX,py:e.clientY};
  };
  ring.onpointermove=e=>{
    if(drag?.id!==e.pointerId)return;
    const scale=ring.clientWidth*Number(dial.value)*1.6;
    x=clamp(drag.x-(e.clientX-drag.px)/(scale*1.77));
    y=clamp(drag.y-(e.clientY-drag.py)/scale);update();
  };
  ring.onlostpointercapture=()=>{drag=null;};
  ring.onkeydown=e=>{
    const move={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[e.key];
    if(!move)return;
    e.preventDefault();
    x=clamp(x+move[0]*.055/dial.value);y=clamp(y+move[1]*.09/dial.value);update();
  };
  new MutationObserver(refresh).observe($('app'),{attributes:true,attributeFilter:['data-environment']});
  window.addEventListener('avatar-loaded',refresh);
  refresh();
}
