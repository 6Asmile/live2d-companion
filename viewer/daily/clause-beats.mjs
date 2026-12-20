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
    this.lastBody=this.lastHead=this.boundary=this.offer=-Infinity;
    this.heardMs=0;this.lastVoice=null;this.lastAction=null;
  }
  observe(text,fresh,cue,now){
    // Delimiters arriving in their own packet have no independent intent.
    const cleaned=text.slice(-480).trim().replace(/[，,。！？?!；;…\s]+$/gu,'');
    const count=Array.from(cleaned.matchAll(boundaries)).length;
    if(fresh||count>this.breaks){
      if(this.mood)this.crossed=true;
      if(this.lastVoice!==null)this.boundary=now;
    }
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
    this.lastAction=name;
    if(isHead(name))this.lastHead=now;
    else this.lastBody=now;
  }
  // The next turn of phrase can be delivered with the same emotion.
  // Collect voiced time, not wall time, so a network stall cannot earn
  // an extra gesture. The speech analyzer supplies the actual accent.
  accent(now,pulse,mood,style,available){
    const gap=this.lastVoice===null?0:now-this.lastVoice;
    this.lastVoice=now;
    this.heardMs+=Math.min(80,Math.max(0,gap));
    if(this.blocked||!available||style==='quiet'||this.heardMs<1850)return;
    const lively=style==='lively';
    const since=now-Math.max(this.lastHead,this.lastBody,this.offer);
    if(since<(lively?2150:3050)||pulse.beat<(lively?.17:.24))return;
    const newClause=this.boundary>this.offer&&now-this.boundary<1650;
    // Without punctuation, require audible emphasis and a longer gap.
    if(!newClause&&(since<5000||pulse.beat<.35||Math.abs(pulse.pitch||0)<.15))return;
    const gentle=mood==='caring'||mood==='sad'||mood==='shy';
    const rising=(pulse.pitch||0)>.13||mood==='curious';
    const recentBody=now-this.lastBody<(lively?5400:6800);
    let name;
    if(gentle)name=this.lastAction==='nod'?'hand_to_heart':'nod';
    else if(recentBody||!isHead(this.lastAction))name=rising?'tilt':'nod';
    else name=mood==='happy'?'hand_to_heart':'present';
    if(!isHead(name)&&recentBody)return;
    if(name===this.lastAction)name=name==='tilt'?'nod':'tilt';
    this.offer=now;
    return name;
  }
  ready(pending,now,pulse){
    if(this.blocked||!pending.voiced||now-pending.at<110)return false;
    // Prefer a voiced accent. Soft, steady and very short replies still
    // get an opportunity within the first few hundred ms of actual speech.
    return pulse.beat>.12||now-pending.voiced>=(isHead(pending.name)?115:235);
  }
}
