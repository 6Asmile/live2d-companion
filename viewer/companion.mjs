import {mountCharacterCall} from './daily/character-call.mjs';
import {mountPlayer} from './daily/accompaniment.mjs';
import {setupAnswers,followLog} from './daily/answers.mjs';
import {mountDiagnostics,trace,resetTrace} from './daily/diagnostics.mjs';
import {bindSettings} from './daily/call-controls.mjs';
import {mountRoomTools} from './daily/room-tools.mjs';
import {mountReading} from './daily/reading.mjs';
import {mountPreferences} from './daily/preferences.mjs';
import {mountCards} from './daily/cards.mjs';
import {mountRoom,cancelPerformance} from './daily/room.mjs';
import {piReply,piPackets} from './daily/agent.mjs';
import {liveExpression,mountDailyVoice} from './daily/voice.mjs';
import {SpeechTrack} from './daily/speech-track.mjs';
import {voicePackets,bindScope,scopeHeader} from './daily/speaker.mjs';
import {SpokenTurn} from './daily/speech-performance.mjs';
import {Replay} from './daily/replay.mjs';
import {mountSettings} from './model-panel.mjs';
import {ConversationDirector,normalizeSegments} from './conversation-director.mjs?v=4';

const $=id=>document.getElementById(id);
const labels={idle:'在这里陪你',listening:'我在听',thinking:'让我想一想',speaking:'正在回应'};
const moods={neutral:'平静',happy:'开心',caring:'关切',sad:'低落',curious:'好奇',surprised:'惊讶',shy:'害羞'};
let dailyVoice,characterCall,connectionState, director,config,busy=false,turn=0,controller,activeAudio,activeReply,history=[];
let failedDraft=null,performanceTurn=null,readFrame=null;
let voiceEnabled=localStorage.getItem('companion-voice')!=='off';
const root=$('companion-chat');
setupAnswers();
const replay=new Replay($('speech-replay'),$('voice-detail'),$('daily-voice-note'));
let replayState=-1;

function refreshReplay(){
  const enabled=voiceEnabled&&!dailyVoice?.capturing&&!characterCall?.active;
  const key=(enabled?1:0)|(busy?2:0)|(replay.playing?4:0)|(replay.last?8:0);
  if(replayState===key)return;
  replayState=key;
  replay.update({enabled,busy});
}

