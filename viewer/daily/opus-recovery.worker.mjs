import {PacketClock} from './packet-clock.mjs';

// Forward every original frame, including padding, to the native decoder.
// A second decoder starts only on a confirmed frozen RTP clock. No data
// leaves this worker except PCM addressed directly to the local audio gate.
const config={codec:'opus',sampleRate:48000,numberOfChannels:1};
self.onrtctransform=event=>{
  const {readable,writable,options:{output}}=event.transformer;
  const clock=new PacketClock();
  let decoder,failed=false,start=true;
  function retire(){
    if(failed)return;
    failed=true;
    if(decoder&&decoder.state!=='closed')decoder.close();
    output.postMessage(null);
  }
  function decoded(frame){
    try{
      if(failed)return;
      const pcm=new Float32Array(frame.numberOfFrames);
      frame.copyTo(pcm,{planeIndex:0,format:'f32-planar'});
      output.postMessage({pcm,stamp:frame.timestamp,start},[pcm.buffer]);
      start=false;
    }catch{retire();}
    finally{frame.close();}
  }
  function inspect(frame){
    const meta=frame.getMetadata();
    if(meta.mimeType?.toLowerCase()!=='audio/opus')return retire();
    const route=clock.observe(meta,performance.now());
    if(route==='unsupported'||route==='unstable')return retire();
    if(route==='switch'){
      decoder=new AudioDecoder({output:decoded,error:retire});
      decoder.configure(config);
    }
    if(!decoder||route==='late'||!frame.data.byteLength)return;
    if(decoder.decodeQueueSize>12)return retire();
    // AudioDecoder echoes the chunk timestamp. Carry the original 32-bit
    // RTP tick there instead of rounding each packet to milliseconds.
    decoder.decode(new EncodedAudioChunk({type:'key',timestamp:meta.rtpTimestamp,data:frame.data}));
  }
  readable.pipeThrough(new TransformStream({transform(frame,controller){
    try{if(!failed)inspect(frame);}catch{retire();}
    finally{controller.enqueue(frame);}
  }})).pipeTo(writable).catch(retire);
};
if(typeof AudioDecoder==='function'&&typeof EncodedAudioChunk==='function'){
  AudioDecoder.isConfigSupported(config).then(info=>{if(info.supported)postMessage('ready');}).catch(()=>{});
}
