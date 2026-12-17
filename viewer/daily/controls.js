/* The panel owns preferences and the wardrobe. It never stores a recording,
   chat text, token or service configuration. */
(()=>{
  'use strict';
  const $=id=>document.getElementById(id),all=s=>document.querySelectorAll(s);
  const {catalog}=DailyMotion,{presets,slots}=DailyWardrobe;
  const stage=()=>window.avatar?.stage;
  const node=(tag,attrs={},label='')=>{
    const el=document.createElement(tag);
    for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);
    if(label)el.textContent=label;
    return el;
  };
  const mark=(key,value)=>all('#stage-actions button[data-'+key+']').forEach(b=>
    b.setAttribute('aria-pressed',String(b.dataset[key]===value)));
  const store='companion.daily.control.v1';
  const allowed={tempo:[.5,1.45],drag:[.65,1.45],softness:[.6,1.5],pressure:[0,1.35]};
  const defaults={tempo:1,drag:1,softness:1,pressure:1,hold:false,planted:false,palm:'hang',side:'L',idle:true};
  const initial=()=>{
    try{
      const x=JSON.parse(localStorage.getItem(store)||'{}');
      const result={...defaults};
      for(const [k,[min,max]] of Object.entries(allowed))if(Number.isFinite(x[k]))result[k]=Math.min(max,Math.max(min,x[k]));
      if(['easy','drape'].includes(x.palm))result.palm=x.palm;
      result.side=x.side==='R'?'R':'L';result.idle=x.idle!==false;
      result.planted=x.planted===true;
      return result;
    }catch{return {...defaults};}
  };
  const prefs=initial();
  // Names in a shared preview refer to the character. Layer ids refer
  // to the camera. Replay and the side selector must use the same value
  // even when another control writes the saved preferences.
  const query=new URLSearchParams(location.search);
  const hand=Object.hasOwn(catalog,query.get('gesture'))&&query.get('hand');
  let previewSide=hand==='right'?'L':hand==='left'?'R':null;
  const sync=(save=true)=>{
    const s=stage(),side=previewSide||prefs.side;
    if(s?.settings)Object.assign(s.settings,prefs,{side});
    mark('side',side);
    $('daily-palm').value=prefs.palm;
    for(const id of Object.keys(allowed)){
      const v=prefs[id],r=$('daily-'+id);
      r.value=Math.round(v*100);
      r.nextElementSibling.textContent=id==='tempo'?String(Number(v.toFixed(2)))+'×':r.value+'%';
      r.style.setProperty('--pct',100*(r.value-r.min)/(r.max-r.min)+'%');
    }
    for(const id of ['hold','idle','planted'])$('daily-'+id).checked=prefs[id];
    if(save)try{localStorage.setItem(store,JSON.stringify(prefs));}catch{}
  };
  for(const id of Object.keys(allowed)){
    $('daily-'+id).oninput=e=>{prefs[id]=Number(e.target.value)/100;sync();};
  }
  for(const id of ['hold','idle','planted'])$('daily-'+id).onchange=e=>{prefs[id]=e.target.checked;sync();};
  all('[data-side]').forEach(b=>b.onclick=()=>{
    const s=stage(),a=s?.action;
    const sample=previewSide&&a?.source==='sample'&&!s.performance?.cue;
    previewSide=null;prefs.side=b.dataset.side;sync();
    if(a&&(a.source==='manual'||sample))s.gesture(a.name,prefs.side);
  });
  $('daily-palm').onchange=e=>{prefs.palm=e.target.value;sync();};
  $('daily-defaults').onclick=()=>{
    previewSide=null;Object.assign(prefs,defaults);sync();window.avatar?.setHairProfile('soft');
    $('stage-reduced').checked=matchMedia('(prefers-reduced-motion: reduce)').matches;
    if(stage())stage().quiet=$('stage-reduced').checked;
  };
  $('daily-reset').onclick=()=>{
    const v=window.avatar;
    if(v?.stage?.daily)DailyLayers.reset(v.stage);
    v?.cancelInteraction();v?.stage?.stopGesture();v?.stage?.locomotion?.reset();
    v?.applyCameraMode('full');$('stop-gesture').click();
  };
  const hints={hand:'轻点手掌挥手，长按松手拉钩',body:'拖动腰带试试，角色会跟着迈步',feet:'拖鞋子抬腿，长按松手转动脚踝'};
  const setGroup=id=>{
    mark('group',id);
    for(const b of all('#daily-list [data-gesture]'))b.hidden=catalog[b.dataset.gesture].group!==id;
    $('daily-guidance').textContent=hints[id];
    $('daily-list').dataset.group=id;
    $('daily-acting').hidden=id!=='body';
  };
  all('#stage-actions button[data-group]').forEach(b=>b.onclick=()=>setGroup(b.dataset.group));
  const path='assets/asuna/daily/',icons={wave:'open',present:'offer',point:'point',salute:'flat',cheer:'pep'};
  for(const [name,d] of Object.entries(catalog)){
    const btn=node('button',{'data-gesture':name,type:'button',title:d.label});
    const thumb=node('img',{alt:'',width:'38',height:'40',draggable:'false',loading:'lazy'});
    if(d.group==='hand'){
      const pose=icons[name]||d.pose[5];
      thumb.src=['open','point'].includes(pose)?'assets/asuna/stage/hand_L_'+pose+'.png':path+'palm_'+pose+'.png';
      if(DailyArt.parts['palm_'+pose]?.anatomy==='L')thumb.className='mirror';
    }else thumb.src=path+'previews/'+name+'.png';
    btn.append(thumb,node('span',{},d.label));$('daily-list').append(btn);
  }
  for(const [key,fit] of Object.entries(presets)){
    const btn=node('button',{type:'button','data-outfit':key});
    btn.append(node('img',{src:path+'previews/'+key+'.png',alt:'',draggable:'false',loading:'lazy'}),node('span',{},fit.label));
    btn.onclick=()=>{DailyFitting.reset();stage()?.equip(key);$('dress-msg').textContent='';};
    if(fit.lining)$('daily-linings').append(btn);
    else $('daily-outfits').insertBefore(btn,$('pieces-demo'));
  }
  for(const key of ['top','sleeves','lower','thigh','knee','socks','shoes']){
    const [label,values]=slots[key];
    const box=node('label',{class:'daily-slot'},label),el=node('select',{id:'wear-'+key});
    for(const [id,text] of Object.entries(values))el.append(node('option',{value:id},text));
    el.onchange=()=>{stage()?.equip({[key]:el.value});$('dress-msg').textContent='';};
    box.append(el);$('daily-slots').append(box);
  }
  for(const key of ['cape','plates'])$('daily-'+key).onchange=e=>stage()?.equip({[key]:e.target.checked});
  function dressed(g){
    if(!g)return;
    $('base-only').checked=$('fit-check').checked=false;
    mark('outfit',DailyWardrobe.current(g));
    for(const k of Object.keys(slots))$('wear-'+k).value=g[k];
    for(const k of ['cape','plates'])$('daily-'+k).checked=g[k]===true;
  }
  window.addEventListener('daily-dressed',e=>dressed(e.detail));
  window.addEventListener('avatar-loaded',()=>{
    const s=stage();if(!s?.daily)return;
    sync(false);dressed(s.gear);window.DailyFittingTask=DailyFitting.restore(s,query.get('look')||(query.get('studio')==='1'?'silk':null));
    const focus=query.get('focus');
    if(!window.__dailyLoaded&&(focus==='1'||(focus!=='0'&&matchMedia('(max-width:680px)').matches)))DailyView.focus(true);
    window.__dailyLoaded=true;
  });
  $('stage-actions').addEventListener('click',e=>{
    // The body also carries data-gesture to style the current pose.
    // Only an actual gesture button may change the framing here.
    const b=e.target.closest('button[data-gesture]');
    if(!b)return;
    const s=stage();
    if(s?.daily){
      s.idleWait=0;
      // A foot action should always be visible after inspecting the face.
      const lower=catalog[b.dataset.gesture]?.group==='feet',mode=s.viewer.cameraMode;
      if(lower&&['bust','portrait','hands','fabric'].includes(mode))s.viewer.applyCameraMode('full');
      if(!lower&&mode==='feet')s.viewer.applyCameraMode('full');
      // Show the reach of an explicit gesture after a face inspection.
      // Keep the hand / garment cameras for people checking a sleeve.
      if(!lower&&mode==='portrait')s.viewer.applyCameraMode('bust');
    }
  });
  setGroup('hand');sync(false);
})();
