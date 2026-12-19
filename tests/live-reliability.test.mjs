import test from 'node:test';
import assert from 'node:assert/strict';
import {liveTasks} from '../viewer/daily/agent.mjs';
import {TurnGate} from '../viewer/daily/turn-worklet.mjs';

// Use a virtual clock for ASR / delegation arrival order. No WebRTC or API.
function setup(t,reply=()=>({ok:true,tool:'play_gesture',revision:1})){
  let now=0;
  const timers=new Map(),calls=[],events=[],feedback=[],posts=[];
  t.mock.method(performance,'now',()=>now);
  t.mock.method(globalThis,'setTimeout',(fn,ms)=>{timers.set(fn,now+ms);return fn;});
  t.mock.method(globalThis,'clearTimeout',fn=>timers.delete(fn));
  const tasks=liveTasks({dc:{readyState:'open',send:msg=>posts.push(JSON.parse(msg))}},{
    enabled:true,timing:'low',revision:()=>1,trace:e=>events.push(e),feedback:text=>feedback.push(text),
    request:(payload,signal,delegated,{turnId})=>{
      calls.push({...payload,signal,delegated,turnId});return reply(calls.length);
    }
  });
  return {tasks,calls,posts,events,feedback,
    input(delta,end_ms,event_id){tasks.input({delta,start_ms:end_ms-200,end_ms,event_id});},
    delegate(id,offset_ms){tasks.delegate({delegation:{id,target:'client'},offset_ms});},
    async tick(ms){
      now+=ms;
      for(const [fn,at] of timers)if(at<=now){timers.delete(fn);await fn();}
    }
  };
}

test('one paid decision joins a delayed ASR tail and distinct deltas sharing an end time',async t=>{
  const {tasks,input,delegate,tick,calls,events}=setup(t);
  tasks.hold();input('第一段',1000,'private1');tasks.release();await tick(170);
  input('第二段',1200,'private2');input('第三段',1200,'private3');input('第三段',1200,'private3');
  delegate('private4',1200);delegate('private4',1200);await tick(500);
  assert.deepEqual(calls.map(c=>c.text),['第一段第二段第三段']);
  assert.match(calls[0].turnId,/^[A-Za-z0-9_-]{1,64}$/);
  assert.ok(calls[0].delegated);
  input('还有补充',1400);await tick(2000);
  assert.equal(calls.length,1);
  assert.doesNotMatch(JSON.stringify(events),/private|第一段|第二段|第三段|还有补充/);
});

test('late delegation receives the prior fact silently, never the new action',async t=>{
  const {tasks,input,delegate,tick,calls,posts}=setup(t,n=>({ok:true,tool:n===1?'set_light':'set_view'}));
  tasks.hold();input('调光',300);tasks.release();tasks.output('好的');await tick(500);
  tasks.hold();input('镜头',2810);delegate('old',300);delegate('new',2810);tasks.release();await tick(500);
  assert.equal(calls.length,2);
  assert.notEqual(calls[0].turnId,calls[1].turnId);
  const prior=posts.filter(e=>e.delegation_id==='old');
  assert.equal(prior.length,1);assert.equal(prior[0].type,'session.thinking.append');
  assert.match(prior[0].content,/调光/);
  assert.match(posts.at(-1).content,/镜头/);assert.equal(posts.at(-1).delegation_id,'new');
  assert.match(calls[1].history.at(-1).content,/好的[\s\S]*调光/);
});

test('manual takeover clears queued operations and prevents late delegates from reviving them',async t=>{
  const {tasks,input,delegate,tick,calls}=setup(t);
  tasks.hold();input('去看窗外',1100);tasks.release();tasks.manual();delegate('stale',1100);await tick(2600);
  assert.equal(calls.length,0);
  tasks.hold();input('再试一次',4000);tasks.release();await tick(500);
  assert.deepEqual(calls.map(c=>c.text),['再试一次']);
});

for(const interrupt of ['hold','manual','cancel']){
  test(interrupt+' invalidates in-flight steps and prevents late success',async t=>{
    let resolve;
    const {tasks,input,tick,calls,feedback,posts}=setup(t,()=>new Promise(r=>{resolve=r;}));
    tasks.hold();input('动作组合',900);tasks.release();void tick(500);
    tasks[interrupt]();
    assert.ok(calls[0].signal.aborted);
    resolve({ok:true,tool:'play_sequence',completedSteps:3});await Promise.resolve();
    assert.equal(feedback.length,0);assert.equal(posts.length,0);
  });
}