function state(name,emotion='neutral',intensity=.5){
  director?.transition(name,emotion,intensity);
  showState(name,emotion);
}
function showState(name,emotion='neutral'){
  $('conversation-status').textContent=labels[name]||labels.idle;
  root.dataset.state=name;root.dataset.emotion=emotion;
  $('emotion-label').textContent=moods[emotion]||moods.neutral;
}
function message(role,text){
  root.classList.add('has-conversation');
  const block=document.createElement('div');block.className='chat-message '+role;
  const name=document.createElement('span');name.className='message-author';name.textContent=role==='user'?'你':(window.avatar?.currentChar?.name||'亚丝娜');
  const content=document.createElement('div');content.className='message-content';content.textContent=text;
  block.append(name,content);$('chat-messages').append(block);followLog();
  return content;
}
function stop({manual=false,annotate=true,preserveStage=false}={}){
  if(!preserveStage)cancelPerformance();
  dailyVoice?.suspend();
  if(busy&&!replay.playing&&config?.speechProvider==='role')
    $('voice-detail').textContent='本地角色配音';
  if(busy&&!replay.playing&&config?.speechProvider==='realtime')
    $('voice-detail').textContent='在线 AI 合成语音';
  replay.end();
  performanceTurn?.close();performanceTurn=readFrame=null;
  const wasBusy=busy;turn++;controller?.abort();controller=null;
  if(activeAudio){activeAudio.pause();activeAudio=null;}
  if('speechSynthesis' in window)window.speechSynthesis.cancel();
  busy=false;root.dataset.audioPlaying='false';root.dataset.audioTime='0';
  window.avatar?.performancePlayer?.afterSpeech();
  if(window.avatar?.stage?.action?.source==='conversation')window.avatar.stage.stopGesture();
  director?.interrupt({release:manual});
  $('conversation-status').textContent=labels.idle;root.dataset.state='idle';root.dataset.emotion='neutral';$('emotion-label').textContent=moods.neutral;
  $('stop-reply').disabled=true;
  activeReply?.querySelectorAll('.current-sentence').forEach(line=>line.classList.remove('current-sentence'));
  if(wasBusy&&annotate&&activeReply){const tip=document.createElement('small');tip.className='interrupted';tip.textContent='已停止';activeReply.append(tip);}
  activeReply=null;
  refreshReplay();
}
async function request(path,data,signal){
  let response,result;
  try{
    response=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json',...scopeHeader()},body:JSON.stringify(data),signal});
    result=await response.json();
  }catch(error){
    if(signal?.aborted||error.name==='AbortError')throw error;
    const msg=response?'本地服务返回了无法读取的数据。请检查版本并重启日常版。':
      '连不上本机的日常版服务。请重新启动日常版，再刷新此页。';
    throw Object.assign(Error(msg),{kind:'local'});
  }
  if(!response.ok||!result||typeof result!=='object'){
    const msg=typeof result?.error==='string'?result.error:'请求失败，请稍后重试。';
    throw Object.assign(Error(msg),{kind:result?.kind||'service'});
  }
  return result;
}
function updateRecovery(){
  const same=failedDraft?.text===$('chat-input').value.trim();
  $('chat-retry').hidden=!same;
  $('chat-diagnose').hidden=!config||config.provider==='demo'||failedDraft?.kind==='local';
  $('chat-recover').hidden=!failedDraft||(!same&&$('chat-diagnose').hidden);
}
function showFailure(error,text,content){
  failedDraft={text,content,kind:error.kind};
  content.parentNode.classList.add('unanswered');
  $('chat-error').dataset.kind=error.kind||'response';
  $('chat-error').textContent=error.message;
  if(!$('chat-input').value)$('chat-input').value=text;
  updateRecovery();
  connectionState?.('failed');
}
async function prepare(text,signal){
  if(!voiceEnabled)return null;
  if(config?.speechProvider==='browser'||(!config?.systemSpeech&&config?.speechProvider!=='realtime'))return {browser:true};
  try{return await request('/api/tts',{text},signal);}catch(error){
    if(error.name==='AbortError')return null;
    return {browser:true,unavailable:error.message};
  }
}
function playAudio(data,text,signal,drive){
  return new Promise((resolve,reject)=>{
    if(signal.aborted){reject(new DOMException('Aborted','AbortError'));return;}
    const bytes=Uint8Array.from(atob(data.audio),c=>c.charCodeAt(0));
    const url=URL.createObjectURL(new Blob([bytes],{type:data.mime}));const audio=new Audio(url);activeAudio=audio;
    let done=false;
    const track=new SpeechTrack(text,data.frames,data.rate);
    const finish=error=>{
      if(done)return;done=true;signal.removeEventListener('abort',abort);audio.pause();
      if(activeAudio===audio)activeAudio=null;
      if(readFrame===animate)readFrame=null;
      URL.revokeObjectURL(url);director.mouth(0);root.dataset.audioPlaying='false';
      if(error)reject(error);else resolve();
    };
    const abort=()=>finish(new DOMException('Aborted','AbortError'));signal.addEventListener('abort',abort,{once:true});
    const animate=()=>{
      const t=audio.currentTime,active=!audio.paused&&!audio.ended&&audio.readyState>=2;
      drive({t,track,active});
      root.dataset.audioTime=t.toFixed(3);
      root.dataset.audioPlaying=String(active);
    };
    audio.onended=()=>finish();audio.onerror=()=>finish(Error('语音暂时无法播放。'));
    audio.play().then(()=>{if(done)return;$('voice-detail').textContent='系统语音 · 音频口型';readFrame=animate;}).catch(finish);
  });
}
function browserSpeech(text,signal,drive){
  return new Promise((resolve,reject)=>{
    if(signal.aborted){reject(new DOMException('Aborted','AbortError'));return;}
    if(!('speechSynthesis' in window)){reject(Error('浏览器不支持语音。'));return;}
    const synth=window.speechSynthesis,utterance=new SpeechSynthesisUtterance(text);utterance.lang='zh-CN';utterance.rate=.98;
    const voices=synth.getVoices();utterance.voice=voices.find(v=>v.lang==='zh-CN')||voices.find(v=>v.lang.startsWith('zh'))||null;
    const articulation=new AvatarSpeech.Utterance(text,utterance.rate);
    if(!utterance.voice){reject(Error('没有可用的中文音色。'));return;}
    let start=0,pausedAt=null,done=false;
    const timeout=setTimeout(()=>{finish(Error('浏览器语音超时。'));synth.cancel();},Math.max(12000,text.length*650));
    const finish=error=>{
      if(done)return;
      done=true;clearTimeout(timeout);
      if(readFrame===animate)readFrame=null;
      signal.removeEventListener('abort',abort);
      director.mouth(0);
      root.dataset.audioPlaying='false';
      if(error)reject(error);else resolve();
    };
    const abort=()=>{finish(new DOMException('Aborted','AbortError'));synth.cancel();};
    signal.addEventListener('abort',abort,{once:true});
    const animate=()=>{
      if(done||pausedAt!=null)return;
      const t=Math.max(0,(performance.now()-start)/1000);
      const pose=articulation.sample(t);
      drive({t,pose,active:true});
      root.dataset.audioTime=t.toFixed(3);
    };
    utterance.onstart=()=>{
      if(done||signal.aborted)return;
      start=performance.now();
      root.dataset.audioPlaying='true';
      $('voice-detail').textContent='浏览器语音 · 音节估算口型';
      readFrame=animate;
    };
    utterance.onboundary=e=>{
      if(!done&&pausedAt==null)articulation.boundary(e.charIndex,(performance.now()-start)/1000);
    };
    utterance.onpause=()=>{
      if(done||pausedAt!=null)return;
      pausedAt=performance.now();
      if(readFrame===animate)readFrame=null;
      director.mouth(0);
      root.dataset.audioPlaying='false';
    };
    utterance.onresume=()=>{
      if(done||pausedAt==null)return;
      start+=performance.now()-pausedAt;
      pausedAt=null;
      root.dataset.audioPlaying='true';
      readFrame=animate;
    };
    utterance.onend=()=>finish();
    utterance.onerror=e=>finish(Error('浏览器语音不可用：'+e.error));
    synth.speak(utterance);
  });
}
async function availableVoices(signal){
  const synth=window.speechSynthesis;
  if(!synth||!synth.addEventListener||synth.getVoices().some(v=>v.lang.startsWith('zh'))||signal.aborted)return;
  await new Promise(resolve=>{
    const done=()=>{clearTimeout(timer);synth.removeEventListener('voiceschanged',done);
      signal.removeEventListener('abort',done);resolve();};
    const timer=setTimeout(done,650);synth.addEventListener('voiceschanged',done,{once:true});
    signal.addEventListener('abort',done,{once:true});
  });
}
async function speak(data,text,signal,drive){
  if(!voiceEnabled)return;
  if(data?.unavailable&&!signal.aborted){
    window.avatar?.showBadge(data.unavailable,3);
  }
  try{
    if(data&&!data.browser){await playAudio(data,text,signal,drive);return true;}
    await availableVoices(signal);
    await browserSpeech(text,signal,drive);
  }
  catch(error){if(error.name==='AbortError')throw error;
    if(data&&!data.browser){try{await availableVoices(signal);await browserSpeech(text,signal,drive);return;}catch(fallback){if(fallback.name==='AbortError')throw fallback;}}
    if(signal.aborted)return;
    $('voice-detail').textContent='语音不可用 · 可继续文字对话';director.mouth(0);
  }
}
async function replaySpeech(){
  if(replay.playing){stop({annotate:false});return;}
  if(!voiceEnabled||busy||dailyVoice.capturing)return;
  stop({annotate:false});
  const id=turn;controller=new AbortController();
  const {signal}=controller,take=replay.begin(signal);
  busy=true;refreshReplay();
  $('stop-reply').disabled=false;
  const spoken=performanceTurn=new SpokenTurn(director,take.segments,(i,s)=>{
    replay.show(i,s);root.dataset.segment=String(i);showState('speaking',s.emotion);
  });
  try{
    if(take.local){
      for(const [i,audio] of take.local.entries()){
        if(signal.aborted)return;
        await playAudio(audio,take.segments[i].text,signal,tick=>spoken.frame({...tick,index:i}));
        if(spoken.clock)spoken.clock.ended=true;
      }
    }else{
      // A missing take must never fall through to a paid speech endpoint.
      if(!take.packets)throw Error('暂无可重播的语音。');
      await dailyVoice.speak(take.segments,signal,spoken,take.packets,{replay:true});
    }
  }catch(e){
    if(!signal.aborted&&id===turn)$('chat-error').textContent='回放未完成。'+e.message;
  }finally{
    if(id===turn){
      spoken.close();replay.end();performanceTurn=readFrame=null;
      controller=null;busy=false;$('stop-reply').disabled=true;
      director.finish();showState('idle',director.emotion);refreshReplay();
    }
  }
}
async function send(text,fromCall=false){
  text=text.trim();if(!text)return;
  if(dailyVoice?.calling||characterCall?.active&&!fromCall){$('chat-error').textContent='通话中，挂断后可发送文字。草稿已保留。';return;}
  stop({preserveStage:true});const id=turn;controller=new AbortController();const signal=controller.signal;
  if(voiceEnabled&&['role','realtime'].includes(config?.speechProvider))dailyVoice?.prepare();
  // Reuse the bubble when retrying the exact unanswered line. Only
  // acknowledged turns enter model history. No automatic, billable retry.
  const content=failedDraft?.text===text&&failedDraft.content.isConnected?
    failedDraft.content:message('user',text);
  content.parentNode.classList.remove('unanswered');
  failedDraft=null;updateRecovery();delete $('chat-error').dataset.kind;
  busy=true;$('stop-reply').disabled=false;$('chat-error').textContent='';if(!fromCall)$('chat-input').value='';state('thinking');
  root.dataset.turn=String(id);
  const payload={text,history:history.slice(-12)};
  const sent=performance.now();
  const usePi=config?.chatEngine==='pi'&&config.provider==='openai';
  const narrated=voiceEnabled&&config?.speechProvider==='realtime'&&config.spokenReply&&window.dailyPlayer?.vocal?.state==='empty'&&
    !(usePi&&window.dailyPlayer?.vocal?.picks?.length);
  const stream=!narrated?null:usePi?piPackets(payload,signal,{spoken:true}):
    voicePackets('/api/studio/dialogue',{...payload,confirm:true},signal);
  try{
    const answer=stream?(await stream.next()).value?.answer:
      usePi?await piReply(payload,signal):await request('/api/chat',payload,signal);
    if(id!==turn)return;
    const segments=normalizeSegments(answer?.segments);if(!segments.length)throw Error('没有收到回复，请重试。');
    if(voiceEnabled)replay.last=null;
    if(answer.mode==='model')connectionState?.('answered');
    const received=performance.now();
    activeReply=message('assistant','');
    const lines=segments.map(s=>{const p=document.createElement('p');p.textContent=s.text;activeReply.append(p);return p;});
    // The full text is already visible. Stopping narration must not leave
    // the next request with an unanswered user message.
    const spokenText=segments.map(s=>s.text).join('');
    const full=answer.text?.startsWith(spokenText)?answer.text:spokenText;
    if(full.length>spokenText.length){
      const rest=document.createElement('p');rest.textContent=full.slice(spokenText.length);activeReply.append(rest);
      if(voiceEnabled){const note=document.createElement('small');note.textContent='长回复仅朗读前一部分';activeReply.append(note);}
    }
    history.push({role:'user',content:text},{role:'assistant',content:Array.from(full).slice(0,2000).join('')});
    history=history.slice(-12);
    followLog();
    window.avatar.refocus();
    if(window.dailyPlayer?.vocal?.state==='playing'){
      director.finish();state('idle');return;
    }
    segments[0].requested=answer.requested===true;
    const show=(i,s)=>{
      lines.forEach((line,j)=>line.classList.toggle('current-sentence',j===i));
      root.dataset.segment=String(i);
      showState('speaking',s.emotion);
    };
    const spoken=performanceTurn=new SpokenTurn(director,segments,show);
    if(voiceEnabled)await window.avatar.performancePlayer?.beforeSpeech(signal);
    if(signal.aborted||id!==turn)return;
    if(voiceEnabled&&['role','realtime'].includes(config?.speechProvider)){
      try{
        const packets=await dailyVoice.speak(segments,signal,spoken,stream,{sent,received});
        if(!signal.aborted&&id===turn)replay.last=packets?{segments,lines,packets}:null;
      }catch(e){
        if(signal.aborted||e.name==='AbortError')throw e;
        $('chat-error').textContent=(config?.speechProvider==='role'?'本地配音未完成。':'GPT 配音未完成。')+e.message;
        $('voice-detail').textContent='可在模型与语音中切换音色';
        if(window.avatar?.stage?.action?.source==='conversation')window.avatar.stage.stopGesture();
      }
    }else{
      const local=[];
      let next=prepare(segments[0].text,signal);
      for(let i=0;i<segments.length;i++){
        const audio=await next;if(signal.aborted||id!==turn)return;
        next=i+1<segments.length?prepare(segments[i+1].text,signal):Promise.resolve(null);
        if(voiceEnabled&&await speak(audio,segments[i].text,signal,tick=>spoken.frame({...tick,index:i})))
          local.push(audio);
        if(signal.aborted||id!==turn)return;
        // Quiet mode and unavailable system voices still show the requested
        // expression. They never invent mouth movement or a playback time.
        if(!voiceEnabled||spoken.index!==i||!spoken.started){
          director.beginSegment(segments[i]);show(i,segments[i]);
          await new Promise(resolve=>{
            const timer=setTimeout(resolve,Math.min(2400,Math.max(900,segments[i].text.length*60)));
            signal.addEventListener('abort',()=>{clearTimeout(timer);resolve();},{once:true});
          });
        }
        if(signal.aborted||id!==turn)return;
        if(spoken.clock)spoken.clock.ended=true;
      }
      if(voiceEnabled)replay.last=local.length===segments.length&&
        local.reduce((sum,a)=>sum+a.frames.length/a.rate,0)<=60?{segments,lines,local}:null;
    }
    if(id!==turn)return;
    spoken.close();performanceTurn=null;
    lines.forEach(line=>line.classList.remove('current-sentence'));
    window.avatar.performancePlayer?.afterSpeech();director.finish();root.dataset.state='idle';$('conversation-status').textContent=labels.idle;
  }catch(error){
    if(error.name!=='AbortError'&&id===turn){
      if(!activeReply)showFailure(error,text,content);
      else $('chat-error').textContent=error.message;
      state('idle');
    }
  }
  finally{
    stream?.return().catch(()=>{});
    if(id===turn){
      performanceTurn?.close();performanceTurn=readFrame=null;
      window.avatar.performancePlayer?.afterSpeech();busy=false;$('stop-reply').disabled=true;activeReply=null;controller=null;
      refreshReplay();
    }
  }
}
function init(){
  mountRoom();mountRoomTools();mountReading();mountCards();mountPreferences();mountDiagnostics();bindSettings(()=>config);
  window.dailyPlayer=mountPlayer();
  director=new ConversationDirector(window.avatar);
  dailyVoice=mountDailyVoice({director,config:()=>config,state,showState,say:message,stop:()=>stop()});
  characterCall=mountCharacterCall({config:()=>config,stop,send,state,
    isVoiced:()=>voiceEnabled,occupied:()=>dailyVoice.capturing||busy});
  // Sample before the rig sub-steps, in the same frame as drawing the lips.
  window.avatar.tickSpeech=()=>{
    window.dailyPlayer.tick(window.avatar);
    dailyVoice.tick();readFrame?.();director.tick();refreshReplay();
    if(root.dataset.state==='idle'&&root.dataset.emotion!==director.emotion)showState('idle',director.emotion);
  };
  $('chat-form').addEventListener('submit',e=>{e.preventDefault();send($('chat-input').value);});
  $('chat-input').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();send($('chat-input').value);}});
  $('chat-retry').onclick=()=>{
    if(!busy&&failedDraft?.text===$('chat-input').value.trim())send(failedDraft.text);
  };
  $('chat-diagnose').onclick=()=>{
    $('open-settings').click();
    document.querySelector('[data-settings=service]').click();
    if($('settings-dialog').open&&!$('check-model').hidden)$('check-model').click();
  };
  function onDraft(event){
    updateRecovery();
    if(busy||dailyVoice.calling||event.isComposing)return;
    const draft=$('chat-input').value.trim(),phase=draft?'listening':'idle';
    const mood=draft?liveExpression(draft,true):'neutral';
    // Typing another character must not restart the listening gesture.
    if(director.state!==phase||director.emotion!==mood)state(phase,mood,.34);
  }
  $('chat-input').addEventListener('input',onDraft);
  $('chat-input').addEventListener('compositionend',onDraft);
  $('stop-reply').addEventListener('click',()=>{
    if(!dailyVoice.calling){stop();return;}
    cancelPerformance();dailyVoice.manual();
  });
  $('speech-replay').addEventListener('click',replaySpeech);
  window.addEventListener('avatar-manual-control',event=>{
    // The room owns manual pose channels. A local override must not abort
    // a spoken reply, shut the microphone or reset unrelated joints.
    if(event.detail?.scope){
      trace({phase:'manual',status:'applied',reason:event.detail.scope});
      return;
    }
    if(dailyVoice.calling){
      trace({phase:'manual',status:'interrupted'});
      cancelPerformance();
      dailyVoice.manual();
    }else stop({manual:true});
  });
  $('voice-toggle').textContent=voiceEnabled?'声音：开':'声音：关';$('voice-toggle').setAttribute('aria-pressed',String(voiceEnabled));
  $('voice-toggle').addEventListener('click',()=>{voiceEnabled=!voiceEnabled;localStorage.setItem('companion-voice',voiceEnabled?'on':'off');$('voice-toggle').textContent=voiceEnabled?'声音：开':'声音：关';$('voice-toggle').setAttribute('aria-pressed',String(voiceEnabled));if(busy)stop();$('voice-detail').textContent=voiceEnabled?'回复时朗读':'静音 · 保留表情与动作';});
  $('clear-chat').addEventListener('click',()=>{stop();history=[];replay.last=null;refreshReplay();
    resetTrace();dailyVoice.clearTiming();dailyVoice.resetDraft(false);
    if(failedDraft?.text===$('chat-input').value.trim())$('chat-input').value='';
    failedDraft=null;updateRecovery();delete $('chat-error').dataset.kind;
    root.classList.remove('has-conversation');$('chat-messages').replaceChildren();$('chat-error').textContent='';});
  window.addEventListener('resize',()=>requestAnimationFrame(()=>{followLog();}));
  document.querySelectorAll('[data-prompt]').forEach(button=>button.addEventListener('click',()=>send(button.dataset.prompt)));
  connectionState=mountSettings(request,(data,first)=>{
    const changed=config&&(data.scope!==config.scope||data.provider!==config.provider||data.baseUrl!==config.baseUrl);
    if(!first&&(changed||!dailyVoice.calling))stop();
    if(changed){
      resetTrace();history=[];failedDraft=null;replay.last=null;dailyVoice.clearTiming();dailyVoice.resetDraft(true);
      $('chat-messages').replaceChildren();root.classList.remove('has-conversation');
      $('chat-error').textContent='已切换服务，从新对话开始。';refreshReplay();updateRecovery();
    }
    config=data;bindScope(data);dailyVoice.update();
    const web=$('web-enabled');
    web.disabled=data.chatEngine!=='pi'||data.provider!=='openai';
    web.checked=!web.disabled&&localStorage.getItem('daily:web')!=='off';
    web.parentElement.title=web.disabled?'请先在模型与语音中启用 OpenAI 和 Pi 自动联动':'由 Pi 判断是否联网，按 OpenAI API 用量计费';
    const v=window.avatar,light=data.renderScale==='light';
    if(!!v.lightSurface!==light){v.lightSurface=light;v.sizeSurface();}
  });

  state('idle');
}
if(window.avatar)init();else window.addEventListener('avatar-ready',init,{once:true});
