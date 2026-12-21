// Transport and analysis for a user-selected vocal stem. Samples never leave
// the browser. A split phoneme timeline has priority over spectral estimates.
import {PitchContour} from './speech-performance.mjs';
import {mountSongs,parseSong,phraseAt,readDemo} from './song.mjs';
import {spectrum} from './speech-track.mjs';

const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
const $=id=>document.getElementById(id);
export class VocalMeter{
  constructor(rate){
    this.rate=rate;this.pitch=new PitchContour();this.energy=0;this.level=0;this.last=null;
  }
  measure(wave,bins,now){
    let rms=0;
    for(const x of wave)rms+=x*x;
    rms=Math.sqrt(rms/wave.length);
    const dt=clamp(now-(this.last??now-.025),.001,.2);this.last=now;
    const target=clamp((rms-.008)*6.8)**.66;
    const {shape,air}=spectrum(bins,this.rate/wave.length);
    const pitch=this.pitch.sample(wave,this.rate,now);
    this.energy+=(target-this.energy)*-Math.expm1(-dt/(target>this.energy?.023:.055));
    this.level+=(target-this.level)*-Math.expm1(-dt/.31);
    return {open:this.energy*(1-.48*air),shape,pitch,level:this.level};
  }
}
export function mountVocalTrack({release,poseAt,readCues}){
  const play=$('vocal-play'),input=$('vocal-file'),marks=$('vocal-cues'),seek=$('vocal-seek');
  const audio=new Audio();
  let version=0,url,ctx,analyser,wave,bins,meter,loaded=false,epoch=0,cues=[],reading=false;
  let song=null,recording=null;
  const status=text=>{$('vocal-label').textContent=text;};
  const clock=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');
  const update=()=>{
    const duration=loaded&&Number.isFinite(audio.duration)?audio.duration:0;
    seek.max=duration;seek.value=duration?audio.currentTime:0;
    seek.style.setProperty('--played',(duration?100*audio.currentTime/duration:0)+'%');
    $('vocal-time').textContent=clock(duration?audio.currentTime:0)+' / '+clock(duration);
    play.textContent=audio.paused?'播放':'暂停';
    $('vocal-badge').hidden=audio.paused;
    $('vocal-badge').textContent='暂停演唱';
  };
  function pause(){
    ++epoch;reading=false;audio.pause();songs.hide();update();
    if(window.avatar?.playerPose?.vocal)window.avatar.playerPose=null;
  }
  function reset(){
    songs.abort();pause();version++;loaded=false;cues=[];reading=false;
    song=recording=null;songs.bind(null);$('round-load').setAttribute('aria-pressed','false');
    audio.removeAttribute('src');audio.load();
    if(url)URL.revokeObjectURL(url);
    url=null;marks.value='';
    seek.disabled=play.disabled=marks.disabled=$('vocal-stop').disabled=true;
    status('选择曲目，或导入人声。');update();
  }
  async function prepare(){
    if(!ctx){
      ctx=new AudioContext();analyser=ctx.createAnalyser();
      analyser.fftSize=2048;analyser.smoothingTimeConstant=.32;
      wave=new Float32Array(analyser.fftSize);bins=new Uint8Array(analyser.frequencyBinCount);
      ctx.createMediaElementSource(audio).connect(analyser);analyser.connect(ctx.destination);
    }
    await ctx.resume();
  }
  const busy=()=>$('call').classList.contains('on')||$('ptt').classList.contains('recording')||
    $('companion-chat').dataset.state==='speaking'||$('settings-dialog').open;
  const songs=mountSongs({readCues,load,pause,busy});
  const allow=$('song-allow');
  allow.checked=false;
  const picks=()=>!allow.checked||url||reading||songs.pending||busy()||document.hidden?[]:
    [['song_zh',$('song-load')],['song_round',sample]].filter(([,el])=>!el.disabled&&!el.hidden).map(([key])=>key);
  allow.onchange=()=>{if(!url)++epoch;};

  async function choose(name,signal){
    if(!picks().includes(name)||signal?.aborted)return false;
    const stamp=epoch;
    const limit=AbortSignal.timeout(5000);
    const active=signal?AbortSignal.any([signal,limit]):limit;
    try{
      const take=await (name==='song_zh'?readDemo(readCues,active):readRound(active));
      if(stamp!==epoch||active.aborted||!picks().includes(name))return false;
      load(...take);
      (name==='song_zh'?$('song-load'):sample).setAttribute('aria-pressed','true');
      const own=epoch;
      while(!loaded&&own===epoch&&!active.aborted&&!audio.error)
        await new Promise(resolve=>setTimeout(resolve,20));
      if(own!==epoch||active.aborted||!allow.checked||!loaded||document.hidden)return false;
      return command('play',active);
    }catch{return false;}
  }
  async function command(action,signal){
    if(action==='song_zh'||action==='song_round')return choose(action,signal);
    if(!loaded||songs.pending||signal?.aborted)return false;
    if(action==='pause'||action==='stop'){
      pause();
      if(action==='stop')audio.currentTime=0;
      update();return true;
    }
    if(action!=='play'||reading||busy()){
      status('等通话或朗读结束后再播放。');return false;
    }
    release();
    const id=++epoch;
    try{
      await prepare();
      if(id!==epoch||busy()||signal?.aborted)return false;
      meter=new VocalMeter(ctx.sampleRate);
      await audio.play();
      if(id!==epoch)return false;
      if(busy()||signal?.aborted){pause();return false;}
      update();return !audio.paused;
    }catch{
      if(id===epoch)status('无法播放这份录音，请检查格式并手动点击播放。');
      return false;
    }
  }
  function load(blob,timeline=[],name='本机人声',tempo=90,track=null){
    reset();cues=timeline;song=track;recording=blob;songs.bind(song,blob);$('vocal-bpm').value=tempo;
    const id=version;
    status(name+' · 正在载入…');
    url=URL.createObjectURL(blob);audio.src=url;
    audio.onloadedmetadata=()=>{
      if(id!==version)return;
      if(!Number.isFinite(audio.duration)||audio.duration<=0){status('请使用有完整时长的音频。');return;}
      loaded=true;play.disabled=seek.disabled=marks.disabled=$('vocal-stop').disabled=false;
      status(name+' · '+(song?'逐字同步':cues.length?'已同步口型标记':'自动口型'));update();
    };
    audio.onerror=()=>{if(id===version&&url)status('无法解码这份音频，请使用浏览器支持的 WAV、MP3 或 FLAC。');};
  }
  const sample=$('round-load'),sampleNote=$('round-note');
  const getSample=(ext,signal)=>fetch('/api/round'+ext,{signal,cache:'no-store',headers:{'X-Daily-Player':'round'}});
  $('player-menu').addEventListener('toggle',async e=>{
    if(!e.target.open)return;
    try{
      const data=await (await getSample('')).json();
      sample.hidden=sampleNote.hidden=!data.ready;
    }catch{sample.hidden=sampleNote.hidden=true;}
  });
  async function readRound(signal){
    const [meta,wav]=await Promise.all([getSample('',signal),getSample('.wav',signal)]);
    if(!meta.ok||!wav.ok)throw Error();
    return [await wav.blob(),readCues((await meta.json()).marks),'Frère Jacques',100];
  }
  sample.onclick=async()=>{
    pause();const id=++epoch;sample.disabled=true;
    try{
      const take=await readRound();
      if(id===epoch){load(...take);sample.setAttribute('aria-pressed','true');}
    }catch{if(id===epoch)status('清唱暂未就绪，请重新打开演唱面板。');}
    finally{sample.disabled=false;}
  };
  input.onchange=()=>{
    const f=input.files[0];if(!f)return;
    input.value='';
    if(f.size>80*1024*1024||!f.size){status('请选择 80 MB 以内的音频。');return;}
    if(!window.confirm('确认这份录音及词曲允许你在本机播放和同步角色表演？文件只在当前浏览器中使用。'))return;
    load(f);
  };
  marks.onchange=async()=>{
    const f=marks.files[0];if(!f)return;
    marks.value='';pause();reading=true;const id=epoch;
    try{
      if(f.size>1e6)throw Error();
      const data=JSON.parse(await f.text());
      const track=Array.isArray(data)?null:parseSong(data,readCues,audio.duration);
      const parsed=track?track.marks:readCues(data);
      if(id!==epoch)return;
      if(parsed.at(-1).end>audio.duration*1000+100)throw Error();
      song=track;songs.bind(song,recording);cues=parsed;
      if(song)$('vocal-bpm').value=song.bpm;
      status('已对齐 '+cues.length+' 个发音区间'+(song?' · 逐字同步':''));
    }catch{if(id===epoch)status('时间轴无效，保留上次的口型。');}
    finally{if(id===epoch)reading=false;}
  };
  play.onclick=()=>command(audio.paused?'play':'pause');
  $('vocal-stop').onclick=()=>command('stop');
  $('vocal-badge').onclick=()=>command('pause');
  $('vocal-clear').onclick=reset;
  seek.oninput=()=>{audio.currentTime=Number(seek.value);update();};
  audio.onseeked=()=>{if(ctx)meter=new VocalMeter(ctx.sampleRate);};
  audio.ontimeupdate=update;
  audio.onended=audio.onpause=()=>{if(audio.paused)songs.hide();update();};
  window.addEventListener('pagehide',()=>{reset();ctx?.close().catch(()=>{});});
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&loaded)pause();});
  for(const id of ['call','ptt','open-settings','speech-replay'])
    $(id).addEventListener(id==='ptt'?'pointerdown':'click',pause,true);
  return {
    get state(){return !loaded||reading||songs.pending?'empty':audio.paused?'paused':'playing';},
    get source(){return audio;},get picks(){return picks();},command,pause,load,
    tick(v){
      if(audio.paused||audio.ended||!meter)return false;
      if(busy()||v.performancePlayer?.narration||(v.voice&&!v.voice.paused)){
        pause();return false;
      }
      if(!v.stage?.daily){pause();return false;}
      analyser.getFloatTimeDomainData(wave);analyser.getByteFrequencyData(bins);
      const now=audio.currentTime;
      const sample=meter.measure(wave,bins,ctx.currentTime);
      const t=now*1000+clamp(Number($('vocal-offset').value)||0,-500,500);
      const lips=cues.length?poseAt(cues,t):sample;
      const phrase=song?phraseAt(song.lines,now*1000):null;
      songs.paint(phrase);
      const level=(v.stage.quiet||v.contact||v.stage.action||v.stage.performance?.cue)?0:.22+.78*sample.level;
      const bpm=clamp(Number($('vocal-bpm').value)||90,40,220);
      v.playerPose={open:lips.open,shape:lips.shape,marked:true,phase:now*bpm*Math.PI/30,
        level,vocal:true,pitch:sample.pitch,energy:sample.level,phrase};
      return true;
    }
  };
}
