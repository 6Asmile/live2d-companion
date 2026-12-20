// Receiver counters are cumulative. Adapt to recent loss, not the worst
// interval since dialling. Do not keep candidate addresses or SDP.
export class PlayoutHealth {
  constructor(mode='balanced'){
    this.base=({smooth:140,balanced:95,fast:50})[mode]??95;
    this.target=this.base;
    this.calm=0;this.high=0;this.overshoot=0;
  }
  sample(row){
    const prev=this.last;
    const {timestamp,ssrc,packetsReceived,packetsLost,jitter,
      jitterBufferDelay,jitterBufferEmittedCount,concealedSamples,totalSamplesReceived}=row;
    this.last={timestamp,ssrc,packetsReceived,packetsLost,jitterBufferDelay,
      jitterBufferEmittedCount,concealedSamples,totalSamplesReceived};
    if(!prev||prev.ssrc!==ssrc||!(timestamp>prev.timestamp)||!(packetsReceived>prev.packetsReceived))return;
    const lost=Math.max(0,packetsLost-prev.packetsLost)||0;
    const loss=lost/(packetsReceived-prev.packetsReceived+lost);
    const n=totalSamplesReceived-prev.totalSamplesReceived;
    const concealed=n>0?Math.max(0,concealedSamples-prev.concealedSamples)/n||0:0;
    const emitted=jitterBufferEmittedCount-prev.jitterBufferEmittedCount;
    const measured=emitted>0?1000*(jitterBufferDelay-prev.jitterBufferDelay)/emitted:NaN;
    const jitterMs=jitter*1000;
    // Silence suppression and slow decoding can both increase
    // concealedSamples on a perfect link. Neither warrants a larger
    // target. Leave native playout in charge on a clean connection.
    const unstable=(loss>.025||jitterMs>38||concealed>.025&&jitterMs>20)
      &&!(measured>this.target+50);
    this.overshoot=!unstable&&loss<.004&&jitterMs<18&&measured>250?this.overshoot+1:0;
    this.high=unstable?this.high+1:0;
    this.calm=!unstable&&loss<.004&&jitterMs<18?this.calm+1:0;
    if(this.high>=2){
      this.target=Math.min(210,this.target+30);this.high=0;
    }else if(this.calm>=6){
      this.target=Math.max(this.base,this.target-15);this.calm=0;
    }
    return {jitterMs,loss,concealed,measured,target:this.target};
  }
}

export function monitorReceiver(receiver,mode,output,onSample,recovery){
  if(!receiver)return ()=>{};
  const quality=new PlayoutHealth(mode);
  let target,active=true,timer;
  const set=value=>{
    if(value===target||!('jitterBufferTarget' in receiver))return;
    try{receiver.jitterBufferTarget=value;target=value;}catch{/* Read-only on some WebRTC stacks. */}
  };
  // Only request extra lead on a persistently poor connection.
  // Setting a fixed minimum on a healthy stream compounds latency.
  if(mode==='smooth')set(quality.base);
  const ms=n=>Number.isFinite(n)&&n>=0?Math.round(n)+' ms':'—';
  async function tick(){
    if(!active)return;
    try{
      const stats=await receiver.getStats();
      if(!active)return;
      for(const row of stats.values()){
        if(row.type!=='inbound-rtp'||row.kind!=='audio')continue;
        const point=quality.sample(row);
        if(!point)continue;
        onSample?.(point);
        recovery?.nativeDelay(point.measured);
        if(quality.overshoot>=2&&mode!=='smooth')set(0);
        else if(point.target>quality.base||mode==='smooth')set(point.target);
        else if(target!=null)set(null);
        if(output)output.textContent='网络抖动 '+ms(point.jitterMs)+' · 丢包 '+(100*point.loss).toFixed(1)+
          (recovery?.active?'% · 断续恢复中 · 起播目标 '+recovery.lead+' ms · 原生缓冲 '+ms(point.measured):
            '% · 实测缓冲 '+ms(point.measured)+(target!=null?' · 目标 '+ms(target):' · 浏览器调节')+
            (point.measured>500?' · 播放延迟偏高':''));
        break;
      }
    }catch{/* Stats are optional. Never stop listening because telemetry failed. */}
    if(active)timer=setTimeout(tick,2000);
  }
  if(receiver.getStats)tick();
  return ()=>{active=false;clearTimeout(timer);if(output)output.textContent='';};
}

// Prepare during negotiation. A slow or unsupported worker never delays
// answering the call. Keep the selected lead time after clock recovery.
export function prepareRecovery(gate,mode){
  if(!gate||typeof RTCRtpScriptTransform!=='function'||
      typeof AudioDecoder!=='function'||typeof Worker!=='function')return;
  let worker,ready=false,receiver,waiting;
  try{
    worker=new Worker(new URL('./opus-recovery.worker.mjs',import.meta.url),{type:'module'});
  }catch{return;}
  worker.onmessage=e=>{
    if(!worker||e.data!=='ready')return;
    ready=true;
    if(waiting)recovery.attach(waiting);
  };
  const recovery={
    lead:mode==='fast'?60:mode==='smooth'?140:80,active:false,
    attach(track){
      if(!worker||receiver||!('transform' in track)||track.transform)return;
      if(!ready){waiting=track;return;}
      waiting=null;
      const channel=new MessageChannel();
      try{
        track.transform=new RTCRtpScriptTransform(worker,{output:channel.port1},[channel.port1]);
        receiver=track;
        gate.port.postMessage({type:'recovery',port:channel.port2,lead:this.lead},[channel.port2]);
      }catch{channel.port2.close();}
    },
    nativeDelay(ms){
      if(this.active&&Number.isFinite(ms))gate.port.postMessage({type:'native-delay',ms});
    },
    close(){
      if(!worker)return;
      if(receiver)try{receiver.transform=null;}catch{}
      worker.terminate();worker=null;ready=false;receiver=waiting=null;
    }
  };
  worker.onerror=()=>{
    if(receiver)gate.port.postMessage({type:'native'});
    recovery.close();
  };
  return recovery;
}
