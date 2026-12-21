import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PhraseDetector} from '../viewer/daily/phrase-detector.mjs';
import {waveFile} from '../viewer/daily/character-call.mjs';
const packet=v=>new Int16Array(320).fill(v);
function feed(vad,n,v,playing=false){
  return Array.from({length:n},()=>vad.push(packet(v),playing)).filter(Boolean);
}
test('brief break yields a single turn and captures the onset without the silence tail',()=>{
  const v=new PhraseDetector(2100);
  feed(v,18,0);
  assert.deepEqual(feed(v,24,2600),[{start:true}]);
  assert.equal(feed(v,80,0).length,0);
  assert.equal(feed(v,32,3100).length,0);
  assert.equal(feed(v,104,0).length,0);
  const [{samples}]=feed(v,1,0);
  assert.equal(samples.filter(x=>x!==0).length,56*320);
  assert.equal(samples.at(-1),0);
  assert.equal(feed(v,150,0).length,0);
});
test('short noise during playback does not interrupt, sustained speech does',()=>{
  const v=new PhraseDetector(950);
  assert.equal(feed(v,4,2800,true).length,0);
  feed(v,6,0,true);
  assert.equal(feed(v,8,2300,true)[0].start,true);
  assert.equal(feed(v,55,0)[0].skip,true);
});
test('cloud ASR uses mono PCM at the detector rate',async()=>{
  const wav=waveFile(packet(-500));
  const data=new DataView(await wav.arrayBuffer());
  assert.equal(data.getUint32(24,true),16000);
  assert.equal(data.getUint32(40,true),640);
  assert.equal(data.getInt16(44,true),-500);
});

import {permits} from '../viewer/daily/intent.mjs';
import {planCalls} from '../scripts/daily-pi/tools.mjs';
test('stopping an authorized vocal is allowed, starting after withdrawal is not',()=>{
  const can=(text,target)=>permits(text,'vocal_control',{target});
  assert.equal(can('停止','stop'),true);
  assert.equal(can('先停下演唱','pause'),true);
  assert.equal(can('不要播放音乐','play'),false);
  assert.equal(can('播放，算了','play'),false);
  assert.throws(()=>planCalls([{name:'vocal_control',arguments:{target:'play'}},
    {name:'change_scene',arguments:{target:'balcony'}}]),/conflict/);
});
