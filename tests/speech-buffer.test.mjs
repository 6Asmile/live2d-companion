import test from 'node:test';
import assert from 'node:assert/strict';
import {Speaker,Playback} from '../viewer/daily/speaker.mjs';
import {SpeechTrack} from '../viewer/daily/speech-track.mjs';

const lines=[{text:'你好，很高兴见到你。'}];

function setup(lead){
  const voice=new Speaker({setMouth(){}});
  const ctx=voice.ctx={
    currentTime:0,state:'running',
    createBuffer(c,size,hz){
      const data=new Float32Array(size);
      return {duration:size/hz,getChannelData:()=>data};
    },
    createBufferSource(){
      return {connect(){},disconnect(){},start(when){this.when=when;},stop(){this.stopped=true;}};
    }
  };
  voice.stop();
  voice.playback=new Playback(lines);
  voice.lead=lead;
  const timing=voice.timing={gaps:0,gapMs:0};
  const put=(arrival,ms)=>{
    ctx.currentTime=arrival/1000;
    voice.queue(ctx.createBuffer(1,ms*24,24000),0);
    return Math.round(voice.playback.spans.at(-1).when*1000);
  };
  return {voice,put,timing};
}

for(const lead of [75,170,340]){
  test('preserve startup and sample continuity, shorten recovery after a long late packet at '+lead+' ms',()=>{
    const {put,timing,voice}=setup(lead/1000);
    assert.equal(put(0,380),lead);
    assert.equal(put(300,310),lead+380);
    assert.equal(timing.gaps,0);
    const when=put(1250,437);
    assert.ok(when>=1250&&when<=1290);
    assert.equal(put(1500,100),when+437);
    assert.equal(timing.gaps,1);
    assert.equal(Math.round(timing.gapMs),when-(690+lead));
    assert.equal(voice.playback.at(1.12).active,false);
    assert.equal(voice.playback.at((when+4)/1000).active,true);
    assert.equal(voice.playback.tracks[0].count,(690+437+100)*24);
  });
  test('short packets keep the full cushion at '+lead+' ms',()=>{
    const {put,timing}=setup(lead/1000);
    put(0,32);
    assert.equal(put(730,27),730+lead);
    assert.equal(put(748,38),730+lead+27);
    assert.equal(timing.gaps,1);
  });
}

test('smooth streaming trades a bounded startup wait for fewer underruns',()=>{
  const {voice,put,timing}=setup(.340);
  voice.reserve=.32;
  assert.equal(put(0,110),700);
  assert.equal(put(620,200),810);
  assert.equal(timing.gaps,0);
  assert.equal(put(1130,35),1310);
  assert.equal(timing.gaps,1);
  assert.equal(voice.playback.tracks[0].count,345*24);
  for(const lead of [75,170]){
    const fast=setup(lead/1000);
    fast.voice.reserve=.36;
    assert.equal(fast.put(0,110),lead);
  }
});

test('dense stalls favour stability, restore short recovery after uninterrupted audio',()=>{
  for(const lead of [75,170,340]){
    const {put,timing}=setup(lead/1000);
    put(0,430);
    const isolated=put(960,420)-960;
    const repeated=put(1870,410)-1870;
    assert.ok(repeated>isolated&&repeated<=lead);
    if(lead===340)assert.equal(repeated,340);
    for(let i=1;i<=6;i++)put(1870+i*400,410);
    assert.equal(put(5380,420)-5380,isolated);
    assert.equal(timing.gaps,3);
  }
});

test('burst subdivision preserves signed samples, lip analysis, partial frame and replay records',async()=>{
  const {voice}=setup(.17);
  const raw=new Int16Array(99371);
  for(let i=0;i<raw.length;i++)raw[i]=(i*359)%65536-32768;
  const frames=[{segment:0,pcm:Buffer.from(raw.buffer).toString('base64')},{endSegment:0},{done:true}];
  const actual=await voice.cloud(lines,voice.serial,new AbortController().signal,'',frames,{});
  assert.deepEqual(actual,frames);
  const expected=Float32Array.from(raw,x=>x/32768);
  const track=new SpeechTrack(lines[0].text);
  track.append(expected);track.seal();
  let offset=0;
  for(const node of voice.nodes.keys()){
    const data=node.buffer.getChannelData(0);
    assert.deepEqual(data,expected.subarray(offset,offset+data.length));
    assert.ok(Math.abs(node.when-.17-offset/24000)<1e-9);
    offset+=data.length;
  }
  assert.equal(offset,raw.length);
  assert.deepEqual(voice.playback.tracks[0].rows,track.rows);
  assert.deepEqual(voice.playback.tracks[0].spans,track.spans);
});

test('a stop during burst decoding cannot append the old tail to another turn',async()=>{
  const {voice}=setup(.075);
  const linesBefore=voice.playback;
  const frames=[{segment:0,pcm:Buffer.alloc(24000*2*12).toString('base64')},{done:true}];
  const task=voice.cloud(lines,voice.serial,new AbortController().signal,'',frames,{});
  // The first decoded slice offers input a turn before the next buffer.
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.ok(linesBefore.tracks[0].count>0&&linesBefore.tracks[0].count<24000*12);
  voice.stop();
  voice.playback=new Playback(lines);
  await assert.rejects(task,{name:'AbortError'});
  assert.equal(voice.playback.tracks[0].count,0);
  assert.equal(voice.nodes.size,0);
  assert.equal(voice.next,0);
});

test('more than sixty seconds is playable but not retained for replay',async()=>{
  const {voice}=setup(.17);
  const frames=[{segment:0,pcm:Buffer.alloc(24000*2*60+2).toString('base64')},{done:true}];
  assert.equal(await voice.cloud(lines,voice.serial,new AbortController().signal,'',frames,{}),null);
  assert.equal(voice.playback.tracks[0].count,24000*60+1);
});
