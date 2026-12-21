// 20 ms mono frames. Count input samples instead of wall time so the page can
// keep rendering independently. Preserve the onset when confirming speech.
export class PhraseDetector{
  constructor(waitMs=1800){
    this.hold=Math.round(Math.min(3400,Math.max(850,waitMs))/20);
    this.noise=.003;this.reset();
  }
  reset(){
    this.frames=[];this.consecutive=0;this.silent=0;this.speaking=false;this.voiced=0;
  }
  push(frame,playing=false){
    let power=0;
    for(const v of frame)power+=v*v;
    const rms=Math.sqrt(power/frame.length)/32768;
    const threshold=Math.max(this.speaking?.009:playing?.035:.015,
      Math.min(.055,this.noise*(this.speaking?2:3.5)));
    const loud=rms>threshold;
    this.frames.push(frame);
    if(!this.speaking){
      if(this.frames.length>20)this.frames.shift();
      if(!loud&&!playing)this.noise=.97*this.noise+.03*rms;
      this.consecutive=loud?this.consecutive+1:0;
      if(this.consecutive<(playing?8:5))return;
      this.speaking=true;this.voiced=this.consecutive;
      return {start:true};
    }
    if(loud)this.voiced++;
    this.silent=loud?0:this.silent+1;
    if(this.silent<this.hold&&this.frames.length<2950)return;
    const frames=this.frames.slice(0,this.frames.length-Math.max(0,this.silent-12));
    const valid=this.voiced>=12;
    this.reset();
    if(!valid)return {skip:true};
    const samples=new Int16Array(frames.length*320);
    frames.forEach((v,i)=>samples.set(v,i*320));
    return {samples};
  }
}
