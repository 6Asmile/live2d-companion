import {Speaker} from './speaker.mjs';
import {mountVoiceInput} from './capture.mjs';

const $=id=>document.getElementById(id);
const vowel={aa:.02,ih:.65,ee:.95,ou:-.85,oh:-.51};
const official=v=>v?.hasKey&&v.provider==='openai'&&v.baseUrl==='https://api.openai.com/v1';

// Only act on explicit cues in the text already displayed by the call.
// The level meter controls articulation, never sentiment. Keep no transcript.
export function liveExpression(text,listener=false){
  const phrase=text.slice(-96).trim()
    .replace(/(?:没(?:有)?|并不是|不是)(?:不开心|不高兴|很难过|很伤心)|\bnot (?:upset|heartbroken)\b/gi,'');
  if(/别着急|陪着你|慢慢说|辛苦了|我在听|我理解|抱抱你|别担心|\bhere for you\b/i.test(phrase))return 'caring';
  if(/不(?:太|怎么|是很)?(?:开心|高兴)|好难过|很难过|有点难过|很伤心|好伤心|好难受|很失落|很委屈|\b(?:upset|heartbroken)\b/i.test(phrase))
    return listener?'caring':'sad';
  if(/太好了|真开心|好开心|很开心|太棒了|恭喜你|哈哈哈|\bcongratulations\b/i.test(phrase))return 'happy';
  if(!listener&&/[？?]$/.test(phrase))return 'curious';
  return 'neutral';
}

export function mountDailyVoice({director,config,state,say,stop}){
  let speaking=false,preview=false,previewId=0,liveTail=0,indicator=false;
  let listeningMood='neutral',spokenMood='neutral',expires=0;
  function clearTurn(){
    listeningMood=spokenMood='neutral';expires=0;
  }
  const note=text=>{$('daily-voice-note').textContent=text;};
  const error=text=>{$('chat-error').textContent=text;};
  const actor={
    transcript(text,input,fresh){
      if((input&&fresh)||performance.now()>expires)clearTurn();
      if(!input&&fresh)spokenMood='neutral';
      const cue=liveExpression(text,input);
      if(input){
        if(!speaking&&(fresh||listeningMood!==cue))state('listening',cue,.34);
        listeningMood=cue;
      }else spokenMood=cue;
      expires=performance.now()+12000;
    },
    endCall(){
      clearTurn();liveTail=0;
      if(speaking||director.state==='listening'){
        speaking=false;state('idle');
      }
    },
    setMouth(level,shape){
      if(voice.live&&level>.054){
        const now=performance.now();
        if(!speaking&&now>expires)clearTurn();
        // Allow a delayed transcript to refine a neutral onset once.
        // Mid-phrase fragment boundaries must not keep restarting the face.
        const mood=spokenMood!=='neutral'?spokenMood:listeningMood;
        if(!speaking||(director.emotion==='neutral'&&mood!=='neutral')){
          state('speaking',mood,mood==='neutral'?.36:.52);speaking=true;
        }
        liveTail=now+345;
      }
      director.mouth(level,vowel[shape]??0);
      const on=voice.busy||voice.live&&speaking;
      if(on!==indicator){indicator=on;$('companion-chat').dataset.audioPlaying=String(on);}
    }
  };
  const voice=new Speaker(actor);
  const mic=mountVoiceInput({host:actor,voice,status:note,err:error,stop,
    config,say:(t,me)=>say(me?'user':'assistant',t)});
  $('decline').onclick=()=>$('consent').close();
  const settings=$('settings-dialog'),listen=$('gpt-test');
  const showPreview=()=>{listen.hidden=$('speech-provider').value!=='realtime'||$('online-option').disabled;};
  function endPreview(){
    if(!preview)return;
    ++previewId;preview=false;voice.stop();state('idle');listen.textContent='试听 GPT 配音';
  }
  function suspend(){
    mic.suspend();endPreview();voice.stop();clearTurn();
    if(!mic.calling)note('');
    if(speaking){speaking=false;state('idle');}
  }
  function tick(){
    voice.tick();
    if(speaking&&(!voice.live||performance.now()>liveTail)){
      speaking=false;
      if(voice.live)state('listening',director.emotion,.23);
      else state('idle');
    }
  }
  function update(){
    $('ptt').disabled=false;$('call').disabled=false;
    if(!mic.calling&&!mic.recording)note('');
  }
  async function speak(text,signal){
    if(signal.aborted)return;
    const abort=()=>voice.stop();
    signal.addEventListener('abort',abort,{once:true});
    try{
      $('voice-detail').textContent='GPT · AI 合成语音';
      for(const fragment of text.match(/[\s\S]{1,300}/gu)||[]){
        if(signal.aborted)return;
        await voice.speak(fragment,config());
      }
    }finally{
      signal.removeEventListener('abort',abort);
      director.mouth(0);$('companion-chat').dataset.audioPlaying='false';
    }
  }
  $('open-settings').addEventListener('click',()=>{suspend();stop();showPreview();});
  for(const key of ['speech-provider','model-provider','model-base','paid-speech','voice-id']){
    $(key).addEventListener('change',()=>{endPreview();showPreview();});
  }
  $('model-base').addEventListener('input',showPreview);
  settings.addEventListener('close',endPreview);
  $('stage-focus').addEventListener('click',()=>{
    if(document.body.classList.contains('stage-focus')&&(mic.calling||mic.recording))suspend();
  });
  listen.onclick=async()=>{
    if(preview){endPreview();return;}
    const message=value=>$('settings-error').textContent=value;
    message('');
    if(!official(config())){message('请先保存 OpenAI 官方接口和 API Key。');return;}
    if(!$('paid-speech').checked){message('试听会使用 API 额度，请先勾选在线朗读。');return;}
    if($('model-key').value||$('clear-key').checked){message('请先保存密钥变更，再试听。');return;}
    stop();preview=true;const id=++previewId;
    listen.textContent='停止试听';state('speaking','happy',.55);
    try{
      await voice.speak('嗨，你回来啦。今天过得怎么样？我正好有空，想听你说说。',
        {...config(),speechProvider:'realtime'},$('voice-id').value);
    }catch(e){
      if(previewId===id&&e.name!=='AbortError')message(e.message);
    }finally{
      if(previewId===id)endPreview();
    }
  };
  window.addEventListener('pagehide',()=>voice.destroy());
  return {update,tick,suspend,speak,prepare:()=>voice.ready().catch(()=>{})};
}
