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

// Extra offsets from the shared brow baseline. Positive tilt raises the
// inner end. Smile curves the corners without changing the audio envelope.
const DETAILS = {
  neutral:   [0, 0, 0, 0, 0, 0, 0],
  happy:     [.08, .08, -.18, -.18, .50, .50, .85],
  caring:    [.04, .05, .58, .58, -.09, -.09, .22],
  sad:       [-.08, -.08, .82, .82, -.38, -.38, -.72],
  curious:   [.50, -.29, -.40, .34, .74, .12, .09],
  surprised: [.14, .14, .08, .08, .86, .86, -.12],
  shy:       [-.22, .06, .41, .38, .18, .30, .47]
};
const CHANNELS=['browLiftL','browLiftR','browTiltL','browTiltR','browArchL','browArchR','smile'];

export function poseFor(state, emotion='neutral', intensity=.5) {
  const mood=MOODS[emotion]||NEUTRAL, amount=clamp(intensity,.15,.85), pose={};
  for(const key of Object.keys(NEUTRAL))pose[key]=NEUTRAL[key]+(mood[key]-NEUTRAL[key])*amount;
  const details=DETAILS[EMOTIONS.includes(emotion)?emotion:'neutral'];
  CHANNELS.forEach((key,i)=>{pose[key]=details[i]*amount;});
  if(state==='thinking'){pose.browLiftL=.23;pose.browArchR=.1;pose.eyeL=.89;pose.eyeR=.89;pose.faceZ=-2.3;pose.brow=.2;}
  if(state==='listening'){pose.faceX=0;pose.faceY=-1;pose.faceZ=1;pose.eyeL=.98;pose.eyeR=.98;}
  return pose;
}

export const GESTURES=Object.freeze(['nod','tilt','wave','peace','heart','thumb','ok','point','present','promise','salute','cheer','hand_to_heart','open_arms','thinking','braid','smile','stretch','bow','sleeve','breath','hip','shift','step','tap','forward','heel','knee','walk','backstep','ankle','shoe']);
export function normalizeSegments(input) {
  if(!Array.isArray(input))return [];
  return input.slice(0,6).filter(s=>s&&typeof s.text==='string'&&s.text.trim()).map(s=>({
    text:Array.from(s.text).slice(0,350).join(''),emotion:EMOTIONS.includes(s.emotion)?s.emotion:'neutral',
    gesture:GESTURES.includes(s.gesture)?s.gesture:'none',intensity:clamp(Number(s.intensity??.5),.15,.85),
  }));
}

export class ConversationDirector {
  constructor(rig, clock=()=>performance.now()) {
    this.rig=rig;this.clock=clock;this.state='idle';this.emotion='neutral';this.intensity=.5;
    this.lastGesture=-Infinity;this.lastGestureName='';this.lastSame=-Infinity;this.settleAt=Infinity;
  }
  transition(state, emotion=this.emotion, intensity=this.intensity) {
    this.settleAt=Infinity;
    this.state=state;this.emotion=EMOTIONS.includes(emotion)?emotion:'neutral';this.intensity=clamp(intensity,.15,.85);
    this.rig.setConversation({state,emotion:this.emotion,intensity:this.intensity,pose:poseFor(state,this.emotion,this.intensity)});
    if(state!=='speaking')this.rig.setConversationMouth(0);
  }
  beginSegment(segment) {
    this.settleAt=Infinity;this.transition('speaking',segment.emotion,segment.intensity);
    this.gesture(segment);
  }
  gesture(segment){
    const rig=this.rig;
    let name=segment.gesture;
    if(!segment.requested&&rig.stage?.daily){
      if(rig.stage.quiet)return false;
      // Conversational beats should fit the current lens without a dolly.
      if(rig.cameraMode==='portrait'&&!['none','tilt','nod'].includes(name))name='nod';
      else if(rig.cameraMode==='bust'&&['open_arms','stretch','cheer','point','step','walk'].includes(name)){
        name=this.lastGestureName==='hand_to_heart'?'nod':'hand_to_heart';
      }
    }
    segment={...segment,gesture:name};
    const now=this.clock(), same=segment.gesture===this.lastGestureName;
    const answerBeat=segment.clock&&!same&&['nod','tilt'].includes(segment.gesture)
      &&!['nod','tilt'].includes(this.lastGestureName);
    const afterHead=segment.live&&!same&&['nod','tilt'].includes(this.lastGestureName)
      &&!['nod','tilt'].includes(segment.gesture);
    const gap=afterHead?730:answerBeat?1450:segment.live?2700:4500;
    const ready=now-this.lastGesture>=gap&&(!same||now-this.lastSame>=(segment.live?5200:8000));
    if(GESTURES.includes(segment.gesture)&&(segment.requested||ready)) {
      const seconds=segment.duration??Math.max(.9,(segment.text?.length||18)*.06);
      if(this.rig.playConversationGesture(segment.gesture,segment.intensity,clamp(seconds*.88,.66,1.4),
        segment.emphasisDelay||0,segment.clock)===false)return false;
      this.lastGesture=now;this.lastSame=now;this.lastGestureName=segment.gesture;
      return true;
    }
    return false;
  }
  mouth(value,shape=0,pulse=null){
    if(this.state==='speaking')this.rig.setConversationMouth(clamp(Number(value),0,1),
      Number.isFinite(shape)?clamp(shape,-1,1):0,pulse);
  }
  finish(){this.transition('idle',this.emotion,this.intensity*.65);this.settleAt=this.clock()+3500;}
  tick(){if(this.clock()>=this.settleAt){this.settleAt=Infinity;this.transition('idle','neutral',.5);}}
  interrupt({release=false}={}) {
    if (!release) {
      this.transition('idle','neutral',.5);
      return;
    }
    // Avoid transitioning through a fresh pose on every slider input. It
    // would take all manual axes back from the user before setting one axis.
    this.settleAt=Infinity;
    this.state='idle';
    this.emotion='neutral';
    this.intensity=.5;
    this.rig.setConversationMouth(0);
    this.rig.setConversation(null);
  }
}
