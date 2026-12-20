/* Extra controls live in the normal daily drawer and operate directly on
 * the current rig. No second scene, camera reset, or forced wardrobe switch. */
((root)=>{
  'use strict';
  const $=id=>document.getElementById(id),dock=$('stage-actions'),app=$('app');
  const all=q=>[...dock.querySelectorAll(q)];
  const active=()=>root.avatar?.stage?.performance;
  const key='companion.daily.lighting.v1',query=new URLSearchParams(location.search);
  const defaults={light:'original',profile:'lively',ink:true,detail:true,scene:'atelier',autoLight:true,
    jewels:null,wave:1,intensity:1,lux:1,followLight:false};
  const lamps={original:'原画',dusk:'暮光',candle:'烛火',moon:'月夜提灯'};
  const maps={normal:'法线显示表面朝向。转动手臂可观察袖子的朝向变化。',
    depth:'灰度显示局部起伏，越亮的部分越靠前。',
    material:'红色表示金属感，绿色表示粗糙度，蓝色表示光滑度。',
    albedo:'查看绘制的底色和原有明暗。'};
  const tips={hair:'轻拨耳边的长发，观察发梢跟随。',posture:'试试轻触脸颊或来回摸头。',
    volume:'拖住衣服前襟再松手。拉腰带可以带动脚步。',
    turn:'从一侧扫向另一侧。拖住脸颊可以接手，松开后继续。选 55° 可以停下检查。',
    pivot:'随视线转身，落脚后再回望。可用下方的「角色侧别」换一边。',
    speech:'正在播放本地语音。再点一次可停止。',
    'spoken-turn':'她会转头、拢发，再回望。拖动角色或再点一次可停止。',
    jewels:'耳坠跟着转头摆动。首饰可在衣橱开关。'};
  const instruction='点击演示，也可以直接拖动角色。';
  const turning=id=>id==='turn'||id==='pivot';
  const guidesHead=id=>turning(id)||id==='spoken-turn';
  const spokenLabel=dock.querySelector('[data-cue=spoken-turn] span');
  const spokenRest=spokenLabel.textContent;
  const prefs={...defaults};
  const own=(o,x)=>typeof x==='string'&&Object.hasOwn(o,x);
  const tunes=all('[data-tune]');
  try{
    const record=JSON.parse(localStorage.getItem(key)||'{}');
    if(own(lamps,record.light))prefs.light=record.light;
    if(record.profile==='calm')prefs.profile='calm';
    if(DailyScenes.valid(record.scene))prefs.scene=record.scene;
    if(record.autoLight==null&&prefs.light!=='original')prefs.autoLight=false;
    for(const k of ['ink','detail','autoLight','jewels','followLight'])if(typeof record[k]==='boolean')prefs[k]=record[k];
    for(const i of tunes){
      const k=i.dataset.tune;
      if(Number.isFinite(record[k])&&record[k]>=0&&record[k]<=Number(i.max)/100)prefs[k]=record[k];
    }
  }catch{}
  const showScene=DailyScenes.mount(selectScene);
  const backdrop=()=>showScene(active(),root.avatar);
  function facing(id){
    const v=root.avatar;
    if(!v?.stage?.stance?.face(id))return;
    if(active()?.cue?.route||choice==='spoken-turn')stop();
    for(const k of ['faceX','bodyX','gazeX'])v.manualOverride.delete(k);
    mark('facing',id);
  }
  for(const row of all('.facing-options')){
    for(const [id,label] of [['left','向左侧身'],['front','正面'],['right','向右侧身'],
        ['profile-left','左侧脸'],['oblique-left','左 55°'],['oblique-right','右 55°'],['profile-right','右侧脸']]){
      const b=document.createElement('button');
      b.type='button';b.textContent=label;b.dataset.facing=id;
      const degrees=root.DailyStance.directions[id];
      if(degrees)b.title='朝画面'+(degrees<0?'左':'右')+'转 '+Math.abs(degrees)+'°';
      b.onclick=()=>{
        frameFace();
        facing(id);
        root.DailyDrawer.closeIfCompact();
      };
      row.append(b);
    }
  }
  for(const id of ['daily-reset','btn-reset-params'])
    $(id).addEventListener('click',()=>facing('front'));
  let roomRevision=0;
  function selectScene(id){
    roomRevision++;
    const v=root.avatar,p=active();
    if(!p||!DailyScenes.valid(id))return;
    v.bgMode=0;app.classList.remove('bg-light','bg-chroma');
    prefs.scene=id;prefs.autoLight=p.autoLight;
    if(!p.autoLight)prefs.light=p.light;
    Object.assign(p,DailyScenes.resolve(p,id,p.autoLight));
    sync(true);
  }
  function matchScene(enabled){
    roomRevision++;
    const p=active();if(!p)return;
    prefs.autoLight=enabled;
    if(!prefs.autoLight)prefs.light=p.light;
    Object.assign(p,DailyScenes.resolve(p,p.scene,prefs.autoLight));
    sync(true);
  }
  $('match-scene').onchange=e=>matchScene(e.target.checked);
  let choice='',preview=null,ownsSpeech=null,first=true,next=0,tipTimer=0,shownFacing=null;
  function mark(group,value){
    for(const b of all('[data-'+group+']'))b.setAttribute('aria-pressed',String(b.dataset[group]===value));
  }
  function dressed(){
    const s=root.avatar?.stage;
    return s&&!s.baseOnly&&(s.performance.jewels??s.gear.top==='celeste');
  }
  function sync(save=false){
    const p=active();
    $('face-takes').hidden=!p;
    for(const b of all('[data-expr][data-local]'))b.hidden=!p;
    if(!p){delete app.dataset.light;delete app.dataset.roomLight;backdrop();return;}
    if(save){
      try{localStorage.setItem(key,JSON.stringify(prefs));}catch{}
    }
    const morning=p.scene==='classroom'&&p.autoLight&&p.light==='dusk';
    $('light-caption').textContent=morning?'人物光照 · 右窗晨光':'人物光照';
    mark('style',p.profile);mark('lamp',morning?'':p.light);
    app.dataset.light=own(lamps,p.light)?p.light:'map';
    if(p.autoLight&&p.light!=='original')app.dataset.roomLight=p.scene;
    else delete app.dataset.roomLight;
    backdrop();
    $('daily-ink').checked=p.ink;
    $('daily-detail').checked=p.detail;
    const follow=$('daily-follow-light');
    follow.disabled=$('stage-reduced').checked||p.light==='original'||!own(lamps,p.light);
    follow.checked=p.followLight&&!follow.disabled;
    follow.parentElement.title=follow.disabled?'请选择场景光照并关闭「减少动态效果」':'在画布上移动鼠标，移出画布后恢复场景光照';
    if(!follow.checked)p.lightTarget=null;
    $('daily-jewels').checked=!!dressed();
    $('mark-points').textContent=p.labels?'隐藏标注':'显示标注';
    $('mark-points').setAttribute('aria-pressed',String(p.labels));
    for(const i of tunes){
      i.value=Math.round(p[i.dataset.tune]*100);
      i.nextElementSibling.textContent=i.value+'%';
      i.style.setProperty('--pct',Number(i.value)/Number(i.max)*100+'%');
      if(i.dataset.tune==='lux')i.disabled=p.light==='original'||!own(lamps,p.light);
    }
  }
  const clearCue=()=>{
    if(!choice)return;
    if(guidesHead(choice)){
      shownFacing=null;
      mark('facing',root.avatar?.stage?.stance?.aim);
      note('');
    }
    if(choice==='spoken-turn')spokenLabel.textContent=spokenRest;
    choice='';mark('cue',choice);$('end-take').disabled=true;
    if(preview){
      if(active()===preview.p)preview.p.jewels=preview.saved;
      preview=null;sync();
    }
  };
  function note(text,delay=3800){
    clearTimeout(tipTimer);
    $('acting-hint').textContent=text||instruction;
    if(text)tipTimer=setTimeout(()=>note(''),delay);
  }
  function stop(){
    const p=active(),v=root.avatar;
    if(p)p.cue=null;
    if(ownsSpeech&&v?.voice===ownsSpeech){
      ownsSpeech.pause();ownsSpeech.currentTime=0;
      if(v.motion.name==='talk')v.motion.name=null;
      v.articulation.reset();
    }
    if(v?.stage?.action?.source==='sample')v.stage.stopGesture();
    ownsSpeech=null;clearCue();
    note('');
  }
  function finished(){
    const v=root.avatar,p=active();
    if(!p||!choice)return;
    if(choice==='spoken-turn'&&!p.cue&&ownsSpeech&&!ownsSpeech.ended){stop();return;}
    if(guidesHead(choice)&&p.cue){
      const id=p.delivery.facing||v.stage.stance.aim;
      if(shownFacing!==id){mark('facing',id);shownFacing=id;}
    }
    if(choice==='speech'&&ownsSpeech&&v.voice===ownsSpeech&&v.motion?.name==='talk'&&!ownsSpeech.ended)return;
    if(!p.cue){ownsSpeech=null;clearCue();}
  }
  function lamp(id){
    roomRevision++;
    if(!active()||!own(lamps,id))return;
    active().autoLight=prefs.autoLight=false;
    active().light=prefs.light=id;
    sync(true);
  }
  function endMap(){
    const p=active();
    if(p&&own(maps,p.light)){
      p.light=p.beforeMap||prefs.light;
      p.beforeMap=null;
      $('map-note').textContent='选择一项，在当前角色上检查贴图。';
      sync();
    }
  }
  function frameFace(withArms=false){
    const v=root.avatar,mode=v.cameraMode;
    if(['hands','feet','fabric'].includes(mode)||(withArms&&mode==='portrait'))
      v.applyCameraMode('bust');
  }
  function play(id){
    const v=root.avatar,s=v?.stage,p=s?.performance;
    if(!p)return;
    const last=choice;stop();
    if(last===id)return;
    if(DailyActing.has(id)){
      v.performancePlayer?.stop();
      v.selectExpression('normal');
      p.play(id,s);
      if(!p.cue)return;
      // A listening close-up stays close. A wave or a hand on the
      // chest needs both the face and the hand in the same frame.
      frameFace(!!p.cue.action);
      choice=id;mark('cue',id);$('end-take').disabled=false;
      return;
    }
    if(id==='light'){
      const modes=Object.keys(lamps);
      lamp(modes[(modes.indexOf(p.light)+1)%modes.length]);
      note('光照已切换到'+lamps[prefs.light]+'，在「光影」中可以调节强度。');
      return;
    }
    if(id==='speech'||id==='spoken-turn'){
      if(v.conversation?.state==='speaking'||$('call').classList.contains('on')||$('ptt').classList.contains('recording')){
        note('正在进行语音对话，结束后可以试听。');return;
      }
      if(!v.voice){note('未载入本地语音。');return;}
      v.triggerMotion('talk');
      ownsSpeech=v.voice;
      if(id==='spoken-turn'){
        p.play(id,s);
        if(!p.cue.voiceOnly)frameFace(true);
        spokenLabel.textContent='停止播放';
        root.DailyDrawer.closeIfCompact();
      }
    }else{
      if(id==='jewels'&&!dressed()){
        if(s.baseOnly){note('请先在衣橱退出版型检查。');return;}
        preview={p,saved:p.jewels};p.jewels=true;sync();
      }
      if(id==='posture')s.gesture('breath',s.settings.side,'sample');
      if(turning(id)){
        facing(s.stance.aim);
        if(id==='pivot'&&v.cameraMode!=='full')v.applyCameraMode('full');
      }
      p.play(id,s);
    }
    if(['speech','turn','hair','jewels','posture'].includes(id))frameFace(id==='posture');
    choice=id;mark('cue',id);
    if(turning(id)){
      turnHint(s);
      root.DailyDrawer.closeIfCompact();
    }else if(id==='spoken-turn')note(p.cue.voiceOnly?'减少动态效果已开启，仅播放本地配音。':tips[id],8200);
    else note(tips[id],id==='speech'?6500:3900);
  }
  function turnHint(s){
    note(s.quiet||s.settings.planted?'双脚落稳后保持原位，头、肩和腰随视线转动。':tips[choice],16000);
  }
  $('daily-planted').addEventListener('change',()=>{
    if(turning(choice))turnHint(root.avatar.stage);
  });
  function updateTune(i){
    const p=active(),k=i.dataset.tune;if(!p)return;
    p[k]=prefs[k]=Number(i.value)/100;
    sync(true);
  }
  for(const input of tunes)input.oninput=()=>updateTune(input);
  $('daily-jewels').onchange=e=>{
    if(!active())return;
    preview=null;active().jewels=prefs.jewels=e.target.checked;sync(true);
  };
  $('daily-ink').onchange=e=>{
    if(!active())return;
    active().ink=prefs.ink=e.target.checked;sync(true);
  };
  $('daily-detail').onchange=e=>{
    if(!active())return;
    active().detail=prefs.detail=e.target.checked;sync(true);
  };
  $('daily-follow-light').onchange=e=>{
    if(!active())return;
    active().followLight=prefs.followLight=e.target.checked;sync(true);
  };
  $('stage-reduced').addEventListener('change',()=>queueMicrotask(()=>{
    sync();
    if(turning(choice))turnHint(root.avatar.stage);
  }));
  $('light-reset').onclick=()=>{
    const p=active();if(!p)return;
    p.followLight=prefs.followLight=false;
    p.lux=prefs.lux=1;p.ink=prefs.ink=true;lamp('original');
  };
  $('daily-defaults').addEventListener('click',()=>{
    const p=active();if(!p)return;
    for(const k of ['wave','intensity','profile'])p[k]=prefs[k]=defaults[k];
    sync(true);
  });
  $('end-map').onclick=endMap;
  $('end-cue').onclick=stop;
  $('end-take').onclick=stop;
  root.addEventListener('avatar-manual-control',()=>{if(guidesHead(choice)||DailyActing.has(choice))stop();});
  const yieldToMic=()=>{if(choice==='spoken-turn'||choice==='speech')stop();};
  $('ptt').addEventListener('pointerdown',yieldToMic,true);
  $('ptt').addEventListener('keydown',e=>{if(e.key===' '||e.key==='Enter')yieldToMic();},true);
  $('call').addEventListener('click',yieldToMic,true);
  for(const id of ['daily-reset','stop-gesture'])$(id).addEventListener('click',stop);
  function openActions(group){
    DailyDrawer.select('actions');
    $('daily-actions').querySelector('[data-group='+group+']').click();
    $('drawer-scroll').scrollTop=0;
  }
  $('to-daily-body').onclick=()=>openActions('body');
  dock.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;
    const data=b.dataset,p=active();if(!p)return;
    if(data.style){
      p.profile=prefs.profile=data.style;
      sync(true);
    }
    if(data.lamp){
      if(own(maps,data.lamp)){
        if(p.light===data.lamp)endMap();
        else {
          if(own(lamps,p.light))p.beforeMap=p.light;
          p.light=data.lamp;$('map-note').textContent=maps[p.light];sync();
        }
      }else lamp(data.lamp);
    }
    if(data.cue)play(data.cue);
    if(data.expr||data.motion&&data.motion!=='stop')frameFace();
    if(data.gesture||data.motion)stop();
    if(data.motion==='stop')facing('front');
    if(data.group)$('drawer-scroll').scrollTop=0;
  });
  root.addEventListener('daily-dressed',()=>{
    if(!active())return;
    if(DailyActing.has(choice)||choice==='spoken-turn')stop();else clearCue();
    sync();
  });
  root.addEventListener('avatar-loaded',()=>{
    const old=choice;choice='';preview=ownsSpeech=null;$('end-take').disabled=true;
    spokenLabel.textContent=spokenRest;
    if(old)mark('cue','');
    const v=root.avatar,p=active();
    if(p){
      const requested=first&&query.get('scene');
      const id=DailyScenes.valid(requested)?requested:prefs.scene;
      const explicit=first&&own(lamps,query.get('light'));
      Object.assign(p,prefs,DailyScenes.resolve(prefs,id,explicit?false:
        DailyScenes.valid(requested)?true:prefs.autoLight));
      if(explicit)p.light=query.get('light');
    }
    setLabels(false);note('');sync();
    if(first&&p){
      first=false;
      const initial=query.get('facing');
      facing(own(root.DailyStance.directions,initial)?initial:'front');
      // Compatibility for links from the early preview: open only the
      // ordinary daily drawer, with all its input and chat state intact.
      const panel=query.get('panel');
      if(panel==='lighting'||query.get('studio')==='1')DailyDrawer.select('lighting');
      if(panel==='body'||panel==='hand'||panel==='feet')openActions(panel);
      if(panel==='faces')DailyDrawer.select('faces');
      if(Math.abs(root.DailyStance.directions[v.stage.stance?.aim])>27)DailyDrawer.closeIfCompact();
      // A shared preview can demonstrate a single silent, built-in gesture.
      // Honour reduced motion and never replace an active conversation.
      const demo=query.get('gesture');
      if(!v.stage.quiet&&!v.stage.action&&!v.stage.speaking&&(!v.conversation||v.conversation.state==='idle')){
        if(own(DailyMotion.catalog,demo))v.stage.gesture(demo,v.stage.settings.side,'sample',.48);
        else if(turning(demo)||DailyActing.has(demo))play(demo);
        if(v.stage.action?.source==='sample'||p.cue)DailyDrawer.closeIfCompact();
      }
    }else if(p)facing('front');
  });
  for(const id of ['base-only','fit-check'])$(id).addEventListener('change',()=>sync());
  // Optional in-canvas landmarks. Layout follows the actual canvas rather
  // than the window, even when the chat is collapsed or the dock is folded.
  const svg=$('daily-points');
  const node=(tag,parent=svg)=>{
    const el=document.createElementNS('http://www.w3.org/2000/svg',tag);parent.appendChild(el);return el;
  };
  const marks=['发束','肩颈','前襟','颌线','口型','耳坠','材质','换步'].map((label,j)=>{
    const group=node('g'),line=node('path',group),dot=node('circle',group),text=node('text',group);
    dot.setAttribute('r',3.8);text.textContent='0'+(j+1)+'  '+label;
    text.setAttribute('text-anchor',j<3?'start':'end');
    return {group,line,dot,text,at:new Float32Array(2)};
  });
  function box(){
    const v=root.avatar;if(!v?.stage?.daily)return;
    // Keep an occluded wrist from peeking back out above the tool rail.
    // A short inspector still leaves the space below it available.
    const edge=dock.getBoundingClientRect();
    v.canvas.style.setProperty('--tools-end',Math.max(0,edge.bottom-12)+'px');
    if(!v.stage.performance.labels)return;
    const b=v.canvas.getBoundingClientRect();
    Object.assign(svg.style,{left:b.left+'px',top:b.top+'px',width:b.width+'px',height:b.height+'px'});
    next=0;
  }
  const observer=new ResizeObserver(box);observer.observe($('gl-canvas'));observer.observe(dock);
  function setLabels(on){
    if(active())active().labels=on;
    svg.classList.toggle('marked',on);box();sync();
  }
  $('mark-points').onclick=()=>setLabels(!active().labels);
  function trace(v,st){
    if(st.time<next&&next-st.time<1)return;
    next=st.time+.029;
    const {canvas,stage:s,cam}=v,q=s.byId;
    const w=canvas.clientWidth,h=canvas.clientHeight,z=cam.zoom*h/1536;
    const left=v.frameCenter-v.frameWidth/2,right=left+v.frameWidth;
    const ox=w/2+(v.charPos.x+cam.x)*h+(s.shift[0]-512)*z;
    const oy=h/2-(v.charPos.y+cam.y)*h+(s.shift[1]-768)*z;
    const face=v.layers.find(l=>l.id==='head_base');
    const hair=v.layers.find(l=>l.id==='front_side_L');
    const top=q[s.gear.top+'_top']||v.layers.find(l=>l.id==='body_base');
    // The base foot stays bound when the shoe switches its angle or style.
    const samples=[[hair,386,565],[q.collar_bridge,367,670],[top,469,770],[face,580,555],
      [face,536,526],[face,633,492],[top,640,975],[q['base_foot_'+s.settings.side],512,735]];
    if(st.sidePose?.hair>.5){
      const pin=root.DailyProfile.marker;
      samples[0]=pin(q.profile_lock,281,602);
      samples[3]=pin(q.profile_cheek,197,554);
      samples[4]=pin(q.profile_cheek,159,486);
      samples[5]=pin(q.profile_cap,358,440);
    }
    const nudge=choice?1:.82;
    for(let j=0;j<marks.length;j++){
      const {group,line,dot,text,at}=marks[j],r=j===7?s.settings.side==='R':j>=3;
      if(j===7)text.setAttribute('text-anchor',r?'end':'start');
      const [layer,x,y]=samples[j];
      const on=layer?.visible!==false&&(j!==5||dressed())&&(j!==2&&j!==6||!s.baseOnly);
      if(!on||!layer||!s.drawList?.includes(layer)){group.style.display='none';continue;}
      DailyPerformance.follow(layer,x,y,at);
      const tx=Math.round(ox+at[0]*z),ty=Math.round(oy+at[1]*z);
      const end=r?right-13:left+13,side=r?-1:1;
      const ey=Math.round(Math.max(74,Math.min(h-89,ty+[ -44,0,68,61,0,-59,41,-52 ][j])));
      if(!Number.isFinite(tx+ty)||ty<7||ty>=h-6||Math.abs(tx-end)<86||tx<left+34||tx>right-34){
        group.style.display='none';continue;
      }
      group.style.display='';
      group.style.opacity=String(v.pointer.leftDown?.15:choice&&keys[j]!==choice?.29:nudge);
      line.setAttribute('d','M'+end+' '+ey+'h'+side*66+'L'+tx+' '+ty);
      dot.setAttribute('cx',tx);dot.setAttribute('cy',ty);
      text.setAttribute('x',end);text.setAttribute('y',ey-6);
    }
  }
  const keys=['hair','posture','volume','turn','speech','jewels','light','pivot'];
  root.DailyPanel={
    accessory(on){
      const s=root.avatar?.stage;
      if(!s||s.baseOnly||preview)return false;
      s.performance.jewels=on;
      sync();
      return !!dressed()===on;
    },
    demonstrate(id){
      const p=active();
      if(!p||p.cue||!['hair','posture','jewels','volume'].includes(id))return null;
      play(id);
      return p.cue;
    },
    cancelCue(cue){if(cue&&active()?.cue===cue)stop();},
    trace,endMap,finished,backdrop,selectScene,lamp,facing,matchScene,
    get roomRevision(){return roomRevision;}};
})(globalThis);
