// Time a second conversational beat only when a new idea has arrived.
// Keep counters, not caption text. The caller remains responsible for the
// rig's contact locks, quiet mode, speech onset and gesture cooldown.
const boundaries=/[，,。！？?!；;…]+|(?:但是|不过|然而|其实|可是)|\b(?:but|however)\b/giu;
const isHead=name=>name==='tilt'||name==='nod';
export class ClauseBeats {
  constructor(){this.reset();}
  reset(){
    this.changed=this.blocked=false;
    this.breaks=0;this.mood=null;this.crossed=false;
    this.lastBody=this.lastHead=-Infinity;
  }
  observe(text,fresh,cue,now){
    // Delimiters arriving in their own packet have no independent intent.
    const cleaned=text.slice(-480).trim().replace(/[，,。！？?!；;…\s]+$/gu,'');
    const count=Array.from(cleaned.matchAll(boundaries)).length;
    if(this.mood&&(fresh||count>this.breaks))this.crossed=true;
    this.breaks=count;
    const change=!!(cue&&this.mood&&this.crossed&&cue.mood!==this.mood);
    if(cue){
      this.mood=cue.mood;
      if(change)this.changed=true;
      this.crossed=false;
    }
    return {changed:change,allowBody:change&&!this.blocked&&now-this.lastBody>=2600,
      allowHead:change&&!this.blocked&&now-this.lastHead>=1500};
  }
  played(name,now){
    if(isHead(name))this.lastHead=now;
    else this.lastBody=now;
  }
  ready(pending,now,pulse){
    if(this.blocked||!pending.voiced||now-pending.at<110)return false;
    // Prefer a voiced accent. Soft, steady and very short replies still
    // get an opportunity within the first few hundred ms of actual speech.
    return pulse.beat>.12||now-pending.voiced>=(isHead(pending.name)?115:235);
  }
}
