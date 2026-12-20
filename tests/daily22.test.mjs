import test from 'node:test';
import assert from 'node:assert/strict';
import {TurnGate} from '../viewer/daily/turn-worklet.mjs';
import {PlayoutHealth} from '../viewer/daily/rtc-health.mjs';
import {Affect} from '../viewer/daily/affect.mjs';
import {LiveCaptions} from '../viewer/daily/live-captions.mjs';

function line(rate){
  const events=[],received=[],out=[],block=new Float32Array(128);
  const notify=(name,delay,id)=>events.push({name,time:gate.time*1000/rate,id});
  const gate=new TurnGate(rate,1800,notify,notify);
  function feed(ms,voice,audio){
    const m=new Float32Array(128).fill(voice),s=new Float32Array(128);
    for(let i=0;i<Math.round(ms*rate/128000);i++){
      s.fill(audio?(1+i%20)/32:0);
      if(s[0])received.push(s[0]);
      gate.step(s,m,block);
      if(block[0])out.push(block[0]);
    }
  }
  return {gate,events,out,received,feed};
}
for(const rate of [16000,44100,48000]){
  test('the 1.8s quiet period begins after a long utterance at '+rate,()=>{
    const {feed,out,received,events}=line(rate);
    feed(5200,.08);feed(1700,0,true);
    assert.equal(out.length,0);
    feed(300,0,true);feed(2600,0);
    assert.deepEqual(out,received);
    const release=events.find(e=>e.name==='release').time;
    assert.ok(Math.abs(release-7000)<10,release);
  });
  test('repeated clicks near the queue limit preserve all audio in order at '+rate,()=>{
    const {feed,out,received,events}=line(rate);
    feed(400,0,true);
    for(let i=0;i<12;i++){feed(80,.1,true);feed(410,0,true);}
    feed(5000,0);
    assert.deepEqual(out,received);
    assert.ok(events.some(e=>e.name==='continued'));
    assert.equal(events.filter(e=>e.name==='hold').length,0);
  });
  test('actual speech can also interrupt a full queue at '+rate,()=>{
    const {feed,gate,events}=line(rate);
    feed(400,0,true);
    for(let i=0;i<12;i++){feed(80,.1,true);feed(410,0,true);}
    feed(390,.1,true);
    assert.ok(gate.listening);
    assert.equal(gate.size,0);
    assert.equal(events.filter(e=>e.name==='hold').length,1);
  });
}

test('receiver responds to sustained loss, ignores silent samples, then recovers slowly',()=>{
  const h=new PlayoutHealth('balanced');
  let timestamp=0;
  const row=(loss,jitter=.004,delay=.04)=>h.sample({
    timestamp:++timestamp,ssrc:2,packetsReceived:100*timestamp,packetsLost:loss,
    concealedSamples:5000*timestamp,totalSamplesReceived:50000*timestamp,
    jitterBufferEmittedCount:1000*timestamp,jitterBufferDelay:1000*timestamp*delay,jitter});
  row(0);row(0);row(0);assert.equal(h.target,95);
  row(9);assert.equal(h.target,95);
  row(20);assert.equal(h.target,125);
  for(let i=0;i<12;i++)row(20);
  assert.equal(h.target,95);
  row(20,.004,.9);row(20,.004,.9);
  assert.equal(h.overshoot,2);
  assert.equal(h.target,95);
});

test('the listener carries a response into a short pause and relaxes in a long one',()=>{
  const a=new Affect();
  a.remember('happy',.8,10);
  assert.equal(a.continuation(700).mood,'happy');
  assert.ok(a.continuation(2600).level<a.continuation(700).level);
  assert.equal(a.continuation(9000).mood,'neutral');
  a.remember('sad',.6,9100);
  assert.equal(a.continuation(9800).mood,'caring');
  a.reset();assert.equal(a.continuation(9800).mood,'neutral');
});

test('a packet burst cannot commit the next sentence before the first is played',()=>{
  const visible=[],heard=[];
  const cc=new LiveCaptions({show:m=>visible.push(m.delta),played:m=>heard.push(m.delta)});
  cc.playing();
  cc.receive({start_ms:0,end_ms:500,delta:'第一句'});
  cc.receive({start_ms:500,end_ms:1100,delta:'第二句'});
  assert.deepEqual(visible,['第一句']);
  assert.deepEqual(heard,[]);
  cc.hold();cc.release(0);cc.playing();
  assert.deepEqual(visible,['第一句']);
  cc.reset();
});

test('a silent network gap cannot advance the transcript on the first resumed frame',t=>{
  let now=0;
  t.mock.method(performance,'now',()=>now);
  const heard=[];
  const cc=new LiveCaptions({show:()=>{},played:m=>heard.push(m.delta)});
  cc.playing();
  cc.receive({start_ms:0,end_ms:900,delta:'还没说完'});
  now=410;cc.quiet();
  now=1240;cc.playing();
  assert.deepEqual(heard,[]);
  now=1731;cc.flush();
  assert.deepEqual(heard,['还没说完']);
  cc.reset();
});

test('object operations stay independent of scene changes, quotes and state queries',async()=>{
  const {permits}=await import('../viewer/daily/intent.mjs');
  for(const phrase of ['可以帮我开窗吗？','去书房，打开窗户','请翻页','请帮我把书打开']){
    assert.equal(permits(phrase,'use_object'),true,phrase);
  }
  for(const phrase of ['窗户开着吗','请问窗户开着吗？','能告诉我第几页吗','重复一下开窗','不要翻书','去画室，不要开窗']){
    assert.equal(permits(phrase,'use_object'),false,phrase);
  }
  assert.equal(permits('去书房，别开窗','change_scene'),true);
  assert.equal(permits('不要换到书房，太吵了','change_scene'),false);
});
