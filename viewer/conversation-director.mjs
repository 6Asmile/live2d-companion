export const EMOTIONS = ['neutral', 'happy', 'caring', 'sad', 'curious', 'surprised', 'shy'];
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, Number.isFinite(n) ? n : lo));
const NEUTRAL = {eyeL:1,eyeR:1,brow:0,mouth:0,blush:.15,faceX:0,faceY:0,faceZ:0};
const MOODS = {
  neutral: NEUTRAL,
  happy:{eyeL:.9,eyeR:.9,brow:.36,mouth:0,blush:.42,faceX:1,faceY:1,faceZ:-2},
  caring:{eyeL:.87,eyeR:.87,brow:.36,mouth:0,blush:.22,faceX:0,faceY:-2,faceZ:2.5},
  sad:{eyeL:.8,eyeR:.8,brow:.45,mouth:0,blush:.16,faceX:-1,faceY:-3,faceZ:1},
  curious:{eyeL:1,eyeR:1,brow:.4,mouth:0,blush:.2,faceX:2,faceY:.5,faceZ:-3.5},
  surprised:{eyeL:1,eyeR:1,brow:.85,mouth:0,blush:.25,faceX:0,faceY:2,faceZ:1},
  shy:{eyeL:.87,eyeR:.9,brow:.25,mouth:0,blush:.83,faceX:3,faceY:-3.5,faceZ:-3.5},
};

export function poseFor(state, emotion='neutral', intensity=.5) {
  const mood=MOODS[emotion]||NEUTRAL, amount=clamp(intensity,.15,.85), pose={};
  for(const key of Object.keys(NEUTRAL))pose[key]=NEUTRAL[key]+(mood[key]-NEUTRAL[key])*amount;
  if(state==='thinking'){pose.eyeL=.89;pose.eyeR=.89;pose.faceZ=-2.3;pose.brow=.2;}
  if(state==='listening'){pose.faceX=0;pose.faceY=-1;pose.faceZ=1;pose.eyeL=.98;pose.eyeR=.98;}
  return pose;
}

export function normalizeSegments(input) {
  if(!Array.isArray(input))return [];
  return input.slice(0,6).filter(s=>s&&typeof s.text==='string'&&s.text.trim()).map(s=>({
    text:s.text.trim().slice(0,350),emotion:EMOTIONS.includes(s.emotion)?s.emotion:'neutral',
    gesture:['nod','tilt'].includes(s.gesture)?s.gesture:'none',intensity:clamp(Number(s.intensity??.5),.15,.85),
  }));
}

export class ConversationDirector {
  constructor(rig, clock=()=>performance.now()) {
    this.rig=rig;this.clock=clock;this.state='idle';this.emotion='neutral';this.intensity=.5;
    this.lastGesture=-Infinity;this.lastGestureName='';this.lastSame=-Infinity;this.settleAt=Infinity;
  }
  transition(state, emotion=this.emotion, intensity=this.intensity) {
    this.state=state;this.emotion=EMOTIONS.includes(emotion)?emotion:'neutral';this.intensity=clamp(intensity,.15,.85);
    this.rig.setConversation({state,emotion:this.emotion,intensity:this.intensity,pose:poseFor(state,this.emotion,this.intensity)});
    if(state!=='speaking')this.rig.setConversationMouth(0);
  }
  beginSegment(segment) {
    this.settleAt=Infinity;this.transition('speaking',segment.emotion,segment.intensity);
    const now=this.clock(), same=segment.gesture===this.lastGestureName;
    if(segment.gesture!=='none'&&now-this.lastGesture>=4500&&(!same||now-this.lastSame>=8000)) {
      this.rig.playConversationGesture(segment.gesture,segment.intensity);this.lastGesture=now;this.lastSame=now;this.lastGestureName=segment.gesture;
    }
  }
  mouth(value){if(this.state==='speaking')this.rig.setConversationMouth(clamp(Number(value),0,1));}
  finish(){this.transition('idle',this.emotion,this.intensity*.65);this.settleAt=this.clock()+3500;}
  tick(){if(this.clock()>=this.settleAt){this.settleAt=Infinity;this.transition('idle','neutral',.5);}}
  interrupt({release=false}={}) {
    this.settleAt=Infinity;this.transition('idle','neutral',.5);
    if(release)this.rig.setConversation(null);
  }
}
