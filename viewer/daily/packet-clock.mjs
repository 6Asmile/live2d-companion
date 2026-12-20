// Arrival time is independent of the RTP clock. Silence suppression normally
// advances the latter too. Only a sender that freezes it needs a second path.
export class PacketClock {
  constructor(){this.reset();}
  reset(){
    this.last=null;this.stalls=0;this.run=0;this.holes=0;this.direct=false;
  }
  observe(meta,t){
    const {sequenceNumber:seq,rtpTimestamp:stamp,synchronizationSource:ssrc}=meta;
    if(!Number.isInteger(seq)||!Number.isInteger(stamp)||!Number.isFinite(t))return 'unsupported';
    const old=this.last;
    if(old&&old.ssrc!==ssrc){this.reset();return 'unsupported';}
    const distance=old?(seq-old.seq)&65535:1;
    if(!distance||distance>32767)return 'late';
    this.last={seq,stamp,ssrc,t};
    if(!old)return 'native';
    const arrival=t-old.t,ticks=(stamp-old.stamp)>>>0;
    if(distance>1){
      this.run=0;this.stalls=0;
      this.holes+=distance-1;
      if(this.holes>=3)return 'unstable';
    }else if(++this.run>=60)this.holes=0;
    if(arrival>=540){
      const frozen=distance===1&&ticks>=120&&ticks<=5760&&arrival>ticks/48+460&&this.run>=12;
      this.run=0;
      if(frozen)this.stalls++;
      else this.stalls=0;
      if(!this.direct&&this.stalls>=2){
        this.direct=true;
        return 'switch';
      }
    }
    return this.direct?'direct':'native';
  }
}

// This queue is used upstream of speech detection, lip sync and replay. It
// receives only remote audio. A single writer chooses which clock is audible.
export class RecoveryQueue {
  constructor(rate,notify,leadMs=80){
    this.notify=notify;this.rate=rate;
    this.lead=Math.round(rate*leadMs/1000);
    this.ring=new Float32Array(rate);
    this.read=0;this.used=0;this.quiet=0;this.age=0;this.last=null;
    this.enabled=false;this.failed=false;this.running=false;this.nativeDelay=1000;
  }
  push(packet){
    if(this.failed)return;
    const {pcm,stamp,start}=packet;
    if(!pcm?.length||pcm.length>5760)return this.fallback();
    if(!this.enabled){
      if(!start)return;
      // Never replace a phrase in progress.
      if(this.quiet<this.rate*.14)return this.fallback();
      this.enabled=true;this.notify(true);
    }
    let pad=0;
    if(this.last!==null){
      const gap=(stamp-this.last)|0;
      if(gap<0)return; // late retransmission or duplicate
      if(gap>0&&gap<=5760)pad=gap;
    }
    this.last=(stamp+pcm.length)>>>0;
    const n=Math.round((pcm.length+pad)*this.rate/48000);
    if(this.used+n>this.ring.length)return this.fallback();
    let k=(this.read+this.used)%this.ring.length;
    for(let i=0;i<n;i++){
      const u=i*48000/this.rate-pad,j=Math.floor(u);
      this.ring[k]=u<0?0:pcm[j]+(u-j)*((pcm[j+1]??pcm[j])-pcm[j]);
      if(++k===this.ring.length)k=0;
    }
    this.used+=n;this.age=0;
  }
  fallback(){
    if(this.failed)return;
    this.failed=true;this.age=0;
    if(!this.enabled)this.notify(false);
  }
  render(native,block){
    const n=block.length;
    let peak=0;
    if(native)for(let i=0;i<n;i++)peak=Math.max(peak,Math.abs(native[i]));
    this.quiet=peak>.006?0:this.quiet+n;
    if(!this.enabled)return native;
    this.age+=n;
    // Let the native path pass the audio already emitted. Bound this
    // wait even for uninterrupted sound or absent receiver statistics.
    const guard=Math.max(.18,Math.min(1.5,this.nativeDelay/1000));
    if(this.failed&&!this.used&&this.age>=this.rate*guard&&
       (this.quiet>.12*this.rate||this.age>=this.rate*(guard+.24))){
      this.enabled=false;this.notify(false);
      return native;
    }
    if(!this.running&&this.used&&(this.used>=this.lead||this.age>=this.lead||this.failed))
      this.running=true;
    const take=this.running?Math.min(n,this.used):0;
    for(let i=0;i<take;i++){
      block[i]=this.ring[this.read];
      if(++this.read===this.ring.length)this.read=0;
    }
    if(take<n)block.fill(0,take);
    this.used-=take;
    if(!this.used)this.running=false;
    return block;
  }
}
