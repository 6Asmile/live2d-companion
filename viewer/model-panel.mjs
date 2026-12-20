import {dictationMode,saveDictation} from './daily/dictation.mjs';
const $=id=>document.getElementById(id);
const official='https://api.openai.com/v1';

export function mountSettings(request,onChange){
  const dialog=$('settings-dialog'),form=$('model-settings');
  const provider=$('model-provider'),base=$('model-base'),name=$('model-name');
  const key=$('model-key'),clear=$('clear-key'),voice=$('voice-id'),source=$('speech-provider');
  const check=$('check-model'),test=$('test-model'),suggest=$('suggest-model');
  const result=$('check-result'),error=$('settings-error');
  const tabs=[...dialog.querySelectorAll('[data-settings]')];
  function section(name){
    if(name==='live'&&$('live-prefs').hidden)name='service';
    for(const tab of tabs){
      const active=tab.dataset.settings===name;
      tab.setAttribute('aria-pressed',String(active));
      const panel=$('settings-'+tab.dataset.settings);
      panel.hidden=!active;
      if(active)panel.scrollTop=0;
    }
    dialog.scrollTop=0;
  }
  for(const tab of tabs)tab.onclick=()=>section(tab.dataset.settings);
  form.addEventListener('invalid',()=>section('service'),true);
  let saved, pending=null, status='saved', checked='', suggestion='';
  const current=()=>({provider:provider.value,baseUrl:base.value.trim().replace(/\/+$/,''),model:name.value.trim(),
    callMode:$('call-mode').value,characterDelay:$('character-delay').value,liveModel:$('live-model').value,liveVoice:$('live-voice').value,liveStyle:$('live-style').value,
    liveTiming:$('live-timing').value,chatEngine:$('chat-engine').value,
    apiKey:key.value,clearKey:clear.checked,speechProvider:source.value,voiceId:voice.value,
    asrModel:$('asr-model').value.trim()||'gpt-transcribe',asrLanguage:$('asr-language').value,
    ttsModel:$('tts-model').value.trim()||'gpt-realtime-2.1-mini',narration:$('narration').value,pace:$('pace').value,expressionLevel:$('expression-level').value,
    buffering:$('buffering').value,renderScale:$('render-scale').value,allowPaidSpeech:$('paid-speech').checked});
  const sameService=()=>saved.provider===provider.value && saved.baseUrl===base.value.trim().replace(/\/+$/,'');
  const sameModel=()=>sameService()&&name.value.trim()===saved.model&&!clear.checked&&!key.value;
  const tip=()=>{const same=sameService()&&saved.hasKey;
    key.placeholder=same?'已保存，留空保留':'填写 API Key';
    if(!same)clear.checked=false;
    clear.parentElement.hidden=!same;
    const note=$('key-note');
    if(note)note.textContent=saved.linkedKey?'解除对原版密钥的关联':'删除已保存的密钥';
    key.disabled=clear.checked;
    if(clear.checked)key.value='';
  };
  function cancel(){
    pending?.abort();pending=null;check.disabled=test.disabled=false;
    result.textContent=error.textContent='';suggest.hidden=true;suggestion='';checked='';
  }
  const listen=$('listen-local');
  let audition=null;
  function endAudition(){
    if(!audition)return;
    const {controller,audio,url}=audition;
    audition=null;controller.abort();audio?.pause();
    if(url)URL.revokeObjectURL(url);
    listen.textContent='试听音色';listen.setAttribute('aria-pressed','false');
  }
  listen.onclick=async()=>{
    if(audition){endAudition();return;}
    if(source.value!=='system'||!saved.systemSpeech)return;
    if(!$('stop-reply').disabled){
      error.textContent='请等当前回复结束后再试听。';return;
    }
    window.avatar?.performancePlayer?.pause();
    const ticket=audition={controller:new AbortController()};
    listen.textContent='取消试听';listen.setAttribute('aria-pressed','true');
    error.textContent='';
    try{
      const r=await request('/api/voice-preview',{voiceId:voice.value},ticket.controller.signal);
      if(ticket!==audition)return;
      const bytes=Uint8Array.from(atob(r.audio),x=>x.charCodeAt(0));
      ticket.url=URL.createObjectURL(new Blob([bytes],{type:r.mime}));
      const audio=ticket.audio=new Audio(ticket.url);
      audio.onended=()=>{if(audition===ticket)endAudition();};
      audio.onerror=()=>{
        if(audition===ticket){endAudition();error.textContent='当前浏览器无法播放试听音频。';}
      };
      await audio.play();
      if(audition===ticket)listen.textContent='停止试听';
    }catch(ex){
      if(audition===ticket){endAudition();error.textContent=ex.message;}
    }
  };
  voice.addEventListener('change',endAudition);
  function updateTakes(){
    $('role-takes').hidden=source.value!=='role'||!saved.voices?.auditions?.includes(voice.value);
    $('compare-voice').hidden=!['role','realtime'].includes(source.value)||!$('role-takes').hidden;
    const vector=source.value==='role'&&voice.value==='IndexTTS2';
    for(const id of ['narration','pace'])$(id).closest('label').hidden=vector;
    if(source.value==='role'){
      $('voice-hint').textContent=vector?'IndexTTS2 内存占用较高，生成新台词可能需要数分钟。':
        '生成新台词可能需要数分钟。角色通话共用此音色。';
    }
  }
  voice.addEventListener('change',updateTakes);
  function showVoices(select){
    endAudition();
    const s=source.value,opts=saved.voices?.[s]||[];
    listen.hidden=s!=='system'||!saved.systemSpeech;
    const label=v=>{
      if(s==='role')return ['CosyVoice 3','IndexTTS2'].includes(v)?'参考声线':
          ['Serena','Vivian','Ono_Anna','Sohee'].includes(v)?'女声':'男声';
        if(s==='system')return saved.voices.systemLabels?.[v]||'中性';
      if(v==='alloy')return '中性';
      return ['marin','sage','coral','shimmer'].includes(v)?'女声':'男声';
    };
    voice.replaceChildren(...opts.map(v=>new Option(v.replace(/^Microsoft /,'').replace(/^./,c=>c.toUpperCase())+' · '+label(v),v)));
    if(opts.includes(select))voice.value=select;
    $('voice-id-row').hidden=!opts.length;
    $('paid-row').hidden=s!=='realtime';
    const neural=s==='role'||s==='realtime';
    $('tts-prefs').hidden=!neural;
    $('tts-model').closest('label').hidden=s==='role';
    $('tts-prefs').querySelector('.voice-pairs').hidden=s==='role';
    if($('gpt-test'))$('gpt-test').hidden=!neural;
    if(s!=='realtime')$('paid-speech').checked=false;
    $('voice-hint').textContent=s==='role'?'生成新台词可能需要数分钟。角色通话共用此音色。':s==='browser'?'使用浏览器的中文合成语音。':s==='realtime'?
      '试听和朗读按 API 用量计费。原生 Live 通话使用独立音色。':
      saved.systemSpeech?'本机合成语音，按实际声音驱动口型。':'此设备将使用浏览器的合成语音。';
    updateTakes();
  }
  const dictation=$('asr-provider'),localState=$('local-asr-state');
  async function checkLocal(){
    if(dictation.value!=='local')return;
    localState.textContent='正在检查本机模型…';
    try{
      const r=await fetch('/api/local-asr');
      if(!r.ok)throw Error();
      localState.textContent=(await r.json()).message+' 角色通话共用此转写方式。';
    }catch{localState.textContent='无法检查本机模型，请检查本地服务。';}
  }
  dictation.onchange=()=>{fields();checkLocal();};
  function fields(){
    const p=provider.value, isOfficial=p==='openai'&&base.value.trim().replace(/\/+$/,'')===official;
    $('base-row').hidden=['demo','gemini'].includes(p);$('model-row').hidden=p==='demo';
    $('key-row').hidden=['demo','ollama'].includes(p);$('model-actions').hidden=p==='demo';
    check.hidden=!isOfficial;
    $('speech-models').hidden=!isOfficial;
    localState.hidden=dictation.value!=='local';
    $('asr-prefs').hidden=$('asr-model').closest('label').hidden=!isOfficial||!localState.hidden;
    $('live-prefs').hidden=!isOfficial;tabs[0].disabled=!isOfficial;
    $('chat-engine').querySelector('[value=pi]').disabled=!saved.piAvailable;
    $('engine-hint').textContent=!saved.piAvailable?'Pi 未安装，仍可直接聊天和手动切景。':
      $('chat-engine').value==='pi'?'每轮用文字模型理解动作、场景和情绪，额外计费。':'通话中可用侧栏切换场景和动作。';
    $('online-option').disabled=!isOfficial;
    if(!isOfficial&&source.value==='realtime'){source.value='system';showVoices();}
    tip();
  }
  function label(){
    const demo=saved.provider==='demo',description={saved:'已保存',visible:'模型可见',answered:'对话正常',failed:'连接异常'};
    $('model-status').textContent=demo?'本机示例':(saved.chatEngine==='pi'?'Pi · ':'')+saved.model+' · '+(saved.linkedKey&&status==='saved'?'已关联原版':description[status]);
    $('model-status').dataset.mode=demo?'demo':'model';
    $('mode-note').textContent=demo?'先试试表情与动作。接入模型后，就能聊更多。':'对话会发送到你设置的模型服务。';
    $('voice-detail').textContent=$('voice-toggle').getAttribute('aria-pressed')==='false'?'静音 · 保留表情与动作':
      saved.speechProvider==='role'?'本地角色配音':saved.speechProvider==='realtime'?'在线 AI 合成语音':'回复时朗读';
  }
  const modeTip=()=>{$('character-pause').hidden=$('character-mode-note').hidden=$('call-mode').value!=='character';};
  $('call-mode').onchange=modeTip;
  function show(){
    $('call-mode').value=saved.callMode||'live';$('character-delay').value=saved.characterDelay||'long';modeTip();
    cancel();provider.value=saved.provider;base.value=saved.baseUrl||'';name.value=saved.model||'';
    $('role-option').disabled=!saved.voices?.role?.length;
    $('role-option').textContent=$('role-option').disabled?'本地角色音色 · 尚未就绪':'本地角色音色';
    key.value='';clear.checked=false;source.value=saved.speechProvider||'system';
    $('speech-models').open=false;
    const names=saved.voices?.live;
    if(names)$('live-voice').replaceChildren(...Object.entries(names).map(([id,label])=>new Option(label,id)));
    $('live-model').value=saved.liveModel||'gpt-live-1.2';
    $('live-voice').value=saved.liveVoice||'bailin';
    $('live-timing').value=saved.liveTiming||'low';
    $('live-style').value=saved.liveStyle||'natural';
    $('chat-engine').value=saved.chatEngine||'direct';
    dictation.value=dictationMode();checkLocal();
    $('asr-model').value=saved.asrModel||'gpt-transcribe';
    $('asr-language').value=saved.asrLanguage||'';
    $('tts-model').value=saved.ttsModel||'gpt-realtime-2.1-mini';
    $('narration').value=saved.narration||'natural';
    $('pace').value=saved.pace||'normal';
    $('expression-level').value=saved.expressionLevel||'balanced';
    $('buffering').value=saved.buffering||'balanced';
    $('render-scale').value=saved.renderScale||'auto';
    $('paid-speech').checked=source.value==='realtime';showVoices(saved.voiceId);fields();
    section(saved.hasKey?'live':'service');
    dialog.showModal();dialog.scrollTop=0;
    // A local worker can finish its first smoke test while the page is open.
    fetch('/api/config',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(latest=>{
      if(!dialog.open||!Array.isArray(latest?.voices?.role)||!saved?.voices)return;
      const names=latest.voices.role;
      saved.voices.auditions=latest.voices.auditions;updateTakes();
      if(JSON.stringify(saved.voices.role)===JSON.stringify(names))return;
      saved.voices.role=names;
      $('role-option').disabled=!names.length;
      $('role-option').textContent=names.length?'本地角色音色':'本地角色音色 · 尚未就绪';
      if(source.value==='role')showVoices(voice.value);
    }).catch(()=>{});
  }
  async function probe(paid){
    cancel();
    if(!name.value.trim()){error.textContent='请填写模型名称。';return;}
    if(paid&&!window.confirm('向当前模型试发一句中文问候？此操作会使用 API 额度。'))return;
    pending=new AbortController();
    const ctrl=pending;
    check.disabled=test.disabled=true;
    result.textContent=paid?'等待模型回复…':'正在检查模型名称…';
    try {
      const r=await request(paid?'/api/model-test':'/api/model-check',{...current(),confirm:paid},ctrl.signal);
      if(ctrl!==pending)return;
      result.textContent=r.detail+(r.preview?' '+r.preview:'');
      if(['visible','answered'].includes(r.state)){
        checked=r.state;
        if(sameModel()){status=status==='answered'?'answered':checked;label();}
      }else if(r.suggestion){
        if(sameModel()){status='failed';label();}
        suggestion=r.suggestion;suggest.hidden=false;suggest.textContent='改用 '+r.suggestion;
      }
    } catch(ex){
      if(ctrl!==pending||ex.name==='AbortError')return;
      if(sameModel()){status='failed';label();}
      result.textContent='';error.textContent=ex.message;
    } finally {
      if(pending===ctrl){pending=null;check.disabled=test.disabled=false;}
    }
  }
  $('open-settings').onclick=show;
  const timing=$('reply-timing');
  timing.addEventListener('toggle',()=>{
    if(timing.open&&dialog.open)timing.scrollIntoView({block:'nearest'});
  });
  $('voice-detail').onclick=()=>{
    if($('open-settings').disabled)return;
    $('open-settings').click();
    section('speech');
    const focusField=timing.hidden?($('asr-prefs').hidden?source:$('asr-prefs')):$('buffering');
    focusField.scrollIntoView({block:'nearest'});
  };
  $('close-settings').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{if($('review-play').textContent==='停止回听')$('review-play').click();endAudition();cancel();key.value='';});
  for(const field of [provider,name,base,key,clear])field.addEventListener('input',()=>{cancel();fields();});
  provider.addEventListener('change',()=>{
    base.value=provider.value==='ollama'?'http://127.0.0.1:11434/v1':provider.value==='gemini'?'https://generativelanguage.googleapis.com/v1beta':official;
    name.value='';key.value='';clear.checked=false;fields();
  });
  source.addEventListener('change',()=>showVoices(source.value===saved.speechProvider?saved.voiceId:null));
  $('chat-engine').onchange=fields;
  check.onclick=()=>probe(false);test.onclick=()=>probe(true);
  suggest.onclick=()=>{name.value=suggestion;cancel();probe(false);};
  form.onsubmit=async e=>{
    e.preventDefault();endAudition();
    if(source.value==='realtime'&&!$('paid-speech').checked){section('speech');error.textContent='请确认语音费用或选择本机朗读。';return;}
    const data=current(),old=sameModel(),review=checked;
    cancel();
    const save=$('save-settings');save.disabled=true;
    try{
      const mode=dictation.value;
      saved=await request('/api/config',data);
      saveDictation(mode);
      status=review||(old?status:'saved');onChange(saved);label();dialog.close();key.value='';
    }catch(ex){error.textContent=ex.message;}finally{save.disabled=false;}
  };
  fetch('/api/config').then(r=>{if(!r.ok)throw Error();return r.json();}).then(data=>{
    saved=data;onChange(data,true);label();$('open-settings').disabled=false;
  }).catch(()=>{$('chat-error').textContent='请先启动本地对话服务，再刷新此页面。';$('model-status').textContent='对话服务未启动';});
  return (value)=>{if(saved&&saved.provider!=='demo'){status=value;label();}};
}

