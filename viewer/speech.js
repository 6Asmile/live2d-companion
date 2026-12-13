// Mouth shape varies independently of the measured audio envelope.
// A = 0, rounded O = -1, spread E = +1. All clocks are in seconds.
(() => {
  'use strict';

  const clamp=(x,lo=0,hi=1)=>Math.max(lo,Math.min(hi,x));
  const smooth=x=>{const t=clamp(x);return t*t*(3-2*t);};
  const mix=(a,b,w)=>a+(b-a)*w;

  // Compact hints for common syllables when no timed phonemes are available.
  // Do not infer amplitude from these when an audio envelope exists.
  const round=/[oOuU哦喔噢欧呜我握窝果过或活火说所多做作昨桌坐错落朵国够口手都走后候不无物五午晚好有友游久问文们会回懂中同重总工公空梦送动用出书高到老笑聊要]/u;
  const spread=/[eEiIyY诶你好一是世时十事试实只知之直心新亲今进金听请情轻清星兴喜细见谢接写也夜些记日气起其期七去可以已地意里理力离历第提题陪美每很认真这呢了得的]/u;
  const bilabial=/[bBmMpP抱帮把本别不爸比百吧被没吗嘛明慢忙么们妈梦每美面陪怕跑碰朋平疲片]/u;
  function shapeOf(ch){
    if(spread.test(ch))return .87;
    if(round.test(ch))return -.88;
    return 0;
  }
  // Group the measured envelope at load, using gaps in seconds rather than
  // frame counts. Short unvoiced consonants stay inside the same phrase.
  function phrases(envelope) {
    const spans=[];
    if(!(envelope?.rate>0))return spans;
    envelope.frames.forEach(([open],i)=>{
      if(open<.18)return;
      const t=i/envelope.rate,last=spans.at(-1);
      if(!last||t-last[1]>.17)spans.push([t,(i+1)/envelope.rate]);
      else last[1]=(i+1)/envelope.rate;
    });
    return spans;
  }
  function cueAt(cues,t){
    if(!cues?.length)return 0;
    if(t<=cues[0][0])return cues[0][1];
    let lo=0,hi=cues.length-1;
    if(t>=cues[hi][0])return cues[hi][1];
    while(hi-lo>1){
      const i=(lo+hi)>>1;
      if(t<cues[i][0])hi=i;
      else lo=i;
    }
    const [start,a]=cues[lo],[end,b]=cues[hi];
    // Avoid moving the lips throughout a long pause.
    const w=Math.min(.135,end-start);
    return mix(a,b,smooth((t-(start+end-w)*.5)/Math.max(.001,w)));
  }

  function unitsFor(text,rate=1){
    const units=[];
    let offset=0,start=0;
    for(const ch of text){
      const pause=/[，,。！？.!?；;、…：:\n]/u.test(ch);
      const latin=/[a-z]/i.test(ch);
      if(pause||/[\p{L}\p{N}]/u.test(ch)){
        const duration=(pause?(/[，,、：:]/u.test(ch) ? .15:.26):latin ? .081:
          .181+[0,.021,-.012,.014][units.length%4])/Math.max(.5,rate);
        units.push({start,duration,pause,index:offset,shape:shapeOf(ch),closed:bilabial.test(ch)});
        start+=duration;
      }
      offset+=ch.length;
    }
    return units;
  }

  // SpeechSynthesis may fire word boundaries, sentence boundaries or none.
  // They only resynchronise the estimated syllable clock. The utterance's
  // start/end/cancel events, not the last word event, own its lifetime.
  class Utterance {
    constructor(text,rate=1){
      this.units=unitsFor(text,rate);
      this.i=0;
      this.correction=0;
      this.boundaryIndex=-1;
      this.rate=rate;
    }
    boundary(index,time){
      if(!Number.isFinite(index)||index<=this.boundaryIndex)return;
      const i=this.units.findIndex(u=>u.index>=index);
      if(i<0)return;
      this.boundaryIndex=index;
      this.correction=this.units[i].start-time;
      this.i=i;
    }
    sample(time) {
      const t=time+this.correction;
      while(this.i+1<this.units.length && this.units[this.i+1].start<=t)this.i++;
      const u=this.units[this.i];
      // A slower system voice may outlast the estimated text. Keep a quiet
      // articulation until onend, without looping the sentence or a long gap.
      if(!u||t>u.start+u.duration){
        const s=(t-(u?u.start+u.duration:0))*this.rate;
        const phase=s*4.82+.076*Math.sin(s*6.5);
        return {open:.42*Math.sin(phase*Math.PI)**2,shape:.46*Math.sin(6*s)};
      }
      if(u.pause)return {open:0,shape:0};
      const f=clamp((t-u.start)/u.duration);
      const lead=u.closed ? .23:.035;
      const rise=smooth((f-lead)/.32),fall=1-smooth((f-.56)/.48);
      const next=this.units[this.i+1];
      const connect=next&&!next.pause&&!next.closed ? .115:0;
      const gain=.60+.11*Math.cos(this.i*2.31);
      return {open:gain*rise*fall+connect*smooth((f-.66)/.34),
              shape:mix(u.shape,next?.shape??u.shape,smooth((f-.62)/.55))};
    }
  }

  // For a local WAV the clock and mouth opening both come from playback.
  // The estimated vowel centres stretch to the length of that sentence.
  function sentenceCues(text,duration){
    const units=unitsFor(text),end=units.at(-1);
    if(!end||!Number.isFinite(duration)||duration<=0)return [];
    const scale=duration/(end.start+end.duration);
    return units.map(u=>[(u.start+u.duration*.5)*scale,u.pause?0:u.shape]);
  }

  class Articulation {
    constructor(){this.reset();}
    reset(){this.jaw=this.aperture=this.shape=0;}
    update(dt,open,shape) {
      const t=clamp(dt,0,.10);
      const follow=(x,y,tau)=>mix(x,y,-Math.expm1(-t/tau));
      this.shape=follow(this.shape,clamp(shape||0,-1,1),.028);
      this.aperture=follow(this.aperture,open,open>this.aperture ? .018:.024);
      // The chin trails the lips and has a shorter excursion on a wide vowel.
      const goal=this.aperture*(1-.23*Math.max(0,this.shape));
      this.jaw=follow(this.jaw,goal,goal>this.jaw ? .043:.058);
      if(this.aperture<.001)this.aperture=0;
      if(this.jaw<.001)this.jaw=0;
    }
  }

  // Register the three original drawings in artwork UV using the centres,
  // half-widths, main opening heights and corner heights from the importer.
  // The speaking contour interpolates even while a different drawing is
  // selected. At no point are two dark open-mouth outlines superimposed.
  function lips(rig,shape,open){
    const dst=shape<0?rig.o:rig.e;
    const t=Math.abs(shape);
    const [x,y,rx,ry,bend]=rig.a.map((v,i)=>mix(v,dst[i],t));
    return {x,y,rx,ry,bend,selected:t<.5?'a':shape<0?'o':'e',
            width:mix(.875,1.02,open),height:mix(.115,1.05,open)};
  }
  const api={Utterance,Articulation,sentenceCues,cueAt,phrases,lips};
  if(typeof module!=='undefined')module.exports=api;
  else window.AvatarSpeech=api;
})();
