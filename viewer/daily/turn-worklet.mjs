import {RecoveryQueue} from './packet-clock.mjs';

// Input 0 is the remote reply. Input 1 is measured for local activity
// only. The ring stores remote samples only. No microphone audio ever
// leaves this processor via either its output or its message port.
export class TurnGate {
  constructor(rate,waitMs,notify,observe){
    this.rate=rate;
    this.wait=Math.round(rate*waitMs/1000);
    this.ring=new Float32Array(this.wait?this.wait+Math.ceil(rate*.72):0);
    this.notify=notify;
    this.observe=observe;
    this.noise=.001;
    this.attack=0;
    this.quiet=this.wait;
    this.tail=0;
    this.read=this.size=0;
    this.listening=this.playing=false;
    this.lastRemote=this.lastPlayed=-Infinity;
    this.time=this.serial=this.pending=0;
  }
  // A server transcript may corroborate a short new utterance, but a
  // delayed confirmation must never commit a different interruption.
  confirm(id,reason='speech'){
    if(!id||id!==this.pending)return false;
    this.pending=0;
    this.begin(this.gap,reason);
    this.quiet=this.pause;
    this.tail=this.lastRemote>this.time-this.rate*.045?this.rate*.045:0;
    return true;
  }
  begin(gap,reason){
    if(!this.listening||gap>this.rate*.22)this.notify('hold',0,0,reason);
    else if(this.size)this.notify('discard',0,0,reason);
    this.listening=true;
    this.playing=false;
    this.read=this.size=0;
    this.quiet=0;
  }
  enqueue(remote,n){
    const ring=this.ring;
    let write=(this.read+this.size)%ring.length;
    for(let i=0;i<n;i++){
      ring[write]=remote?.[i]||0;
      if(++write===ring.length)write=0;
    }
    this.size+=n;
  }
  sample(remote,mic,out){
    const n=out.length;
    this.time+=n;
    if(!this.wait){
      // Normal/fast mode only observes playout, never gates it.
      if(remote)out.set(remote);else out.fill(0);
      return;
    }
    let power=0,peak=0;
    for(let i=0;i<n;i++){
      const x=mic?.[i]||0;
      power+=x*x;
      peak=Math.max(peak,Math.abs(remote?.[i]||0));
    }
    const rms=Math.sqrt(power/n);
    // Do not learn the speaker's own voice as the room floor. A long
    // vowel used to cross the rising threshold in the middle of a word.
    const active=rms>Math.max(.007,this.noise*(this.attack>0?2.1:3));
    if(!active){
      const tau=rms>this.noise?3.5:.12;
      this.noise+=(rms-this.noise)*Math.min(1,n/(this.rate*tau));
    }
    this.attack=Math.max(0,Math.min(this.rate*.085,this.attack+(active?n:-n*.55)));
    const voiced=active&&this.attack>=this.rate*.032;
    // Capture the old state before this block's incoming audio. A new
    // answer at the start of a pause must not look like a previous tail.
    if(voiced&&!this.pending&&(this.size||this.playing)){
      // When previous false starts have already filled the delay line,
      // continue playout while gathering evidence. A full queue cannot
      // make a click into an interruption. Never grow the buffer here.
      this.passProbe=this.ring.length-this.size<this.rate*.44+n;
      this.pending=++this.serial;
      this.gap=this.quiet;
      this.evidence=0;this.pause=0;this.paused=0;
      this.observe?.(this.passProbe?'checking':'tentative',0,this.pending);
    }
    if(peak>.004)this.lastRemote=this.time;
    if(this.pending){
      if(active){this.evidence+=n;this.pause=0;}else this.pause+=n;
      this.paused+=n;
      if(this.evidence>=this.rate*.14||this.paused>this.rate*.43){
        // 32 ms attack + 140 ms of additional speech, or the probe's
        // bounded budget. Treat sustained speech as a real interruption.
        this.confirm(this.pending,'sustained');
      }else if(this.pause<this.rate*.19){
        if(!this.passProbe){
          this.enqueue(remote,n);
          this.quiet+=n;
          out.fill(0);return;
        }
      }else{
        // No transcript and no sustained activity. Resume the exact sample
        // at which we paused. Leave the original 1.8 s breath timer alone.
        const id=this.pending;
        this.pending=0;
        this.observe?.(this.passProbe?'continued':'resumed',this.size/this.rate,id);
      }
    }
    if(voiced&&!this.pending){
      if(!this.listening||this.quiet>this.rate*.22||this.size)this.begin(this.quiet,'sustained');
      this.quiet=0;
      this.tail=this.lastRemote>this.time-this.rate*.045?this.rate*.045:0;
      out.fill(0);return;
    }
    this.quiet+=n;
    if(this.tail>0){
      this.tail=peak>.004?this.rate*.045:this.tail-n;
      if(this.quiet<this.wait){out.fill(0);return;}
      this.tail=0;
    }
    if(this.listening&&this.quiet>=this.wait){
      this.listening=false;
      this.notify('release',this.size/this.rate);
    }
    if(this.listening){
      if(this.size||peak>.0006)this.enqueue(remote,n);
      out.fill(0);return;
    }
    if(!this.size){
      if(remote)out.set(remote);else out.fill(0);
      return;
    }
    // Play accepted samples in order. Recover zero latency only in a
    // quiet gap after the entire tail of the queued reply has passed.
    const ring=this.ring;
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
  step(remote,mic,out){
    this.sample(remote,mic,out);
    if(this.pending&&!this.passProbe||this.listening)return;
    let peak=0;
    for(let i=0;i<out.length;i++)peak=Math.max(peak,Math.abs(out[i]));
    if(peak>.008){
      if(!this.playing)this.observe?.('playing');
      this.playing=true;
      this.lastPlayed=this.time;
    }else if(this.playing&&this.time-this.lastPlayed>this.rate*.32){
      this.playing=false;
      this.observe?.('quiet');
    }
  }
}

if(typeof registerProcessor==='function'){
  class TurnProcessor extends AudioWorkletProcessor {
    constructor(options){
      super();
      this.port.onmessage=({data})=>{
        if(data==='stop'){this.gate=null;this.link?.close();}
        else if(data?.type==='recovery'){
          this.link=data.port;
          this.restore=new RecoveryQueue(sampleRate,on=>this.port.postMessage({type:'recovery',on}),data.lead);
          this.link.onmessage=e=>e.data?this.restore.push(e.data):this.restore.fallback();
          this.block=new Float32Array(128);
        }else if(data?.type==='native')this.restore?.fallback();
        else if(data?.type==='native-delay'&&this.restore)this.restore.nativeDelay=data.ms;
        else if(data?.type==='confirm')this.gate?.confirm(data.id);
      };
      const notify=(type,delay=0,id=0,reason)=>this.port.postMessage({type,delay,id,reason});
      this.gate=new TurnGate(sampleRate,options.processorOptions.waitMs,notify,notify);
    }
    process(inputs,outputs){
      if(!this.gate)return false;
      const native=inputs[0]?.[0],out=outputs[0][0];
      if(this.restore&&this.block.length!==out.length)this.block=new Float32Array(out.length);
      this.gate.step(this.restore?this.restore.render(native,this.block):native,inputs[1]?.[0],out);
      return true;
    }
  }
  registerProcessor('daily-turn-gate',TurnProcessor);
}
