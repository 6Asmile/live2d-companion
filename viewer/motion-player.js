/* The player owns the playback clock. The physics loop samples it; its frame
 * counter never advances music time. Timing maps are in source seconds. */
((root)=>{
  'use strict';
  const base='assets/asuna/stage/audio/';
  const $=id=>document.getElementById(id),all=s=>document.querySelectorAll(s);
  const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
  const stopError=()=>new DOMException('Stopped','AbortError');
  const put=(el,text)=>{if(el.textContent!==text)el.textContent=text;};
  const labels=['星夜爵士','花扇步'];
  function timing(bpm,markers=''){
    const rows=markers.trim()?markers.trim().split(/\n/).map(line=>line.trim().split(/[\s,，]+/).map(Number)):[[0,0],[64,64*60/bpm]];
    if(rows[0]?.[0]!==0||rows.at(-1)?.[0]!==64||rows.length>65||
        rows.some(([x,y,...extra],i)=>!Number.isFinite(x+y)||extra.length||Math.abs(y)>3600||
          i&&(x<=rows[i-1][0]||y<=rows[i-1][1])))throw Error('请按拍序和秒数递增填写，包含第 0 和 64 拍。');
    const start=rows[0][1];
    for(const m of rows)m[1]-=start;
    const interpolate=(val,from,to)=>{
      let i=1;while(i+1<rows.length&&rows[i][from]<val)i++;
      const a=rows[i-1],b=rows[i];
      return a[to]+(b[to]-a[to])*clamp((val-a[from])/(b[from]-a[from]));
    };
    return {start,duration:rows.at(-1)[1],beat:t=>interpolate(t,1,0),at:b=>interpolate(b,0,1)};
  }
  function voiceEnergy(buf){
    const data=buf.getChannelData(0),stride=Math.round(buf.sampleRate/50),frames=[];
    let peak=.025;
    for(let i=0;i<data.length;i+=stride){
      let sum=0;
      for(let j=i;j<Math.min(i+stride,data.length);j++)sum+=data[j]**2;
      const v=Math.sqrt(sum/stride);frames.push(v);peak=Math.max(peak,v);
    }
    return {rate:50,frames:frames.map(v=>clamp((v/peak-.039)*1.96)**.77)};
  }
  function clickTrack(ctx,tempo,rate){
    const sr=24000,buf=ctx.createBuffer(1,Math.ceil(tempo.duration*sr/rate),sr),out=buf.getChannelData(0);
    for(let i=0;i<64;i++){
      const at=Math.round(tempo.at(i)/rate*sr),freq=i%8===0?1330:i%4===0?940:648;
      for(let k=0;k<1100&&at+k<out.length;k++){
        out[at+k]+=.27*Math.sin(k/sr*freq*6.2831853)*Math.exp(-k/192);
      }
    }
    return buf;
  }
  class MotionPlayer{
    constructor(viewer){
      this.viewer=viewer;this.track=0;this.status='idle';this.narration=null;
      this.sources=new Set();this.bufferCache=new Map();this.requestId=0;this.rate=1;
      this.prefs=AsunaScore.tracks.map(t=>({bpm:t.bpm,offset:0,markers:'',file:null}));
      this.gains={music:.68,speech:.87,tick:0};this.waiting=new Set();
      this.nextJump=false;this.section=null;this.peak=0;this.started=0;this.retired=0;
      this.focusMode=false;
      this.focusOnLoad=new URLSearchParams(root.location.search).get('focus')==='1';
      this.mount();
    }
    get busy(){return this.status!=='idle';}
    get active(){return this.status==='playing'||this.status==='paused';}
    get playing(){return this.status==='playing';}
    get beat(){return this.active?this.tempo.beat(this.now()-this.intro):0;}
    output(){
      if(!this.ctx){
        const Context=root.AudioContext||root.webkitAudioContext;
        if(!Context)throw Error('浏览器未开启音频功能。');
        this.ctx=new Context({latencyHint:'interactive'});
        this.mix={};
        for(const k of Object.keys(this.gains)){
          const gain=this.ctx.createGain();gain.gain.value=this.gains[k];
          gain.connect(this.ctx.destination);this.mix[k]=gain;
        }
      }
      return this.ctx;
    }
    levels(k,value){
      this.gains[k]=clamp(value);
      if(this.ctx)this.mix[k].gain.setTargetAtTime(this.gains[k],this.ctx.currentTime,.012);
    }
    async load(file,signal,json=false){
      if(this.bufferCache.has(file))return this.bufferCache.get(file);
      const r=await fetch(base+file,{signal});
      if(!r.ok)throw Error('舞蹈资源读取失败，请检查本地文件。');
      const data=json?await r.json():await this.ctx.decodeAudioData(await r.arrayBuffer());
      if(signal.aborted)throw stopError();
      this.bufferCache.set(file,data);return data;
    }
    async speech(info,custom,signal){
      let buf,env,line;
      if(custom?.file){
        buf=await this.ctx.decodeAudioData(await custom.file.arrayBuffer());
        if(buf.duration>60)throw Error('开场和收尾配音每段最长 60 秒。');
        env=voiceEnergy(buf);line=custom.text;
      }else{
        [buf,env]=await Promise.all([this.load(info.file,signal),this.load(info.mouth,signal,true)]);
        line=info.line;
      }
      return {buf,env,line,cues:AvatarSpeech.sentenceCues(line,buf.duration)};
    }
    async play(index){
      if(!this.viewer.stage)return;
      if(this.busy)this.stop(false,true);
      const v=this.viewer,s=v.stage,ctxId=++this.requestId;
      this.request=new AbortController();
      const {signal}=this.request;
      this.track=index;this.position=0;this.status='loading';
      this.section=null;this.savedCamera??={mode:v.cameraMode,cam:{...v.camTarget},pos:{...v.charPosTarget}};
      this.rate=Number($('stage-speed').value)===.5 ? .5 : 1;
      this.beganHidden=false;
      this.update();
      try{
        const ctx=this.output(),ready=ctx.resume(),settings={...this.prefs[index]};
        const spec=AsunaScore.tracks[index],id=spec.id;
        this.tempo=timing(settings.bpm,settings.markers);
        this.offset=settings.offset+this.tempo.start;
        this.musicFile=settings.file;
        this.prepLocal(settings.file,signal);
        const list=await this.load('playlist.json',signal,true);
        const [a,b,music,slow]=await Promise.all([
          this.speech(list[index].intro,settings.intro,signal),
          this.speech(list[index].outro,settings.outro,signal),
          settings.file?null:this.load(id+'-practice.wav',signal),
          settings.file?null:this.load(id+'-slow.wav',signal),
          ready,this.localReady
        ]);
        if(ctxId!==this.requestId||signal.aborted)return;
        this.voices=[a,b];this.music=[music,slow];
        this.clicks=[clickTrack(ctx,this.tempo,1),clickTrack(ctx,this.tempo,.5)];
        this.intro=a.buf.duration+list[index].introPauseSeconds;
        this.outro=this.intro+this.tempo.duration;
        this.duration=this.outro+b.buf.duration;
        if(this.local&&this.local.duration+1e-4<this.offset+this.tempo.duration){
          v.showBadge('本地音频时长不足，尾段将静音练习。',3);
        }
        this.position=0;this.status='paused';
        // A performance takes over the demo, never a speaking chat turn.
        v.voice?.pause();v.motion.name=null;v.manualOverride.delete('mouth');
        v.params.mouth=0;v.articulation.reset();s.stopGesture();
        for(const k of ['faceX','faceY','faceZ','bodyX','bodyZ'])v.manualOverride.delete(k);
        v.applyCameraMode('stage');s.setBeat(index,0,true,true);
        if(!document.hidden&&!this.beganHidden&&!this.speechActive)this.startAt(0);
        else {this.update();if(this.speechActive)v.showBadge('当前朗读结束后，点继续开始排练。',3);}
      }catch(e){
        if(signal.aborted||ctxId!==this.requestId)return;
        this.stop();v.showBadge(e.name==='EncodingError'?'音频无法解码，请换一个音频文件。':e.message,4);
      }
    }

    prepLocal(file,signal){
      this.localReady=null;
      if(!file)return;
      const audio=this.local=new Audio();
      audio.preload='auto';audio.preservesPitch=true;
      this.localSource=this.ctx.createMediaElementSource(audio);
      this.localSource.connect(this.mix.music);
      this.localReady=new Promise((resolve,reject)=>{
        audio.onloadedmetadata=resolve;
        audio.onerror=()=>reject(Error('浏览器无法播放该文件，请换成 WAV 或 MP3。'));
        signal.addEventListener('abort',()=>resolve(),{once:true});
      });
      this.localReady.catch(()=>{});
      this.localUrl=URL.createObjectURL(file);audio.src=this.localUrl;
    }
    // Map the two speech segments to wall time 1:1. Slowing down affects
    // only the 64 beats and the separately synthesised half-tempo music.
    wall(t){return Math.min(t,this.intro)+clamp(t-this.intro,0,this.tempo.duration)/this.rate+Math.max(0,t-this.outro);}
    source(t){return Math.min(t,this.intro)+clamp(t-this.intro,0,this.tempo.duration/this.rate)*this.rate+
      Math.max(0,t-this.intro-this.tempo.duration/this.rate);}
    now(){
      if(!this.playing)return this.position||0;
      return clamp(this.source(this.anchor+Math.max(0,this.ctx.currentTime-this.when)),0,this.duration);
    }
    schedule(buf,key,begin,end,offset=0){
      if(!buf)return;
      const from=Math.max(this.anchor,begin,begin-offset);
      const at=offset+from-begin;
      const left=Math.min(end-from,buf.duration-at);
      if(left<=1e-5||at<-.0001)return;
      const node=this.ctx.createBufferSource();
      node.buffer=buf;node.connect(this.mix[key]);
      // Register only sources whose start() succeeded. A rejected start is
      // not stoppable, and must not mask the original scheduling error.
      try{node.start(this.when+from-this.anchor,Math.max(0,at),left);}
      catch(e){node.disconnect();throw e;}
      this.sources.add(node);this.peak=Math.max(this.peak,this.sources.size);
      this.started++;
      node.onended=()=>this.remove(node);
    }
    remove(node){
      if(!this.sources.delete(node))return;
      this.retired++;node.onended=null;node.disconnect();
    }
    clearAudio(){
      this.local?.pause();
      for(const n of this.sources){n.stop();this.remove(n);}
      this.narration=null;
    }
    startAt(position){
      if(!this.active)return;
      this.clearAudio();
      this.position=clamp(position,0,this.duration);
      this.anchor=this.wall(this.position);this.when=this.ctx.currentTime+.025;
      this.status='playing';
      const speed=this.rate===1?0:1,end=this.section?this.wall(this.section.end):this.wall(this.duration);
      const finish=this.wall(this.outro);
      if(!this.section){
        this.schedule(this.voices[0].buf,'speech',0,this.voices[0].buf.duration);
        this.schedule(this.voices[1].buf,'speech',finish,end);
      }
      this.schedule(this.music[speed],'music',this.intro,Math.min(end,finish),this.offset/this.rate);
      this.schedule(this.clicks[speed],'tick',this.intro,Math.min(end,finish));
      if(this.local){this.local.playbackRate=this.rate;this.local.preservesPitch=true;}
      this.update();
    }
    localSync(t){
      if(!this.local||!this.playing)return;
      const audio=this.local,secs=t-this.intro+this.offset;
      if(t<this.intro||t>=this.outro||secs<0||secs>=audio.duration||this.ctx.currentTime<this.when){
        if(!audio.paused)audio.pause();return;
      }
      if(audio.paused&&!this.startingLocal){
        const epoch=this.requestId;
        audio.currentTime=secs;this.startingLocal=true;
        audio.play().catch(e=>{
          if(this.playing&&epoch===this.requestId&&e.name!=='AbortError'){
            this.pause();this.viewer.showBadge('本地伴奏播放受限，请点击继续。',3);
          }
        }).finally(()=>{if(epoch===this.requestId)this.startingLocal=false;});
      }else if(!audio.seeking&&audio.readyState>=2&&Math.abs(audio.currentTime-secs)>.070){
        audio.currentTime=secs;
      }
    }
    pause(){
      if(this.status==='loading'){this.beganHidden=true;return;}
      if(!this.playing)return;
      this.position=this.now();this.status='paused';this.clearAudio();this.tick(0);this.update();
    }
    pauseForHand(){if(this.playing){this.pause();this.viewer.showBadge('排练已暂停，松开后点继续。',1.5);}}
    async resume(){
      if(this.status!=='paused')return;
      if(this.speechActive){this.viewer.showBadge('正在朗读，结束后可以继续。',2);return;}
      const id=this.requestId;
      try{await this.ctx.resume();}catch{this.viewer.showBadge('请允许浏览器播放声音。',2);return;}
      if(id===this.requestId&&this.status==='paused')this.startAt(this.position);
    }
    seek(beat,keepSegment=false){
      if(!this.active)return;
      beat=clamp(beat,0,64);
      if(!keepSegment&&this.section)this.setSection(beat);
      this.position=this.intro+this.tempo.at(beat);
      this.nextJump=true;
      if(this.playing)this.startAt(this.position);
      this.tick(0);this.update();
    }
    setRate(rate){
      if(![.5,1].includes(rate))return;
      const p=this.now();this.rate=rate;
      if(this.playing)this.startAt(p);
    }
    setSection(beat){
      const first=8*clamp(Math.floor(beat/8),0,7);
      this.section={start:this.intro+this.tempo.at(first),end:this.intro+this.tempo.at(first+8),first};
    }
    toggleSection(){
      if(!this.active)return;
      if(this.section){
        this.section=null;
        if(this.playing)this.startAt(this.now());
        this.update();
      }else{
        this.setSection(this.beat);this.seek(this.section.first,true);
      }
    }
    stop(immediate=false,switching=false){
      if(!this.busy)return;
      this.requestId++;this.request?.abort();this.clearAudio();
      this.status='idle';this.position=0;this.section=null;
      this.viewer.stage?.leaveDance();
      if(this.local){
        this.local.onerror=this.local.onloadedmetadata=null;this.local.removeAttribute('src');this.local.load();
        this.localSource.disconnect();URL.revokeObjectURL(this.localUrl);
        this.local=this.localSource=this.localUrl=null;this.startingLocal=false;
      }
      this.voices=this.music=this.clicks=null;
      this.update();
      if(!switching&&this.savedCamera){
        const {mode,cam,pos}=this.savedCamera;
        this.viewer.applyCameraMode(mode,immediate);
        if(!this.savedCamera.reframe){
          Object.assign(this.viewer.camTarget,cam);Object.assign(this.viewer.charPosTarget,pos);
        }
        this.savedCamera=null;
      }
      if(!switching)this.flushWaiters();
    }
    async beforeSpeech(signal){
      if(signal.aborted)throw stopError();
      if(this.busy&&!this.granted){
        $('read-now').hidden=false;$('voice-detail').textContent='排练结束后朗读';
        await new Promise((resolve,reject)=>{
          const release=()=>{this.waiting.delete(release);signal.removeEventListener('abort',release);$('read-now').hidden=true;
            if(signal.aborted)reject(stopError());else resolve();};
          this.waiting.add(release);signal.addEventListener('abort',release,{once:true});
        });
      }
      this.speechActive=true;
    }
    flushWaiters(){for(const ok of this.waiting)ok();}
    readNow(){
      this.pause();this.granted=true;this.flushWaiters();
    }
    afterSpeech(){this.speechActive=false;this.granted=false;}
    tick(dt){
      this.narration=null;
      if(!this.active||!this.viewer.stage)return;
      let t=this.now();
      if(this.section&&t>=this.section.end-1e-6){
        t=this.position=this.section.start;
        this.status='paused';this.clearAudio();this.nextJump=true;this.update();
      }
      if(t>=this.duration-1e-5){this.stop();return;}
      this.localSync(t);
      const beat=this.tempo.beat(t-this.intro);
      const stage=this.viewer.stage;
      if(this.nextJump||!stage.motion||stage.motion.pose.t!==beat){
        stage.setBeat(this.track,beat,true,this.nextJump);
      }
      if(this.nextJump){
        this.viewer.hairRig?.reset();this.viewer.garmentRig?.reset();
        this.nextJump=false;
      }
      const idx=t<this.intro?0:t>=this.outro?1:-1;
      const line=idx<0?null:this.voices[idx],clock=t-(idx===1?this.outro:0);
      const spoken=line&&clock<line.buf.duration;
      // A separate spoken introduction/outro track. It is silent between
      // cues and never alters the foot-plant timeline.
      stage.cue=spoken?{phase:idx,time:clock,progress:clock/line.buf.duration}:null;
      if(spoken&&this.playing&&this.gains.speech>0){
        const env=line.env,frame=env.frames[Math.max(0,Math.floor(clock*env.rate))]||0;
        this.narration={open:frame,shape:AvatarSpeech.cueAt(line.cues,clock),clock};
      }
      const title=idx===0?'开场':idx===1?'谢幕':stage.motion.pose.phrase.name;
      put($('stage-phrase'),title);
      put($('stage-count'),Math.min(64,Math.floor(beat)+1)+' / 64 拍');
      const sub=$('stage-subtitles');
      sub.hidden=!spoken||!line.line;
      if(!sub.hidden)put(sub,line.line);
      if(!this.scrubbing)$('stage-seek').value=beat;
    }

    update(){
      const busy=this.busy;
      $('dance-console').hidden=!busy;
      document.body.classList.toggle('performing',busy);
      document.body.dataset.dance=busy?AsunaScore.tracks[this.track].id:'';
      if(this.viewer.stage&&window.innerWidth<=680&&
          this.viewer.canvas.height!==Math.floor(this.viewer.canvas.clientHeight*Math.min(devicePixelRatio||1,2)))this.viewer.resize();
      put($('stage-title'),labels[this.track]);
      put($('stage-play'),this.playing?'暂停':this.status==='loading'?'载入中':'继续');
      $('stage-subtitles').hidden=true;
      $('stage-section').setAttribute('aria-pressed',String(Boolean(this.section)));
      for(const btn of all('#dance-console button:not(#stage-end),#stage-seek,#stage-speed'))btn.disabled=!this.active;
      for(const b of all('[data-dance]'))b.setAttribute('aria-pressed',String(busy&&AsunaScore.tracks[this.track].id===b.dataset.dance));
      for(const b of all('[data-gesture],#stop-gesture'))b.disabled=busy;
    }
    focusStage(enabled){
      this.focusMode=!!enabled&&!!this.viewer.stage;
      const change=document.body.classList.contains('stage-focus')!==this.focusMode;
      document.body.classList.toggle('stage-focus',this.focusMode);
      const btn=$('stage-focus');
      btn.setAttribute('aria-pressed',String(this.focusMode));
      put(btn,this.focusMode?'显示对话':'收起对话');
      if(change){
        this.viewer.resize();
        // The previous viewport no longer exists. Keep its camera mode,
        // but recompute framing on exit, especially in portrait layouts.
        if(this.savedCamera)this.savedCamera.reframe=true;
      }
    }
    refreshMix(){
      const p=this.prefs[Number($('mix-track').value)];
      $('file-status').textContent=p.file?p.file.name:'正在使用内置伴奏';
      $('dance-offset').value=p.offset;$('dance-bpm').value=p.bpm;
      $('beat-marks').value=p.markers;
      $('beat-marks').disabled=$('dance-bpm').disabled=!p.file;
      for(const id of ['intro','outro']){
        $('dub-'+id+'-line').value=p[id]?.text||'';
        $('dub-'+id+'-line').disabled=!p[id]?.file;
        $('dub-'+id).parentElement.title=p[id]?.file?.name||'';
      }
      put($('mix-error'),'');
    }
    mount(){
      const v=this.viewer;
      const on=(id,event,fn)=>$(id).addEventListener(event,fn);
      const hideActions=()=>{document.body.classList.remove('acts-open');$('open-acts').setAttribute('aria-expanded','false');};
      for(const b of all('[data-view]'))b.onclick=()=>{v.applyCameraMode(b.dataset.view);hideActions();};
      for(const b of all('[data-gesture]'))b.onclick=()=>{
        v.stage?.gesture(b.dataset.gesture);hideActions();
      };
      $('stage-focus').onclick=()=>{hideActions();this.focusStage(!this.focusMode);};
      root.addEventListener('resize',()=>{if(this.savedCamera)this.savedCamera.reframe=true;});
      $('stop-gesture').onclick=()=>v.stage?.stopGesture();
      $('open-acts').onclick=()=>{
        $('open-acts').setAttribute('aria-expanded',String(document.body.classList.toggle('acts-open')));
      };
      v.canvas.addEventListener('pointerdown',hideActions,{passive:true});
      for(const b of all('[data-dance]'))b.onclick=()=>{
        hideActions();
        this.play(b.dataset.dance==='jazz'?0:1);
      };
      $('stage-end').onclick=()=>this.stop();
      $('stage-play').onclick=()=>this.playing?this.pause():this.resume();
      $('stage-back').onclick=()=>this.seek(8*Math.max(0,Math.ceil((this.beat-.08)/8)-1));
      $('stage-next').onclick=()=>this.seek(8*Math.min(7,Math.floor((this.beat+.05)/8)+1));
      $('stage-section').onclick=()=>this.toggleSection();
      $('read-now').onclick=()=>this.readNow();
      on('stage-speed','change',e=>this.setRate(Number(e.target.value)));
      on('stage-seek','pointerdown',()=>{this.wasPlaying=this.playing;this.scrubbing=true;this.pause();});
      on('stage-seek','input',e=>this.seek(Number(e.target.value)));
      const finish=()=>{if(this.scrubbing){this.scrubbing=false;if(this.wasPlaying)this.resume();}};
      on('stage-seek','pointerup',finish);on('stage-seek','pointercancel',finish);on('stage-seek','lostpointercapture',finish);
      for(const name of ['music','speech','tick']){
        on(name+'-level','input',e=>{
          const x=Number(e.target.value);e.target.nextElementSibling.value=x;
          this.levels(name,x/100);
        });
      }
      const pref=()=>this.prefs[Number($('mix-track').value)];
      for(const b of all('.mix-trigger'))b.onclick=()=>{
        $('mix-track').value=this.track;this.refreshMix();$('stage-mix').showModal();
      };
      $('mix-close').onclick=()=>{
        const p=pref(),bpm=Number($('dance-bpm').value),offset=Number($('dance-offset').value);
        const markers=$('beat-marks').value;
        try{
          if(!(bpm>=45&&bpm<=220)||!Number.isFinite(offset)||offset<-10||offset>3600)throw Error('拍速范围为 45 到 220，首拍位置范围为 −10 到 3600 秒。');
          const map=timing(bpm,markers);
          if(map.duration<8||map.duration>180)throw Error('64 拍总时长需在 8 到 180 秒之间。');
          Object.assign(p,{bpm,offset,markers});
          $('stage-mix').close();
        }catch(e){put($('mix-error'),e.message);}
      };
      on('mix-track','change',()=>this.refreshMix());
      on('local-track','change',e=>{
        if(!e.target.files[0])return;
        pref().file=e.target.files[0];e.target.value='';this.refreshMix();
      });
      $('use-original').onclick=()=>{
        const idx=Number($('mix-track').value);
        this.prefs[idx]={file:null,bpm:AsunaScore.tracks[idx].bpm,offset:0,markers:''};this.refreshMix();
      };
      for(const id of ['intro','outro']){
        on('dub-'+id,'change',e=>{
          if(!e.target.files[0])return;
          pref()[id]={file:e.target.files[0],text:$('dub-'+id+'-line').value};
          e.target.value='';this.refreshMix();
        });
        on('dub-'+id+'-line','input',e=>{if(pref()[id])pref()[id].text=e.target.value;});
      }
      on('stage-reduced','change',e=>{if(v.stage)v.stage.quiet=e.target.checked;});
      on('hair-feel','change',e=>v.setHairProfile?.(e.target.value));
      for(const name of ['follow','rebound']){
        on('hair-'+name,'input',e=>{
          e.target.nextElementSibling.textContent=Number(e.target.value).toFixed(2);
          v.hairRig?.profile(v.hairProfile,Number($('hair-follow').value),Number($('hair-rebound').value));
        });
      }
      root.addEventListener('avatar-loaded',()=>{
        if(v.stage)$('stage-reduced').checked=v.stage.quiet;
        if(!v.stage||this.focusOnLoad)this.focusStage(this.focusOnLoad);
        this.focusOnLoad=false;
        hideActions();
      });
      root.addEventListener('blur',()=>this.pause());
      document.addEventListener('visibilitychange',()=>{if(document.hidden)this.pause();});
      root.addEventListener('pagehide',()=>this.stop(true));
      root.addEventListener('keydown',e=>{
        if(e.key==='Escape'&&!document.querySelector('dialog[open]')){
          if(document.body.classList.contains('acts-open'))hideActions();
          else if(this.focusMode)this.focusStage(false);
        }
      });
      this.update();
    }
  }
  if(typeof module!=='undefined'&&module.exports)module.exports={timing,voiceEnergy,MotionPlayer};
  else root.addEventListener('avatar-ready',()=>{
    const v=root.avatar;v.performancePlayer=new MotionPlayer(v);
  },{once:true});
})(globalThis);
