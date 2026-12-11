import {ConversationDirector,normalizeSegments} from './conversation-director.mjs';

const $=id=>document.getElementById(id);
const labels={idle:'在这里陪你',listening:'我在听',thinking:'让我想一想',speaking:'正在回应'};
const moods={neutral:'平静',happy:'开心',caring:'关切',sad:'低落',curious:'好奇',surprised:'惊讶',shy:'害羞'};
let director,config,busy=false,turn=0,controller,activeAudio,activeReply,history=[];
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
  const wasBusy=busy;turn++;controller?.abort();controller=null;
  if(activeAudio){activeAudio.pause();activeAudio=null;}
  if('speechSynthesis' in window)window.speechSynthesis.cancel();
  busy=false;root.dataset.audioPlaying='false';root.dataset.audioTime='0';
  director?.interrupt({release:manual});
  $('conversation-status').textContent=labels.idle;root.dataset.state='idle';root.dataset.emotion='neutral';$('emotion-label').textContent=moods.neutral;
  $('stop-reply').disabled=true;
  if(wasBusy&&annotate&&activeReply){const tip=document.createElement('small');tip.className='interrupted';tip.textContent='已停止';activeReply.append(tip);}
  activeReply=null;
}
async function request(path,data,signal){
  const response=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal});
  const result=await response.json();if(!response.ok)throw Error(result.error||'请求失败，请稍后重试。');return result;
}
async function prepare(text,signal){
  if(!voiceEnabled)return null;
  if(!config?.systemSpeech)return {browser:true};
  try{return await request('/api/tts',{text},signal);}catch(error){if(error.name==='AbortError')return null;return {browser:true};}
}
function playAudio(data,signal){
  return new Promise((resolve,reject)=>{
    if(signal.aborted){reject(new DOMException('Aborted','AbortError'));return;}
    const bytes=Uint8Array.from(atob(data.audio),c=>c.charCodeAt(0));
    const url=URL.createObjectURL(new Blob([bytes],{type:data.mime}));const audio=new Audio(url);activeAudio=audio;
    let frame,done=false;
    const finish=error=>{if(done)return;done=true;cancelAnimationFrame(frame);signal.removeEventListener('abort',abort);audio.pause();if(activeAudio===audio)activeAudio=null;URL.revokeObjectURL(url);director.mouth(0);root.dataset.audioPlaying='false';error?reject(error):resolve();};
    const abort=()=>finish(new DOMException('Aborted','AbortError'));signal.addEventListener('abort',abort,{once:true});
    const animate=()=>{director.mouth(data.frames[Math.floor(audio.currentTime*data.rate)]||0);root.dataset.audioTime=audio.currentTime.toFixed(3);root.dataset.audioPlaying=String(!audio.paused&&!audio.ended);frame=requestAnimationFrame(animate);};
    audio.onended=()=>finish();audio.onerror=()=>finish(Error('语音暂时无法播放。'));
    audio.play().then(()=>{if(done)return;$('voice-detail').textContent='系统语音 · 音频口型';animate();}).catch(finish);
  });
}
function browserSpeech(text,signal){
  return new Promise((resolve,reject)=>{
    if(signal.aborted){reject(new DOMException('Aborted','AbortError'));return;}
    if(!('speechSynthesis' in window)){reject(Error('浏览器不支持语音。'));return;}
    const synth=window.speechSynthesis,utterance=new SpeechSynthesisUtterance(text);utterance.lang='zh-CN';utterance.rate=.98;
    const voices=synth.getVoices();utterance.voice=voices.find(v=>v.lang==='zh-CN')||voices.find(v=>v.lang.startsWith('zh'))||null;
    let frame,start=0,lastBoundary=0,done=false;
    const finish=error=>{if(done)return;done=true;cancelAnimationFrame(frame);signal.removeEventListener('abort',abort);director.mouth(0);root.dataset.audioPlaying='false';error?reject(error):resolve();};
    const abort=()=>{synth.cancel();finish(new DOMException('Aborted','AbortError'));};signal.addEventListener('abort',abort,{once:true});
    const animate=now=>{const t=(now-start)/1000;const pulse=Math.exp(-Math.max(0,now-lastBoundary)/240);director.mouth((.15+.45*Math.abs(Math.sin(t*11)))*pulse);root.dataset.audioTime=t.toFixed(3);frame=requestAnimationFrame(animate);};
    utterance.onstart=()=>{start=performance.now();lastBoundary=start;root.dataset.audioPlaying='true';$('voice-detail').textContent='浏览器语音 · 音节估算口型';frame=requestAnimationFrame(animate);};
    utterance.onboundary=()=>{lastBoundary=performance.now();};utterance.onend=()=>finish();utterance.onerror=e=>finish(Error('浏览器语音不可用：'+e.error));synth.speak(utterance);
  });
}
async function speak(data,text,signal){
  if(!voiceEnabled)return;
  try{if(data&&!data.browser)await playAudio(data,signal);else await browserSpeech(text,signal);}
  catch(error){if(error.name==='AbortError')throw error;
    if(data&&!data.browser){try{await browserSpeech(text,signal);return;}catch(fallback){if(fallback.name==='AbortError')throw fallback;}}
    $('voice-detail').textContent='语音不可用 · 可继续文字对话';director.mouth(0);
  }
}
async function send(text){
  text=text.trim();if(!text)return;
  stop();const id=turn;controller=new AbortController();const signal=controller.signal;
  busy=true;$('stop-reply').disabled=false;$('chat-error').textContent='';$('chat-input').value='';message('user',text);state('thinking');
  root.dataset.turn=String(id);
  try{
    const answer=await request('/api/chat',{text,history:history.slice(-12)},signal);if(id!==turn)return;
    const segments=normalizeSegments(answer.segments);if(!segments.length)throw Error('没有收到回复，请重试。');
    history.push({role:'user',content:text});activeReply=message('assistant','');
    const lines=segments.map(s=>{const p=document.createElement('p');p.textContent=s.text;activeReply.append(p);return p;});
    $('chat-messages').scrollTop=$('chat-messages').scrollHeight;
    let next=prepare(segments[0].text,signal);
    for(let i=0;i<segments.length;i++){
      const audio=await next;if(signal.aborted||id!==turn)return;
      next=i+1<segments.length?prepare(segments[i+1].text,signal):Promise.resolve(null);
      lines.forEach((line,j)=>line.classList.toggle('current-sentence',j===i));
      root.dataset.segment=String(i);director.beginSegment(segments[i]);
      $('conversation-status').textContent=labels.speaking;root.dataset.state='speaking';root.dataset.emotion=segments[i].emotion;$('emotion-label').textContent=moods[segments[i].emotion];
      await speak(audio,segments[i].text,signal);if(signal.aborted||id!==turn)return;
      // A quiet mode still gives each expression time to settle, with no fake mouth movement.
      if(!voiceEnabled)await new Promise(resolve=>{const timer=setTimeout(resolve,Math.min(2400,Math.max(900,segments[i].text.length*60)));signal.addEventListener('abort',()=>{clearTimeout(timer);resolve();},{once:true});});
    }
    if(id!==turn)return;
    lines.forEach(line=>line.classList.remove('current-sentence'));history.push({role:'assistant',content:segments.map(s=>s.text).join('')});history=history.slice(-16);
    director.finish();root.dataset.state='idle';$('conversation-status').textContent=labels.idle;
  }catch(error){if(error.name!=='AbortError'&&id===turn){$('chat-error').textContent=error.message;state('idle');}}
  finally{if(id===turn){busy=false;$('stop-reply').disabled=true;activeReply=null;controller=null;}}
}
function showConfig(){
  if(!config)return;
  $('model-provider').value=config.provider;$('model-base').value=config.baseUrl||'';$('model-name').value=config.model||'';$('model-key').value='';$('model-key').placeholder=config.hasKey?'已保存在本机；留空保留':'填写 API Key';$('clear-key').checked=false;$('settings-error').textContent='';providerFields();$('settings-dialog').showModal();
}
function providerFields(){const p=$('model-provider').value;$('base-row').hidden=['demo','gemini'].includes(p);$('model-row').hidden=p==='demo';$('key-row').hidden=['demo','ollama'].includes(p);}
function modeLabel(){const demo=config.provider==='demo';$('model-status').textContent=demo?'示例模式 · 非 AI 回复':config.model;$('model-status').dataset.mode=demo?'demo':'model';$('mode-note').textContent=demo?'先试试表情与动作。接入模型后，就能聊更多。':'对话会发送到你设置的模型服务。';}
function init(){
  director=new ConversationDirector(window.avatar);
  const tick=()=>{director.tick();if(root.dataset.state==='idle'&&root.dataset.emotion!==director.emotion){root.dataset.emotion=director.emotion;$('emotion-label').textContent=moods[director.emotion];}requestAnimationFrame(tick);};requestAnimationFrame(tick);
  $('chat-form').addEventListener('submit',e=>{e.preventDefault();send($('chat-input').value);});
  $('chat-input').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();send($('chat-input').value);}});
  $('chat-input').addEventListener('input',()=>{if(!busy)state($('chat-input').value.trim()?'listening':'idle');});
  $('stop-reply').addEventListener('click',()=>stop());
  window.addEventListener('avatar-manual-control',()=>stop({manual:true}));
  $('voice-toggle').textContent=voiceEnabled?'声音：开':'声音：关';$('voice-toggle').setAttribute('aria-pressed',String(voiceEnabled));
  $('voice-toggle').addEventListener('click',()=>{voiceEnabled=!voiceEnabled;localStorage.setItem('companion-voice',voiceEnabled?'on':'off');$('voice-toggle').textContent=voiceEnabled?'声音：开':'声音：关';$('voice-toggle').setAttribute('aria-pressed',String(voiceEnabled));if(busy)stop();$('voice-detail').textContent=voiceEnabled?'回复时朗读':'静音 · 保留表情与动作';});
  $('clear-chat').addEventListener('click',()=>{stop();history=[];root.classList.remove('has-conversation');$('chat-messages').replaceChildren();$('chat-error').textContent='';});
  window.addEventListener('resize',()=>requestAnimationFrame(()=>{$('chat-messages').scrollTop=$('chat-messages').scrollHeight;}));
  document.querySelectorAll('[data-prompt]').forEach(button=>button.addEventListener('click',()=>send(button.dataset.prompt)));
  $('open-settings').addEventListener('click',showConfig);$('close-settings').addEventListener('click',()=>$('settings-dialog').close());
  $('model-provider').addEventListener('change',()=>{const p=$('model-provider').value;$('model-base').value=p==='ollama'?'http://127.0.0.1:11434/v1':p==='gemini'?'https://generativelanguage.googleapis.com/v1beta':'https://api.openai.com/v1';$('model-name').value='';$('model-key').value='';providerFields();});
  $('model-settings').addEventListener('submit',async e=>{e.preventDefault();const button=$('save-settings');button.disabled=true;try{const result=await request('/api/config',{provider:$('model-provider').value,baseUrl:$('model-base').value,model:$('model-name').value,apiKey:$('model-key').value,clearKey:$('clear-key').checked});stop();config=result;modeLabel();$('settings-dialog').close();$('model-key').value='';}catch(error){$('settings-error').textContent=error.message;}finally{button.disabled=false;}});
  $('btn-studio').addEventListener('click',e=>{const open=document.body.classList.toggle('studio-open');e.currentTarget.setAttribute('aria-expanded',String(open));});
  fetch('/api/config').then(r=>{if(!r.ok)throw Error();return r.json();}).then(data=>{config=data;modeLabel();$('open-settings').disabled=false;}).catch(()=>{$('chat-error').textContent='请用“启动亚丝娜.command”启动对话服务后刷新。';$('model-status').textContent='对话服务未启动';});
  state('idle');
}
if(window.avatar)init();else window.addEventListener('avatar-ready',init,{once:true});
