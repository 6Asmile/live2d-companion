import {Speaker} from './speaker.mjs';
import {mountVoiceInput} from './capture.mjs';
import {SpokenTurn,SpeechPulse} from './speech-performance.mjs';
import {samplePackets} from './replay.mjs';

const $=id=>document.getElementById(id);
const official=v=>v?.hasKey&&v.provider==='openai'&&v.baseUrl==='https://api.openai.com/v1';

// Only act on explicit cues in the text already displayed by the call.
// The level meter controls articulation, never sentiment. Keep no transcript.
export function liveExpression(text,listener=false){
  const phrase=text.slice(-96).trim()
    .replace(/(?:没(?:有)?|并不是|不是)(?:不开心|不高兴|很难过|很伤心)|\bnot (?:upset|heartbroken)\b/gi,'')
    .replace(/(?:没(?:有)?|不算)(?:很|太|真)(?:高兴|开心|棒|好)|不是(?:很|太|真)(?:棒|好)/g,'')
    .replace(/(?:没(?:有)?|不是|不算)(?:什么|特别的)?好消息/g,'');
  if(/别着急|陪着你|慢慢说|辛苦了|我在听|我理解|抱抱你|别担心|\bhere for you\b/i.test(phrase))return 'caring';
  if(/不(?:是?(?:太|怎么|很))?(?:开心|高兴)|(?:没(?:有)?|未)(?:能)?(?:成功|通过|完成)|好难过|很难过|有点难过|很伤心|好伤心|好难受|很失落|很委屈|好累|很累|有点累|累了|\b(?:upset|heartbroken)\b/i.test(phrase))
    return listener?'caring':'sad';
  if(!listener&&/害羞|有点不好意思/.test(phrase))return 'shy';
  if(!listener&&/真没想到|太意外了|好惊喜/.test(phrase))return 'surprised';
  if(/太好了|真开心|好开心|很开心|很高兴|真高兴|太棒了|恭喜你|哈哈哈|有(?:个|一个)?好消息|\bcongratulations\b/i.test(phrase))return 'happy';
  if(!listener&&/[？?]$/.test(phrase))return 'curious';
  return 'neutral';
}
export function liveGesture(text,mood){
  if(mood==='caring'||mood==='sad')return 'nod';
  if(/^(?:嗨|你好|哈[喽啰]|早上好|晚上好|\bhello\b)/i.test(text.trim()))return 'wave';
  if(mood==='curious'||mood==='surprised')return 'tilt';
  if(mood==='shy')return 'hand_to_heart';
  if(mood==='happy')return /恭喜你|太棒了/.test(text)?'thumb':'nod';
  return 'none';
}

