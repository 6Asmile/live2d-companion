/* Orchestrate the daily rig on the clock of the active voice, including
 * explicit silence and a transport stall. No timers or saved transcripts. */
const clamp=x=>Math.min(1,Math.max(0,x));
const follow=(a,b,dt,tau)=>a+(b-a)*-Math.expm1(-dt/tau);

// A phrase can carry several syllables. A single vowel must not produce
// a series of nods. Independent of the semantic emotion and its intensity.
export class SpeechPulse{
  constructor(){
    this.time=this.beat=this.energy=this.envelope=this.silence=0;
    this.last=-1;this.armed=true;this.ended=false;
  }
  step(time,level){
    const dt=Math.min(.12,Math.max(0,time-this.time));
    this.time=Math.max(this.time,time);
    this.energy=follow(this.energy,level,dt,.055);
    this.envelope=follow(this.envelope,this.energy,dt,.25);
    this.silence=level>.055?0:this.silence+dt;
    if(this.silence>.095||this.energy<this.envelope*.62)this.armed=true;
    if(this.armed&&this.time-this.last>.52&&this.energy>.17&&this.energy-this.envelope>.092){
      this.armed=false;
      this.last=this.time;
      this.strength=clamp(.33+(this.energy-this.envelope)*1.6);
    }
    const since=(this.time-this.last)/.43;
    this.beat=since<1?Math.sin(Math.PI*since)**2*this.strength:0;
  }
}

// Translate one or more audio sources into a single sequence of onsets.
// Segment numbers describe playback order and are never inferred from
// which transcript packet happened to arrive most recently.
export class SpokenTurn{
  constructor(director,segments,show){
    this.director=director;
    this.segments=segments;
    this.show=show;
    this.index=-1;this.closed=false;this.started=false;
  }
  frame({index,t,track,active,pose}){
    if(this.closed||index<this.index||!this.segments[index])return;
    if(index!==this.index){
      if(this.clock)this.clock.ended=true;
      this.index=index;
      this.started=false;
      this.clock=new SpeechPulse();
    }
    const clock=this.clock;
    const onset=track?.onset??0;
    const sample=active?(pose??track.sample(t+.012)):null;
    if(!this.started&&t>=onset&&sample?.open>.018){
      this.started=true;
      const s=this.segments[index],head=['nod','tilt'].includes(s.gesture);
      this.startTime=track?onset:t;
      this.director.beginSegment({...s,clock,duration:track?.sealed?track.length:undefined,
        emphasisDelay:Math.max(0,(track?.emphasis()||0)-(head ? .42 : .79))});
      this.show(index,s);
    }
    if(!this.started){this.director.mouth(0);return;}
    // Time advances across actual pauses, and holds during starvation.
    clock.step(t-this.startTime,sample?.open||0);
    if(!active&&track?.sealed&&track.length-t<.012)clock.ended=true;
    this.director.mouth(sample?.open||0,sample?.shape||0,clock);
  }
  close(){
    if(this.closed)return;
    this.closed=true;
    if(this.clock)this.clock.ended=true;
    this.director.mouth(0);
  }
}
