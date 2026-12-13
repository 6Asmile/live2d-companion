import {mountDailyVoice} from './daily/voice.mjs';
import {mountSettings} from './model-panel.mjs';
import {ConversationDirector,normalizeSegments} from './conversation-director.mjs?v=4';

const $=id=>document.getElementById(id);
const labels={idle:'在这里陪你',listening:'我在听',thinking:'让我想一想',speaking:'正在回应'};
const moods={neutral:'平静',happy:'开心',caring:'关切',sad:'低落',curious:'好奇',surprised:'惊讶',shy:'害羞'};
let dailyVoice,connectionState, director,config,busy=false,turn=0,controller,activeAudio,activeReply,history=[];
let failedDraft=null;
let voiceEnabled=localStorage.getItem('companion-voice')!=='off';
const root=$('companion-chat');

function state(name,emotion='neutral',intensity=.5){
  director?.transition(name,emotion,intensity);
  $('conversation-status').textContent=labels[name]||labels.idle;
  root.dataset.state=name;root.dataset.emotion=emotion;
  $('emotion-label').textContent=moods[emotion]||moods.neutral;
}
function message(role,text){
  root.classList.add('has-conversation');
  const block=document.createElement('div');block.className='chat-message '+role;
  const name=document.createElement('span');name.className='message-author';name.textContent=role==='user'?'你':'伙伴';
  const content=document.createElement('div');content.className='message-content';content.textContent=text;
  block.append(name,content);$('chat-messages').append(block);$('chat-messages').scrollTop=$('chat-messages').scrollHeight;
  return content;
}
function stop({manual=false,annotate=true}={}){
  dailyVoice?.suspend();
  const wasBusy=busy;turn++;controller?.abort();controller=null;
  if(activeAudio){activeAudio.pause();activeAudio=null;}
  if('speechSynthesis' in window)window.speechSynthesis.cancel();
  busy=false;root.dataset.audioPlaying='false';root.dataset.audioTime='0';
  window.avatar?.performancePlayer?.afterSpeech();
  if(window.avatar?.stage?.action?.source==='conversation')window.avatar.stage.stopGesture();
  director?.interrupt({release:manual});
  $('conversation-status').textContent=labels.idle;root.dataset.state='idle';root.dataset.emotion='neutral';$('emotion-label').textContent=moods.neutral;
  $('stop-reply').disabled=true;
  if(wasBusy&&annotate&&activeReply){const tip=document.createElement('small');tip.className='interrupted';tip.textContent='已停止';activeReply.append(tip);}
  activeReply=null;
}
async function request(path,data,signal){
  let response,result;
  try{
    response=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal});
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
  if(config?.speechProvider==='realtime'&&dailyVoice)return {stream:true};
  if(config?.speechProvider==='browser'||(!config?.systemSpeech&&config?.speechProvider!=='realtime'))return {browser:true};
  try{return await request('/api/tts',{text},signal);}catch(error){
    if(error.name==='AbortError')return null;
    return {browser:true,unavailable:error.message};
  }
}
function playAudio(data,text,signal){
  return new Promise((resolve,reject)=>{
    if(signal.aborted){reject(new DOMException('Aborted','AbortError'));return;}
    const bytes=Uint8Array.from(atob(data.audio),c=>c.charCodeAt(0));
    const url=URL.createObjectURL(new Blob([bytes],{type:data.mime}));const audio=new Audio(url);activeAudio=audio;
    let frame,done=false;
    const cues=AvatarSpeech.sentenceCues(text,data.frames.length/data.rate);
    const finish=error=>{if(done)return;done=true;cancelAnimationFrame(frame);signal.removeEventListener('abort',abort);audio.pause();if(activeAudio===audio)activeAudio=null;URL.revokeObjectURL(url);director.mouth(0);root.dataset.audioPlaying='false';error?reject(error):resolve();};
    const abort=()=>finish(new DOMException('Aborted','AbortError'));signal.addEventListener('abort',abort,{once:true});
    const animate=()=>{
      const t=audio.currentTime,open=data.frames[Math.floor(t*data.rate)]||0;
      director.mouth(open,AvatarSpeech.cueAt(cues,t));
      root.dataset.audioTime=t.toFixed(3);
      root.dataset.audioPlaying=String(!audio.paused&&!audio.ended);
      frame=requestAnimationFrame(animate);
    };
    audio.onended=()=>finish();audio.onerror=()=>finish(Error('语音暂时无法播放。'));
    audio.play().then(()=>{if(done)return;$('voice-detail').textContent=(data.source==='realtime'?'在线 AI 合成':'系统语音')+' · 音频口型';animate();}).catch(finish);
  });
}
function browserSpeech(text,signal){
  return new Promise((resolve,reject)=>{
    if(signal.aborted){reject(new DOMException('Aborted','AbortError'));return;}
    if(!('speechSynthesis' in window)){reject(Error('浏览器不支持语音。'));return;}
    const synth=window.speechSynthesis,utterance=new SpeechSynthesisUtterance(text);utterance.lang='zh-CN';utterance.rate=.98;
    const voices=synth.getVoices();utterance.voice=voices.find(v=>v.lang==='zh-CN')||voices.find(v=>v.lang.startsWith('zh'))||null;
    const articulation=new AvatarSpeech.Utterance(text,utterance.rate);
    if(!utterance.voice){reject(Error('没有可用的中文音色。'));return;}
    let frame,start=0,pausedAt=null,done=false;
    const timeout=setTimeout(()=>{finish(Error('浏览器语音超时。'));synth.cancel();},Math.max(12000,text.length*650));
    const finish=error=>{
      if(done)return;
      done=true;clearTimeout(timeout);
      cancelAnimationFrame(frame);
      signal.removeEventListener('abort',abort);
      director.mouth(0);
      root.dataset.audioPlaying='false';
      if(error)reject(error);else resolve();
    };
    const abort=()=>{finish(new DOMException('Aborted','AbortError'));synth.cancel();};
    signal.addEventListener('abort',abort,{once:true});
    const animate=now=>{
      if(done||pausedAt!=null)return;
      const t=Math.max(0,(now-start)/1000);
      const pose=articulation.sample(t);
      director.mouth(pose.open,pose.shape);
      root.dataset.audioTime=t.toFixed(3);
      frame=requestAnimationFrame(animate);
    };
    utterance.onstart=()=>{
      if(done||signal.aborted)return;
      start=performance.now();
      root.dataset.audioPlaying='true';
      $('voice-detail').textContent='浏览器语音 · 音节估算口型';
      frame=requestAnimationFrame(animate);
    };
    utterance.onboundary=e=>{
      if(!done&&pausedAt==null)articulation.boundary(e.charIndex,(performance.now()-start)/1000);
    };
    utterance.onpause=()=>{
      if(done||pausedAt!=null)return;
      pausedAt=performance.now();
      cancelAnimationFrame(frame);
      director.mouth(0);
      root.dataset.audioPlaying='false';
    };
    utterance.onresume=()=>{
      if(done||pausedAt==null)return;
      start+=performance.now()-pausedAt;
      pausedAt=null;
      root.dataset.audioPlaying='true';
      frame=requestAnimationFrame(animate);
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
async function speak(data,text,signal){
  if(!voiceEnabled)return;
  if(data?.stream){
    try{await dailyVoice.speak(text,signal);return;}
    catch(e){
      if(signal.aborted||e.name==='AbortError')throw e;
      $('chat-error').textContent='GPT 配音未完成。'+e.message;
      $('voice-detail').textContent='可在模型与语音中切换音色';
      return;
    }
  }
  if(data?.unavailable&&!signal.aborted){
    window.avatar?.showBadge(data.unavailable,3);
  }
  try{if(data&&!data.browser)await playAudio(data,text,signal);else {await availableVoices(signal);await browserSpeech(text,signal);}}
  catch(error){if(error.name==='AbortError')throw error;
    if(data&&!data.browser){try{await availableVoices(signal);await browserSpeech(text,signal);return;}catch(fallback){if(fallback.name==='AbortError')throw fallback;}}
    if(signal.aborted)return;
    $('voice-detail').textContent='语音不可用 · 可继续文字对话';director.mouth(0);
  }
}
async function send(text){
  text=text.trim();if(!text)return;
  stop();const id=turn;controller=new AbortController();const signal=controller.signal;
  if(voiceEnabled&&config?.speechProvider==='realtime')dailyVoice?.prepare();
  // Reuse the bubble when retrying the exact unanswered line. Only
  // acknowledged turns enter model history. No automatic, billable retry.
  const content=failedDraft?.text===text&&failedDraft.content.isConnected?
    failedDraft.content:message('user',text);
  content.parentNode.classList.remove('unanswered');
  failedDraft=null;updateRecovery();delete $('chat-error').dataset.kind;
  busy=true;$('stop-reply').disabled=false;$('chat-error').textContent='';$('chat-input').value='';state('thinking');
  root.dataset.turn=String(id);
  try{
    const answer=await request('/api/chat',{text,history:history.slice(-12)},signal);if(id!==turn)return;
    const segments=normalizeSegments(answer.segments);if(!segments.length)throw Error('没有收到回复，请重试。');
    if(answer.mode==='model')connectionState?.('answered');
    history.push({role:'user',content:text});activeReply=message('assistant','');
    const lines=segments.map(s=>{const p=document.createElement('p');p.textContent=s.text;activeReply.append(p);return p;});
    $('chat-messages').scrollTop=$('chat-messages').scrollHeight;
    window.avatar.refocus();
    let next=prepare(segments[0].text,signal);
    for(let i=0;i<segments.length;i++){
      const audio=await next;if(signal.aborted||id!==turn)return;
      next=i+1<segments.length?prepare(segments[i+1].text,signal):Promise.resolve(null);
      lines.forEach((line,j)=>line.classList.toggle('current-sentence',j===i));
      root.dataset.segment=String(i);
      const duration=audio?.frames?.length&&audio.rate?audio.frames.length/audio.rate:undefined;
      if(voiceEnabled)await window.avatar.performancePlayer?.beforeSpeech(signal);
      if(signal.aborted||id!==turn)return;
      // Put the stroke near a strong syllable instead of moving on the
      // first silent frame returned by the synthesiser.
      let emphasisDelay=0;
      if(duration&&audio.frames){
        let peak=0;
        for(let k=0;k<Math.min(audio.frames.length,audio.rate*1.16);k++){
          const weight=audio.frames[k]*(1-.24*k/audio.rate);
          if(weight>peak){peak=weight;emphasisDelay=Math.max(0,k/audio.rate-.46);}
        }
      }
      director.beginSegment({...segments[i],duration,emphasisDelay,requested:i===0&&answer.mode==='demo'&&answer.requested===true});
      $('conversation-status').textContent=labels.speaking;root.dataset.state='speaking';root.dataset.emotion=segments[i].emotion;$('emotion-label').textContent=moods[segments[i].emotion];
      await speak(audio,segments[i].text,signal);if(signal.aborted||id!==turn)return;
      // A quiet mode still gives each expression time to settle, with no fake mouth movement.
      if(!voiceEnabled)await new Promise(resolve=>{const timer=setTimeout(resolve,Math.min(2400,Math.max(900,segments[i].text.length*60)));signal.addEventListener('abort',()=>{clearTimeout(timer);resolve();},{once:true});});
    }
    if(id!==turn)return;
    lines.forEach(line=>line.classList.remove('current-sentence'));history.push({role:'assistant',content:segments.map(s=>s.text).join('')});history=history.slice(-16);
    window.avatar.performancePlayer?.afterSpeech();director.finish();root.dataset.state='idle';$('conversation-status').textContent=labels.idle;
  }catch(error){
    if(error.name!=='AbortError'&&id===turn){
      if(!activeReply)showFailure(error,text,content);
      else $('chat-error').textContent=error.message;
      state('idle');
    }
  }
  finally{if(id===turn){window.avatar.performancePlayer?.afterSpeech();busy=false;$('stop-reply').disabled=true;activeReply=null;controller=null;}}
}
function init(){
  director=new ConversationDirector(window.avatar);
  dailyVoice=mountDailyVoice({director,config:()=>config,state,say:message,stop:()=>stop()});
  const tick=()=>{dailyVoice.tick();director.tick();if(root.dataset.state==='idle'&&root.dataset.emotion!==director.emotion){root.dataset.emotion=director.emotion;$('emotion-label').textContent=moods[director.emotion];}requestAnimationFrame(tick);};requestAnimationFrame(tick);
  $('chat-form').addEventListener('submit',e=>{e.preventDefault();send($('chat-input').value);});
  $('chat-input').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();send($('chat-input').value);}});
  $('chat-retry').onclick=()=>{
    if(!busy&&failedDraft?.text===$('chat-input').value.trim())send(failedDraft.text);
  };
  $('chat-diagnose').onclick=()=>{
    $('open-settings').click();
    if($('settings-dialog').open&&!$('check-model').hidden)$('check-model').click();
  };
  $('chat-input').addEventListener('input',()=>{updateRecovery();if(!busy)state($('chat-input').value.trim()?'listening':'idle');});
  $('stop-reply').addEventListener('click',()=>stop());
  window.addEventListener('avatar-manual-control',()=>stop({manual:true}));
  $('voice-toggle').textContent=voiceEnabled?'声音：开':'声音：关';$('voice-toggle').setAttribute('aria-pressed',String(voiceEnabled));
  $('voice-toggle').addEventListener('click',()=>{voiceEnabled=!voiceEnabled;localStorage.setItem('companion-voice',voiceEnabled?'on':'off');$('voice-toggle').textContent=voiceEnabled?'声音：开':'声音：关';$('voice-toggle').setAttribute('aria-pressed',String(voiceEnabled));if(busy)stop();$('voice-detail').textContent=voiceEnabled?'回复时朗读':'静音 · 保留表情与动作';});
  $('clear-chat').addEventListener('click',()=>{stop();history=[];
    if(failedDraft?.text===$('chat-input').value.trim())$('chat-input').value='';
    failedDraft=null;updateRecovery();delete $('chat-error').dataset.kind;
    root.classList.remove('has-conversation');$('chat-messages').replaceChildren();$('chat-error').textContent='';});
  window.addEventListener('resize',()=>requestAnimationFrame(()=>{$('chat-messages').scrollTop=$('chat-messages').scrollHeight;}));
  document.querySelectorAll('[data-prompt]').forEach(button=>button.addEventListener('click',()=>send(button.dataset.prompt)));
  connectionState=mountSettings(request,(data,first)=>{if(!first)stop();config=data;dailyVoice.update();});

  state('idle');
}
if(window.avatar)init();else window.addEventListener('avatar-ready',init,{once:true});
