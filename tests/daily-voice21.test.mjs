import assert from 'node:assert/strict';
import test from 'node:test';
import {diagnostics,describeTurn} from '../viewer/daily/diagnostics.mjs';
import {ClauseBeats} from '../viewer/daily/clause-beats.mjs';

test('new spoken ideas permit a fresh accent, not every caption delta',()=>{
  const b=new ClauseBeats();
  b.observe('真开心',true,{mood:'happy'},0);
  b.played('hand_to_heart',150);
  assert.ok(!b.observe('真开心，',false,{mood:'happy'},650).changed);
  assert.ok(!b.observe('真开心，想',false,null,710).changed);
  const turn=b.observe('真开心，想想也很难过',false,{mood:'caring'},1200);
  assert.ok(turn.changed&&turn.allowHead&&!turn.allowBody);
  assert.equal(b.observe('真开心，想想也很难过。',false,{mood:'caring'},1450).changed,false);
  assert.ok(b.observe('真开心，想想也很难过。不过终于过了',false,{mood:'happy'},3600).allowBody);
  b.blocked=true;
  assert.equal(b.observe('新的话题',true,{mood:'curious'},6300).allowHead,false);
});
test('an accent is anchored to real voiced onset and handoff suppresses retries',()=>{
  const beat=new ClauseBeats(),cue={name:'hand_to_heart',at:10,voiced:0};
  assert.equal(beat.ready(cue,3000,{beat:.4}),false);
  cue.voiced=3050;
  assert.equal(beat.ready(cue,3060,{beat:.01}),false);
  assert.ok(beat.ready(cue,3180,{beat:.35}));
  beat.blocked=true;assert.ok(!beat.ready(cue,3900,{beat:.4}));
});
test('per-turn summary separates a valid receipt, a rejected step and transport loss',()=>{
  const d=diagnostics();
  const add=(phase,status,extra={})=>d.add({phase,status,turnId:'sensitive',...extra});
  add('tool','started',{tool:'play_sequence',ms:212});
  add('result','rejected',{tool:'play_sequence',step:2,total:3,count:1,reason:'not_visible',ms:635});
  add('receipt','accepted');
  const [r]=d.summaries();
  assert.equal(r.result,'rejected');
  assert.match(describeTurn(r),/第 2 步受阻.*等待 212 ms.*执行 635 ms.*回执已接收/);
  add('receipt','failed');
  assert.match(describeTurn(d.summaries()[0]),/回执失败/);
  assert.doesNotMatch(JSON.stringify(d.summaries()),/sensitive/);
  for(let i=0;i<180;i++)add('audio','resumed');
  assert.equal(d.data().length,120);
  assert.equal(d.summaries()[0].result,'rejected');
  for(let i=0;i<64;i++)add('turn','started',{turnId:'X'+i});
  assert.equal(d.summaries().length,60);
  d.enable(false);assert.deepEqual(d.summaries(),[]);
});
