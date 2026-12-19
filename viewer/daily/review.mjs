// A bounded, optional in-memory copy of the remote reply. No microphone
// connection, localStorage, server upload, or audio processing on the UI thread.
const $=id=>document.getElementById(id);
const modules=new WeakMap();
export class ReplyReview{
  constructor(){
    this.clear();
    $('keep-reply').onchange=()=>this.clear();
    $('review-play').onclick=()=>this.play();
    $('review-remove').onclick=()=>this.clear();
    window.addEventListener('pagehide',()=>this.clear());
  }
  clear(){
    this.close();
    this.player?.stop();this.player=null;
    this.samples=null;this.count=0;this.words=[];this.context=null;
    $('review-card').hidden=true;$('review-words').textContent='';
    $('review-play').textContent='回听回复';
  }
  async start(source,context){
    this.clear();
    if(!$('keep-reply').checked)return;
    this.source=source;
    try{
      if(!modules.has(context))
        modules.set(context,context.audioWorklet.addModule(new URL('./review-worklet.js',import.meta.url)));
      await modules.get(context);
      if(this.source!==source)return;
      this.context=context;
      this.samples=new Float32Array(30*context.sampleRate);
      const node=this.node=new AudioWorkletNode(context,'reply-samples');
      node.port.onmessage=({data})=>{
        if(this.node!==node)return;
        const pos=this.count%this.samples.length,n=Math.min(data.length,this.samples.length-pos);
        this.samples.set(data.subarray(0,n),pos);
        if(n<data.length)this.samples.set(data.subarray(n),0);
        this.count+=data.length;
      };
      source.connect(node);node.connect(context.destination);
    }catch{
      this.clear();$('daily-voice-note').textContent='本机无法回听，通话仍可继续。';
    }
  }
  caption(delta){
    if(!this.node)return;
    this.words.push({at:this.count,delta});
    while(this.words[0]?.at<this.count-this.samples.length)this.words.shift();
  }
  close(){
    this.source=null;
    if(this.node){
      this.node.port.close();this.node.disconnect();this.node=null;
    }
    if(!this.samples||!this.count)return;
    $('review-words').textContent=this.words.filter(w=>w.at>=this.count-this.samples.length).map(w=>w.delta).join('').trim();
    $('review-card').hidden=!$('review-words').textContent;
  }
  async play(){
    if(this.player){this.player.stop();return;}
    const ctx=this.context;
    if(!ctx||!this.samples)return;
    await ctx.resume();
    if(ctx!==this.context||!this.samples)return;
    const n=Math.min(this.count,this.samples.length),pos=(this.count-n)%this.samples.length;
    const buf=ctx.createBuffer(1,n,ctx.sampleRate);
    buf.copyToChannel(this.samples.subarray(pos,pos+n),0);
    if(pos+n>this.samples.length)buf.copyToChannel(this.samples.subarray(0,pos),0,n-pos);
    const player=this.player=ctx.createBufferSource();player.buffer=buf;
    player.connect(ctx.destination);player.start();
    $('review-play').textContent='停止回听';
    player.onended=()=>{player.disconnect();if(this.player===player){this.player=null;$('review-play').textContent='回听回复';}};
  }
}
