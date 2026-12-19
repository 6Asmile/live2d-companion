import {trace} from './diagnostics.mjs';
import {api} from './speaker.mjs';
import {explicitHangup,wantsSavedStyle} from './intent.mjs';

const tones={
  quiet:'接下来语速稍缓，音量柔和，停顿自然。保留口语的轻重音，给对方留时间。',
  natural:'接下来恢复自然聊天的语速和轻重音。倾听与分享时的语气随上下文变化。',
  lively:'接下来拉开轻重音和音高变化，转折处留出停顿。轻松时明快，认真听时放柔，避免播音腔。'
};
let active=null,getSettings=()=>null;
export function bindSettings(read){getSettings=read;}
export function callState(){
  return {calling:!!active,voiceStyle:active?.style||getSettings()?.liveStyle||'natural'};
}

// Only fixed, local performance directions can become Live instructions.
// A remote acknowledgement is needed before reporting an in-call change.
export function liveControls({channel,style,finish,showPending,speaking}){
  let pending=null,ending=null,lastVoice=-Infinity;
  function cancelEnd(){
    if(!ending)return;
    trace({phase:'session',tool:'end_call',status:'cancelled',turnId:ending.id});
    clearInterval(ending.timer);ending=null;showPending(false);
  }
  function beginEnd(id,signal){
    if(signal.aborted||active!==controls||ending)return;
    const start=performance.now();
    showPending(true);
    ending={id,timer:setInterval(()=>{
      const now=performance.now();
      if(signal.aborted||active!==controls)return cancelEnd();
      if(speaking())lastVoice=now;
      // Leave time for a brief farewell and allow a new utterance to veto.
      if(now-start<7500&&(now-start<2250||now-lastVoice<720))return;
      clearInterval(ending.timer);ending=null;showPending(false);
      trace({phase:'session',tool:'end_call',status:'completed',turnId:id});
      finish();
    },80)};
  }
  function changeStyle(target,signal){
    pending?.done(false);
    if(signal.aborted||channel.readyState!=='open')return Promise.resolve(false);
    return new Promise(resolve=>{
      const id='daily_style_'+crypto.randomUUID();
      const timer=setTimeout(()=>done(false),3600);
      const abort=()=>done(false);
      function done(confirmed){
        clearTimeout(timer);signal.removeEventListener('abort',abort);
        if(pending?.id===id)pending=null;
        if(confirmed)controls.style=target;
        resolve(confirmed);
      }
      pending={id,done};
      signal.addEventListener('abort',abort,{once:true});
      try{
        channel.send(JSON.stringify({type:'session.instructions.append',event_id:id,
          delegation_id:null,content:tones[target]+'只改变表达方式，不要念出这些要求。'}));
      }catch{done(false);}
    });
  }
  const controls={
    style:style||'natural',changeStyle,beginEnd,cancelEnd,
    get ending(){return !!ending;},
    message(msg){
      const id=msg.client_event_id||msg.error?.event_id;
      if(!id||!String(id).startsWith('daily_style_'))return false;
      if(id===pending?.id&&['session.instructions.appended','error'].includes(msg.type)){
        pending.done(msg.type!=='error');
      }
      return true;
    },
    close(){
      pending?.done(false);cancelEnd();
      if(active===controls)active=null;
    }
  };
  active?.close();active=controls;
  return controls;
}

export async function controlCall(item,text,signal,{turnId,delegated}){
  const call=active;
  if(item.tool==='end_call'){
    if(!explicitHangup(text))return {ok:false,reason:'not_requested'};
    if(!delegated||!call||item.target!=='current')return {ok:false,reason:'not_live'};
    return {ok:true,status:'scheduled',commit:()=>call.beginEnd(turnId,signal)};
  }
  const target=item.target==='current'?callState().voiceStyle:item.target;
  if(!Object.hasOwn(tones,target))return {ok:false,reason:'unsupported'};
  const persist=item.remember===true&&wantsSavedStyle(text);
  if(!persist&&!call)return {ok:false,reason:'not_live'};
  if(call&&target!==call.style&&!await call.changeStyle(target,signal))
    return {ok:false,reason:'style_unconfirmed'};
  if(persist){
    try{
      const res=await api('/api/voice-style',{liveStyle:target},signal);
      if(!res.ok||res.liveStyle!==target)throw Error();
      const cfg=getSettings();
      if(cfg)cfg.liveStyle=target;
      if(document.getElementById('settings-dialog')?.open)document.getElementById('live-style').value=target;
    }catch{return {ok:false,reason:'save_failed',voiceStyle:call?.style};}
  }
  return {ok:true,voiceStyle:target,remembered:persist};
}
