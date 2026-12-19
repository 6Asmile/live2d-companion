/* Playback-relative speech. Seconds always refer to decoded samples, never
 * elapsed fetch time. The text only steers vowel shape, never creates sound. */
import {classes} from './mandarin.mjs';

const clamp=(x,lo=0,hi=1)=>Math.min(hi,Math.max(lo,x));
const mix=(x,y,k)=>x+(y-x)*k;
const saturate=x=>{const t=clamp(x);return t*t*(3-2*t);};
const fps=100, stride=240;
const shapes=[
  [0,0],[.02,-.72],[.02,.69],[.28,.28],[.34,.88],[.94,.91],
  [.39,0],[.78,.54],[.36,-.55],[.39,-.85],[-.92,-.94],
  [-.56,.02],[-.63,.79],[-.65,-.44],[-.66,-.64],[.50,.48]
];
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef';
export function syllables(text){
  const units=[];
  for(const ch of text||''){
    if(/[，。、！…？：；,:;!?.\n]/u.test(ch)){
      if(units.length)units.at(-1).pause=true;
      continue;
    }
    if(!/[\p{L}\p{N}]/u.test(ch))continue;
    const id=ch.codePointAt(0)-0x4e00;
    const key=id>=0&&id<classes.length?alphabet.indexOf(classes[id]):-1;
    const form=key<0?null:shapes[key%16];
    const weight=/[a-z]/i.test(ch)?.43:1;
    units.push({form,weight,closed:key>=16||/[bmp]/i.test(ch),pause:false});
  }
  return units;
}

// A long final syllable can move the nearest pause one clause too far.
// Match all punctuation to the measured gaps in order, allowing a missing
// or extra break on either side without shifting every later syllable.
function matchBreaks(units,weights,breaks,sound,total){
  const splits=[];
  units.forEach((u,i)=>{if(u.pause&&i<units.length-1)splits.push(i+1);});
  const result=new Map();
  if(!breaks.length||!splits.length)return result;
  const cols=breaks.length+1;
  const table=new Float32Array((splits.length+1)*cols),choice=new Uint8Array(table.length);
  for(let i=1;i<=splits.length;i++){
    const textAt=weights[splits[i-1]]/weights.at(-1);
    for(let j=1;j<cols;j++){
      const k=i*cols+j,gap=breaks[j-1];
      const diff=Math.abs(sound[gap.start]/total-textAt);
      const pair=table[k-cols-1]+1-3.65*diff;
      const skipText=table[k-cols],skipSound=table[k-1];
      if(pair>Math.max(skipText,skipSound)){table[k]=pair;choice[k]=2;}
      else if(skipSound>skipText){table[k]=skipSound;choice[k]=1;}
      else table[k]=skipText;
    }
  }
  let i=splits.length,j=cols-1;
  while(i&&j){
    const pick=choice[i*cols+j];
    if(pick===2)result.set(splits[--i],breaks[--j]);
    else if(pick===1)j--;
    else i--;
  }
  return result;
}

// Interpolate through voiced time, skipping long silent gaps.
// Local minima let a bilabial close near its consonant without inventing a
// silent frame halfway through a strong vowel.
function align(units,rows,rate,first,last){
  if(!units.length||first<0||last-first<2)return [];
  const breaks=[],weights=[0],sound=new Float32Array(last+2);
  let quiet=-1;
  for(const unit of units)weights.push(weights.at(-1)+unit.weight);
  for(let i=first;i<=last;i++){
    const level=rows[i].open;
    sound[i+1]=sound[i]+(level<.045?.08:.88+.12*level);
    if(level<.045){if(quiet<0)quiet=i;}
    else if(quiet>=0){
      if(i-quiet>=.10*rate)breaks.push({start:quiet,end:i});
      quiet=-1;
    }
  }
  const spans=[],matches=matchBreaks(units,weights,breaks,sound,sound[last+1]);
  let base=0,from=first;
  for(let i=1;i<=units.length;i++){
    if(i!==units.length&&!matches.has(i))continue;
    const gap=matches.get(i),stop=gap?.start??last+1,resume=gap?.end??stop;
    let cursor=from;
    for(let j=base;j<i;j++){
      const ratio=(weights[j+1]-weights[base])/(weights[i]-weights[base]);
      const ideal=mix(sound[from],sound[stop],ratio);
      let end=cursor;
      while(end<stop&&sound[end]<ideal)end++;
      if(j<i-1){
        const radius=Math.min(.059*rate,.32*(stop-from)/(i-base)),goal=end;
        let least=Infinity;
        for(let k=Math.max(cursor+1,Math.ceil(goal-radius));k<=Math.min(stop-1,goal+radius);k++){
          const score=rows[k].open+.56*((k-goal)/radius)**2;
          if(score<least){least=score;end=k;}
        }
      }else end=stop;
      if(end>cursor)spans.push({start:cursor/rate,end:end/rate,...units[j]});
      cursor=end;
    }
    from=resume;base=i;
  }
  return spans;
}

// Estimate vowel colour from frequency bands. Magnitudes, not a transcript,
// also work on live remote audio. Reject hiss as evidence of an open vowel.
function colour(bass,mid,bright,hiss){
  const weight=bass+mid+bright+1e-6;
  const spread=bright/weight,center=mid/weight;
  const air=hiss/(weight+hiss+1e-6);
  const narrow=saturate((spread-.08)/.26);
  const rounded=saturate((.105-spread)/.078)*saturate((.57-center)/.36);
  return {shape:clamp(narrow*.94-rounded*.9,-1,1),air};
}
export function spectrum(bins,hz){
  let bass=0,mid=0,bright=0,hiss=0;
  for(let i=1;i<bins.length&&i*hz<6000;i++){
    const f=i*hz,a=Math.max(0,bins[i]-32)**2;
    if(f<600)bass+=a;else if(f<1500)mid+=a;
    else if(f<3400)bright+=a;else hiss+=a;
  }
  return colour(bass,mid,bright,hiss);
}

