import assert from 'node:assert/strict';
import test from 'node:test';
import {TurnGate} from '../viewer/daily/turn-worklet.mjs';
import {LiveCaptions} from '../viewer/daily/live-captions.mjs';
import {liveTasks} from '../viewer/daily/agent.mjs';
import {cardData} from '../viewer/daily/cards.mjs';

test('normal RTC has no second input, and forwards one mono block',async()=>{
  let Processor;
  globalThis.registerProcessor=(_,K)=>{Processor=K;};
  globalThis.AudioWorkletProcessor=class {port={postMessage(){}};};
  globalThis.sampleRate=48000;
  try{
    await import('../viewer/daily/turn-worklet.mjs?processor');
    const p=new Processor({processorOptions:{waitMs:0}});
    const block=new Float32Array(128).fill(.25),out=new Float32Array(128);
    assert.ok(p.process([[block]],[[out]]));
    assert.deepEqual(block,out);
    p.process([[]],[[out]]);
    assert.ok(out.every(x=>!x));
  }finally{
    for(const k of ['registerProcessor','AudioWorkletProcessor','sampleRate'])delete globalThis[k];
  }
});

for(const rate of [44100,48000]){
  for(const length of [60,140]){
    test('short local sound preserves the complete remote buffer '+rate+'/'+length,()=>{
      const observed=[],source=[],played=[],block=new Float32Array(128);
      const gate=new TurnGate(rate,1800,()=>{},(...args)=>observed.push(args));
      function push(ms,mic,remote){
        const input=new Float32Array(128).fill(mic);
        for(let i=0;i<Math.round(ms*rate/128000);i++){
          const x=new Float32Array(128).fill(remote?(1+i%11)/16:0);
          if(x[0])source.push(x[0]);
          gate.step(x,input,block);
          if(block[0])played.push(block[0]);
        }
      }
      push(350,.11);push(300,0);push(500,0,true);push(length,.16,true);
      push(270,0,true);push(2900,0);
      assert.deepEqual(played,source);
      assert.deepEqual(observed.slice(0,2).map(e=>e[0]),['tentative','resumed']);
      assert.equal(gate.confirm(observed[0][2]),false);
    });
  }
}
test('server evidence commits only the current tentative pause',()=>{
  let id;
  const gate=new TurnGate(16000,1800,()=>{},(type,delay,k)=>{if(type==='tentative')id=k;});
  const out=new Float32Array(128),data=new Float32Array(128).fill(.13);
  gate.step(data,undefined,out);
  for(let i=0;i<7;i++)gate.step(data,data,out);
  assert.ok(id);
  assert.equal(gate.confirm(id+1),false);
  assert.equal(gate.confirm(id),true);
  assert.equal(gate.size,0);
  assert.equal(gate.confirm(id),false);
});
test('a paused caption cannot advance or count as spoken until release',()=>{
  const visible=[],played=[];
  const c=new LiveCaptions({show:m=>visible.push(m.delta),played:m=>played.push(m.delta)});
  c.hold();c.playing();c.receive({delta:'one',event_id:'one'});
  c.pause(9);c.release(0);c.resume(8,0);
  assert.deepEqual(visible,[]);
  c.resume(9,0);
  assert.deepEqual(visible,['one']);
  assert.deepEqual(played,['one']);
  c.receive({delta:'two',start_ms:100,end_ms:510,event_id:'two'});
  c.receive({delta:'two',start_ms:100,end_ms:510,event_id:'two'});
  c.hold();
  assert.deepEqual(visible,['one','two']);
  assert.deepEqual(played,['one']);
  c.reset();
});
test('interrupted turn remembers completed speech and ignores a late caption from the old turn',async()=>{
  const calls=[];
  const t=liveTasks({dc:{readyState:'closed'}},{enabled:true,revision:()=>0,
    request:async data=>{calls.push(data);return {hint:{}};}});
  t.hold();t.input({delta:'第一轮',start_ms:1,end_ms:200});t.release();
  const old=t.turnId;t.caption();t.output('听完的部分',old);
  t.cut();t.hold();t.input({delta:'继续',start_ms:1600,end_ms:1700});
  t.output('过期内容',old);t.release();
  await new Promise(r=>setTimeout(r,220));t.cancel();
  assert.equal(calls.length,1);
  assert.match(calls[0].history.at(-1).content,/听完的部分.*\n.*打断/);
  assert.doesNotMatch(JSON.stringify(calls),/过期内容/);
});
test('cards admit only stage actions and discard unrelated fields',()=>{
  for(const tool of ['end_call','set_voice_style','constructor','__proto__','play_sequence']){
    assert.throws(()=>cardData({name:'x',steps:[{tool}]}));
  }
  const step={tool:'play_gesture',target:'wave',durationMs:12000,hold:true,token:'private'};
  assert.throws(()=>cardData({name:'x',steps:[step,step]}));
  const output=cardData({name:'x',steps:[step],key:'private'});
  assert.doesNotMatch(JSON.stringify(output),/private|hold/);
});
