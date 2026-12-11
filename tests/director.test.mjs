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
