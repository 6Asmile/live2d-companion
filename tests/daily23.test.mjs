import test from 'node:test';
import assert from 'node:assert/strict';
import {PacketClock,RecoveryQueue} from '../viewer/daily/packet-clock.mjs';
import {prepareRecovery} from '../viewer/daily/rtc-health.mjs';
import {ClauseBeats} from '../viewer/daily/clause-beats.mjs';

function sender(){
  const clock=new PacketClock();
  let t=20,seq=65531,stamp=0xffffc700;
  const send=(ms=20,ticks=960,by=1,ssrc=7)=>{
    t+=ms;seq=(seq+by)&65535;stamp=(stamp+ticks)>>>0;
    return clock.observe({rtpTimestamp:stamp,sequenceNumber:seq,synchronizationSource:ssrc},t);
  };
  const burst=()=>{for(let i=0;i<22;i++)send();};
  return {send,burst,clock};
}

test('ordinary silence suppression advances the clock even across RTP and sequence rollover',()=>{
  const {send,burst,clock}=sender();
  for(let i=0;i<9;i++){
    burst();assert.equal(send(1940,1940*48),'native');
  }
  assert.equal(clock.stalls,0);
  assert.equal(clock.direct,false);
});
test('two frozen gaps, never one packet or a source switch, enable recovery',()=>{
  const {send,burst,clock}=sender();
  burst();assert.equal(send(1800),'native');
  burst();assert.equal(send(1930),'switch');
  assert.equal(send(20,0,0),'late');
  assert.equal(send(20,960,1,88),'unsupported');
  assert.equal(clock.direct,false);
});
test('loss, packet reordering and short irregular batches do not signal a frozen sender',()=>{
  const {send,burst}=sender();
  burst();assert.equal(send(1900,960,2),'native');
  burst();assert.equal(send(10,960,0),'late');
  assert.equal(send(1000),'native');
  assert.equal(send(700),'native');
  assert.equal(send(200,960,4),'unstable');
  assert.equal(new PacketClock().observe({},0),'unsupported');
});
test('unsupported runtimes and missing audio gates do not install a decoder',()=>{
  assert.equal(prepareRecovery({},'smooth'),undefined);
  assert.equal(prepareRecovery(null,'fast'),undefined);
});
function sink(rate=48000){
  const events=[],q=new RecoveryQueue(rate,value=>events.push(value));
  const block=new Float32Array(128);
  function run(value,count=1){
    const native=new Float32Array(128).fill(value),stream=[];
    for(let i=0;i<count;i++)stream.push(...q.render(native,block));
    return stream;
  }
  const put=(no,start=false,stamp=no*960)=>q.push({start,stamp:stamp>>>0,pcm:new Float32Array(960).fill(no/16)});
  return {q,run,put,events};
}
test('a running native phrase wins over a late switch',()=>{
  const {run,put,events}=sink();
  run(.5,150);put(1,true);put(2);
  assert.deepEqual(events,[false]);
  assert.ok(run(.5,33).every(v=>v===.5));
});
for(const rate of [44100,48000]){
  test('one remote path, no duplicate packets, no lost tail at '+rate,()=>{
    const {run,put,events,q}=sink(rate);
    run(0,100);
    const size=rate/50;
    put(1,true);put(2);put(2);put(3);
    assert.ok(run(.75,8).every(v=>v===0));
    put(4);put(5);
    const output=run(.75,45);
    for(let i=0;i<5;i++)assert.ok(output.slice(i*size,(i+1)*size).every(v=>v===(i+1)/16));
    assert.ok(output.slice(size*5).every(v=>v===0));
    put(6);
    const tail=run(.5,65).filter(Boolean);
    assert.equal(tail.length,size);
    assert.ok(tail.every(v=>v===6/16));
    assert.deepEqual(events,[true]);assert.equal(q.used,0);
  });
}
test('a missing packet does not collapse speech timing',()=>{
  const {run,put}=sink();
  run(0,100);put(1,true);put(3);put(4);
  const out=run(.5,30);
  assert.ok(out.slice(960,1920).every(v=>v===0));
  assert.equal(out.filter(Boolean).length,3*960);
});
test('a stalled decoder yields to native even if the speaker never falls silent',()=>{
  const {q,run,put,events}=sink();
  run(0,100);put(1,true);q.fallback();
  assert.ok(!run(.5,200).includes(.5));
  assert.equal(run(.5,350).at(-1),.5);
  assert.deepEqual(events,[true,false]);
});
test('decoder overflow is bounded and irreversible during that call',()=>{
  const {q,run,put}=sink();
  run(0,100);put(1,true);
  for(let i=2;i<=70;i++)put(i);
  assert.equal(q.used,q.rate);assert.equal(q.failed,true);
});
test('an unmarked long reply can use later accents without a new mood or keyword',()=>{
  const b=new ClauseBeats(),p={beat:.42,pitch:.29};
  b.observe('第一段',true,null,0);b.played('present',500);
  for(let i=0;i<4000;i+=40)assert.equal(b.accent(i,p,'neutral','natural',true),undefined);
  b.observe('第一段，第二段',false,null,4000);
  assert.equal(b.accent(4000,p,'neutral','natural',true),'tilt');
  b.played('tilt',4000);
  assert.equal(b.accent(4150,p,'neutral','natural',true),undefined);
  b.observe('第一段，第二段，第三段',false,null,8400);
  assert.equal(b.accent(8400,p,'neutral','natural',true),'present');
});
test('a long interruption, manual control and quiet mode cannot earn bonus gestures',()=>{
  const b=new ClauseBeats(),p={beat:.55,pitch:.4};
  b.accent(0,p,'neutral','natural',true);
  assert.equal(b.accent(10000,p,'neutral','natural',true),undefined);
  for(let t=10040;t<14000;t+=40)assert.equal(b.accent(t,p,'neutral','quiet',true),undefined);
  assert.equal(b.accent(14000,p,'neutral','natural',false),undefined);
  b.blocked=true;
  assert.equal(b.accent(14500,p,'neutral','natural',true),undefined);
});
