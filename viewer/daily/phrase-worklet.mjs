import {PhraseDetector} from './phrase-detector.mjs';
class CharacterInput extends AudioWorkletProcessor{
  constructor(options){
    super();
    this.segment=new PhraseDetector(options.processorOptions.wait);
    this.frame=new Int16Array(320);this.offset=0;
    this.port.onmessage=({data})=>{this.playing=!!data.playing;};
  }
  process(inputs){
    const mono=inputs[0]?.[0];
    if(!mono)return true;
    if(!this.ready){this.ready=true;this.port.postMessage({ready:true});}
    for(const v of mono){
      this.frame[this.offset++]=Math.max(-32768,Math.min(32767,Math.round(32768*v)));
      if(this.offset===320){
        const event=this.segment.push(this.frame,this.playing);
        if(event)this.port.postMessage(event,event.samples?[event.samples.buffer]:[]);
        this.frame=new Int16Array(320);this.offset=0;
      }
    }
    return true;
  }
}
registerProcessor('daily-phrase-input',CharacterInput);