test('a style send without acknowledgement never becomes an applied style',async t=>{
  const {tasks,input,tick,feedback,events}=setup(t,()=>({ok:true,tool:'set_voice_style',status:'sent'}));
  tasks.hold();input('语气',500);tasks.release();await tick(500);
  assert.match(feedback[0],/未确认/);
  assert.equal(events.at(-1).status,'style_pending');
});

test('partial success, timeout and pending end are reported distinctly without private text',async t=>{
  const {tasks,input,tick,feedback,events}=setup(t,n=>{
    if(n===1)return {ok:false,tool:'play_sequence',completedSteps:2,reason:'busy'};
    if(n===2)throw Object.assign(new Error('sensitive'),{kind:'timeout'});
    return {ok:true,tool:'end_call',status:'scheduled'};
  });
  for(const n of [1,2,3]){tasks.hold();input('private',n*3000);tasks.release();await tick(500);}
  assert.match(feedback[0],/2 步.*其他动作/);
  assert.match(feedback[1],/超时/);assert.match(feedback[2],/安排.*挂断/);
  assert.doesNotMatch(JSON.stringify(events),/private|sensitive/);
});

test('a silent hint never becomes spoken commentary',async t=>{
  const {tasks,input,delegate,tick,posts}=setup(t,()=>({hint:{emotion:'caring'}}));
  delegate('lead',1100);tasks.hold();input('今天',1100);tasks.release();await tick(500);
  assert.ok(posts.length>0&&posts.every(e=>e.type==='session.thinking.append'));
});

test('spoken state comes from visible control labels and registered outfits and gestures',async t=>{
  const old={};
  const patch={
    DailyScenes:{options:{hall:{label:'大厅'}}},DailyMotion:{catalog:{greet:{label:'问候'}}},
    DailyWardrobe:{presets:{jacket:{label:'夹克'}}},
    document:{querySelectorAll:()=>['view','expr','facing'].map((key,i)=>({dataset:{[key]:'x'},textContent:['全身','欢笑','正面'][i]}))}
  };
  for(const [key,value] of Object.entries(patch)){old[key]=globalThis[key];globalThis[key]=value;}
  try{
    const {tasks,input,tick,posts}=setup(t,()=>({ok:true,tool:'read_scene',scene:'hall',light:'dusk',
      objects:['book'],view:'x',facing:'x',expression:'x',gesture:'greet',outfit:'jacket'}));
    tasks.hold();input('当前状态',800);tasks.release();await tick(500);
    assert.match(posts.at(-1).content,/大厅.*暮光.*全身.*正面.*欢笑.*夹克.*问候.*书/);
    assert.doesNotMatch(posts.at(-1).content,/[A-Za-z{}]/);
  }finally{
    for(const key of Object.keys(patch))if(old[key]===undefined)delete globalThis[key];else globalThis[key]=old[key];
  }
});

function audio(rate){
  const events=[],played=[];
  const gate=new TurnGate(rate,1800,type=>events.push(type));
  const mic=new Float32Array(128),remote=new Float32Array(128),out=new Float32Array(128);
  return {events,played,push(ms,local=0,peer=0){
    const count=Math.round(rate*ms/128000);
    mic.fill(local);remote.fill(peer);
    for(let i=0;i<count;i++){
      gate.step(remote,mic,out);if(out[0])played.push(out[0]);
    }
    return count;
  }};
}
for(const rate of [44100,48000]){
  test('preserve early onset after 40 ms silence at '+rate,()=>{
    const {push,played}=audio(rate);
    push(600,.1);push(40);const n=push(750,0,.25);push(970);
    assert.equal(played.length,0);
    push(2000);
    assert.deepEqual(played,Array(n).fill(.25));
  });
}
test('a very short continuation discards interrupted captions with the buffered response',()=>{
  const {push,played,events}=audio(48000);
  push(500,.1);push(100,0,.125);push(200,.1,.125);push(80);push(300,0,.5);push(2500);
  assert.deepEqual(events.slice(0,3),['hold','discard','release']);
  assert.ok(played.length>0&&played.every(x=>x===.5));
});
