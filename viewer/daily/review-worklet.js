// This node is fed exclusively by the remote WebRTC track.
class ReplySamples extends AudioWorkletProcessor {
  constructor(){
    super();this.buffer=new Float32Array(4096);this.used=0;
  }
  process(inputs){
    const samples=inputs[0]?.[0];
    if(samples)for(const x of samples){
      this.buffer[this.used++]=x;
      if(this.used===this.buffer.length){
        this.port.postMessage(this.buffer);
        this.used=0;
      }
    }
    return true;
  }
}
registerProcessor('reply-samples',ReplySamples);
