const key='daily.dictation';
export function dictationMode(){
  try{return localStorage.getItem(key)==='local'?'local':'cloud';}
  catch{return 'cloud';}
}
export function saveDictation(mode){
  if(mode===dictationMode())return;
  try{localStorage.setItem(key,mode);}
  catch{throw Error('浏览器未允许保存听写方式，请检查站点权限。');}
}
export async function localPCM(blob){
  const ctx=new OfflineAudioContext(1,1,16000);
  const audio=await ctx.decodeAudioData(await blob.arrayBuffer());
  if(!audio.length||audio.duration>61)throw Error('请录制一分钟以内的语音。');
  const channels=Array.from({length:audio.numberOfChannels},(_,n)=>audio.getChannelData(n));
  const data=new DataView(new ArrayBuffer(audio.length*2));
  for(let i=0;i<audio.length;i++){
    let sum=0;
    for(const c of channels)sum+=c[i];
    const sample=Math.round(32768*sum/channels.length);
    data.setInt16(i*2,Math.min(32767,Math.max(-32768,sample)),true);
  }
  return new Blob([data.buffer],{type:'audio/pcm'});
}
