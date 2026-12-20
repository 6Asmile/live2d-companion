import {PitchContour} from './speech-performance.mjs';
import {SpeechTrack,spectrum} from './speech-track.mjs';

const clamp=x=>Math.max(0,Math.min(1,x));
let serviceScope='';
export function bindScope(config){serviceScope=config?.scope||'';}
export function scopeHeader(){return serviceScope?{'X-Daily-Scope':serviceScope}:{};}
const aborted=()=>new DOMException('已取消','AbortError');
const yieldToPage=()=>globalThis.scheduler?.yield?.()??new Promise(resolve=>setTimeout(resolve,0));

// A long replacement packet already gives us some runway. Keep a small
// scheduling margin and 60 ms of the packet in reserve. On repeated
// drops, smooth mode favours fewer restarts over a shorter single gap.
const smoothLead=.340;
function recoveryLead(lead,duration,previous){
  const base=Math.max(.024,lead-Math.max(0,duration-.060));
  if(previous==null)return base;
  return lead===smoothLead?lead:Math.min(lead,Math.max(base,previous+.048));
}
export async function api(path,data,signal){
  let res;
  try{
    res=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json',...scopeHeader()},body:JSON.stringify(data),signal});
  }catch(error){
    if(signal?.aborted)throw aborted();
    throw Object.assign(Error('连不上本机的日常版服务，请检查服务窗口。'),{kind:'local'});
  }
  let json;
  try{json=await res.json()}catch{throw Object.assign(Error('本机服务没有返回有效数据'),{kind:'protocol',http:res.status})}
  if(!res.ok||json.error)throw Object.assign(Error(json.error||'请求失败'),{kind:json.kind,http:res.status,upstreamStatus:json.upstreamStatus});
  return json;
}

// Text and audio may share a single HTTP response. Neither a UTF-8
// character nor a JSON record is guaranteed to fit one network chunk.
export async function* voicePackets(path,body,signal){
  let res;
  try{
    res=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json',...scopeHeader()},
                          body:JSON.stringify(body),signal});
  }catch(e){
    if(signal.aborted)throw aborted();
    throw Object.assign(Error('连不上本机的日常版服务，请检查服务窗口。'),{kind:'local'});
  }
  if(!res.ok){
    const error=await res.json().catch(()=>({}));
    throw Object.assign(Error(error.error||'语音请求失败。'),{kind:error.kind||'service',http:res.status,upstreamStatus:error.upstreamStatus,category:error.category,failedStep:error.failedStep,totalSteps:error.totalSteps});
  }
  if(!res.body)throw Error('没有收到语音数据。');
  const reader=res.body.getReader(),decoder=new TextDecoder();
  let pending='';
  try{
    for(;;){
      const {value,done}=await reader.read();
      if(signal.aborted)throw aborted();
      pending+=decoder.decode(value,{stream:!done});
      const rows=pending.split('\n');
      pending=done?'':rows.pop();
      for(const row of rows){
        if(!row.trim())continue;
        let packet;
        try{packet=JSON.parse(row);}catch{throw Error('语音响应不完整。');}
        if(packet?.error)throw Object.assign(Error(packet.error),{kind:packet.kind||'service',http:packet.status||res.status,upstreamStatus:packet.upstreamStatus,category:packet.category,failedStep:packet.failedStep,totalSteps:packet.totalSteps});
        yield packet;
      }
      if(done)return;
    }
  }finally{
    reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
}

// currentTime is where the audio graph is writing, often several frames
// ahead of the speakers. Use the DAC timestamp when supported. Some silent
// sinks expose a permanently zero or outdated timestamp.
export function audibleTime(ctx,now=performance.now()){
  const t=ctx.currentTime,stamp=ctx.getOutputTimestamp?.();
  if(stamp?.contextTime>0&&Math.abs(now-stamp.performanceTime)<200){
    const estimate=stamp.contextTime+(now-stamp.performanceTime)/1000;
    if(estimate>=t-.4&&estimate<=t+.03)return Math.max(0,Math.min(t,estimate));
  }
  return Math.max(0,t-Math.min(.25,ctx.outputLatency||ctx.baseLatency||0));
}

