// Remote transcript deltas can arrive before their audio. Keep one bounded
// timeline for the visible caption, gesture cue and the *played* portion
// passed to Pi. The clock observes browser output, not human perception.
const now=()=>performance.now();
export class LiveCaptions {
  constructor({show,played,observed=true}){
    this.show=show;this.played=played;this.observed=observed;
    this.queue=[];this.seen=new Set();
    this.floor=-Infinity;
    this.reset();
  }
  reset(){
    clearTimeout(this.timer);
    this.queue.length=0;
    this.lag=0;this.probe=0;
    this.active=false;this.holding=false;
    this.firstAt=null;
  }
  get interrupted(){
    return this.active||this.queue.some(item=>item.shown);
  }
  get busy(){return this.active||this.queue.length>0;}
  receive(msg){
    const {event_id:id,start_ms:start,end_ms:end}=msg;
    if(!msg.delta||Number.isFinite(end)&&end<=this.floor)return;
    if(id){
      if(this.seen.has(id))return;
      this.seen.add(id);
      if(this.seen.size>128)this.seen.delete(this.seen.values().next().value);
    }else if(Number.isFinite(end)&&this.last?.end_ms===end&&this.last?.start_ms===start&&
      this.last?.delta===msg.delta)return;
    this.last=msg;
    const duration=Number.isFinite(end)&&Number.isFinite(start)?Math.min(2000,Math.max(0,end-start)):0;
    if(this.queue.length>=96)this.queue.shift();
    this.queue.push({msg,arrived:now(),lag:this.lag,duration,shown:false});
    this.flush();
  }
  hold(){
    this.reset();this.holding=true;
  }
  release(delay){
    this.holding=false;this.lag=delay;
    for(const item of this.queue)item.lag=delay;
    this.flush();
  }
  pause(id){
    clearTimeout(this.timer);
    this.probe=id;this.pausedAt=now();
  }
  resume(id,delay){
    if(!id||this.probe!==id)return;
    this.probe=0;
    if(this.holding)return;
    this.lag=delay;
    const gap=now()-this.pausedAt;
    if(this.firstAt!==null)this.firstAt+=gap;
    for(const item of this.queue){
      if(item.shown)item.due+=gap;
      else item.lag=delay;
    }
    this.flush();
  }
  playing(){
    this.active=true;
    this.firstAt??=now();
    this.flush();
  }
  quiet(){
    this.active=false;
    this.flush();
  }
  flush(){
    clearTimeout(this.timer);
    if(this.holding||this.probe)return;
    const t=now();
    let next=Infinity;
    // Arrival order is authoritative. Timestamp intervals are only used
    // to avoid treating a whole visible delta as already pronounced.
    for(const item of this.queue){
      if(item.shown)continue;
      const due=item.arrived+item.lag;
      if(due>t){next=due;break;}
      if(this.observed&&!this.active){
        // Late or orphan caption without matching playout. Do not let
        // it appear with a reply from the following turn.
        if(t<due+1800){next=due+1800;break;}
        item.expired=true;continue;
      }
      item.shown=true;
      const start=Math.max(due,this.firstAt??due);
      item.due=start+item.duration;
      this.show(item.msg);
    }
    while(this.queue.length){
      const first=this.queue[0];
      if(first.expired){this.queue.shift();continue;}
      if(!first.shown)break;
      if(first.due>t){next=Math.min(next,first.due);break;}
      this.queue.shift();
      if(this.observed)this.played(first.msg);
    }
    if(Number.isFinite(next))this.timer=setTimeout(()=>this.flush(),Math.max(1,next-t));
  }
}
