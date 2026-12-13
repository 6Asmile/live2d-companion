const clamp=x=>Math.max(0,Math.min(1,x));
const aborted=()=>new DOMException('已取消','AbortError');
const quiet=()=>{};
export async function api(path,data,signal){
  const res=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal});
  let json;
  try{json=await res.json()}catch{throw Error('本机服务没有返回有效数据')}
  if(!res.ok||json.error)throw Error(json.error||'请求失败');
  return json;
}
function binary(b64){
  const raw=atob(b64);
  const a=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)a[i]=raw.charCodeAt(i);
  return a;
}
export class Speaker{
  constructor(host){
    this.host=host;this.nodes=new Set();this.serial=0;
  }
  async ready(){
    if(!this.ctx){
      const c=this.ctx=new AudioContext();
      const amp=this.amp=c.createGain();amp.gain.value=1;
      const a=this.meter=c.createAnalyser();
      a.fftSize=512;a.smoothingTimeConstant=.56;
      this.wave=new Float32Array(512);this.bins=new Uint8Array(a.frequencyBinCount);
      amp.connect(a);a.connect(c.destination);
    }
    if(this.ctx.state==='suspended')await this.ctx.resume();
  }
  tick(){
    if(!this.busy&&!this.live)return;
    let shape='aa',level=0;
    if(this.browser)level=speechSynthesis.speaking?.23+.26*Math.abs(Math.sin(performance.now()/92)):0;
    else if(this.meter){
      this.meter.getFloatTimeDomainData(this.wave);this.meter.getByteFrequencyData(this.bins);
      let total=0,lo=0,mid=0,hi=0;
      for(const v of this.wave)total+=v*v;
      for(let i=1;i<44;i++){
        const hz=i*this.ctx.sampleRate/this.wave.length;
        if(hz<640)lo+=this.bins[i];else if(hz<1450)mid+=this.bins[i];else if(hz<3800)hi+=this.bins[i];
      }
      level=clamp((Math.sqrt(total/this.wave.length)-.006)*7.4);
      if(hi>1.84*mid&&level<.63)shape='ih';
      else if(mid<lo*.54)shape='ou';
      else if(mid>lo*1.7)shape='ee';
      else if(lo>mid*1.11)shape='oh';
    }
    this.host.setMouth(level,shape);
  }
  stop(){
    this.serial++;this.controller?.abort();this.controller=null;
    if(this.browser&&'speechSynthesis' in window)speechSynthesis.cancel();
    for(const n of this.nodes){try{n.stop();n.disconnect()}catch{}}
    this.nodes.clear();
    this.endWait?.();this.endWait=null;this.browser=false;this.busy=false;
    this.host.setMouth(0);this.host.lip=0;
  }
  queue(buffer,serial){
    if(serial!==this.serial)throw aborted();
    const n=this.ctx.createBufferSource();
    n.buffer=buffer;n.connect(this.amp);
    this.nodes.add(n);
    n.onended=()=>{
      n.disconnect();this.nodes.delete(n);
      if(!this.nodes.size)this.endWait?.();
    };
    this.next=Math.max(this.next||0,this.ctx.currentTime+.012);
    n.start(this.next);this.next+=buffer.duration;
  }
  async drain(){
    if(this.nodes.size)await new Promise(ok=>{this.endWait=ok});
    this.endWait=null;
  }
  async cloud(text,serial,signal,voiceId){
    const res=await fetch('/api/studio/speech',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({text,confirm:true,voiceId}),signal});
    if(!res.ok){
      const err=await res.json().catch(()=>({}));
      throw Error(err.error||'GPT 配音请求失败');
    }
    const reader=res.body.getReader(),decoder=new TextDecoder();
    let pending='',ended=false,received=false;
    for(;;){
      const {value,done}=await reader.read();
      if(done)break;
      pending+=decoder.decode(value,{stream:true});
      const rows=pending.split('\n');pending=rows.pop();
      for(const row of rows){
        if(serial!==this.serial)throw aborted();
        if(!row.trim())continue;
        const chunk=JSON.parse(row);
        if(chunk.error)throw Error(chunk.error);
        if(chunk.done){ended=true;break}
        if(!chunk.pcm)continue;
        const a=binary(chunk.pcm),view=new DataView(a.buffer);
        if(a.length<2||a.length%2!==0)throw Error('音频帧不完整');
        const pcm=this.ctx.createBuffer(1,a.length/2,24000),data=pcm.getChannelData(0);
        for(let i=0;i<data.length;i++)data[i]=view.getInt16(2*i,true)/32768;
        if(!received)this.next=this.ctx.currentTime+.092;
        this.queue(pcm,serial);received=true;
      }
      if(ended)break;
    }
    reader.releaseLock();
    if(!received||!ended)throw Error('GPT 配音中断');
  }
  async browserVoice(text,serial){
    if(!('speechSynthesis' in window))throw Error('浏览器没有可用语音');
    this.browser=true;
    await new Promise((resolve,reject)=>{
      this.endWait=resolve;
      const u=new SpeechSynthesisUtterance(text);
      u.lang='zh-CN';u.rate=1.02;u.pitch=1.05;
      const voices=speechSynthesis.getVoices().filter(v=>v.lang.toLowerCase().startsWith('zh'));
      u.voice=voices.find(v=>/xiaoxiao|晓晓|tingting|yaoyao|natural/i.test(v.name))||voices[0]||null;
      u.onend=resolve;u.onerror=()=>serial!==this.serial?resolve():reject(Error('浏览器朗读失败'));
      speechSynthesis.speak(u);
    });
  }
  async speak(text,config,voiceId=null){
    this.stop();
    text=String(text||'').trim();
    if(!text)return;
    const serial=this.serial;
    const controller=this.controller=new AbortController();this.busy=true;
    try{
      if(config.speechProvider==='browser')await this.browserVoice(text,serial);
      else{
        await this.ready();
        if(serial!==this.serial)throw aborted();
        this.next=0;
        if(config.speechProvider==='realtime'){
          await this.cloud(text,serial,controller.signal,voiceId||config.voiceId||'marin');
        }else{
          const data=await api('/api/studio/local-speech',{text,voiceId:config.voiceId},controller.signal);
          if(serial!==this.serial)throw aborted();
          if(data.browser)await this.browserVoice(text,serial);
          else this.queue(await this.ctx.decodeAudioData(binary(data.audio).buffer),serial);
        }
        await this.drain();
      }
      if(serial!==this.serial)throw aborted();
    }finally{
      if(serial===this.serial)this.stop();
    }
  }
  destroy(){this.stop();this.ctx?.close().catch(quiet)}
}