// A real gap between scheduled buffers has no samples. Freeze the gesture
// at its last audio time and return closed lips until the queue resumes.
export class Playback{
  constructor(segments){
    this.tracks=segments.map(s=>new SpeechTrack(s.text));
    this.spans=[];this.cursor=0;this.time=0;
  }
  add(index,data,when){
    const track=this.tracks[index];
    const offset=track.count/24000;
    track.append(data);
    this.spans.push({index,when,offset,end:when+data.length/24000});
  }
  at(time){
    const spans=this.spans;
    if(!spans.length||time<spans[0].when)return null;
    time=this.time=Math.max(time,this.time);
    while(this.cursor+1<spans.length&&spans[this.cursor+1].when<=time)this.cursor++;
    const {index,when,end,offset}=spans[this.cursor];
    const t=offset+Math.min(end,time)-when,track=this.tracks[index];
    track.played=Math.max(track.played||0,t);
    return {index,t,active:time<end,track};
  }
}

export class Speaker{
  constructor(host){
    this.host=host;this.nodes=new Map();this.serial=0;
    this.reserve=0;
  }
  async ready(){
    if(!this.ctx||this.ctx.state==='closed'){
      const c=this.ctx=new AudioContext();
      const amp=this.amp=c.createGain();
      const a=this.meter=c.createAnalyser();
      a.fftSize=1024;a.smoothingTimeConstant=.32;
      this.wave=new Float32Array(a.fftSize);this.bins=new Uint8Array(a.frequencyBinCount);
      amp.connect(a);a.connect(c.destination);
    }
    if(this.ctx.state!=='running')await this.ctx.resume();
  }
  tick(){
    if(this.live&&this.meter){
      const {meter,wave,bins,ctx}=this;
      if(ctx.state!=='running'){this.host.setMouth(0,0);return;}
      meter.getFloatTimeDomainData(wave);
      meter.getByteFrequencyData(bins);
      let total=0;
      for(const v of wave)total+=v*v;
      const level=clamp((Math.sqrt(total/wave.length)-.006)*7.55);
      const {shape,air}=spectrum(bins,ctx.sampleRate/wave.length);
      this.contour??=new PitchContour();
      const pitch=this.contour.sample(wave,ctx.sampleRate,ctx.currentTime);
      this.host.setMouth(level**.8*(1-.38*air),level?shape:0,pitch);
    }else if(this.busy&&this.playback){
      const tick=this.playback.at(audibleTime(this.ctx));
      if(tick){
        if(this.ctx.state!=='running')tick.active=false;
        this.frame?.(tick);
      }
    }
  }
  stop(){
    this.contour=null;this.serial++;this.controller?.abort();this.controller=null;
    for(const n of this.nodes.keys()){try{n.stop();n.disconnect()}catch{}}
    this.nodes.clear();
    this.endWait?.();this.endWait=null;this.busy=false;
    this.playback=null;this.frame=null;this.next=0;
    this.lastRecovery=-Infinity;this.lastWait=null;this.timing=null;
    this.host.setMouth(0,0);
  }
  queue(pcm,index){
    const ctx=this.ctx,node=ctx.createBufferSource();
    node.buffer=pcm;node.connect(this.amp);
    this.nodes.set(node,index);
    node.onended=()=>{
      node.disconnect();
      if(this.nodes.delete(node)&&!this.nodes.size)this.endWait?.();
    };
    const now=ctx.currentTime;
    if(!this.next){
      // Learn from recent completed streams only. Increase the start buffer
      // before playback; never stretch speech or remove samples mid-word.
      const extra=this.lead===smoothLead?Math.min(.36,this.reserve+(pcm.duration<.16?.14:0)):0;
      this.next=now+this.lead+extra;
    }else if(this.next<now+.003){
      const recent=this.next-this.lastRecovery<2;
      const cushion=recoveryLead(this.lead,pcm.duration,recent?this.lastWait:null);
      // When startup has already been extended, bound the extra wait at
      // each underrun rather than charging the full startup delay twice.
      const wait=this.lead===smoothLead&&this.reserve>0?Math.min(.18,cushion):cushion;
      const start=now+wait;
      if(this.timing){
        this.timing.gaps++;
        this.timing.gapMs+=(start-this.next)*1000;
        this.timing.longest=Math.max(this.timing.longest||0,(start-this.next)*1000);
      }
      this.lastWait=wait;this.lastRecovery=this.next=start;
    }
    const when=this.next;
    node.start(when);this.next+=pcm.duration;
    this.playback.add(index,pcm.getChannelData(0),when);
  }
  async drain(serial){
    if(this.nodes.size)await new Promise(ok=>{this.endWait=ok;});
    if(serial!==this.serial)throw aborted();
    // A source's ended event marks submission to the output buffer.
    // Let the last audible samples play before releasing the pose.
    const delay=Math.min(.25,this.next-audibleTime(this.ctx));
    if(delay>0)await new Promise(ok=>{
      const timer=setTimeout(ok,delay*1000);
      this.endWait=()=>{clearTimeout(timer);ok();};
    });
    if(serial!==this.serial)throw aborted();
    this.endWait=null;
  }
  async finishCompleteLines(serial){
    // A later line can fail before the already complete sentence has
    // reached the speakers. Keep its timing, discard the broken tail.
    const {tracks,spans}=this.playback;
    if(!tracks[0]?.sealed)return;
    for(const [node,index] of this.nodes){
      if(tracks[index].sealed)continue;
      this.nodes.delete(node);
      node.stop();node.disconnect();
    }
    while(spans.length&&!tracks[spans.at(-1).index].sealed)spans.pop();
    this.playback.cursor=Math.min(this.playback.cursor,spans.length-1);
    this.next=spans.at(-1).end;
    await this.drain(serial);
  }
  async cloud(segments,serial,signal,voiceId,stream,options){
    const lines=segments.map(({text,emotion,intensity})=>({text,emotion,intensity}));
    const packets=stream||voicePackets('/api/studio/speech',{...options,segments:lines,confirm:true,voiceId},signal);
    let index=0,recording=[],samples=0;
    let workMs=0,batch=0;
    const invalid=()=>Error('GPT 配音分段不完整。');
    for await(const chunk of packets){
      if(serial!==this.serial)throw aborted();
      if(!chunk)throw invalid();
      if(recording)recording.push(chunk);
      const track=this.playback.tracks[index];
      if(chunk.done===true){
        // A single legacy stream has no numbered end-of-line event.
        if(index===0&&lines.length===1&&track.count){track.seal();index++;}
        if(index!==lines.length)throw invalid();
        return recording;
      }
      if(!track)throw invalid();
      if(chunk.endSegment!=null){
        if(chunk.endSegment!==index||!track.count)throw invalid();
        track.seal();index++;continue;
      }
      if((chunk.segment??0)!==index||typeof chunk.pcm!=='string')throw invalid();
      let start=performance.now();
      if(this.timing&&!samples)this.timing.firstPacket=start;
      const raw=atob(chunk.pcm);
      if(!raw.length||raw.length%2||track.count+raw.length/2>24000*105)throw invalid();
      samples+=raw.length/2;
      // Keep only one complete short reply, bounded to 60 seconds.
      if(samples>24000*60)recording=null;
      // Replays and network bursts can deliver a full minute without
      // yielding to input or rendering. Bound analysis work per slice
      // while making sure the output thread has enough queued audio.
      for(let offset=0;offset<raw.length;){
        const pcm=this.ctx.createBuffer(1,Math.min(12000,(raw.length-offset)/2),24000);
        const data=pcm.getChannelData(0);
        for(let i=0;i<data.length;i++,offset+=2){
          data[i]=((raw.charCodeAt(offset)|raw.charCodeAt(offset+1)<<8)<<16>>16)/32768;
        }
        this.queue(pcm,index);
        batch+=data.length;
        workMs+=performance.now()-start;
        if(this.next-this.ctx.currentTime>.2&&(batch>=48000||workMs>=5)){
          await yieldToPage();
          if(serial!==this.serial)throw aborted();
          workMs=0;batch=0;
        }
        start=performance.now();
      }
    }
    throw invalid();
  }
  async speak(segments,voiceId,frame,stream=null,{timing,...options}={}){
    this.stop();
    // Local timing must never enter the outbound speech request.
    if(timing)this.timing=Object.assign(timing,{gaps:0,gapMs:0});
    this.lead=options.buffering==='smooth'?smoothLead:options.buffering==='fast'?.075:.170;
    const serial=this.serial,controller=this.controller=new AbortController();
    this.busy=true;
    try{
      await this.ready();
      if(serial!==this.serial)throw aborted();
      this.playback=new Playback(segments);this.frame=frame;
      let recording;
      try{
        recording=await this.cloud(segments,serial,controller.signal,voiceId||'marin',stream,options);
      }catch(error){
        if(serial!==this.serial||error.name==='AbortError')throw aborted();
        await this.finishCompleteLines(serial);
        throw error;
      }
      await this.drain(serial);
      if(timing&&this.lead===smoothLead){
        this.reserve=timing.gaps?Math.min(.36,this.reserve+.14):Math.max(0,this.reserve-.08);
      }
      return recording;
    }finally{
      if(serial===this.serial)this.stop();
    }
  }
  destroy(){this.stop();this.ctx?.close().catch(()=>{});}
}
