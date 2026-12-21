import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {editScore,parseSong,phraseAt} from '../viewer/daily/song.mjs';
import {sampleCues,timeline} from '../viewer/daily/accompaniment.mjs';
const score=JSON.parse(readFileSync(new URL('../docs/scores/window.json',import.meta.url)));
const lyrics=score.lines.map(l=>l.text).join('\n');

test('changing one line discards only its pronunciation and preserves note counts',()=>{
  assert.deepEqual(editScore(score,lyrics,100),score);
  const edited=editScore(score,lyrics.replace('晚风','白云，'),92);
  assert.equal(edited.bpm,92);
  assert.equal(edited.lines[0].text,'白云轻轻敲纱窗');
  assert.equal(edited.lines[0].pinyin,undefined);
  assert.deepEqual(edited.lines[3],score.lines[3]);
  assert.throws(()=>editScore(score,lyrics.slice(1),100),/第 1 行/);
  assert.throws(()=>editScore(score,lyrics,50),/时长/);
  assert.throws(()=>editScore(score,'夜色',110),/4 行/);
  assert.throws(()=>editScore(score,lyrics,Infinity));
});

test('adjacent vowels join continuously while consonants and rests can close fully',()=>{
  const cues=timeline([{start:0,end:200,open:.8,shape:-.4},{start:200,end:400,open:.6,shape:.8},
    {start:400,end:447,open:0},{start:447,end:492,open:.72},{start:500,end:600,open:.4}]);
  const left=sampleCues(cues,199.99),right=sampleCues(cues,200.01);
  assert.ok(right.open>.69&&right.open<.71);
  assert.ok(Math.abs(right.open-left.open)<.001);
  assert.ok(Math.abs(right.shape-left.shape)<.001);
  assert.equal(sampleCues(cues,423).open,0);
  assert.equal(sampleCues(cues,470).open,.72);
  assert.equal(sampleCues(cues,496).open,0);
  assert.equal(sampleCues(cues,600).open,0);
});

const fixture={duration:2700,bpm:98,title:'星光',marks:[{start:0,end:1100,open:.5}],
  words:[{line:0,text:'星',pitch:64,start:0,end:1100},{line:1,text:'光',pitch:60,start:1500,end:2600}]};
test('score gestures, breaths, backwards seek and lyrics share media time',()=>{
  const track=parseSong(fixture,timeline,2.7);
  assert.deepEqual(parseSong(track.raw,timeline),track);
  assert.equal(phraseAt(track.lines,2700),null);
  assert.equal(phraseAt(track.lines,1800).line.words[0].text,'光');
  const gap=phraseAt(track.lines,1300);
  assert.equal(gap.inhale,1);
  assert.equal(gap.visible,false);
  assert.equal(gap.word,-1);
  const a=phraseAt(track.lines,600);
  assert.equal(a.sustain,1);
  assert.equal(a.line.words[a.word].text,'星');
  assert.equal(a.side,-gap.side);
});
test('reject malformed lyrics, invalid pitch and out-of-track marks before replacing a take',()=>{
  assert.throws(()=>parseSong(fixture,timeline,2.81));
  assert.throws(()=>parseSong({...fixture,marks:[{start:0,end:2701}]},timeline));
  for(const fields of [{text:'<b>'},{line:2},{start:500},{pitch:180},{end:3000}]){
    const broken=structuredClone(fixture);
    Object.assign(broken.words[1],fields);
    assert.throws(()=>parseSong(broken,timeline));
  }
});
test('a sustained note can affect expression without overriding manual poses',async()=>{
  const {faceState}=await import('../viewer/daily/motion.js').then(m=>m.default);
  const viewer={playerPose:{level:.8,phrase:phraseAt(parseSong(fixture,timeline).lines,600)}};
  const look=()=>({smile:0,blush:0,eyeL:1,eyeR:1,browLiftL:0,browLiftR:0});
  const st=look();faceState({viewer},st);
  assert.ok(st.eyeL<1&&st.smile>0&&st.browLiftL>0);
  const calm=look();faceState({viewer,quiet:true},calm);
  assert.deepEqual(calm,look());
  viewer.stageExpression='sleep';
  const custom=look();faceState({viewer},custom);
  assert.deepEqual(custom,look());
});

test('only explicit song requests may open an offered demo',async()=>{
  const {permits}=await import('../viewer/daily/intent.mjs');
  const allow=(text,target='song_zh')=>permits(text,'vocal_control',{target});
  for(const text of ['来一首吧','给我唱首歌','请唱《晚风敲窗》','如果可以，唱一首吧'])assert.ok(allow(text),text);
  assert.ok(allow('Please hum Frère Jacques','song_round'));
  for(const text of ['不要唱','这首歌是怎么唱的','换个灯光','唱《别的曲子》','我说，唱一首','如果我说唱歌呢',
    '请唱 Frère Jacques','请唱《Frère Jacques》','请唱《晚风敲窗》，算了','“请唱《晚风敲窗》”',
    '一会儿唱首歌','告诉我歌名','她说请唱一首','唱首歌，先暂停','play later','don’t sing'])
    assert.equal(allow(text),false,text);
  assert.equal(allow('给我唱晚风敲窗','song_round'),false);
});
