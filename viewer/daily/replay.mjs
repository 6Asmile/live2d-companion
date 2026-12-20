/* A local audition and one in-memory take. No chat requests, microphone,
 * transcripts on disk or persistent audio cache. */
const example=[
  {text:'嗨，恭喜你呀！',emotion:'happy',intensity:.7,gesture:'wave',file:'greeting'},
  {text:'是什么好消息呀？',emotion:'curious',intensity:.6,gesture:'tilt',file:'question'}
];

export async function* samplePackets(signal,items=example){
  const samples=await Promise.all(items.map(async item=>{
    const res=item.role?await fetch('/api/role-sample',{signal,headers:{
      'X-Role-Voice':item.role,'X-Role-Level':item.level
    }}):await fetch('assets/asuna/daily/speech/'+item.file+'.pcm',{signal});
    if(!res.ok)throw Error('未找到本地语音示例。');
    return new Uint8Array(await res.arrayBuffer());
  }));
  for(const [segment,bytes] of samples.entries()){
    if(signal.aborted)return;
    let raw='';
    for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192));
    yield {segment,pcm:btoa(raw)};
    yield {endSegment:segment};
  }
  yield {done:true};
}

export class Replay{
  constructor(button,status,caption){
    this.button=button;
    this.status=status;
    this.caption=caption;
    this.last=null;
    this.playing=false;
  }
  update({enabled,busy}){
    const b=this.button,playing=this.playing;
    b.disabled=!enabled||busy&&!playing;
    b.setAttribute('aria-pressed',String(playing));
    b.querySelector('span').textContent=playing?'停止回放':this.last?'重播回复':'试听口型';
    b.title=!enabled?'打开声音后可以试听':playing?'停止当前回放':this.last
      ?'重播最近一次完整朗读，不会重新请求模型':'播放两句本地 AI 配音，看看表情和口型';
  }
  begin(signal){
    this.playing=true;
    this.previous=this.status.textContent;
    this.status.textContent=this.last?.local?'本机语音回放':this.last?'本机回放 · AI 语音':'本地 AI 语音示例';
    if(!this.last)this.caption.textContent='准备播放…';
    const take=this.last||{segments:example,packets:samplePackets(signal)};
    return {...take,segments:take.segments.map(s=>({...s,requested:true}))};
  }
  show(i,segment){
    if(!this.playing)return;
    if(this.last)this.last.lines.forEach((line,n)=>line.classList.toggle('current-sentence',i===n));
    else this.caption.textContent=segment.text;
  }
  end(){
    if(!this.playing)return;
    this.playing=false;
    this.status.textContent=this.previous;
    if(this.last)this.last.lines.forEach(line=>line.classList.remove('current-sentence'));
    else this.caption.textContent='';
  }
}
