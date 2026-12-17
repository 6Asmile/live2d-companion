import test from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {SpeechTrack,syllables} from '../viewer/daily/speech-track.mjs';
import {Playback,audibleTime} from '../viewer/daily/speaker.mjs';
import {SpeechPulse,SpokenTurn} from '../viewer/daily/speech-performance.mjs';
import {appendCaption} from '../viewer/daily/capture.mjs';
import {liveExpression,liveGesture} from '../viewer/daily/voice.mjs';
import {ConversationDirector} from '../viewer/conversation-director.mjs';

// Constant test signals exercise the analyser. They never reach a speaker.
const block=(s,amp=.18)=>Float32Array.from({length:Math.round(24000*s)},
  (_,i)=>amp*Math.sin(2*Math.PI*480*i/24000));
const line=(text,emotion,gesture)=>({text,emotion,gesture,intensity:.64});
function director(){
  const rig={mouths:[],poses:[],gestures:[],
    setConversationMouth(...args){this.mouths.push(args);},
    setConversation(state){this.poses.push(state);},
    playConversationGesture(...args){this.gestures.push(args);}
  };
  return new ConversationDirector(rig,()=>7500);
}
test('Mandarin hints distinguish initial lip closures and vowel colour without opening silence',()=>{
  const [m,b,p,aa,o,i]=syllables('妈爸泡，啊哦咿！');
  assert.ok(m.closed&&b.closed&&p.closed&&!i.closed);
  assert.ok(aa.form[0]===0&&o.form[0]<-.7&&i.form[0]>.7);
  const silent=new SpeechTrack('真的吗？');
  silent.append(block(.4,0));silent.seal();
  assert.equal(silent.onset,Infinity);
  assert.deepEqual(silent.sample(.12),{open:0,shape:0});
});
test('a split in a consonant or a final partial frame leaves the sample positions intact',()=>{
  const a=new SpeechTrack('你好！'),b=new SpeechTrack('你好！');
  const raw=block(.436);
  a.append(raw);
  assert.ok(a.sample(.032).shape>.36);
  for(let i=0;i<raw.length;i+=311)b.append(raw.subarray(i,i+311));
  a.seal();b.seal();
  assert.equal(b.count,raw.length);assert.deepEqual(a.rows,b.rows);
  assert.deepEqual(a.spans,b.spans);
  assert.ok(a.sample(.001).open>0&&a.sample(.45).open===0);
});
test('matching punctuation globally prevents an elongated ending shifting the preceding vowel',()=>{
  const a=new SpeechTrack('妈妈，爸爸，泡泡。啊，哦，咿。');
  const spans=[[.01,.46],[.68,1.01],[1.38,1.79],[2.22,2.47],[2.72,2.97],[3.28,3.52]];
  let t=0;
  for(const [start,end] of spans){
    a.append(block(start-t,0));a.append(block(end-start));t=end;
  }
  a.seal();
  assert.equal(a.spans.length,9);
  assert.ok(Math.abs(a.sample(2.35).shape)<.25);
  assert.ok(a.sample(2.81).shape<-.6);
  assert.ok(a.sample(3.39).shape>.55);
  for(const t of [.58,1.26,2,2.6,3.1])assert.equal(a.sample(t).open,0);
});
test('A WAV uses the real envelope and pauses. Amplitude cannot change the text emotion',()=>{
  const frames=[...Array(10).fill(0),...Array(12).fill(.9),...Array(20).fill(0),...Array(20).fill(.6)];
  const track=new SpeechTrack('哦，咿。',frames,50);
  assert.equal(track.onset,.2);
  assert.ok(track.sample(.32).shape<-.6&&track.sample(.93).shape>.6);
  assert.equal(track.sample(.60).open,0);
  assert.equal(track.sample(1.32).open,0);
});
test('media clock uses the output timestamp or latency and cannot jump ahead of the graph',()=>{
  assert.equal(audibleTime({currentTime:2,getOutputTimestamp:()=>({contextTime:1.94,performanceTime:100})},110),1.95);
  assert.equal(audibleTime({currentTime:2,outputLatency:.02,getOutputTimestamp:()=>({contextTime:0})},110),1.98);
  assert.equal(audibleTime({currentTime:0,outputLatency:.04}),0);
});
test('queued packets, a network stall and a new sentence all use playback time',()=>{
  const lines=[line('好','happy','wave'),line('慢慢说','caring','nod')];
  const play=new Playback(lines),d=director(),shown=[];
  const turn=new SpokenTurn(d,lines,i=>shown.push(i));
  play.add(0,block(.20,0),5);
  play.add(0,block(.30),5.2);
  play.add(0,block(.34),6.2);play.tracks[0].seal();
  play.add(1,block(.16,0),6.54);play.add(1,block(.64),6.7);play.tracks[1].seal();
  assert.equal(play.at(4.95),null);
  turn.frame(play.at(5.16));assert.deepEqual(shown,[]);
  turn.frame(play.at(5.25));assert.deepEqual(shown,[0]);
  assert.equal(d.rig.gestures.length,1);assert.equal(d.emotion,'happy');
  assert.ok(d.rig.mouths.at(-1)[0]>.1);
  turn.frame(play.at(5.57));const time=turn.clock.time;
  turn.frame(play.at(6.1));assert.equal(turn.clock.time,time);
  assert.ok(!turn.clock.ended);assert.equal(d.rig.mouths.at(-1)[0],0);
  turn.frame(play.at(6.36));assert.ok(turn.clock.time>time&&turn.clock.time<time+.18);
  const firstClock=turn.clock;
  turn.frame(play.at(6.58));assert.deepEqual(shown,[0]);assert.ok(firstClock.ended);
  for(let i=0;i<5;i++)turn.frame(play.at(6.84+i*.01));
  assert.deepEqual(shown,[0,1]);assert.equal(d.emotion,'caring');
  assert.equal(d.rig.gestures.length,1);
  turn.close();assert.equal(d.rig.mouths.at(-1)[0],0);
  turn.frame(play.at(7.02));assert.equal(d.rig.mouths.at(-1)[0],0);
});
test('speech accents have a refractory period and do not accumulate while paused',()=>{
  for(const hz of [30,60,165]){
    const pulse=new SpeechPulse(),hits=new Set();
    for(let i=0;i<2*hz;i++){
      const t=i/hz;
      pulse.step(t,t<.78||t>1.10?.88:0);if(pulse.beat>.15)hits.add(pulse.last);
      assert.ok(Number.isFinite(pulse.beat)&&pulse.beat<=1);
    }
    const b=pulse.time;pulse.step(0,.99);assert.equal(pulse.time,b);
    assert.equal(hits.size,2);
  }
});
test('an old network response cannot revive speech after a user interrupt',()=>{
  const d=director(),turn=new SpokenTurn(d,[line('你好','happy','wave')],()=>assert.fail());
  turn.close();d.interrupt({release:true});
  turn.frame({index:0,t:.5,active:true,pose:{shape:.8,open:1}});
  assert.equal(d.state,'idle');assert.equal(d.rig.gestures.length,0);
});
test('draft and incoming caption cues agree with plain-text and demo fallback',()=>{
  const cases=JSON.parse(readFileSync(new URL('voice-phrases.json',import.meta.url),'utf8'));
  for(const [text,mood] of cases)assert.equal(liveExpression(text,true),mood,text);
});
test('duplex Live packets stay in separate speaker bubbles even when interleaved',()=>{
  const s={},bubbles=[];
  function delta(input,ms,delta){
    const msg={type:'session.'+(input?'input':'output')+'_transcript.delta',delta,start_ms:ms,end_ms:ms+200};
    return appendCaption(s,msg,(textContent,me)=>{
      const b={textContent,isConnected:true,me};bubbles.push(b);return b;
    });
  }
  assert.equal(delta(true,2000,' 你好').fresh,true);
  delta(false,2000,' 你好');delta(true,2200,'呀');delta(false,2200,',');
  delta(true,2600,',很');delta(true,3000,'高兴');delta(false,3000,' 很高');
  delta(true,3200,'见到');const x=delta(false,3200,'兴见');
  delta(true,3400,'你');delta(false,3400,'到你。');
  assert.equal(bubbles.length,2);assert.ok(!x.fresh);
  assert.equal(bubbles[0].textContent,'你好呀,很高兴见到你');
  assert.equal(bubbles[1].textContent,'你好, 很高兴见到你。');
  assert.equal(liveExpression(x.text),'happy');
  assert.equal(liveGesture(x.text,'happy'),'wave');
  assert.equal(delta(false,5500,'今天怎么样？').fresh,true);
  assert.equal(bubbles.length,3);
  assert.equal(liveGesture('别着急，慢慢说','caring'),'nod');
  assert.equal(liveExpression('我没有很开心。'),'neutral');
  assert.equal(liveExpression('其实不是太开心。',true),'caring');
  assert.equal(liveExpression('今天不是很高兴。'),'sad');
  assert.equal(liveExpression('其实不是不高兴。'),'neutral');
});