// Ten milliseconds of mono PCM at 24 kHz. A bank of Goertzel filters is
// evaluated once when the block arrives, never per drawing or per sub-step.
const weights=Array.from({length:stride},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/(stride-1)));
const bins=[2,3,4,5,6,7,8,9,10,11,12,13,14,16,18,20,22,24,26,28,30,32,36,40,44,48,52,56]
  .map(f=>[f,2*Math.cos(2*Math.PI*f/stride)]);
function analyse(x,n){
  let sum=0,bias=0;
  for(let i=0;i<n;i++)bias+=x[i];
  for(let i=0;i<n;i++){
    const value=x[i]-bias/n;
    sum+=value*value;
    x[i]=value*weights[i];
  }
  const rms=Math.sqrt(sum/n);
  if(rms<.005)return {open:0,shape:0};
  let bass=0,mid=0,bright=0,hiss=0;
  for(const [f,a] of bins){
    let v=0,w=0;
    for(let j=0;j<n;j++){
      const s=x[j]+a*v-w;w=v;v=s;
    }
    const mag=Math.sqrt(Math.max(0,v*v+w*w-a*w*v));
    if(f<6)bass+=mag;else if(f<15)mid+=mag;
    else if(f<34)bright+=mag*1.5;else hiss+=mag;
  }
  const {shape,air}=colour(bass,mid,bright,hiss);
  const open=clamp((rms-.005)*7.55)**.79*(1-.68*saturate((air-.33)/.48));
  return {open,shape};
}

export class SpeechTrack{
  constructor(text,frames=null,rate=50){
    this.units=syllables(text);
    this.rate=frames?rate:fps;
    this.rows=[];this.spans=[];
    this.chunk=new Float32Array(stride);
    this.pending=this.count=0;
    this.first=this.last=-1;
    this.sealed=false;
    if(frames){
      for(const v of frames)this.push({open:clamp(Number(v)||0),shape:0});
      this.seal();
    }
  }
  get onset(){return this.first<0?Infinity:this.first/this.rate;}
  get length(){return this.rows.length/this.rate;}
  push(row){
    const i=this.rows.length;
    this.rows.push(row);
    if(row.open>.055){
      if(this.first<0)this.first=i;
      this.last=i;
    }
  }
  append(data){
    if(this.sealed)throw Error('配音分段已经结束。');
    const waiting=this.first<0;
    this.count+=data.length;
    let i=0;
    while(i<data.length){
      const n=Math.min(stride-this.pending,data.length-i);
      this.chunk.set(data.subarray(i,i+n),this.pending);
      this.pending+=n;i+=n;
      if(this.pending===stride){
        this.push(analyse(this.chunk,stride));this.pending=0;
      }
    }
    // While the rest of the line is still in flight, only the beginning
    // has a reliable anchor. Give the initial consonant and vowel their
    // shape immediately. Do not assume a speaking rate for a long reply.
    if(waiting&&this.first>=0){
      let t=this.onset;
      for(const unit of this.units.slice(0,3)){
        const end=t+.172*unit.weight;
        this.spans.push({...unit,start:t,end});
        if(unit.pause)break;
        t=end;
      }
    }
  }
  seal(){
    if(this.sealed)return;
    if(this.pending)this.push(analyse(this.chunk,this.pending));
    this.pending=0;this.sealed=true;
    const final=align(this.units,this.rows,this.rate,this.first,this.last);
    // Alignment can arrive while the mouth is already moving. Keep closed
    // consonants and the old vowel shape at the audible boundary.
    const cut=this.played||0;
    this.spans=cut>0?[...this.spans.filter(s=>s.start<=cut),...final.filter(s=>s.start>cut)]:final;
    this.units=[];
  }
  // Anchor a gesture to a real stressed sound. Favour a nearby peak that
  // leaves time to lift the hand, rather than chasing every syllable.
  emphasis(){
    const first=this.first;
    if(first<0)return 0;
    let best=first,top=0;
    for(let i=first;i<Math.min(this.rows.length,first+1.19*this.rate);i++){
      const t=(i-first)/this.rate;
      const value=this.rows[i].open*(.5+.5*saturate(t/.42))*(1-.25*t);
      if(value>top){best=i;top=value;}
    }
    return (best-first)/this.rate;
  }
  sample(time){
    const zero={open:0,shape:0};
    const at=time*this.rate;
    if(!(at>=0&&at<this.rows.length))return zero;
    const i=Math.floor(at),frame=this.rows[i];
    const before=this.rows[i-1]||frame,after=this.rows[i+1]||frame;
    let open=frame.open*.63+before.open*.14+after.open*.23;
    if(open<.022)return zero;
    let shape=.46*frame.shape+.28*before.shape+.26*after.shape;
    // Without a complete phrase, keep using the arriving acoustic shape.
    const span=this.spans.find(s=>time>=s.start&&time<s.end);
    if(span){
      const t=(time-span.start)/(span.end-span.start);
      if(span.form){
        const target=mix(span.form[0],span.form[1],saturate((t-.36)/.53));
        shape=mix(shape,target,this.sealed ? .83 : .74);
      }
      if(span.closed&&t<.29){
        const closure=saturate((t-.08)/.21);
        open*=mix(.15,1,closure);
      }
    }
    // Keep a clearly visible round/smile outline even during emphasis.
    open*=1-.21*Math.abs(shape);
    return {open,shape};
  }
}
