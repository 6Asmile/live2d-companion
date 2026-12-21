import {scopeHeader} from './speaker.mjs';
import {dictationMode} from './dictation.mjs';

const $=id=>document.getElementById(id);
export function waveFile(samples){
  const bytes=samples.byteLength;
  const header=new DataView(new ArrayBuffer(44));
  const id=(at,text)=>[...text].forEach((ch,i)=>header.setUint8(at+i,ch.charCodeAt(0)));
  const u32=(at,n)=>header.setUint32(at,n,true);
  const u16=(at,n)=>header.setUint16(at,n,true);
  id(0,'RIFF');u32(4,bytes+36);id(8,'WAVE');id(12,'fmt ');u32(16,16);
  u16(20,1);u16(22,1);u32(24,16000);u32(28,32000);u16(32,2);u16(34,16);
  id(36,'data');u32(40,bytes);
  return new Blob([header.buffer,samples],{type:'audio/wav'});
}

// The session owns only the capture track. Each detected phrase uses the
// existing text turn (including Pi and speech), never a second Live stream.
export function mountCharacterCall({config,stop,send,occupied,isVoiced,state}){
  let current=null;
  const call=$('call'),ptt=$('ptt'),label=call.querySelector('span');
  const note=msg=>{$('daily-voice-note').textContent=msg;};
  const error=msg=>{$('chat-error').textContent=msg;};
  function finish(msg='已结束角色通话'){
    const s=current;
    if(!s)return;
    current=null;
    s.turn++;s.controller.abort();s.asr?.abort();
    s.stream?.getTracks().forEach(t=>t.stop());
    s.node?.port.close();s.node?.disconnect();s.input?.disconnect();
    s.observer?.disconnect();s.ctx?.close().catch(()=>{});
    stop();ptt.disabled=false;call.classList.remove('on');
    label.textContent='实时通话';note(msg);
  }
  async function phrase(s,event){
    if(s!==current)return;
    if(event.ready){state('listening');note('正在听 · 停顿后自动发送');return;}
    if(event.start){
      s.turn++;s.asr?.abort();stop();state('listening');note('正在听 · 停顿后自动发送');
      return;
    }
    if(event.skip){note('这句太短，请再说一次');return;}
    const id=s.turn;
    const valid=()=>s===current&&s.turn===id;
    const asr=s.asr=new AbortController();
    const timer=setTimeout(()=>asr.abort(),41000);
    note('正在转写…');
    try{
      const local=s.local;
      const res=await fetch(local?'/api/studio/local-transcribe':'/api/studio/transcribe',{
        method:'POST',signal:asr.signal,headers:{...scopeHeader(),
          'X-Studio-Voice':local?'local':'confirmed','Content-Type':local?'audio/pcm':'audio/wav'},
        body:local?event.samples:waveFile(event.samples)
      });
      const data=await res.json();
      clearTimeout(timer);
      if(!valid())return;
      if(!res.ok||!data.text?.trim())throw Error(data.error||'没听清，请再说一次');
      if(data.text.length>2000)throw Error('这句太长，请分开说。');
      const draft=$('chat-input').value;
      await send(data.text,true);
      if(draft&&!$('chat-input').value)$('chat-input').value=draft;
      if(valid()){state('listening');note('正在听 · 可直接说话');}
    }catch(e){
      if(valid()){state('listening');note('正在听');error(e.name==='AbortError'?'转写超时':e.message);}
    }finally{clearTimeout(timer);}
  }
  async function start(local){
    if(current||occupied())return;
    stop();error('');note('准备麦克风…');
    const s=current={local,turn:0,controller:new AbortController()};
    ptt.disabled=true;call.classList.add('on');label.textContent='挂断';
    try{
      s.ctx=new AudioContext({sampleRate:16000});
      await s.ctx.resume();
      if(local){
        const ready=await fetch('/api/local-asr',{signal:s.controller.signal}).then(r=>r.json());
        if(!ready.ready)throw Error(ready.message||'本机转写尚未就绪。');
      }
      if(s!==current)return;
      if(!s.ctx.audioWorklet||s.ctx.sampleRate!==16000)throw Error('请使用支持音频处理的桌面浏览器。');
      await s.ctx.audioWorklet.addModule(new URL('./phrase-worklet.mjs',import.meta.url));
      if(s!==current)return;
      const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,
        noiseSuppression:true,autoGainControl:true,channelCount:1}});
      if(s!==current){stream.getTracks().forEach(t=>t.stop());return;}
      s.stream=stream;
      stream.getTracks().forEach(t=>t.onended=()=>{if(current===s)finish('麦克风已断开');});
      s.node=new AudioWorkletNode(s.ctx,'daily-phrase-input',{numberOfOutputs:0,
        processorOptions:{wait:{extended:2800,long:2100,medium:1450,short:950}[config().characterDelay]||2100}});
      s.node.port.onmessage=ev=>phrase(s,ev.data);
      const chat=$('companion-chat');
      s.observer=new MutationObserver(()=>s.node.port.postMessage({playing:chat.dataset.audioPlaying==='true'}));
      s.observer.observe(chat,{attributes:true,attributeFilter:['data-audio-playing']});
      s.input=s.ctx.createMediaStreamSource(stream);s.input.connect(s.node);
    }catch(e){
      if(s!==current)return;
      finish('未开启角色通话');error(e.name==='NotAllowedError'?'麦克风权限被拒绝':e.message);
    }
  }
  call.addEventListener('click',e=>{
    if(!current&&(config()?.callMode!=='character'||call.classList.contains('on')))return;
    e.stopImmediatePropagation();
    if(current){finish();return;}
    if(occupied()){error('请先结束当前语音操作。');return;}
    if(!isVoiced()){error('请先开启回复声音。');return;}
    const local=dictationMode()==='local',cfg=config();
    if(!local&&!(cfg.hasKey&&cfg.provider==='openai'&&cfg.baseUrl==='https://api.openai.com/v1')){
      error('请在朗读与听写中选择本机转写，或配置 OpenAI 云转写。');return;
    }
    $('consent-title').textContent='角色通话 · 自动发送';
    $('consent-text').textContent=(local?'麦克风在本机转写。':'麦克风录音将送到 OpenAI 转写。')+
      '每段转写自动发送给当前对话模型，回复使用所选朗读音色。云服务可能计费。建议戴耳机，按 Esc 即可挂断。';
    $('agree').textContent='开始通话';
    $('agree').onclick=()=>{$('consent').close();start(local);};
    $('consent').showModal();
  },true);
  for(const key of ['open-settings','clear-chat','stage-focus','voice-toggle'])
    $(key).addEventListener('click',()=>finish(),true);
  window.addEventListener('pagehide',()=>finish());
  document.addEventListener('visibilitychange',()=>{if(document.hidden)finish();});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&current)finish();},true);
  return {get active(){return !!current;},finish};
}
