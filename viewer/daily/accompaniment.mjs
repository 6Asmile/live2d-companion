import {mountVocalTrack} from './vocal-track.mjs';
// QQ supplies only a clock. A separate browser-local player handles imported vocals.
// Optional user timing marks are local and scoped to this attachment.
export function mediaTime(snapshot,elapsed){
  if(snapshot?.state!=='playing'||elapsed<0||elapsed>1800)return null;
  const {positionMs,ageMs,rate,durationMs}=snapshot;
  const t=positionMs+(ageMs+elapsed)*rate;
  return Number.isFinite(t)&&rate>0&&t>=0&&(!durationMs||t<durationMs)?t:null;
}
export function sampleCues(cues,t){
  let lo=0,hi=cues.length;
  while(lo<hi){
    const mid=(hi+lo)>>1;
    if(cues[mid].start<=t)lo=mid+1;else hi=mid;
  }
  const c=cues[lo-1];
  if(t==null||!c||t>=c.end)return {open:0,shape:0};
  // Blend only across shared boundaries. A real rest always closes the
  // mouth, and a closed consonant keeps its own central hold.
  const a=cues[lo-2],b=cues[lo];
  const blend=(from,to)=>{
    const span=Math.min(52,(from.end-from.start)*.38,(to.end-to.start)*.38);
    const x=Math.min(1,Math.max(0,.5+(t-to.start)/(2*span)));
    const k=x*x*(3-2*x);
    return {open:from.open+(to.open-from.open)*k,shape:from.shape+(to.shape-from.shape)*k};
  };
  const left=a?.end===c.start,right=b?.start===c.end;
  if(left&&t-c.start<Math.min(52,(c.end-c.start)*.38))return blend(a,c);
  if(right&&c.end-t<Math.min(52,(c.end-c.start)*.38))return blend(c,b);
  const k=Math.min(1,left?1:(t-c.start)/Math.min(55,(c.end-c.start)*.38),
    right?1:(c.end-t)/Math.min(80,(c.end-c.start)*.38));
  return {open:c.open*k,shape:c.shape};
}
export function timeline(data){
  if(!Array.isArray(data)||!data.length||data.length>12000)throw Error('invalid');
  let last=0;
  return data.map(({start,end,open=.55,shape=0})=>{
    if(![start,end,open,shape].every(Number.isFinite)||start<last||end<=start||end>86400000||
      open<0||open>1||Math.abs(shape)>1)throw Error('invalid');
    last=end;return {start,end,open,shape};
  });
}
const demo=timeline([
  {start:850,end:1100},{start:1140,end:1450,shape:-.33},{start:1600,end:2100,shape:.4},
  {start:2380,end:2640},{start:2800,end:3200,shape:-.45},{start:3550,end:4200,shape:.3},
  {start:5100,end:5450},{start:5660,end:6280,shape:-.5},{start:6530,end:7330,shape:.42}
]);
export function mountPlayer(){
  const $=id=>document.getElementById(id);
  const button=$('qq-follow'),note=$('qq-status'),file=$('qq-cues'),preview=$('qq-preview');
  const vocal=mountVocalTrack({release:()=>end('已切换到演唱'),poseAt:sampleCues,readCues:timeline});
  let epoch=0,clock=null,at=0,timer,controller,marks=[],testing=false,active=false;
  function clear(){
    ++epoch;clearTimeout(timer);controller?.abort();clock=null;active=testing=false;
    marks=[];file.value='';file.disabled=true;
    button.textContent='跟随进度';preview.textContent='无声试演';
    $('player-menu').classList.remove('following');
    if(window.avatar)window.avatar.playerPose=null;
  }
  function end(reason='已停止跟随'){
    clear();note.textContent=reason;
  }
  function update(){
    const playing=clock.state==='playing',status=playing?'跟随中':'已暂停';
    note.textContent=status+(marks.length?' · 使用本地口型标记':' · 仅动作，未载入口型');
    button.textContent='停止跟随';file.disabled=false;
    $('player-menu').classList.add('following');
  }
  async function poll(stamp){
    controller=new AbortController();
    try{
      const res=await fetch('/api/qq-timeline',{cache:'no-store',headers:{'X-Daily-Player':'timeline'},
        signal:AbortSignal.any([controller.signal,AbortSignal.timeout(5000)])});
      if(!res.ok)throw Error('connection');
      const next=await res.json();
      if(stamp!==epoch)return false;
      if(!['playing','paused'].includes(next.state)){
        end(next.state==='missing'?'未发现 QQ 音乐媒体会话，请在播放器中打开系统媒体控制':'暂时读不到播放进度');
        return false;
      }
      if(clock&&next.durationMs!==clock.durationMs){marks=[];file.value='';}
      const now=performance.now(),expected=mediaTime(clock,now-at),actual=mediaTime(next,0);
      // Keep small SMTC timestamp fluctuations out of the neck and lips.
      if(expected!==null&&actual!==null&&Math.abs(actual-expected)<95)next.positionMs+=(expected-actual)*.75;
      clock=next;at=now;active=true;update();
      timer=setTimeout(()=>poll(stamp),470);
      return true;
    }catch{
      if(stamp===epoch)end('无法读取播放器，跟随已停止');
      return false;
    }
  }
  async function follow(on,signal){
    if(!on){end();return true;}
    vocal.pause();
    if(signal?.aborted)return false;
    clear();
    const stamp=epoch;
    note.textContent='正在读取 QQ 音乐状态…';button.textContent='取消';
    const cancel=()=>{if(stamp===epoch)end();};
    signal?.addEventListener('abort',cancel,{once:true});
    try{return await poll(stamp);}
    finally{signal?.removeEventListener('abort',cancel);}
  }
  function manual(){
    window.dispatchEvent(new CustomEvent('avatar-manual-control',{detail:{scope:'player'}}));
  }
  button.onclick=()=>{manual();follow(!active&&button.textContent!=='取消');};
  preview.onclick=()=>{
    manual();
    if(testing){end('已停止试演');return;}
    vocal.pause();clear();testing=true;at=performance.now();
    note.textContent='8 秒无声试演 · 使用示例口型';preview.textContent='停止试演';
    $('player-menu').classList.add('following');
  };
  file.onchange=async()=>{
    const f=file.files[0],stamp=epoch;
    if(!active||!f)return;
    try{
      if(f.size>1000000)throw Error('size');
      const parsed=timeline(JSON.parse(await f.text()));
      if(stamp===epoch){marks=parsed;update();}
    }catch{if(stamp===epoch){marks=[];note.textContent='标记无效，请检查起止毫秒与重叠区间';}}
  };
  window.addEventListener('pagehide',()=>end());
  window.addEventListener('avatar-loaded',()=>{vocal.pause();end('仅跟随播放进度');});
  return {
    vocal,
    get state(){return clock?.state||'stopped';},follow,
    tick(v){
      if(vocal.tick(v))return;
      const elapsed=performance.now()-at;
      if(testing&&elapsed>=8000){end('试演结束');return;}
      const t=testing?elapsed:mediaTime(clock,elapsed);
      const can=t!==null&&v.stage?.daily&&!v.stage.quiet&&!v.stage.action&&!v.stage.performance?.cue&&
        !v.contact&&!v.motion?.name&&!v.pointer?.leftDown&&(!v.conversation||['idle','listening'].includes(v.conversation.state))&&
        !v.performancePlayer?.narration&&(!v.voice||v.voice.paused);
      if(!can){v.playerPose=null;return;}
      const bpm=Math.max(40,Math.min(220,Number($('qq-tempo').value)||90));
      const phase=t*bpm*Math.PI/30000,level=testing?Math.min(1,t/400,(8000-t)/480):1;
      const cues=testing?demo:marks;
      v.playerPose={...sampleCues(cues,t),marked:!!cues.length,phase,level};
    }
  };
}
