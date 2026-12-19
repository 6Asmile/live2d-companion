// Input 0 is the remote reply. Input 1 is measured for local voice activity
// only. It is never mixed, saved, posted to the UI or sent to another service.
export class TurnGate {
  constructor(rate,waitMs,notify){
    this.rate=rate;
    this.wait=Math.round(rate*waitMs/1000);
    this.ring=new Float32Array(this.wait+Math.ceil(rate*.12));
    this.notify=notify;
    this.noise=.001;
    this.attack=0;
    this.quiet=this.wait;
    this.tail=0;
    this.read=this.size=0;
    this.listening=false;
    this.lastRemote=-Infinity;
    this.time=0;
  }
  step(remote,mic,out){
    const n=out.length;
    let power=0,peak=0;
    for(let i=0;i<n;i++){
      const x=mic?.[i]||0;
      power+=x*x;
      peak=Math.max(peak,Math.abs(remote?.[i]||0));
    }
    this.time+=n;
    const rms=Math.sqrt(power/n);
    // Follow the room floor slowly. A transient click must not reset a turn.
    // Ignore a persistent fan after the floor catches up. A human voice
    // has short gaps that let the floor fall much faster than it rises.
    const tau=rms>this.noise?3.5:.12;
    this.noise+=(rms-this.noise)*Math.min(1,n/(this.rate*tau));
    const active=rms>Math.max(.007,this.noise*3);
    this.attack=Math.max(0,Math.min(this.rate*.085,this.attack+(active?n:-n*.55)));
    const voiced=active&&this.attack>=this.rate*.032;
    if(voiced){
      if(!this.listening||this.quiet>this.rate*.22){
        this.notify('hold');
        this.listening=true;
      }else if(this.size){
        // A very short breath can already contain a remote onset. Its
        // captions must be discarded with the audio even within one hold.
        this.notify('discard');
      }
      this.read=this.size=0;
      this.quiet=0;
    }else this.quiet+=n;
    if(peak>.004)this.lastRemote=this.time;
    if(voiced){
      // Suppress only audio that was already playing over the caller.
      // Do not classify a new onset in the first quiet blocks as a tail.
      this.tail=this.lastRemote>this.time-this.rate*.045?this.rate*.045:0;
      out.fill(0);return;
    }
    if(this.tail>0){
      this.tail=peak>.004?this.rate*.045:this.tail-n;
      if(this.quiet<this.wait){out.fill(0);return;}
      this.tail=0;
    }
    if(this.listening&&this.quiet>=this.wait){
      this.listening=false;
      this.notify('release',this.size/this.rate);
    }
    const ring=this.ring;
    if(this.listening){
      // Retain the onset only, not the silence before it.
      if(this.size||peak>.0006){
        for(let i=0;i<n&&this.size<ring.length;i++)ring[this.size++]=remote?.[i]||0;
      }
      out.fill(0);return;
    }
    if(!this.size){
      if(remote)out.set(remote);else out.fill(0);
      return;
    }
    // Play all accepted samples in order. Recover zero latency in a quiet
    // gap only after the entire buffered tail has passed the output.
    for(let i=0;i<n;i++){
      out[i]=ring[this.read];
      ring[(this.read+this.size)%ring.length]=remote?.[i]||0;
      this.read=(this.read+1)%ring.length;
    }
    if(this.time-this.lastRemote>this.size+this.rate*.28){
      this.read=this.size=0;
      this.notify('drained');
    }
  }
}

if(typeof registerProcessor==='function'){
  class TurnProcessor extends AudioWorkletProcessor {
    constructor(options){
      super();
      this.port.onmessage=({data})=>{if(data==='stop')this.gate=null;};
      this.gate=new TurnGate(sampleRate,options.processorOptions.waitMs,
        (type,delay=0)=>this.port.postMessage({type,delay}));
    }
    process(inputs,outputs){
      if(!this.gate)return false;
      this.gate.step(inputs[0][0],inputs[1][0],outputs[0][0]);
      return true;
    }
  }
  registerProcessor('daily-turn-gate',TurnProcessor);
}
