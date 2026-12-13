/* Deterministic WebGL captures for review. No pre-rendered media enters the viewer. */
async (input)=>{
  const v=avatar,s=v.stage,p=v.performancePlayer,c=v.canvas;
  const {fps,track,speed,mode}=input,W=1280,H=960;
  v.loop=()=>{};v.pointer.active=false;v.hoverAge=Infinity;
  const score=AsunaScore.tracks[track];
  const board=document.createElement('canvas');board.width=W;board.height=H;
  const g=board.getContext('2d',{alpha:false});
  Object.assign(c.style,{width:W+'px',height:H+'px'});
  v.resize();
  const scene=mode==='dance',clips=['wave','present','hand_to_heart','open_arms'];
  const tags=['挥手','摊掌','抚心','张开双臂'];
  let dt=1/fps,clock=0,highlight=0,finish=0,sec=0,beat=0,time=0,caption='',segment='',id=-1,st;
  const font=' "Microsoft YaHei", "PingFang SC", sans-serif';
  function text(msg,x,y,size,color,weight=500,align='left'){
    g.fillStyle=color;g.font=weight+' '+size+'px'+font;g.textAlign=align;g.textBaseline='middle';g.fillText(msg,x,y);
  }
  const camera=(zoom,y)=>{
    const preset={zoom,y,x:0};Object.assign(v.cam,preset);Object.assign(v.camTarget,preset);
  };
  let duration=0;
  v.time=0;v.blink.timer=1.36;v.blink.active=false;
  if(scene){
    const select=document.getElementById('stage-speed');
    select.value=Array.from(select.options).find(opt=>Number(opt.value)===speed).value;
    await p.play(track);
    if(!p.active||p.rate!==speed)throw Error('Audio preparation or playback speed failed');
    p.clearAudio();p.status='playing';
    p.now=()=>p.source(clock);
    duration=p.wall(p.duration);
    camera(.471,.207);
    s.danceWeight=0;
  }else{
    v.applyCameraMode('bust',true);
    // Keep the original upper-body proportions across all four gestures.
    camera(.940,-.100);
    duration=10.70/speed;
  }
  const warm=scene?0:12;
  for(let i=0;i<warm;i++)v.updateSimulation(dt);
  const fan=scene&&track===1;
  const background=document.createElement('canvas');
  background.width=W;background.height=H;
  const bg=background.getContext('2d');
  const grad=bg.createRadialGradient(W*.5,H*.25,70,W*.5,H*.47,H*.92);
  grad.addColorStop(0,fan?'#3d2137':scene?'#222443':'#2a1f32');
  grad.addColorStop(.54,fan?'#231929':scene?'#151326':'#17111e');
  grad.addColorStop(1,'#09070f');
  bg.fillStyle=grad;bg.fillRect(0,0,W,H);
  if(scene){
    bg.save();bg.translate(W/2,H*.835);bg.scale(1,.13);
    const floor=bg.createRadialGradient(0,0,8,0,0,490);
    floor.addColorStop(0,fan?'#d77f993b':'#bba9fb36');floor.addColorStop(1,'#a4a7ff00');
    bg.fillStyle=floor;bg.fillRect(-560,-580,1120,1160);bg.restore();
  }
  const tint=fan?'#ffc8b9':'#dec8ff';
  window.videoFrame=(frame,quality=.94)=>{
    clock=frame/fps;
    if(scene){
      if(clock>=duration){if(p.busy)p.stop();camera(.471,.207);}
      time=p.source(Math.min(clock,duration-.001));beat=p.tempo.beat(time-p.intro);
      segment=time<p.intro?'开场':time>=p.outro?'谢幕':score.phrases[Math.min(7,Math.floor(beat/8))].name;
    }else{
      const t=clock*speed,edges=[0,2.44,4.98,7.66,10.70];
      const k=edges.findLastIndex(x=>x<=t);
      if(k!==id&&k<4){id=k;s.gesture(clips[k]);}
      beat=8*id+8*(t-edges[id])/(edges[id+1]-edges[id]);
      segment=tags[id];
    }
    for(let n=0;n<2;n++)st=v.updateSimulation(dt*(scene?1:speed)/2);
    v.render(st);
    g.drawImage(background,0,0);g.drawImage(c,0,0,W,H);
    const mark=scene?score.theme:'日常手势';
    const sub=scene?score.title+'  ·  '+score.bpm*speed+' BPM':'肘腕联动与指形';
    text(mark,49,57,29,'#f9f2fb',650);
    text(sub,50,96,17,tint);
    text(speed===1?'原速':'半速',W-50,57,21,tint,500,'right');
    if(scene){
      if(p.narration)caption=p.voices[time<p.intro?0:1].line;
      else caption='';
      if(caption)text(caption,W/2,H-103,24,'#fff5fa',500,'center');
    }
    const top=H-73;
    if(!scene){
      const bar=g.createLinearGradient(0,H-150,0,H);
      bar.addColorStop(0,'#110e1800');bar.addColorStop(1,'#100c19ec');
      g.fillStyle=bar;g.fillRect(0,H-150,W,150);
    }
    const count=Math.min(scene?64:32,Math.floor(beat)+1);
    text(segment,50,top,21,'#fff6fe',600);
    text(scene?count+' / 64 拍':(id+1)+' / 4',W-50,top,18,'#e7d9f1',500,'right');
    const span=(W-100)/8;
    for(let i=0;i<8;i++){
      const x=50+i*span;
      const amount=Math.min(1,Math.max(0,beat/(scene?8:4)-i));
      g.fillStyle='#ffffff29';g.fillRect(x,top+29,span-6,4);
      g.fillStyle=tint;g.fillRect(x,top+29,(span-6)*amount,4);
    }
    return board.toDataURL('image/jpeg',quality).split(',')[1];
  };
  return {duration,fps,frames:Math.ceil(duration*fps)};
}
