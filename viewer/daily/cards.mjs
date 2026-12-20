import {canJoin,groupSteps} from './plan.mjs';
import spots from './scene-catalog.json' with {type:'json'};
import {roomState,applyTool,operations} from './room.mjs';
import {toolNames,trace} from './diagnostics.mjs';

const storageKey='daily.choreography.1';
const types={set_accessory:'首饰',demonstrate:'互动演示',play_gesture:'动作',set_expression:'表情',set_view:'取景',set_facing:'转身',change_scene:'场景',
  focus_object:'看向',use_object:'操作物件',set_light:'光线',set_outfit:'服装',release_expression:'放松表情',stop_performance:'收势'};
const fields={set_accessory:'accessories',demonstrate:'demos',play_gesture:'gestures',set_expression:'expressions',set_view:'views',set_facing:'facings',
  change_scene:'scenes',set_outfit:'outfits',set_light:'lights'};
const labels={on:'戴上首饰',off:'收起首饰',posture:'肩颈姿态',hair:'发丝行波',volume:'衣料回弹',jewels:'耳坠摆动',moon:'月亮',window:'窗外',telescope:'望远镜',book:'书本',tilt:'歪头',nod:'点头'};
const lights={dusk:'暮光',moon:'月夜提灯',original:'原画',candle:'烛火',auto:'随景调光'};
const sides={auto:'跟随选择',left:'角色左侧',right:'角色右侧'};
const duration={'0':'自然时长',500:'保持 0.5 秒',1000:'保持 1 秒',2000:'保持 2 秒',3000:'保持 3 秒',5000:'保持 5 秒',keep:'一直保持'};
const examples=[
  {name:'月下相遇',steps:[{tool:'change_scene',target:'observatory'},{tool:'focus_object',target:'moon'},
    {tool:'play_gesture',target:'present',expression:'joy',side:'right'}]},
  {name:'回头问好',steps:[{tool:'set_view',target:'bust'},{tool:'set_facing',target:'left'},
    {tool:'set_facing',target:'front'},{tool:'play_gesture',target:'wave',side:'left',expression:'joy'}]},
  {name:'窗边小憩',steps:[{tool:'change_scene',target:'rain_study'},{tool:'focus_object',target:'window'},
    {tool:'play_gesture',target:'breath',expression:'relieved'}]}
];
// Rebuild from a closed list of stage controls. No scripts, URLs, speech,
// persistent preferences, microphone or call controls can become card steps.
export function cardData(value){
  const reject=()=>{throw Error('请检查卡片名称、内容和时长');};
  if(!value||typeof value.name!=='string'||!value.name.trim()||value.name.length>24||
    !Array.isArray(value.steps)||value.steps.length<1||value.steps.length>8)reject();
  let total=0;
  const steps=value.steps.map(entry=>{
    if(!entry||typeof entry.tool!=='string'||!Object.hasOwn(types,entry.tool))reject();
    const s={tool:entry.tool,target:entry.target??''};
    if(entry.together!=null&&typeof entry.together!=='boolean')reject();
    if(entry.together)s.together=true;
    if((fields[s.tool]||['focus_object','use_object'].includes(s.tool))&&!s.target)reject();
    if(typeof s.target!=='string'||!/^[a-z0-9_-]{0,40}$/.test(s.target)||s.target==='all')reject();
    if(['play_gesture','set_expression'].includes(s.tool)){
      if(entry.durationMs!=null&&(!Number.isInteger(entry.durationMs)||entry.durationMs<0||entry.durationMs>20000))reject();
      if(entry.hold!=null&&typeof entry.hold!=='boolean')reject();
      if(entry.durationMs){s.durationMs=entry.durationMs;total+=s.durationMs;}
      else if(entry.hold)s.hold=true;
      if(s.tool==='play_gesture'){
        if(entry.side!=null&&(typeof entry.side!=='string'||!Object.hasOwn(sides,entry.side)))reject();
        if(entry.expression!=null&&(typeof entry.expression!=='string'||!/^[a-z_]{1,24}$/.test(entry.expression)))reject();
        if(entry.footwork!=null){
          if(!['shift','step','tap','forward','heel','knee','walk','backstep','ankle','shoe'].includes(entry.footwork))reject();
          s.footwork=entry.footwork;
        }
        if(entry.side)s.side=entry.side;
        if(entry.expression)s.expression=entry.expression;
      }
    }
    return s;
  });
  if(total>22000)throw Error('总保持时间超过 22 秒，请缩短动作');
  try{groupSteps(steps);}catch{throw Error('同时执行的步骤占用了同一控制项');}
  return {name:value.name.trim(),steps};
}
function read(){
  try{
    const data=JSON.parse(localStorage.getItem(storageKey)||'[]');
    return data.slice(0,30).flatMap(c=>{try{return [cardData(c)];}catch{return [];}});
  }catch{return [];}
}
const $=id=>document.getElementById(id);
const button=(text,title,action)=>{
  const el=document.createElement('button');
  el.type='button';el.textContent=text;el.title=title;el.setAttribute('aria-label',title);el.onclick=action;
  return el;
};
function picker(title,options,value,change){
  const el=document.createElement('select');
  el.setAttribute('aria-label',title);
  if(!Object.hasOwn(options,value))el.add(new Option('请重新选择',value));
  for(const [id,text] of Object.entries(options))el.add(new Option(text,id));
  el.value=value;el.onchange=()=>change(el.value);
  return el;
}
function options(tool,caps,scene){
  if(tool==='use_object')return operations(scene);
  if(tool==='focus_object')return Object.fromEntries(Object.keys(spots[scene]||{}).map(k=>[k,labels[k]]));
  const attr={set_expression:'expr',set_view:'view',set_facing:'facing'}[tool];
  const buttons=attr?[...document.querySelectorAll('button[data-'+attr+']')]:[];
  return Object.fromEntries((caps[fields[tool]]||[]).map(k=>[k,
    buttons.find(b=>b.dataset[attr]===k)?.textContent.trim()||
    (tool==='set_light'?lights[k]:window.DailyMotion?.catalog[k]?.label||
      window.DailyScenes?.options[k]?.label||window.DailyWardrobe?.presets[k]?.label||labels[k])||k]));
}
const errors={unsupported:'所选内容在当前场景不可用',invalid:'请检查时长或动作',view_locked:'需要换镜头，请先解除锁定',
  quiet:'请先关闭减弱动作',busy:'角色正在进行其他动作',not_visible:'动作未入镜',stale:'场景已变更',
  interrupted:'已中止',timeout:'时长超过 22 秒',load_failed:'素材暂时不可用'};
