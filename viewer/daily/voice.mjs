import {Speaker} from './speaker.mjs';
import {mountVoiceInput} from './capture.mjs';

const $=id=>document.getElementById(id);
const vowel={aa:.02,ih:.65,ee:.95,ou:-.85,oh:-.51};
const official=v=>v?.hasKey&&v.provider==='openai'&&v.baseUrl==='https://api.openai.com/v1';

export function mountDailyVoice({director,config,state,say,stop}){
  let speaking=false,preview=false,previewId=0,liveTail=0,indicator=false;
  const note=text=>{$('daily-voice-note').textContent=text;};
  const error=text=>{$('chat-error').textContent=text;};
  const actor={
    setMouth(level,shape){
      if(voice.live&&level>.054){
        if(!speaking){state('speaking','happy',.36);speaking=true;}
        liveTail=performance.now()+345;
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
    mic.suspend();endPreview();voice.stop();
    if(!mic.calling)note('');
    if(speaking){speaking=false;state('idle');}
  }
  function tick(){
    voice.tick();
    if(speaking&&(!voice.live||performance.now()>liveTail)){
      speaking=false;
      if(voice.live)state('listening');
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
