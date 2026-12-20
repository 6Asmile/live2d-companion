import {trace} from './diagnostics.mjs';
import {ClauseBeats} from './clause-beats.mjs';
import {Affect} from './affect.mjs';
import {callState} from './call-controls.mjs';
import {EMOTIONS} from '../conversation-director.mjs';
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

// A caption bubble is visual grouping, not an acting boundary. Prefer the
// last complete clause and let ambiguous fragments keep the current pose.
export function spokenCue(text,input=false,style='natural'){
  const recent=text.slice(-160).trim();
  const clean=recent.replace(/[“「『"][^”」』"]*(?:[”」』"]|$)/gu,'');
  const line=clean.replace(/[，,。！!…；;\s]+$/u,'').split(/[。！？!，,；;]|不过|但是|然而|其实|可是/u).filter(Boolean).at(-1)?.trim()||'';
  if(!line||/反话|开玩笑|才怪|算了|别做|先停|不用安慰|不必安慰|安静一会/.test(recent.slice(-16)))
    return {mood:'neutral',gesture:'none',level:.25};
  let mood=liveExpression(line,input);
  if(/^(?:哇|咦|诶|天哪|真的啊|真的假的)$/.test(line))mood='surprised';
  if(/^(?:好哇|太好啦|真好啊|真替你高兴|好耶)/.test(line))mood='happy';
  if(/不是.{0,4}(?:高兴|开心|好消息)|没有.{0,4}(?:高兴|开心|好消息)/.test(line)&&mood==='happy')mood='neutral';
  if(/[?？]$/.test(clean)&&mood==='neutral'&&!input)mood='curious';
  if(/没(?:有)?通过|没能|好难受|委屈|压力|焦虑|有点慌|太累|辛苦了|不顺利|失落|遗憾/.test(line))mood='caring';
  else if(/不再紧张|没那么紧张|放松下来|松了口气|松下来|好多了|放心了|没事了/.test(line))
    return {mood:'caring',gesture:'none',level:.28};
  else if(mood==='neutral'&&/紧张|忐忑|难熬/.test(line))mood='caring';
  else if(mood==='neutral'&&/通过啦|终于过了|替你开心|太妙了|真不错|值得庆祝|真厉害|祝贺|真棒/.test(line)&&
          !/没|不(?!错)|别|未/.test(line))mood='happy';
  let gesture=liveGesture(line,mood);
  if(mood==='happy')gesture=/祝贺|恭喜|庆祝|太棒了|真厉害/.test(line)?'open_arms':'hand_to_heart';
  if(mood==='neutral'&&gesture==='none'&&/^(?:好[的啊呀]?|嗯[嗯]?|行啊|明白了|知道了|说得对)$/.test(line))gesture='nod';
  if(input)gesture='none';
  if(mood==='neutral'&&gesture==='none')return null;
  const gain=style==='quiet'?.68:style==='lively'?1.15:1;
  const level=Math.min(.83,(mood==='happy'?.72:mood==='caring'?.57:.51)*gain);
  return {mood,gesture,level};
}

export function mountDailyVoice({director,config,state,showState,say,stop}){
  let speaking=false,preview=false,previewId=0,liveTail=0,pulse=null,liveStart=0;
  let listeningMood='neutral',spokenMood='neutral',expires=0;
  let direction=null,acted=false,headBeat=false;
  const affect=new Affect(),beats=new ClauseBeats();
  let liveId,captioned=false,opened=false,pausedAt=null;
  function mark(status){
    if(liveId)trace({phase:'audio',status,turnId:liveId});
  }
  let listenSince=0,listenerBeat=false,settle=0;
  function settleFace(now){
    const prior=affect.listen(now);
    listeningMood=prior.mood;
    state('listening',prior.mood,prior.level);
    settle=now+750;
  }
  const isHead=name=>name==='nod'||name==='tilt';
  function queueGesture(name,now,fallback=false,accent=false){
    if(!name||name==='none'||beats.blocked||(!accent&&(isHead(name)?headBeat:acted)))return;
    if(pending&&!pending.fallback&&!isHead(pending.name)&&isHead(name))return;
    pending={name,at:now,voiced:0,fallback,accent};
  }
  let pending=null,previous='',lastFace=-Infinity,targetLevel=.42,lastOutput=-Infinity,lastMeaning=-Infinity;
  function clearTurn(){
    beats.reset();acted=headBeat=false;direction=null;lastMeaning=-Infinity;
    listeningMood=spokenMood='neutral';expires=0;pending=null;previous='';lastOutput=lastFace=-Infinity;targetLevel=.42;
  }
  const note=text=>{$('daily-voice-note').textContent=text;};
  const error=text=>{$('chat-error').textContent=text;};
  const meta=$('companion-chat').dataset;
  function playback(active,time=0){
    meta.audioPlaying=String(active);
    meta.audioTime=time.toFixed(3);
  }
  const actor={
    pause(on){
      if(on){
        pausedAt??=performance.now();
        if(speaking){director.mouth(0,0,pulse);playback(false);}
      }else if(pausedAt!==null){
        const delta=performance.now()-pausedAt;
        if(speaking){liveStart+=delta;liveTail+=delta;}
        if(pending?.voiced)pending.voiced+=delta;
        pausedAt=null;
      }
    },
    turn(id){
      if(id!==liveId){liveId=id;opened=captioned=false;beats.reset();}
    },
    // Only the companion's outgoing speech may open the avatar's mouth.
    capture(phase){
      state(phase,'neutral',.35);
    },
    interrupt(){
      if(pulse)pulse.ended=true;
      speaking=false;liveTail=0;pulse=null;playback(false);
      if(director.rig.stage?.action?.source==='conversation')director.rig.stage.stopGesture();
      clearTurn();listenSince=performance.now();listenerBeat=false;settleFace(listenSince);
    },
    hint(cue){
      if(!voice.live||!EMOTIONS.includes(cue.emotion)||beats.changed||beats.blocked)return;
      const now=performance.now();
      if(!speaking&&now-lastOutput>1800&&Number.isFinite(lastOutput))return;
      const level=Math.min(.85,cue.intensity*(callState().voiceStyle==='quiet'?.8:1));
      direction={mood:cue.emotion,gesture:cue.gesture,level};
      spokenMood=cue.emotion;targetLevel=level;lastMeaning=now;
      queueGesture(cue.gesture,now);
    },
    isSpeaking(){return speaking;},
    transcript(text,input,fresh){
      const now=performance.now();
      if(now>expires)clearTurn();
      expires=now+12000;
      const cue=spokenCue(text,input,callState().voiceStyle);
      if(input){
        if(fresh||now-lastOutput>480){
          beats.reset();pending=null;previous='';spokenMood='neutral';direction=null;acted=headBeat=false;lastOutput=lastMeaning=-Infinity;
        }
        if(!listenSince){listenSince=now;listenerBeat=false;}
        const mood=cue?.mood??(fresh?affect.listen(now).mood:listeningMood);
        if(!speaking&&(fresh||listeningMood!==mood))state('listening',mood,Math.min(.54,cue?.level||.34));
        listeningMood=mood;
        if(cue?.mood)affect.remember(mood,cue.level,now);
        // One quiet acknowledgement during an extended utterance. Avoid
        // nodding along constantly, or competing with an explicit gesture.
        if(!speaking&&!listenerBeat&&now-listenSince>3800&&!director.rig.contact&&
          !director.rig.stage?.action&&!director.rig.stage?.quiet&&callState().voiceStyle!=='quiet'){
          listenerBeat=director.gesture({gesture:'nod',intensity:.28,duration:1.25,live:true});
        }
        return;
      }
      if(!captioned){mark('caption');captioned=true;}
      const phrase=beats.observe(text,fresh,cue,now);
      if(phrase.changed){
        pending=null;previous='';
        if(phrase.allowHead)headBeat=false;
        if(phrase.allowBody)acted=false;
        // A sentence that has turned a corner owns its expression.
        direction=null;
      }
      lastOutput=now;listenSince=0;settle=0;
      if(fresh){
        previous='';spokenMood=direction?.mood||'neutral';targetLevel=direction?.level??.48;
        queueGesture(direction?.gesture,now);
      }
      if(!cue)return;
      lastMeaning=now;
      spokenMood=cue.mood;targetLevel=cue.level;
      if(previous!==cue.gesture){
        if(cue.mood==='neutral'&&cue.gesture==='none')pending=null;
        else queueGesture(cue.gesture,now);
        previous=cue.gesture;
      }
    },
    endCall(){
      pausedAt=null;
      if(pulse)pulse.ended=true;
      clearTurn();affect.reset();listenSince=settle=0;liveTail=0;pulse=null;playback(false);
      if(director.rig.stage?.action?.source==='conversation')director.rig.stage.stopGesture();
      if(speaking||director.state==='listening'){
        speaking=false;state('idle');
      }
    },
    setMouth(level,shape,pitch=0){
      if(!voice.live||pausedAt!==null)return;
      const now=performance.now();
      if(level>.054){
        if(!opened){mark('mouth');opened=true;}
        if(!speaking&&now>expires)clearTurn();
        if(!speaking){pulse=new SpeechPulse();liveStart=now;listenSince=settle=0;}
        // Clear a stale semantic cue inside a long answer, even when its
        // subtitles never start a new bubble. An explicit neutral cue wins.
        const age=now-lastMeaning;
        const carry=age>(spokenMood==='surprised'?780:1850)?affect.continuation(now):null;
        const mood=carry?.mood??spokenMood;
        const levelTarget=carry?.level??targetLevel;
        const changed=director.emotion!==mood||Math.abs(director.intensity-levelTarget)>.12;
        if(!speaking||(changed&&(director.emotion==='neutral'||now-lastFace>=245))){
          state('speaking',mood,levelTarget);speaking=true;lastFace=now;
          if(!carry&&spokenMood!=='neutral')affect.remember(mood,targetLevel,now);
        }
        pulse.step((now-liveStart)/1000,level);
        pulse.pitch=pitch;
        const style=callState().voiceStyle,rig=director.rig;
        const free=!pending&&!rig.contact&&!rig.pointer?.headDrag&&!rig.stage?.quiet&&
          !rig.stage?.action&&!rig.conversationGesture&&!rig.stageExpression&&direction?.gesture!=='none';
        const accent=beats.accent(now,pulse,mood,style,free);
        if(accent)queueGesture(accent,now,true,true);
        // Fallback for unscripted speech. Use voiced emphasis, not a list of
        // trigger phrases. No large movement in quiet mode or over a user pose.
        if(!acted&&!pending&&!previous&&!direction&&style!=='quiet'&&
           pulse.time>.58&&pulse.time<2.5&&pulse.beat>.22){
          const name=director.lastGestureName==='present'?'nod':'present';
          queueGesture(name,now,true);
        }
        // A slow first audio packet must not consume the gesture's lifetime.
        if(pending&&!pending.voiced)pending.voiced=now;
        if(pending&&(now-pending.voiced>(pending.accent?580:2300)||
          pending.accent&&(rig.contact||rig.stage?.action||rig.conversationGesture||style==='quiet')))pending=null;
        if(pending&&beats.ready(pending,now,pulse)&&!director.rig.stage?.quiet){
          const source=pulse,offset=source.time;
          const clock={get time(){return source.time-offset},get ended(){return source.ended}};
          const intensity=pending.accent?Math.min(.57,levelTarget*(style==='lively'?1:.8)):targetLevel;
          if(director.gesture({gesture:pending.name,intensity,duration:pending.accent?.94:1.14,clock,live:true})){
            beats.played(director.lastGestureName,now);
            if(isHead(director.lastGestureName))headBeat=true;
            else acted=true;
            pending=null;
          }
        }
        liveTail=now+480;
      }
      if(pulse&&speaking){
        if(level<=.054)pulse.step((now-liveStart)/1000,level);
        pulse.pitch=pitch;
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
  const compare=[...settings.querySelectorAll('[data-dynamics]')];
  const takes=[...settings.querySelectorAll('[data-sample]')];
  for(const take of takes)take.onclick=()=>audition(null,take);
  let sampleAbort=null;
  const role=()=>$('speech-provider').value==='role';
  const voiceLabel=()=>config()?.speechProvider==='role'?'本地角色配音':'GPT · AI 合成语音';
  const showPreview=()=>{
    listen.hidden=role()?$('role-option').disabled:$('speech-provider').value!=='realtime'||$('online-option').disabled;
    if(!preview)listen.textContent=role()?'试听角色音色':'试听 GPT 配音';
  };
  function endPreview(){
    if(!preview)return;
    sampleAbort?.abort();sampleAbort=null;
    [...pairs,...compare,...takes].forEach(b=>b.setAttribute('aria-pressed','false'));
    ++previewId;preview=false;voice.stop();playback(false);state('idle');showPreview();
  }
  function suspend(){
    mic.suspend();endPreview();voice.stop();clearTurn();playback(false);pulse=null;
    if(!mic.calling)note('');
    if(speaking){speaking=false;state('idle');}
  }
  function tick(){
    voice.tick();
    if(voice.live&&!speaking&&settle&&performance.now()>=settle&&director.state==='listening'){
      const now=performance.now(),face=affect.listen(now);
      if(face.mood!==director.emotion||Math.abs(face.level-director.intensity)>.09)
        state('listening',face.mood,face.level);
      settle=face.mood==='neutral'?0:now+750;
      listeningMood=face.mood;
    }
    if(speaking&&pausedAt===null&&(!voice.live||performance.now()>liveTail)){
      if(pulse)pulse.ended=true;
      speaking=false;pulse=null;playback(false);
      if(voice.live)settleFace(performance.now());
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
  function showTiming({sent,received,firstPacket,firstSpeech,gaps,gapMs,longest},buffering){
    const ms=n=>Number.isFinite(n)?Math.round(n)+' ms':'未测得';
    $('reply-mode').textContent=({fast:'快速',smooth:'平稳'})[buffering]||'均衡';
    $('reply-text').textContent=ms(received-sent);
    $('reply-pcm').textContent=ms(firstPacket-received);
    $('reply-onset').textContent=ms(firstSpeech-firstPacket);
    $('reply-gaps').textContent=gaps?gaps+' 次 · '+ms(gapMs)+(longest?' · 最长 '+ms(longest):''):'无';
    timingPanel.hidden=false;
  }
  async function speak(segments,signal,turn,stream,{replay=false,sent,received}={}){
    if(signal.aborted)return;
    const abort=()=>voice.stop();
    signal.addEventListener('abort',abort,{once:true});
    try{
      if(!replay)$('voice-detail').textContent=config()?.speechProvider==='role'?'正在准备本地角色配音…':'正在准备 GPT 配音…';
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
            $('voice-detail').textContent=ready?voiceLabel():'正在缓冲配音…';
          }
        }
      },stream,{buffering,timing,speechProvider:config()?.speechProvider});
      if(!signal.aborted&&!replay){
        $('voice-detail').textContent=voiceLabel();
        showTiming(timing,buffering);
      }
      return recording;
    }finally{
      signal.removeEventListener('abort',abort);
      if(!signal.aborted)playback(false);
    }
  }
  $('open-settings').addEventListener('click',()=>{
    if(!mic.calling&&(voice.busy||preview))stop();
    showPreview();
  });
  for(const key of ['speech-provider','model-provider','model-base','paid-speech','voice-id','narration','pace','tts-model','buffering','preview-line','preview-mood','expression-level']){
    $(key).addEventListener('change',()=>{endPreview();showPreview();});
  }
  $('model-base').addEventListener('input',showPreview);
  settings.addEventListener('close',endPreview);
  $('stage-focus').addEventListener('click',()=>{
    if(document.body.classList.contains('stage-focus')&&(mic.calling||mic.recording))suspend();
  });
  listen.onclick=()=>audition(null);
  for(const button of pairs)button.onclick=()=>audition(button);
  for(const control of compare)control.onclick=()=>audition(null,control);
  async function audition(button,control){
    if(mic.calling){$('settings-error').textContent='请先挂断再试听朗读。';return;}
    if(preview){
      const same=control?control.getAttribute('aria-pressed')==='true':!button||button.getAttribute('aria-pressed')==='true';
      endPreview();if(same)return;
    }
    const message=value=>$('settings-error').textContent=value;
    message('');
    if(!button&&!role()){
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
    control?.setAttribute('aria-pressed','true');
    const take=control?.dataset.sample;
    if(take){
      sampleAbort=new AbortController();
      packets=samplePackets(sampleAbort.signal,[{role:$('voice-id').value,level:take}]);
    }
    const expressionLevel=take||control?.dataset.dynamics||$('expression-level').value;
    const emotion=take?'surprised':button?'happy':$('preview-mood').value;
    const segments=[{text:take?'哦，原来你还记得。我还以为，只有我把那天记在心里呢。':(!button&&$('preview-line').value.trim())||'嗨，你回来啦。今天过得怎么样？',
      emotion,intensity:.55,gesture:'none'}];
    const turn=new SpokenTurn(director,segments.map(s=>({...s,intensity:button?s.intensity:
      ({subtle:.34,balanced:.55,expressive:.74})[expressionLevel]})),()=>showState('speaking',emotion));
    try{
      await voice.speak(segments,$('voice-id').value,tick=>{
        if(previewId!==id)return;
        turn.frame(tick);playback(tick.active&&turn.started,tick.t);
      },packets,{expressionLevel,speechProvider:$('speech-provider').value,ttsModel:$('tts-model').value.trim()||'gpt-realtime-2.1-mini',narration:$('narration').value,
        pace:$('pace').value,buffering:$('buffering').value});
    }catch(e){
      if(previewId===id&&e.name!=='AbortError')message(e.message);
    }finally{
      if(previewId===id){turn.close();endPreview();}
    }
  };
  window.addEventListener('pagehide',()=>voice.destroy());
  function manual(){
    mic.manual();beats.blocked=true;settle=0;pending=null;acted=headBeat=true;direction=null;
    if(director.rig.stage?.action?.source==='conversation')director.rig.stage.stopGesture();
  }
  return {update,tick,suspend,speak,clearTiming,manual,resetDraft:mic.resetDraft,get calling(){return mic.calling;},
    get capturing(){return mic.calling||mic.recording;},prepare:()=>voice.ready().catch(()=>{})};
}
