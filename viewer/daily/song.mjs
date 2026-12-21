import {voicePackets} from './speaker.mjs';

const $=id=>document.getElementById(id);
const clamp=t=>Math.max(0,Math.min(1,t));
const smooth=t=>clamp(t)**2*(3-2*clamp(t));

export function editScore(score,lyrics,bpm){
  if(!Array.isArray(score?.lines)||!score.lines.length||score.lines.length>16||
     typeof score.title!=='string'||!score.title.trim()||score.title.length>40)
    throw Error('曲谱需要曲名和 1 至 16 行歌词。');
  if(!Number.isInteger(bpm)||bpm<50||bpm>160)throw Error('速度应在 50 到 160 之间。');
  const lines=lyrics.trim().split(/\r?\n/);
  if(lines.length!==score.lines.length)throw Error('请保留 '+score.lines.length+' 行歌词。');
  let ticks=0;
  const result=lines.map((line,i)=>{
    const source=score.lines[i],text=line.replace(/[\s，。、！…？：；,:;!?.]/gu,'');
    const {midi,eighths,rest=0}=source;
    if(!Array.isArray(midi)||!Array.isArray(eighths)||!midi.length||midi.length>14||
       midi.length!==eighths.length||midi.some(x=>!Number.isInteger(x)||x<45||x>84)||
       eighths.some(x=>!Number.isInteger(x)||x<1||x>12)||!Number.isInteger(rest)||rest<0||rest>8)
      throw Error('第 '+(i+1)+' 行的音符或时值有误。');
    if(!/^[一-鿿]+$/u.test(text)||text.length!==midi.length)
      throw Error('第 '+(i+1)+' 行需要 '+midi.length+' 个汉字。');
    ticks+=eighths.reduce((a,b)=>a+b,rest);
    const row={text,midi,eighths,rest};
    if(text===source.text&&typeof source.pinyin==='string')row.pinyin=source.pinyin;
    return row;
  });
  const duration=Math.round(ticks*30000/bpm);
  if(duration<1000||duration>28000)throw Error('请将曲谱时长调整到 1 至 28 秒。');
  return {title:score.title,bpm,lines:result};
}

export function parseSong(data,readCues,seconds){
  const {duration,bpm,words,marks,title}=data??{};
  if(!Number.isInteger(duration)||duration<1||duration>28000||!Number.isInteger(bpm)||bpm<50||bpm>160||
     !Array.isArray(words)||!words.length||words.length>224||typeof title!=='string'||title.length>40||
     (seconds!==undefined&&Math.abs(seconds*1000-duration)>50))throw Error('歌曲信息不匹配。');
  const cues=readCues(marks);
  if(cues.at(-1).end>duration)throw Error('口型超出歌曲时长。');
  const lines=[];
  let last=0;
  for(const {text,start,end,line,pitch} of words){
    if(![line,start,end,pitch].every(Number.isInteger)||start<last||start>=end||end>duration||
       line<0||line>15||line>lines.length||line<lines.length-1||pitch<45||pitch>84||
       typeof text!=='string'||!/^[一-鿿]$/u.test(text))throw Error('逐字时间轴无效。');
    if(line===lines.length)lines.push({start,words:[]});
    const phrase=lines[line];
    if(phrase.words.length>=14)throw Error('歌词太长。');
    phrase.words.push({start,end,text,pitch});
    phrase.end=end;last=end;
  }
  return {lines,marks:cues,bpm,title,raw:{duration,bpm,title,words,marks:cues}};
}

// Nothing advances on a timer. Pick the syllable and the breath after it
// from the same media position, including on seek and after a stalled tab.
export function phraseAt(lines,t){
  if(!lines?.length)return null;
  const index=lines.findIndex(line=>t<line.end);
  if(index<0)return null;
  const line=lines[index],previous=lines[index-1]?.end??0;
  const word=line.words.findIndex(w=>w.start<=t&&t<w.end);
  const note=line.words[word];
  const inhale=t<line.start&&line.start-previous>=160?
    Math.sin(Math.PI*clamp((line.start-t)/Math.min(460,line.start-previous))):0;
  const sustain=note?smooth((note.end-note.start-320)/480)*
    smooth((t-note.start)/250)*smooth((note.end-t)/160):0;
  const arc=smooth((t-line.start)/480)*smooth((line.end-t)/550);
  return {line,word,inhale,sustain,arc,side:index%2?1:-1,visible:t>=line.start-120};
}

function download(blob,name){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);a.download=name;
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500);
}
const saveJSON=(data,name)=>download(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),name+'.json');

const fetchSong=(url,signal)=>fetch('/api/song'+url,{signal,cache:'no-store',headers:{'X-Daily-Player':'song'}})
    .then(r=>{if(!r.ok)throw Error('本机短歌尚未就绪。');return r.json();});
export async function readDemo(readCues,signal){
  return decode(await fetchSong('/demo',signal),readCues);
}

function decode(result,readCues){
  if(!result||typeof result.wav!=='string'||result.wav.length>2000000)throw Error('没有收到完整的清唱。');
  const song=parseSong(result.track,readCues);
  const bytes=Uint8Array.from(atob(result.wav),c=>c.charCodeAt(0));
  if(bytes.length!==44+song.raw.duration*48)throw Error('清唱长度有误。');
  const blob=new Blob([bytes],{type:'audio/wav'});
  return [blob,song.marks,song.title,song.bpm,song];
}