export function mountCards(){
  const library=$('card-library'),name=$('card-name'),list=$('card-steps'),play=$('card-start'),
    stop=$('card-stop'),remove=$('card-delete'),add=$('card-add'),save=$('card-save'),file=$('card-file');
  const note=text=>{$('card-feedback').textContent=text;};
  let cards=read(),selected='',steps=[],current=null,last=null;
  function libraryOptions(){
    library.replaceChildren(new Option('我的编排',''));
    examples.forEach((x,i)=>library.add(new Option(x.name,'demo'+i)));
    if(last)library.add(new Option('上次对话中的组合','last'));
    cards.forEach((x,i)=>library.add(new Option('★ '+x.name,'local'+i)));
    library.value=selected;
    remove.disabled=!selected.startsWith('local')||!!current;
    save.textContent=selected.startsWith('local')?'保存':'收藏';
  }
  function render(){
    const {capabilities:caps,scene}=roomState();
    let at=scene,batch=[];
    list.replaceChildren();
    steps.forEach((step,i)=>{
      const li=document.createElement('li'),head=document.createElement('div'),num=document.createElement('strong');
      num.textContent='第 '+(i+1)+' 步';head.className='step-head';
      const move=d=>{[steps[i],steps[i+d]]=[steps[i+d],steps[i]];render();};
      const up=button('↑','前移一步',()=>move(-1)),down=button('↓','后移一步',()=>move(1));
      up.disabled=i===0;down.disabled=i===steps.length-1;
      head.append(num,up,down,button('×','移除这一步',()=>{steps.splice(i,1);render();}));li.append(head);
      const row=(...nodes)=>{const r=document.createElement('div');r.className='cards-tools';r.append(...nodes);li.append(r);};
      const here=at,choices=options(step.tool,caps,here);
      row(picker('步骤类型',types,step.tool,tool=>{
        steps[i]={tool,target:Object.keys(options(tool,caps,here))[0]||''};render();
      }),...(fields[step.tool]||['focus_object','use_object'].includes(step.tool)?[picker('动作目标',choices,step.target,t=>{
        step.target=t;
        if(step.tool==='play_gesture')delete step.footwork;
        if(['change_scene','play_gesture'].includes(step.tool))render();
      })]:[]));
      if(canJoin(batch,step)){
        row(picker('开始时机',{after:'上一步结束后',together:'与上一步同时'},step.together?'together':'after',
          v=>{step.together=v==='together';render();}));
      }else delete step.together;
      if(!step.together)batch=[];
      batch.push(step);
      if(step.tool==='change_scene')at=step.target;
      const isFoot=k=>window.DailyMotion?.catalog[k]?.group==='feet';
      if(step.tool==='play_gesture'&&!['nod','tilt'].includes(step.target)&&!isFoot(step.target)){
        const feet=Object.entries(options('play_gesture',caps,here)).filter(([k])=>isFoot(k));
        row(picker('搭配脚步',{none:'自然站姿',...Object.fromEntries(feet)},step.footwork||'none',
          v=>{if(v==='none')delete step.footwork;else step.footwork=v;}));
      }
      if(step.tool==='play_gesture')row(
        picker('动作侧别',sides,step.side||'auto',v=>step.side=v),
        picker('搭配表情',{none:'自然神态',...options('set_expression',caps,here)},step.expression||'none',v=>step.expression=v));
      if(['set_expression','play_gesture'].includes(step.tool)){
        const times={...duration},key=step.hold?'keep':String(step.durationMs||0);
        if(!Object.hasOwn(times,key))times[key]='保持 '+Number(key)/1000+' 秒';
        row(picker('保持时间',times,key,v=>{step.hold=v==='keep';step.durationMs=step.hold?0:Number(v);}));
      }
      list.append(li);
    });
    add.disabled=steps.length>=8;
    play.disabled=save.disabled=$('card-download').disabled=!steps.length;
  }
  function load(card,id=''){
    selected=id;steps=card.steps.map(s=>({...s}));name.value=card.name;
    libraryOptions();render();note('');
  }
  library.onchange=()=>{
    const id=library.value;
    if(!id)return load({name:'',steps:[]});
    load(id==='last'?last:id.startsWith('demo')?examples[Number(id.slice(4))]:cards[Number(id.slice(5))],id);
  };
  $('card-new').onclick=()=>{load({name:'',steps:[]});name.focus();};
  add.onclick=()=>{
    if(steps.length>=8)return;
    steps.push({tool:'play_gesture',target:'wave'});render();list.lastElementChild.scrollIntoView({block:'nearest'});
  };
  function persist(next){
    try{localStorage.setItem(storageKey,JSON.stringify(next));cards=next;return true;}
    catch{note('本机保存失败，请导出文件');return false;}
  }
  save.onclick=()=>{
    try{
      const card=cardData({name:name.value,steps});
      const i=selected.startsWith('local')?Number(selected.slice(5)):cards.length;
      if(i>=30)return note('已收藏 30 张，请先移除一张');
      if(cards.some((c,j)=>i!==j&&c.name===card.name))return note('已有同名收藏，请换个名称');
      const next=cards.slice();next[i]=card;
      if(persist(next)){load(card,'local'+i);note('已保存到本机');}
    }catch(e){note(e.message);}
  };
  remove.onclick=()=>{
    if(!selected.startsWith('local'))return;
    if(persist(cards.filter((_,i)=>'local'+i!==selected))){selected='';libraryOptions();note('已移出收藏，可重新收藏');}
  };
  $('card-open').onclick=()=>file.click();
  file.onchange=async()=>{
    const f=file.files[0];file.value='';if(!f)return;
    try{
      if(f.size>16384)throw Error();
      const data=cardData(JSON.parse(await f.text()));
      if(current)return;
      load(data);note('已载入，确认后再收藏或播放');
    }catch{note('文件无效，请导入动作卡 JSON');}
  };
  $('card-download').onclick=()=>{
    try{
      const card=cardData({name:name.value,steps});
      const url=URL.createObjectURL(new Blob([JSON.stringify(card,null,2)],{type:'application/json'}));
      const a=document.createElement('a');a.href=url;a.download='daily-card.json';a.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(e){note(e.message);}
  };
  play.onclick=async()=>{
    if(current)return;
    let cmd;
    try{cmd={tool:'play_sequence',steps:cardData({name:name.value||'预览',steps}).steps};}
    catch(e){note(e.message);return;}
    const run=current=new AbortController();
    const turnId=crypto.randomUUID(),start=performance.now();
    const disabled=[...$('detail-cards').querySelectorAll('input,button,select')].filter(x=>!x.disabled);
    disabled.forEach(x=>x.disabled=true);stop.disabled=false;
    trace({phase:'tool',tool:cmd.tool,status:'started',turnId});
    try{
      const result=await applyTool(cmd,roomState(),run.signal,d=>{
        [...list.children].forEach((node,i)=>node.classList.toggle('current',i===d.step-1));
        note(d.step+' / '+d.total+'　'+toolNames[d.tool]);
        trace({turnId,phase:'step',...d});
      });
      const failed=result.failedStep||result.completedSteps+1;
      note(result.ok?'演出结束 · '+result.completedSteps+' 步':'第 '+failed+' 步 · '+(errors[result.reason]||'暂时无法播放'));
      trace({turnId,tool:cmd.tool,phase:'result',status:result.ok?'completed':'rejected',ms:performance.now()-start,
        reason:result.reason,step:result.failedStep,total:steps.length,count:result.completedSteps});
    }finally{
      current=null;disabled.forEach(x=>x.disabled=false);stop.disabled=true;libraryOptions();render();
    }
  };
  stop.onclick=()=>current?.abort();
  window.addEventListener('daily-combination',e=>{
    try{last=cardData({name:'对话中的组合',steps:e.detail});if(!current)libraryOptions();}catch{/* Unavailable combination. */}
  });
  const reset=()=>{
    last=null;
    if(selected==='last'){current?.abort();load({name:'',steps:[]});}
    else libraryOptions();
  };
  $('clear-chat').addEventListener('click',reset);
  window.addEventListener('avatar-loaded',()=>{current?.abort();if(!current)render();});
  document.querySelector('[data-detail="cards"]').addEventListener('click',()=>{if(!current)render();});
  load(examples[0],'demo0');
}
