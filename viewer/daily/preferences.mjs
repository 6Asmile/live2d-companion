import {roomState,applyTool} from './room.mjs';

const key='daily.opening.1';
const $=id=>document.getElementById(id);
const choices=['scene','outfit','view'];
const tools={scene:'change_scene',outfit:'set_outfit',view:'set_view'};
function read(){
  try{return JSON.parse(localStorage.getItem(key))||{};}catch{return {};}
}
function nameOf(data){
  return typeof data.name==='string'?data.name.trim().slice(0,12):'';
}
export function mountPreferences(){
  const heading=document.querySelector('.chat-header h1'),original=heading.textContent;
  const field=id=>$('opening-'+id),say=s=>field('note').textContent=s;
  let saved=read(),run,first=true;
  function label(){
    heading.textContent=nameOf(saved)?nameOf(saved)+'，你好':original;
    field('forget').disabled=!Object.keys(saved).length;
  }
  function form(data){
    field('name').value=nameOf(data);
    const {capabilities:caps}=roomState();
    for(const k of choices){
      const options=caps[k+'s']||[];
      const title=id=>k==='scene'?window.DailyScenes.options[id].label:
        k==='outfit'?window.DailyWardrobe.presets[id].label:
        document.querySelector('button[data-view="'+id+'"]').textContent;
      const el=field(k);
      el.replaceChildren(new Option('沿用当前',''),...options.map(id=>new Option(title(id),id)));
      el.value=options.includes(data[k])?data[k]:'';
    }
  }
  function draft(){
    return {name:field('name').value.trim(),...Object.fromEntries(choices.map(k=>[k,field(k).value]))};
  }
  async function apply(data){
    const now=roomState();
    // Changing clothes can reframe the stage. Restore an explicit view
    // after the fitting even if it was the one we started with.
    const fitting=data.outfit&&data.outfit!==now.outfit;
    const steps=choices.filter(k=>data[k]&&(data[k]!==now[k]||k==='view'&&fitting))
      .map(k=>({tool:tools[k],target:data[k]}));
    if(!steps.length)return say('已是当前设置');
    // Do not start if the user locked a different camera.
    if(now.viewLocked&&steps.some(s=>s.tool==='set_view'&&s.target!==now.view))return say('请先解除取景锁定');
    run?.abort();
    const c=run=new AbortController();
    say('正在切换…');
    const result=await applyTool({tool:'play_sequence',steps},now,c.signal);
    if(run!==c)return;
    run=null;
    say(result.ok?'已应用':result.reason==='view_locked'?'请先解除取景锁定':'已停止切换，保留当前画面');
  }
  field('save').onclick=()=>{
    const next=draft();
    try{localStorage.setItem(key,JSON.stringify(next));}catch{return say('浏览器未允许保存');}
    saved=next;label();say('已保存，下次打开自动应用');
  };
  field('apply').onclick=()=>apply(draft());
  field('current').onclick=()=>{form({...roomState(),name:field('name').value});say('已填入当前画面，保存后生效');};
  field('forget').onclick=()=>{
    try{localStorage.removeItem(key);}catch{return say('无法清除浏览器数据');}
    run?.abort();run=null;saved={};form(saved);label();say('已忘记，当前画面保留');
  };
  document.querySelector('[data-detail="preferences"]').addEventListener('click',()=>{form(saved);say('');});
  async function restore(){
    if(!first||!window.avatar?.stage?.daily)return;
    first=false;
    if(!choices.some(k=>saved[k]))return;
    const stage=window.avatar.stage;
    let touched=false;
    const stop=()=>{touched=true;run?.abort();};
    const events=['pointerdown','wheel','keydown'];
    for(const event of events)window.addEventListener(event,stop,true);
    try{
      await window.DailyFittingTask;
      if(!touched&&stage===window.avatar.stage)await apply(saved);
    }finally{
      for(const event of events)window.removeEventListener(event,stop,true);
    }
  }
  label();
  if(window.__dailyLoaded)restore();
  else window.addEventListener('avatar-loaded',restore,{once:true});
}
