import {dictationMode,localPCM} from './dictation.mjs';
import {monitorReceiver,prepareRecovery} from './rtc-health.mjs';
import {ReplyReview} from './review.mjs';
import {LiveCaptions} from './live-captions.mjs';
import {liveTasks,combineTranscript} from './agent.mjs';
import {liveControls} from './call-controls.mjs';
import {trace} from './diagnostics.mjs';
import {cancelPerformance} from './room.mjs';
import {api,scopeHeader} from './speaker.mjs';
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
  const text=combineTranscript(row.node.textContent,msg.delta);
  row.node.textContent=text;
  row.end=Number.isFinite(msg.end_ms)?Math.max(row.end||0,msg.end_ms):row.end;
  session.lastRole=role;
  return {input,fresh,text};
}
const modules=new WeakMap();
async function installGate(session,ctx,onEvent,gateMic){
  if(!ctx.audioWorklet)return;
  if(!modules.has(ctx))modules.set(ctx,ctx.audioWorklet.addModule(new URL('./turn-worklet.mjs',import.meta.url)));
  await modules.get(ctx);
  if(session.cleaned||session.closing)return;
  const gate=session.gate=new AudioWorkletNode(ctx,'daily-turn-gate',{
    numberOfInputs:gateMic?2:1,numberOfOutputs:1,outputChannelCount:[1],processorOptions:{waitMs:gateMic?1800:0}
  });
  if(gateMic){
    session.micNode=ctx.createMediaStreamSource(session.stream);
    session.micNode.connect(gate,0,1);
  }
  gate.port.onmessage=({data})=>onEvent(data);
}
function closeGate(s){
  s.stopMonitor?.();s.stopMonitor=null;
  s.recovery?.close();s.recovery=null;
  s.clearCaptions?.();
  s.micNode?.disconnect();
  if(s.gate){
    s.gate.port.onmessage=null;
    s.gate.port.postMessage('stop');
    s.gate.port.close();s.gate.disconnect();s.gate=null;
  }
}
export function mountVoiceInput({host,voice,status,err,stop,config,say}){
  const review=new ReplyReview();
  const key=$('ptt'),call=$('call'),text=$('chat-input');
  $('keep-talking').onclick=()=>live?.controls?.cancelEnd();
  let consent=null,current=null,pending=null,live=null,finishing=null;
  function allowed(local=false){
    const v=config()||{};
    if(!navigator.mediaDevices?.getUserMedia){err('此页面不可使用麦克风，请从本机地址打开。');return false}
    if(local)return true;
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
  let revision=0,composing=false;
  const extra=$('draft-extra'),tray=$('draft-remainder');
  text.addEventListener('input',()=>revision++);
  text.addEventListener('compositionstart',()=>{composing=true;revision++;});
  text.addEventListener('compositionend',()=>{composing=false;revision++;});
  function hold(value){
    extra.value=value;tray.hidden=!value;
  }
  function resetDraft(changed){
    revision++;review.clear();
    hold(changed?[extra.value,text.value].filter(Boolean).join('\n'):'');
    text.value='';
  }
  function insert(value,start=text.selectionStart,end=text.selectionEnd){
    if(composing||text.value.length+value.length-(end-start)>2000)return false;
    text.setRangeText(value,start,end,'end');text.dispatchEvent(new Event('input',{bubbles:true}));
    text.focus();return true;
  }
  $('draft-insert').onclick=()=>{
    if(insert(extra.value)){hold('');status('可修改后发送');}
    else status('输入框空间不足，可复制保留的文字');
  };
  $('draft-discard').onclick=()=>{hold('');status('');};
  $('draft-copy').onclick=async()=>{
    try{await navigator.clipboard.writeText(extra.value);status('已复制');}
    catch{extra.focus();extra.select();status('请手动复制选中文字');}
  };
  async function transcribe(blob,draft,local){
    const c=pending=new AbortController();
    const timer=setTimeout(()=>c.abort(),41000);
    key.disabled=true;$('stop-reply').disabled=false;status('识别中…');host.capture('thinking');
    try{
      const body=local?await localPCM(blob):blob;
      if(pending!==c)return;
      const response=await fetch(local?'/api/studio/local-transcribe':'/api/studio/transcribe',{
        method:'POST',body,headers:{'X-Studio-Voice':local?'local':'confirmed',...scopeHeader()},signal:c.signal});
      const data=await response.json();
      if(!response.ok||data.error)throw Error(data.error||'转写失败');
      if(pending!==c)return;
      if(!data.text?.trim())throw Error('没听清，请重试或直接输入。');
      const value=data.text.trim(),addSpace=draft.start===draft.value.length&&draft.start>0;
      if(revision===draft.revision&&draft.value===text.value&&!draft.composing&&
         insert((addSpace?' ':'')+value,draft.start,draft.end))status('可修改后发送');
      else {
        hold([extra.value,value].filter(Boolean).join('\n'));host.capture('idle');
        status('转写已保留，可复制或插入');
      }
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
    const mode=dictationMode(),local=mode==='local';
    if(current||finishing||pending||live||!allowed(local))return;
    if(consent!==mode){
      ask(local?'启用本机转写':'启用按住说话',local?'录音仅交给本机服务转成草稿。发送前可以修改，上滑或按 Esc 可取消。':'松开后，录音会发送给 OpenAI 转写并使用 API 额度。转写结果填入输入框，编辑后再发送。上滑或按 Esc 取消录音。','启用转写',()=>{
        consent=mode;status('按住说话，上滑取消');
      });
      return;
    }
    if(!window.MediaRecorder){err('浏览器不支持录音');return}
    if(e.pointerId!=null)try{key.setPointerCapture(e.pointerId)}catch{}
    stop();err('');
    const r=current={draft:{value:text.value,start:text.selectionStart,end:text.selectionEnd,revision,composing},id:e.pointerId,y:e.clientY,chunks:[],cancelled:false};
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
        transcribe(audio,r.draft,local);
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
  function clean(session,reason='通话已结束',cause){
    if(session.cleaned)return;
    host.pause?.(false);host.turn?.(null);
    session.cleaned=true;clearTimeout(session.timer);clearTimeout(session.endTimer);
    session.controls?.close();session.tasks?.cancel();session.controller.abort();
    cancelPerformance();
    trace({phase:'session',status:cause?'failed':'closed',reason:cause,
      ms:performance.now()-session.connectedAt});
    closeGate(session);stopTracks(session.stream);
    review.close();session.remote?.disconnect();session.monitor?.pause();
    if(session.monitor)session.monitor.srcObject=null;
    session.dc?.close();session.pc?.close();
    if(live===session){
      live=null;
      if(!session.closing){voice.live=false;host.setMouth(0);host.endCall();}
      call.classList.remove('on');call.querySelector('span').textContent='实时通话';
      $('stop-reply').textContent='停止';
      key.disabled=false;call.disabled=false;
      if(!voice.busy)$('stop-reply').disabled=true;
      status(reason);
    }
  }
  function hangup(immediate=false){
    const s=live;if(!s)return;
    const canClose=s.dc?.readyState==='open'&&s.started;
    if(!s.closing&&canClose){
      host.pause?.(false);host.turn?.(null);
      s.closing=true;s.controls?.close();s.tasks?.cancel();cancelPerformance();
      stopTracks(s.stream);
      closeGate(s);s.remote?.disconnect();voice.live=false;host.setMouth(0);host.endCall();
      status('正在挂断…');call.disabled=true;
      try{s.dc.send(JSON.stringify({type:'session.close'}))}catch{}
      s.endTimer=setTimeout(()=>clean(s,'已挂断，最终用量未确认'),2200);
    }
    if(!canClose||immediate)clean(s);
  }
  async function connect(){
    if(!allowed()||live)return;
    stop();err('');
    review.clear();
    const settings={...config()};
    const s=live={controller:new AbortController(),started:false,closing:false,cleaned:false,connectedAt:performance.now()};
    trace({phase:'session',status:'pending'});
    call.classList.add('on');call.querySelector('span').textContent='挂断';
    $('stop-reply').textContent='停动作';
    key.disabled=true;$('stop-reply').disabled=false;status('连接通话中…');
    try{
      await voice.ready();
      if(s!==live)return;
      const stream=await navigator.mediaDevices.getUserMedia(micSettings);
      if(s!==live){stopTracks(stream);return}
      s.stream=stream;
      // The observer never owns a microphone input outside the slow mode.
      const automatic=settings.chatEngine==='pi';
      let directTurn,playingId;
      const id=()=>s.tasks?.turnId||directTurn;
      const captions=new LiveCaptions({show:display,
        discard:(reason,owner)=>trace({turnId:owner||id(),phase:'caption',status:'discard',reason}),played:msg=>s.tasks?.output(msg.delta,msg.owner)});
      s.clearCaptions=()=>captions.reset();
      function display(msg){
        if(s!==live||s.closing)return;
        const caption=appendCaption(s,msg,say);
        if(!caption)return;
        if(!caption.input){
          msg.owner=id();
          review.caption(msg.delta);s.tasks?.caption();
        }
        host.transcript(caption.text,caption.input,caption.fresh);
        // The log follows captions only while the reader is at the bottom.
      }
      function gateEvent({type,delay=0,id:probe,reason,on}){
        if(s!==live||s.closing)return;
        if(type==='recovery'){
          if(s.recovery)s.recovery.active=on;
          captions.receiverDelay=on?s.recovery?.lead||0:0;
          return;
        }
        if(type==='checking'){
          s.checking=probe;s.tasks?.probe(true);s.controls?.cancelEnd();
        }else if(type==='continued'){
          s.checking=0;s.tasks?.probe(false);
        }else if(type==='tentative'){
          captions.pause(probe);s.tasks?.probe(true);s.controls?.cancelEnd();host.pause?.(true);
        }else if(type==='resumed'){
          host.pause?.(false);captions.resume(probe,delay*1000);s.tasks?.probe(false);
        }else if(type==='hold'||type==='discard'){
          s.checking=0;
          s.controls?.cancelEnd();
          if(captions.interrupted)s.tasks?.cut();
          if(!automatic&&!captions.holding)directTurn=crypto.randomUUID();
          host.pause?.(false);captions.hold();s.tasks?.hold();
          host.turn?.(id());host.interrupt?.();
        }else if(type==='release'){
          captions.release(delay*1000);s.tasks?.release();
        }else if(type==='drained'){
          captions.lag=0;
        }else if(type==='playing'){
          captions.playing();
          if(playingId===id())return;
          playingId=id();
        }else if(type==='quiet'){
          captions.quiet();return;
        }
        trace({turnId:id(),phase:'audio',status:type,reason,ms:delay?delay*1000:undefined});
      }
      try{await installGate(s,voice.ctx,gateEvent,settings.liveTiming==='low');}
      catch{closeGate(s);modules.delete(voice.ctx);}
      if(s!==live||s.closing)return;
      captions.observed=!!s.gate;
      s.recovery=prepareRecovery(s.gate,settings.buffering);
      const pc=s.pc=new RTCPeerConnection();
      const dc=s.dc=pc.createDataChannel('oai-events');
      const monitor=s.monitor=new Audio();
      monitor.autoplay=true;monitor.muted=true;
      pc.ontrack=e=>{
        if(s!==live||s.closing)return;
        const media=e.streams[0]||new MediaStream([e.track]);
        monitor.srcObject=media;monitor.play().catch(()=>{});
        s.remote=voice.ctx.createMediaStreamSource(media);
        if(e.receiver)s.recovery?.attach(e.receiver);
        s.stopMonitor?.();
        s.stopMonitor=monitorReceiver(e.receiver,settings.buffering,$('rtc-quality'),point=>{
          if(point.loss>.01||point.concealed>.01||point.jitterMs>30)
              trace({turnId:id(),phase:'receiver',status:'degraded',ms:point.measured,
                jitterMs:point.jitterMs,lossPermille:point.loss*1000,concealedPermille:point.concealed*1000});
            if(!s.recovery?.active&&Number.isFinite(point.measured))captions.receiverDelay=point.measured;
        },s.recovery);
        if(s.gate)s.remote.connect(s.gate,0,0);
        const audible=s.gate||s.remote;
        audible.connect(voice.amp);voice.live=true;
        review.start(audible,voice.ctx);
      };
      pc.onconnectionstatechange=()=>{
        if(s===live&&!s.closing&&['closed','failed'].includes(pc.connectionState))
          clean(s,s.started?'通话连接中断，麦克风已关闭':'未能建立语音连接，请检查网络后重试','webrtc');
      };
      s.tasks=liveTasks(s,{trace,enabled:settings.chatEngine==='pi',timing:settings.liveTiming,
        hint:cue=>host.hint?.(cue),feedback:detail=>status(s.label+' · '+detail)});
      dc.onmessage=e=>{
        if(s!==live)return;
        let msg;try{msg=JSON.parse(e.data)}catch{return}
        if(s.closing&&msg.type!=='session.closed'&&msg.type!=='error')return;
        if(s.controls?.message(msg))return;
        if(msg.type==='session.started'){
          trace({phase:'session',status:'started',ms:performance.now()-s.connectedAt});
          s.controls=liveControls({channel:dc,style:settings.liveStyle,finish:()=>{if(live===s)hangup();},
            speaking:()=>host.isSpeaking?.()||captions.busy,
            showPending:on=>{$('pending-end').hidden=!on;}});
          s.started=true;clearTimeout(s.timer);const version=msg.session?.model||settings.liveModel||'gpt-live-1.2';
          const activeVoice=msg.session?.audio?.output?.voice||settings.liveVoice;
          s.label='通话中 · '+version.replace('gpt-live-','Live ')+' · '+(activeVoice||'Bailin');
          if(settings.liveTiming==='low'&&!s.gate)s.label+=' · 仅云端判停';
          status(s.label)}
        if(msg.type==='session.delegation.created'){
          s.tasks.delegate(msg,settings?.chatEngine==='pi');return;
        }
        if(msg.type==='session.closed'){clean(s);return}
        if(msg.type==='error'){
          if(String(msg.error?.event_id||msg.client_event_id||'').startsWith('daily_')){
            trace({phase:'delegation',status:'failed',reason:'service'});
            status('联动操作未确认，通话继续');return;
          }
          err('通话服务返回错误，请检查所选通话模型和音色。');clean(s,'通话已结束','service');return;
        }
        if(['session.input_transcript.delta','session.output_transcript.delta'].includes(msg.type)&&typeof msg.delta==='string'){
          if(msg.type==='session.input_transcript.delta'){
            if(s.tasks.input(msg,()=>{
              if(captions.interrupted)s.tasks.cut();
              if(captions.probe||s.checking){
                // The next transcript can beat the Worklet's confirmation.
                // Do not cut the newly created user turn a second time.
                captions.queue.length=0;captions.active=false;captions.firstAt=null;
              }else if(!captions.holding)captions.reset();
            })===false)return;
            if(/[\p{L}\p{N}]/u.test(msg.delta)){
              s.controls?.cancelEnd();
              if(captions.probe||s.checking)s.gate?.port.postMessage({type:'confirm',id:captions.probe||s.checking});
              if(Number.isFinite(msg.start_ms))captions.floor=Math.max(captions.floor,msg.start_ms);
            }
            if(!automatic&&(!directTurn||s.lastRole==='assistant'&&!captions.holding))directTurn=crypto.randomUUID();
            host.turn?.(id());
            display(msg);
          }else captions.receive(msg);
        }
      };
      dc.onclose=()=>{if(s===live)clean(s,'通话已断开',s.closing?undefined:'webrtc')};
      pc.addTrack(stream.getAudioTracks()[0],stream);
      s.timer=setTimeout(()=>{if(live===s&&!s.started)clean(s,'连接超时，已关闭麦克风','timeout')},35000);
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
    }catch(ex){
      if(s!==live)return;
      const cause=ex.kind||(!s.stream?'mic':s.pc?'webrtc':'local');
      trace({phase:'request',status:'failed',reason:cause,http:ex.http,upstream:ex.upstreamStatus});
      clean(s,'通话未连接',cause);err(issue(ex));
    }
  }
  call.onclick=()=>{
    if(live){hangup();return}
    if(!allowed()||current||finishing||pending)return;
    const cfg=config(),version=(cfg.liveModel||'gpt-live-1.2').replace('gpt-live-','GPT-Live ');
    ask(version+' · '+(cfg.liveVoice||'bailin'),'麦克风音频将发送给 OpenAI，回复为合成语音。通话按 API 用量计费。'+
      (cfg.chatEngine==='pi'?'已开启动作与场景联动。每轮转写交由文字模型理解，额外计费。明确要求挂断可结束本次通话。可在设置中选手动控制。':'')+'通话中可以直接插话。','开始通话',connect);
  };
  function suspend(){
    finish(true);
    if(finishing){finishing.cancelled=true;finishing=null;host.capture('idle');}
    if(pending){
      pending.abort();pending=null;key.disabled=false;$('stop-reply').disabled=true;
      status('已取消识别');host.capture('idle');
    }
    if(live)hangup(true);
    if(review.player)review.player.stop();
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden)suspend()});
  window.addEventListener('pagehide',()=>{suspend();hangup(true)});
  function manual(){
    live?.tasks?.manual?.();live?.controls?.cancelEnd();
  }
  return {suspend,manual,resetDraft,get recording(){return !!(current||finishing||pending)},get calling(){return !!live}};
}