export function mountSongs({readCues,load,pause,busy}){
  const demo=$('song-load'),editor=$('song-editor'),lyrics=$('song-lyrics'),text=$('song-text');
  const generate=$('song-render'),cancel=$('song-cancel'),progress=$('song-progress');
  const tempo=$('song-tempo'),file=$('song-file'),show=$('song-show');
  let template,score,job=null,phrase=null,active=-1;
  function setScore(data){
    const lines=data.lines.map(line=>line.text).join('\n');
    score=editScore(data,lines,data.bpm);text.value=lines;tempo.value=score.bpm;
    const sizes=score.lines.map(line=>line.text.length);
    $('song-guide').textContent=score.title+' · '+(new Set(sizes).size===1?
      '每行 '+sizes[0]+' 字，标点不计。':'各行字数 '+sizes.join(' / '));
    text.rows=Math.min(6,sizes.length);progress.textContent='';
  }
  $('player-menu').addEventListener('toggle',async e=>{
    if(!e.target.open)return;
    try{
      const data=await fetchSong('');
      demo.hidden=!data.ready;editor.hidden=!data.canRender;
      template=data.score;
      if(!score&&data.canRender)setScore(template);
    }catch{demo.hidden=editor.hidden=true;}
  });
  editor.addEventListener('toggle',()=>{
    if(editor.open)editor.scrollIntoView({block:'nearest'});
  });
  $('song-reset').onclick=()=>setScore(template);
  $('song-export').onclick=()=>{
    try{saveJSON(editScore(score,text.value,+tempo.value),'score');}
    catch(e){progress.textContent=e.message;}
  };
  file.onchange=async()=>{
    const f=file.files[0];file.value='';if(!f)return;
    try{
      if(f.size>32768)throw Error();
      const data=JSON.parse(await f.text());
      if(!job)setScore(data);
    }catch{progress.textContent='曲谱无效，请参照导出的 JSON 检查词曲和时值。';}
  };

  function setJob(next){
    job=next;
    for(const el of [demo,generate,text,tempo,file,$('song-reset'),$('song-export')])el.disabled=!!job;
    cancel.hidden=!next||!next.render;
  }
  function abort(){
    if(!job)return;
    job.abort();
    if(job.render)progress.textContent='已取消试唱。';
    setJob(null);
  }
  cancel.onclick=abort;
  const changed=()=>abort();
  for(const id of ['vocal-clear','round-load','qq-follow','qq-preview','call','open-settings','vocal-play',
                   'vocal-stop','ptt','vocal-file','vocal-cues']){
    $(id).addEventListener(id==='ptt'?'pointerdown':'click',changed,true);
  }
  window.addEventListener('pagehide',abort);
  window.addEventListener('avatar-loaded',abort);
  async function select(render){
    if(job)return;
    if(busy()){
      (render?progress:$('vocal-label')).textContent='等通话或朗读结束后再试。';return;
    }
    let request;
    if(render){
      try{request=editScore(score,text.value,+tempo.value);}
      catch(e){progress.textContent=e.message;return;}
      if(!window.confirm('确认你有权使用这份词曲？将在本机生成一段清唱，歌词不会发给对话模型。'))return;
    }
    pause();
    const current=new AbortController();current.render=render;setJob(current);
    const message=render?progress:$('vocal-label');
    let phase='正在准备曲谱';
    const start=performance.now();
    const timer=render?setInterval(()=>{
      if(job===current)message.textContent=phase+' · '+Math.floor((performance.now()-start)/1000)+' 秒';
    },1000):null;
    message.textContent=render?phase+'…':'正在载入清唱…';
    try{
      let result;
      if(render){
        for await(const packet of voicePackets('/api/studio/song',{score:request,confirm:true},current.signal)){
          if(job!==current)return;
          if(packet.phase){
            phase=packet.phase==='sing'?'正在合成人声':'正在对齐歌词和口型';
            message.textContent=phase+'…';
          }
          if(packet.track)result=packet;
        }
      }else result=await fetchSong('/demo',current.signal);
      if(job!==current)return;
      const take=decode(result,readCues);
      if(render)take[2]='我的试唱';
      setJob(null);
      load(...take);
      demo.setAttribute('aria-pressed',String(!render));
      if(render){
        message.textContent='已生成，可播放或保存。';editor.open=false;
        editor.closest('section').scrollTop=0;
      }
    }catch(e){if(job===current)message.textContent=e.message||'载入失败，请重试。';}
    finally{clearInterval(timer);if(job===current)setJob(null);}
  }
  generate.onclick=()=>select(true);
  demo.onclick=()=>select(false);

  function hide(){
    lyrics.hidden=true;
    active=-1;phrase=null;
  }
  show.onchange=hide;
  return {
    hide,abort,
    get pending(){return !!job;},
    bind(song,blob){
      hide();
      $('song-tools').hidden=!song;
      demo.setAttribute('aria-pressed','false');
      // An imported MP3/FLAC stays in its original format.
      $('song-save').onclick=song?()=>download(blob,blob.name||'song.wav'):null;
      $('song-timing').onclick=song?()=>saveJSON(song.raw,'song'):null;
    },
    paint(frame){
      if(!show.checked||!frame?.visible){if(!lyrics.hidden)hide();return;}
      if(phrase!==frame.line){
        phrase=frame.line;active=-1;
        lyrics.replaceChildren(...phrase.words.map(w=>{
          const span=document.createElement('span');span.textContent=w.text;return span;
        }));
        lyrics.hidden=false;
      }
      if(active===frame.word)return;
      active=frame.word;
      for(let i=0;i<lyrics.children.length;i++)
        lyrics.children[i].className=i===active?'current':i<active?'sung':'';
    }
  };
}
