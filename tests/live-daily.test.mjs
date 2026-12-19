import test from 'node:test';
import assert from 'node:assert/strict';
import {spokenCue} from '../viewer/daily/voice.mjs';
import {permits,liveTasks} from '../viewer/daily/agent.mjs';
import {project} from '../viewer/daily/room.mjs';
import {ConversationDirector} from '../viewer/conversation-director.mjs';
const lines=[
  ['happy','太好了！','真不错。','真替你高兴。'],
  ['caring','别担心。','我在听。','有点委屈。'],
  ['happy','刚才很累，不过终于过了。','你也紧张了，真替你高兴！','之前很难熬，可是太好了。'],
  ['caring','太棒了，但是压力很大。','很开心。不过，别担心。','好耶！可是有点紧张。'],
  ['neutral','先别说，算了。','不用安慰我。','让我安静一会。'],
  ['neutral','“真不错”','「好耶」','“太棒了”'],
  ['surprised','哇！','咦？','天哪！'],
  ['neutral','我开玩笑的。','才怪。','这是反话。']
];
test('48 caption arrivals preserve the final attitude across turns, quotes and corrections',()=>{
  for(const [mood,...phrases] of lines)for(const s of phrases)for(const split of [false,true]){
    if(split)for(let i=1;i<s.length;i++)spokenCue(s.slice(0,i));
    assert.equal(spokenCue(s)?.mood,mood,s);
  }
});
test('room permission is independent from a proposed action',()=>{
  for(const [tool,text] of Object.entries({change_scene:'我们去看星星吧',read_scene:'现在在哪里',set_light:'切成月光',focus_object:'看向窗外'})){
    assert.ok(permits(text,tool));
    for(const prefix of ['别去','取消','不想','如果','她说'])assert.equal(permits(prefix+text,tool),false);
  }
  assert.equal(permits('server','__proto__'),false);
});
test('room picking compensates for cover cropping and translation in 24 combinations',()=>{
  for(const w of [320,390,1440])for(const h of [460,860])for(const fit of ['cover','fill'])for(const x of [.15,.8]){
    const p=project({left:18,top:-9,width:w,height:h},4/3,fit,[.5,.5],[x,.5,.1,.2]);
    assert.ok(Math.abs(p.y-(h/2-9))<1e-6);
    const width=fit==='cover'?Math.max(w,h*4/3):w;
    assert.ok(Math.abs((p.x-18-w/2)/width+.5-x)<1e-6);
  }
});
test('rejected gesture stays eligible, camera-safe followup and explicit repeat differ',()=>{
  let ok=false;
  const trace=[],rig={stage:{daily:true},cameraMode:'bust',playConversationGesture(name){trace.push(name);return ok;}};
  const d=new ConversationDirector(rig,()=>100);
  const beat={gesture:'open_arms',intensity:.5};
  assert.equal(d.gesture(beat),false);ok=true;
  assert.equal(d.gesture(beat),true);
  assert.equal(d.gesture({...beat,requested:true}),true);
  assert.deepEqual(trace,['hand_to_heart','hand_to_heart','open_arms']);
});
test('a cancelled duplicate client delegation has no late response',async()=>{
  const notices=[];
  const task=liveTasks({dc:{readyState:'open',send:m=>notices.push(JSON.parse(m))}});
  const event={delegation:{id:'test',target:'client'},offset_ms:300};
  task.input({delta:'去画室',start_ms:100,end_ms:300});
  const one=task.delegate(event,true);
  const two=task.delegate(event,true);
  task.cancel();
  await Promise.all([one,two]);
  assert.deepEqual(notices.map(x=>x.type),['session.thinking.append']);
});