export function mountDailyVoice({director,config,state,showState,say,stop}){
  let speaking=false,preview=false,previewId=0,liveTail=0,pulse=null,liveStart=0;
  let listeningMood='neutral',spokenMood='neutral',expires=0;
  let gesture='none',acted=false,lastOutput=-Infinity;
  function clearTurn(){
    listeningMood=spokenMood='neutral';expires=0;gesture='none';acted=false;lastOutput=-Infinity;
  }
  const note=text=>{$('daily-voice-note').textContent=text;};
  const error=text=>{$('chat-error').textContent=text;};
  const meta=$('companion-chat').dataset;
  function playback(active,time=0){
    meta.audioPlaying=String(active);
    meta.audioTime=time.toFixed(3);
  }
  const actor={
    // Only the companion's outgoing speech may open the avatar's mouth.
    capture(phase){
      state(phase,'neutral',.35);
    },
    transcript(text,input,fresh){
      const now=performance.now();
      if(now>expires||(input&&fresh&&!speaking&&now-lastOutput>760))clearTurn();
      if(!input&&fresh){spokenMood='neutral';acted=false;}
      const cue=liveExpression(text,input);
      if(input){
        if(!speaking&&(fresh||listeningMood!==cue))state('listening',cue,.34);
        listeningMood=cue;
      }else{
        spokenMood=cue;gesture=liveGesture(text,cue);lastOutput=now;
      }
      expires=now+12000;
    },
    endCall(){
      if(pulse)pulse.ended=true;
      clearTurn();liveTail=0;pulse=null;playback(false);
      if(director.rig.stage?.action?.source==='conversation')director.rig.stage.stopGesture();
      if(speaking||director.state==='listening'){
        speaking=false;state('idle');
      }
    },
    setMouth(level,shape){
      if(!voice.live)return;
      const now=performance.now();
      if(level>.054){
        if(!speaking&&now>expires)clearTurn();
        // Allow a delayed transcript to refine a neutral onset once.
        // Mid-phrase fragment boundaries must not keep restarting the face.
        const mood=spokenMood!=='neutral'?spokenMood:listeningMood;
        if(!speaking){
          pulse=new SpeechPulse();liveStart=now;
        }
        if(!speaking||(director.emotion==='neutral'&&mood!=='neutral')){
          state('speaking',mood,mood==='neutral'?.36:.52);speaking=true;
        }
        // An early caption waits for speech. A late one may cue one gesture
        // near the onset, but never replay it after a breath or hang-up.
        if(!acted&&gesture!=='none'&&now-lastOutput<1450&&now-liveStart<900){
          acted=true;
          director.gesture({gesture,intensity:.52,duration:1.19,clock:pulse});
        }
        liveTail=now+345;
      }
      if(pulse&&speaking){
        pulse.step((now-liveStart)/1000,level);
        director.mouth(level,shape,pulse);
        playback(level>.01,pulse.time);
      }
    }
  };
  const voice=new Speaker(actor);
  const mic=mountVoiceInput({host:actor,voice,status:note,err:error,stop,
    config,say:(t,me)=>say(me?'user':'assistant',t)});
  $('decline').onclick=()=>$('consent').close();
  const settings=$('settings-dialog'),listen=$('gpt-test');
  const pairs=[...settings.querySelectorAll('[data-take]')];
  let sampleAbort=null;
  const showPreview=()=>{listen.hidden=$('speech-provider').value!=='realtime'||$('online-option').disabled;};
  function endPreview(){
    if(!preview)return;
    sampleAbort?.abort();sampleAbort=null;
    pairs.forEach(b=>b.setAttribute('aria-pressed','false'));
    ++previewId;preview=false;voice.stop();playback(false);state('idle');listen.textContent='试听 GPT 配音';
  }
  function suspend(){
    mic.suspend();endPreview();voice.stop();clearTurn();playback(false);pulse=null;
    if(!mic.calling)note('');
    if(speaking){speaking=false;state('idle');}
  }
  function tick(){
    voice.tick();
    if(speaking&&(!voice.live||performance.now()>liveTail)){
      if(pulse)pulse.ended=true;
      speaking=false;pulse=null;playback(false);
      if(voice.live)state('listening',director.emotion,.23);
      else state('idle');
    }
  }
  function update(){
    $('ptt').disabled=false;$('call').disabled=false;
    if(!mic.calling&&!mic.recording)note('');
  }
  const timingPanel=$('reply-timing');
  function clearTiming(){
    timingPanel.hidden=true;timingPanel.open=false;
    for(const field of timingPanel.querySelectorAll('dd,span'))field.textContent='';
  }
  function showTiming({sent,received,firstPacket,firstSpeech,gaps,gapMs},buffering){
    const ms=n=>Number.isFinite(n)?Math.round(n)+' ms':'未测得';
    $('reply-mode').textContent=({fast:'快速',smooth:'平稳'})[buffering]||'均衡';
    $('reply-text').textContent=ms(received-sent);
    $('reply-pcm').textContent=ms(firstPacket-received);
    $('reply-onset').textContent=ms(firstSpeech-firstPacket);
    $('reply-gaps').textContent=gaps?gaps+' 次 · '+ms(gapMs):'无';
    timingPanel.hidden=false;
  }
  async function speak(segments,signal,turn,stream,{replay=false,sent,received}={}){
    if(signal.aborted)return;
    const abort=()=>voice.stop();
    signal.addEventListener('abort',abort,{once:true});
    try{
      if(!replay)$('voice-detail').textContent='正在准备 GPT 配音…';
      const buffering=replay?'fast':config()?.buffering;
      const timing=replay?null:{sent,received};
      let audible=false,quietSince=0;
      const recording=await voice.speak(segments,config()?.voiceId,tick=>{
        if(signal.aborted)return;
        turn.frame(tick);
        const on=tick.active&&turn.started;
        if(on&&timing)timing.firstSpeech??=performance.now();
        playback(on,tick.t);
        if(tick.active)quietSince=0;
        else if(!quietSince)quietSince=performance.now();
        // Avoid flashing "buffering" between healthy adjacent sentences.
        if(!replay&&timing.firstSpeech!=null){
          const ready=tick.active||performance.now()-quietSince<=240;
          if(ready!==audible){
            audible=ready;
            $('voice-detail').textContent=ready?'GPT · AI 合成语音':'正在缓冲配音…';
          }
        }
      },stream,{buffering,timing});
      if(!signal.aborted&&!replay){
        $('voice-detail').textContent='GPT · AI 合成语音';
        showTiming(timing,buffering);
      }
      return recording;
    }finally{
      signal.removeEventListener('abort',abort);
      if(!signal.aborted)playback(false);
    }
  }
  $('open-settings').addEventListener('click',()=>{suspend();stop();showPreview();});
  for(const key of ['speech-provider','model-provider','model-base','paid-speech','voice-id','narration','pace','tts-model','buffering','preview-line']){
    $(key).addEventListener('change',()=>{endPreview();showPreview();});
  }
  $('model-base').addEventListener('input',showPreview);
  settings.addEventListener('close',endPreview);
  $('stage-focus').addEventListener('click',()=>{
    if(document.body.classList.contains('stage-focus')&&(mic.calling||mic.recording))suspend();
  });
  listen.onclick=()=>audition(null);
  for(const button of pairs)button.onclick=()=>audition(button);
  async function audition(button){
    if(preview){
      const same=!button||button.getAttribute('aria-pressed')==='true';
      endPreview();if(same)return;
    }
    const message=value=>$('settings-error').textContent=value;
    message('');
    if(!button){
      if(!official(config())){message('请先保存 OpenAI 官方接口和 API Key。');return;}
      if(!$('paid-speech').checked){message('试听会使用 API 额度，请先勾选在线朗读。');return;}
      if($('model-key').value||$('clear-key').checked){message('请先保存密钥变更，再试听。');return;}
    }
    stop();preview=true;const id=++previewId;
    let packets=null;
    if(button){
      button.setAttribute('aria-pressed','true');
      $('voice-id').value=button.dataset.take;
      $('narration').value='soft';$('pace').value='normal';
      sampleAbort=new AbortController();
      packets=samplePackets(sampleAbort.signal,[{file:button.dataset.take}]);
    }
    listen.textContent='停止试听';state('thinking');
    const segments=[{text:(!button&&$('preview-line').value.trim())||'嗨，你回来啦。今天过得怎么样？',
      emotion:'happy',intensity:.55,gesture:'none'}];
    const turn=new SpokenTurn(director,segments,()=>showState('speaking','happy'));
    try{
      await voice.speak(segments,$('voice-id').value,tick=>{
        if(previewId!==id)return;
        turn.frame(tick);playback(tick.active&&turn.started,tick.t);
      },packets,{ttsModel:$('tts-model').value.trim()||'gpt-realtime-2.1-mini',narration:$('narration').value,
        pace:$('pace').value,buffering:$('buffering').value});
    }catch(e){
      if(previewId===id&&e.name!=='AbortError')message(e.message);
    }finally{
      if(previewId===id){turn.close();endPreview();}
    }
  };
  window.addEventListener('pagehide',()=>voice.destroy());
  return {update,tick,suspend,speak,clearTiming,get calling(){return mic.calling;},
    get capturing(){return mic.calling||mic.recording;},prepare:()=>voice.ready().catch(()=>{})};
}
