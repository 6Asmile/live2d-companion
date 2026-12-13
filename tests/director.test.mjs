import test from 'node:test';
import assert from 'node:assert/strict';
import {ConversationDirector,poseFor,normalizeSegments} from '../viewer/conversation-director.mjs';

function rig(){return {states:[],gestures:[],mouths:[],setConversation(v){this.states.push(v);},playConversationGesture(...v){this.gestures.push(v);},setConversationMouth(v){this.mouths.push(v);}};}
test('comfort stays subdued; praise changes cheeks and posture without opening an idle mouth',()=>{
  const comfort=poseFor('speaking','caring',.8),happy=poseFor('speaking','happy',.8),shy=poseFor('idle','shy',.8);
  assert.ok(comfort.faceY<happy.faceY);assert.ok(comfort.blush<happy.blush);assert.ok(shy.blush>happy.blush);assert.equal(shy.mouth,0);
});
test('rapid sentences cannot stack head gestures; a later phrase can gesture',()=>{
  let now=0;const avatar=rig(),d=new ConversationDirector(avatar,()=>now);
  const s={emotion:'happy',intensity:.6,gesture:'nod'};d.beginSegment(s);now=1000;d.beginSegment(s);now=5000;d.beginSegment(s);
  assert.equal(avatar.gestures.length,1);now=8100;d.beginSegment(s);assert.equal(avatar.gestures.length,2);
  now=10000;d.beginSegment({...s,gesture:'tilt'});assert.equal(avatar.gestures.length,2);
});
test('interrupt closes mouth, cancels mood settling and yields to manual controls',()=>{
  let now=0;const avatar=rig(),d=new ConversationDirector(avatar,()=>now);d.beginSegment({emotion:'shy',intensity:.7,gesture:'none'});d.mouth(.8);d.finish();d.interrupt({release:true});now=10000;const before=avatar.states.length;d.tick();
  assert.equal(avatar.states.length,before);assert.equal(avatar.states.at(-1),null);assert.equal(avatar.mouths.at(-1),0);d.mouth(.9);assert.equal(avatar.mouths.at(-1),0);
});
test('end-of-turn mood settles back to neutral rather than freezing indefinitely',()=>{
  let now=0;const avatar=rig(),d=new ConversationDirector(avatar,()=>now);d.beginSegment({emotion:'happy',intensity:.7,gesture:'none'});d.finish();assert.equal(d.emotion,'happy');now=3600;d.tick();assert.equal(d.emotion,'neutral');assert.equal(d.state,'idle');
});
test('unknown model gestures, oversized sentences and nonfinite strengths are bounded',()=>{
  const [s]=normalizeSegments([{text:'a'.repeat(800),emotion:'arbitrary',gesture:'run shell',intensity:NaN}]);assert.equal(s.text.length,350);assert.equal(s.emotion,'neutral');assert.equal(s.gesture,'none');assert.ok(Number.isFinite(s.intensity));
});

import behavior from '../viewer/behavior.js';
import {EMOTIONS} from '../viewer/conversation-director.mjs';

test('manual takeover releases the director without clearing previously set axes',()=>{
  const avatar=rig(),d=new ConversationDirector(avatar);
  d.beginSegment({emotion:'happy',gesture:'tilt',intensity:.5});
  d.interrupt({release:true});
  d.interrupt({release:true});
  assert.deepEqual(avatar.states.slice(1),[null,null]);
  assert.equal(avatar.mouths.at(-1),0);
});

test('finishing a previous sentence cannot reset a new listening state',()=>{
  let now=0;
  const avatar=rig(),d=new ConversationDirector(avatar,()=>now);
  d.beginSegment({emotion:'happy',gesture:'none',intensity:.5});
  d.finish();
  d.transition('listening');
  now+=5000;
  d.tick();
  assert.equal(d.state,'listening');
});

test('all emotions have bounded eyebrow offsets and preserve independently driven mouth opening',()=>{
  const focus=new behavior.Presence(1);
  for(const mood of EMOTIONS) {
    const pose=poseFor('speaking', mood, .85);
    focus.transition({state:'speaking',pose});
    for(let i=0;i<120;i++)focus.step(1/60,0,false,1);
    for(const [key,value] of Object.entries(focus.details)){
      assert.ok(Number.isFinite(value)&&Math.abs(value)<=1);
      assert.ok(Math.abs(value-pose[key])<1e-4);
    }
    assert.equal(pose.mouth,0);
    assert.equal(focus.energy,0);
    if(mood==='happy')assert.ok(focus.details.smile>0);
    if(mood==='sad')assert.ok(focus.details.smile<0);
    if(mood==='curious')assert.ok(focus.details.browLiftL>focus.details.browLiftR);
  }
  focus.transition(null);
  assert.ok(Object.values(focus.details).every(value=>value===0));
});

test('seeded gaze fixates, looks toward typing, glances away, then reconnects before speech',()=>{
  const a=new behavior.Presence(7),b=new behavior.Presence(7);
  const history=[];
  for(let i=0;i<600;i++){
    for(const focus of [a,b])focus.step(1/60,0,false,.25);
    assert.equal(a.gazeX,b.gazeX);
    history.push(a.gazeX);
  }
  const transitions=history.filter((x,i)=>i>0&&x!==history[i-1]);
  assert.ok(transitions.length>=2&&transitions.length<=6);
  a.transition({state:'listening'});a.step(.016,0,false,.25);
  assert.ok(a.gazeX>0);
  a.transition({state:'thinking'});a.step(.016,0,false,.25);
  assert.ok(a.gazeY>0);
  a.refocused=true;a.step(.016,0,false,.25);
  assert.equal(a.gazeX,0);
  a.transition({state:'speaking'});a.step(.05,.7,false,.25);
  assert.ok(a.energy>0&&a.energy<.7);
  a.transition(null);a.step(.05,0,false,0);
  assert.equal(a.gazeX,0);
  assert.equal(a.energy,0);
});
