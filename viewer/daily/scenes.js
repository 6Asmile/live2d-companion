/* Local, unmodified scene plates. They live behind the existing
 * transparent canvas so hit testing, chroma key and layer exports keep
 * using the avatar alone. Only load a large plate when it is selected. */
((root)=>{
  'use strict';
  const options={
    atelier:{label:'画室',lamp:'dusk',strength:.55},
    rain_study:{label:'雨夜书房',lamp:'candle',strength:.57},
    observatory:{label:'观星台',lamp:'moon',strength:.67},
    conservatory:{label:'花房',lamp:'dusk',strength:.36},
    balcony:{label:'露台',lamp:'dusk',strength:.24},
    classroom:{label:'晨光教室',lamp:'dusk',strength:.57,file:'bg_classroom.png'},
    plain:{label:'纯色',lamp:'original',strength:1}
  };
  const valid=id=>typeof id==='string'&&Object.hasOwn(options,id);
  function resolve(prefs,scene,auto){
    const id=valid(scene)?scene:'atelier',opt=options[id];
    return {scene:id,autoLight:!!auto,light:auto?opt.lamp:prefs.light,lux:prefs.lux};
  }
  function mount(select){
    const $=id=>document.getElementById(id),bg=$('daily-environment'),holder=$('scene-list');
    const status=$('scene-message'),shortcut=$('scene-shortcut');
    const path='assets/asuna/daily/scenes/';
    let current='',request=0;
    const canvas=$('gl-canvas');
    function still(){
      const p=root.avatar?.stage?.performance;
      if(p)p.lightTarget=null;
      bg.style.removeProperty('--room-x');
      bg.style.removeProperty('--room-y');
    }
    // No second input layer. Mouse parallax is optically small and stops
    // at a grab, on touch screens or when idle movement is reduced.
    canvas.addEventListener('pointermove',e=>{
      const v=root.avatar;
      const p=v?.stage?.performance;
      if(p?.followLight&&!v.stage.quiet&&v.lightMode>0&&v.lightMode<4&&!e.buttons&&
          (e.pointerType==='mouse'||e.pointerType==='pen')){
        // Reuse the exact projection used for picking. A close-up and a
        // panned model must receive light at the same point under the cursor.
        const {u,v:y}=v.screenToCharUV(e.clientX,e.clientY);
        p.lightTarget=[(u*1024-512)/625,(y*1536-715)/1060];
      }
      if(e.pointerType!=='mouse'||e.buttons||!v?.stage||v.stage.quiet||!v.toggles.dragFollow||
         v.cameraMode==='full'||v.cameraMode==='feet'||
         !current||current==='plain'||v.lightMode>=4)return;
      // This listener may run before the engine has recorded this event.
      const norm=(x,size)=>Math.max(-1,Math.min(2*x/Math.max(1,size)-1,1));
      bg.style.setProperty('--room-x',(-.58*v.relativeX(e.offsetX)).toFixed(2)+'%');
      bg.style.setProperty('--room-y',(-.46*norm(e.offsetY,canvas.clientHeight)).toFixed(2)+'%');
    },{passive:true});
    for(const event of ['pointerleave','pointerdown','pointercancel'])canvas.addEventListener(event,still,{passive:true});
    $('stage-reduced').addEventListener('change',still);
    $('btn-drag-follow').addEventListener('click',still);
    for(const [id,option] of Object.entries(options)){
      const button=document.createElement('button');
      button.type='button';button.dataset.scene=id;
      if(id!=='plain'){
        const thumb=new Image();
        thumb.loading='lazy';thumb.src=path+(option.file||'thumb_'+id+'.webp');thumb.alt='';thumb.draggable=false;
        button.append(thumb);
      }
      const label=document.createElement('span');
      label.textContent=option.label;button.append(label);
      button.onclick=()=>select(id);
      holder.append(button);
    }
    shortcut.onclick=()=>{
      root.DailyDrawer.select('lighting');
      $('drawer-scroll').scrollTop=0;
      holder.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
    };
    // Reuse the active plate on a slider change. A late decode may never
    // replace a newer selection, even when the user switches to plain.
    async function show(p,v){
      const flat=['','浅色','绿幕'][v?.bgMode||0];
      const id=p?.scene||'plain';
      const name=flat||options[id].label;
      $('scene-name').textContent=name;
      $('btn-bg').textContent='背景：'+(id==='plain'&&!flat?'暗色':name);
      for(const b of holder.children)b.setAttribute('aria-pressed',String(!flat&&b.dataset.scene===id));
      $('match-scene').checked=Boolean(p?.autoLight);
      const next=flat?'plain':id;
      if(current===next)return;
      const ticket=++request;
      current=next;status.hidden=true;still();
      if(next==='plain'){
        root.DailyGround?.clear();
        bg.replaceChildren();delete $('app').dataset.environment;
        return;
      }
      const img=new Image();
      img.alt='';img.draggable=false;img.src=path+(options[next].file||'bg_'+next+'.webp');
      try{await img.decode();}
      catch{
        if(ticket!==request)return;
        const previous=$('app').dataset.environment;
        current='';
        if(previous&&previous!==next)select(previous);
        else if(!previous){root.DailyGround?.clear();bg.replaceChildren();}
        status.textContent='背景载入失败，点击场景重试。';status.hidden=false;
        return;
      }
      if(ticket!==request)return;
      const previous=bg.lastElementChild;
      bg.replaceChildren(...(previous?[previous]:[]),img);
      $('app').dataset.environment=next;
      root.DailyGround?.mount(v,next,img);
      if(!previous||matchMedia('(prefers-reduced-motion: reduce)').matches||!img.animate){
        previous?.remove();return;
      }
      const fade=img.animate([{opacity:0},{opacity:1}],{duration:340,easing:'ease-out'});
      fade.onfinish=()=>previous.remove();
    }
    return show;
  }
  const api={mount,options,resolve,valid};
  if(typeof module==='object')module.exports=api;else root.DailyScenes=api;
})(globalThis);
