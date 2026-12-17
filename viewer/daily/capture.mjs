import {api} from './speaker.mjs';
const $=id=>document.getElementById(id);
const stopTracks=stream=>stream?.getTracks().forEach(t=>t.stop());
const micSettings={audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:1}};
function ask(title,text,label,callback){
  const dialog=$('consent');
  $('consent-title').textContent=title;$('consent-text').textContent=text;$('agree').textContent=label;
  $('agree').onclick=()=>{dialog.close();callback()};
  dialog.showModal();
}
function issue(e){
  if(e.name==='NotAllowedError')return '麦克风权限被拒绝，请在浏览器站点设置中允许使用。';
  if(e.name==='NotFoundError')return '未发现麦克风，仍可输入文字。';
  if(e.name==='NotReadableError')return '麦克风被占用，请关闭其他录音。';
  if(e.name==='AbortError')return '';
  return e.message||'暂时无法启动语音。';
}
// Live is duplex. Deltas for the listener and speaker can alternate every
// 200 ms. Keep a separate caption and pause boundary for each participant.
export function appendCaption(session,msg,say){
  const input=msg.type==='session.input_transcript.delta';
  const role=input?'user':'assistant';
  const last=session[role];
  const gap=last&&Number.isFinite(msg.start_ms)&&Number.isFinite(last.end)
    ?msg.start_ms-last.end:0;
  const fresh=!last||!last.node.isConnected||gap>1200||
    (gap>=640&&session.lastRole!==role&&/[。！？!?…]\s*$/.test(last.node.textContent));
  if(fresh){
    if(!msg.delta.trim())return null;
    session[role]={node:say('',input)};
  }
  const row=session[role];
  const text=(row.node.textContent+msg.delta).trimStart()
    .replace(/([\u3400-\u9fff])\s+(?=[\u3400-\u9fff，。！？、,.!?])/gu,'');
  row.node.textContent=text;
  row.end=Number.isFinite(msg.end_ms)?Math.max(row.end||0,msg.end_ms):row.end;
  session.lastRole=role;
  return {input,fresh,text};
}
export function mountVoiceInput({host,voice,status,err,stop,config,say}){
  const key=$('ptt'),call=$('call'),text=$('chat-input');
  let consent=false,current=null,pending=null,live=null,finishing=null;
  function allowed(){
    const v=config()||{};
    if(!navigator.mediaDevices?.getUserMedia){err('此页面不可使用麦克风，请从本机地址打开。');return false}
    if(!v.hasKey||v.provider!=='openai'||v.baseUrl!=='https://api.openai.com/v1'){
      err('先在“模型与语音”保存 OpenAI 官方接口和 API Key，再使用云语音。');return false;
    }
    return true;
  }
  const pressed=v=>{
    key.classList.toggle('recording',v);
    key.querySelector('span').textContent=v?'松开转写':'按住说话';
    key.setAttribute('aria-pressed',String(v));
  };
  async function transcribe(blob){
    const c=pending=new AbortController();
    const timer=setTimeout(()=>c.abort(),41000);
    key.disabled=true;$('stop-reply').disabled=false;status('识别中…');host.capture('thinking');
    try{
      const response=await fetch('/api/studio/transcribe',{method:'POST',body:blob,
        headers:{'X-Studio-Voice':'confirmed'},signal:c.signal});
      const data=await response.json();
      if(!response.ok||data.error)throw Error(data.error||'转写失败');
      if(pending!==c)return;
      if(!data.text?.trim())throw Error('没听清，请重试或直接输入。');
      text.value=(text.value+(text.value?' ':'')+data.text.trim()).slice(0,2000);
      text.dispatchEvent(new Event('input',{bubbles:true}));
      text.focus();status('可修改后发送');
    }catch(e){
      if(pending===c){status('');host.capture('idle');}
      if(pending===c)err(e.name==='AbortError'?'转写超时，请重试。':issue(e));
    }finally{
      clearTimeout(timer);
      if(pending===c){pending=null;key.disabled=false;$('stop-reply').disabled=true}
    }
  }
  function finish(cancel=false){
    const r=current;if(!r)return;
    current=null;clearTimeout(r.timer);r.cancelled=cancel;
    pressed(false);
    if(r.recorder?.state==='recording'){
      r.length=performance.now()-r.start;
      if(!cancel)finishing=r;
      r.recorder.stop();
    }
    stopTracks(r.stream);
    if(cancel){status('已取消录音');host.capture('idle');}
    else if(!r.recorder)status('准备就绪');
  }
  async function start(e){
    if(current||finishing||pending||live||!allowed())return;
    if(!consent){
      ask('启用按住说话','松开后，录音会发送给 OpenAI 转写并使用 API 额度。转写结果填入输入框，编辑后再发送。上滑或按 Esc 取消录音。','启用转写',()=>{
        consent=true;status('按住说话，上滑取消');
      });
      return;
    }
    if(!window.MediaRecorder){err('浏览器不支持录音');return}
    if(e.pointerId!=null)try{key.setPointerCapture(e.pointerId)}catch{}
    stop();err('');
    const r=current={id:e.pointerId,y:e.clientY,chunks:[],cancelled:false};
    status('正在打开麦克风…');pressed(true);
    try{
      const stream=await navigator.mediaDevices.getUserMedia(micSettings);
      if(r!==current){stopTracks(stream);return}
      r.stream=stream;
      const type=['audio/webm;codecs=opus','audio/ogg;codecs=opus','audio/mp4'].find(v=>MediaRecorder.isTypeSupported(v));
      if(!type)throw Error('当前浏览器没有可用的录音格式。');
      const rec=r.recorder=new MediaRecorder(stream,{mimeType:type,audioBitsPerSecond:64000});
      rec.ondataavailable=ev=>{if(ev.data.size)r.chunks.push(ev.data)};
      rec.onerror=()=>{r.cancelled=true;if(r===current)finish(true);err('麦克风录音失败。')};
      rec.onstop=()=>{
        stopTracks(r.stream);
        if(finishing!==r)return;
        finishing=null;
        if(r.cancelled)return;
        const audio=new Blob(r.chunks,{type});
        if(!audio.size||r.length<260){status('录音太短，请重试');host.capture('idle');return}
        transcribe(audio);
      };
      r.start=performance.now();rec.start();status('录音中 · 上滑取消');host.capture('listening');
      r.timer=setTimeout(()=>{if(r===current)finish(!!r.discard)},60000);
    }catch(ex){if(current===r){finish(true);err(issue(ex))}}
  }
  key.addEventListener('pointerdown',e=>{if(e.button===0&&!e.ctrlKey){e.preventDefault();start(e)}});
  key.addEventListener('pointermove',e=>{
    if(current&&current.id===e.pointerId){
      current.discard=e.clientY<current.y-48;
      status(current.discard?'松开取消':'录音中 · 上滑取消');
    }
  });
  key.addEventListener('pointerup',e=>{if(current?.id===e.pointerId)finish(current.discard)});
  for(const k of ['pointercancel','lostpointercapture'])key.addEventListener(k,e=>{if(current?.id===e.pointerId)finish(true)});
  key.addEventListener('contextmenu',e=>e.preventDefault());
  key.addEventListener('keydown',e=>{if((e.key===' '||e.key==='Enter')&&!e.repeat){e.preventDefault();e.stopPropagation();start(e)}});
  key.addEventListener('keyup',e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();finish(false)}});
  window.addEventListener('blur',()=>finish(true));
  key.addEventListener('blur',()=>{if(current&&current.id==null)finish(true)});
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&(current||finishing||pending||live)){e.stopImmediatePropagation();e.preventDefault();suspend()}
  },true);
  function clean(session,reason='通话已结束'){
    if(session.cleaned)return;
    session.cleaned=true;clearTimeout(session.timer);clearTimeout(session.endTimer);
    session.controller.abort();
    stopTracks(session.stream);
    session.remote?.disconnect();session.monitor?.pause();
    if(session.monitor)session.monitor.srcObject=null;
    session.dc?.close();session.pc?.close();
    if(live===session){
      live=null;
      if(!session.closing){voice.live=false;host.setMouth(0);host.endCall();}
      call.classList.remove('on');call.querySelector('span').textContent='实时通话';
      key.disabled=false;call.disabled=false;
      if(!voice.busy)$('stop-reply').disabled=true;
      status(reason);
    }
  }
  function hangup(immediate=false){
    const s=live;if(!s)return;
    const canClose=s.dc?.readyState==='open'&&s.started;
    if(!s.closing&&canClose){
      s.closing=true;
      for(const t of s.stream?.getTracks()||[])t.enabled=false;
      s.remote?.disconnect();voice.live=false;host.setMouth(0);host.endCall();
      status('正在挂断…');call.disabled=true;
      try{s.dc.send(JSON.stringify({type:'session.close'}))}catch{}
      s.endTimer=setTimeout(()=>clean(s,'已挂断，最终用量未确认'),2200);
    }
    if(!canClose||immediate)clean(s);
  }
  async function connect(){
    if(!allowed()||live)return;
    stop();err('');
    const s=live={controller:new AbortController(),started:false,closing:false,cleaned:false};
    call.classList.add('on');call.querySelector('span').textContent='挂断';
    key.disabled=true;$('stop-reply').disabled=false;status('连接通话中…');
    try{
      await voice.ready();
      if(s!==live)return;
      const stream=await navigator.mediaDevices.getUserMedia(micSettings);
      if(s!==live){stopTracks(stream);return}
      s.stream=stream;
      const pc=s.pc=new RTCPeerConnection();
      const dc=s.dc=pc.createDataChannel('oai-events');
      const monitor=s.monitor=new Audio();
      monitor.autoplay=true;monitor.muted=true;
      pc.ontrack=e=>{
        if(s!==live||s.closing)return;
        const media=e.streams[0]||new MediaStream([e.track]);
        monitor.srcObject=media;monitor.play().catch(()=>{});
        s.remote=voice.ctx.createMediaStreamSource(media);
        s.remote.connect(voice.amp);voice.live=true;
      };
      pc.onconnectionstatechange=()=>{
        if(s===live&&!s.closing&&['closed','failed'].includes(pc.connectionState))clean(s,'通话连接中断');
      };
      dc.onmessage=e=>{
        if(s!==live)return;
        let msg;try{msg=JSON.parse(e.data)}catch{return}
        if(s.closing&&msg.type!=='session.closed'&&msg.type!=='error')return;
        if(msg.type==='session.started'){s.started=true;clearTimeout(s.timer);status('通话中 · GPT 合成语音')}
        if(msg.type==='session.closed'){clean(s);return}
        if(msg.type==='error'){err('通话服务返回错误，请稍后重试。');clean(s);return}
        if(['session.input_transcript.delta','session.output_transcript.delta'].includes(msg.type)&&typeof msg.delta==='string'){
          const caption=appendCaption(s,msg,say);
          if(!caption)return;
          host.transcript(caption.text,caption.input,caption.fresh);
          $('chat-messages').scrollTop=$('chat-messages').scrollHeight;
        }
      };
      dc.onclose=()=>{if(s===live)clean(s,'通话已断开')};
      pc.addTrack(stream.getAudioTracks()[0],stream);
      s.timer=setTimeout(()=>{if(live===s&&!s.started)clean(s,'连接超时，已关闭麦克风')},35000);
      await pc.setLocalDescription(await pc.createOffer());
      if(pc.iceGatheringState!=='complete')await new Promise((ok,bad)=>{
        const timeout=setTimeout(()=>{done();bad(Error('网络协商超时。'))},9000);
        const done=()=>{pc.removeEventListener('icegatheringstatechange',changed);clearTimeout(timeout)};
        const changed=()=>{if(pc.iceGatheringState==='complete'){done();ok()}};
        pc.addEventListener('icegatheringstatechange',changed);changed();
      });
      if(s!==live)return;
      const reply=await api('/api/studio/live',{confirm:true,sdp:pc.localDescription.sdp},s.controller.signal);
      if(s!==live)return;
      await pc.setRemoteDescription({type:'answer',sdp:reply.sdp});
    }catch(ex){if(s===live){clean(s);err(issue(ex))}}
  }
  call.onclick=()=>{
    if(live){hangup();return}
    if(!allowed()||current||finishing||pending)return;
    ask('开始 GPT 实时通话','麦克风音频将实时发送给 OpenAI，回复为 AI 合成语音。建立连接会使用 API 额度，初始化会计入前 15 秒。通话中可直接插话。','开始通话',connect);
  };
  function suspend(){
    finish(true);
    if(finishing){finishing.cancelled=true;finishing=null;host.capture('idle');}
    if(pending){
      pending.abort();pending=null;key.disabled=false;$('stop-reply').disabled=true;
      status('已取消识别');host.capture('idle');
    }
    if(live)hangup(true);
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden)suspend()});
  window.addEventListener('pagehide',()=>{suspend();hangup(true)});
  return {suspend,get recording(){return !!(current||finishing||pending)},get calling(){return !!live}};
}
