import test from 'node:test';
import assert from 'node:assert/strict';
import {TurnGate} from '../viewer/daily/turn-worklet.mjs';
import {PitchContour} from '../viewer/daily/speech-performance.mjs';
import {liveTasks,permits} from '../viewer/daily/agent.mjs';
import {applyTool} from '../viewer/daily/room.mjs';

function rig(rate){
  const events=[],output=[],n=128;
  const gate=new TurnGate(rate,1800,(type,delay)=>events.push({type,delay}));
  const block=new Float32Array(n),local=new Float32Array(n),remote=new Float32Array(n);
  function push(ms,mic=0,speaker=0){
    local.fill(mic);remote.fill(speaker);
    for(let i=0;i<Math.round(ms*.001*rate/n);i++){
      gate.step(remote,local,block);output.push(block[0]);
    }
  }
  return {gate,events,output,push};
}
for(const rate of [44100,48000]){
  test('a breath never releases or leaks an interrupted answer at '+rate,()=>{
    const {events,output,push}=rig(rate);
    push(500,.15);push(600);push(750,0,.25);push(550,.18);push(1750);
    assert.ok(output.every(x=>x===0));
    push(500,0,.5);push(2000);
    assert.deepEqual(events.map(e=>e.type).slice(0,3),['hold','hold','release']);
    assert.ok(output.every(x=>x===0||x===.5));
    assert.ok(output.includes(.5));
  });
  test('delayed onset and tail are sample ordered at '+rate,()=>{
    const {events,output,push}=rig(rate);
    push(220,.08);push(380);push(640,0,.125);push(720,0,.375);
    assert.ok(output.every(x=>x===0));
    push(560,0,.625);push(2000);
    assert.deepEqual(events.map(e=>e.type),['hold','release','drained']);
    const accepted=output.filter(x=>x);
    assert.deepEqual(accepted,[.125,.375,.625].flatMap((x,i)=>Array(Math.round([.64,.72,.56][i]*rate/128)).fill(x)));
  });
  test('a click does not preempt speech at '+rate,()=>{
    const {events,output,push}=rig(rate);
    push(12,.3,.125);push(250,0,.125);
    assert.deepEqual(events,[]);assert.ok(output.every(x=>x===.125));
  });
}
test('pitch trend is relative to each voice and unvoiced frames relax',()=>{
  for(const start of [135,215]){
    const pitch=new PitchContour();
    let t=0;
    function measure(hz){
      const wave=Float32Array.from({length:1024},(_,i)=>.08*Math.sin(i*hz*2*Math.PI/48000));
      for(let j=0;j<6;j++)pitch.sample(wave,48000,t+=.05);
      return pitch.value;
    }
    assert.equal(measure(start),0);
    assert.ok(measure(start*1.22)>.24);
    assert.ok(measure(start*.83)<-.24);
    assert.ok(Math.abs(measure(0))<.1);
  }
});
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function session(request){
  const posted=[],hints=[];
  const tasks=liveTasks({dc:{readyState:'open',send:v=>posted.push(JSON.parse(v))}},
    {enabled:true,request,hint:h=>hints.push(h),revision:()=>8});
  return {posted,hints,tasks};
}
const delegation={delegation:{target:'client',id:'once'},offset_ms:500};
test('one Pi decision per held turn, even without a delegation, with correction context',async()=>{
  const queries=[];
  const {tasks,posted,hints}=session(async p=>{
    queries.push(p);
    return queries.length===1?{hint:{emotion:'caring',gesture:'thinking'}}:{ok:true,tool:'change_scene',revision:8};
  });
  tasks.hold();tasks.input({delta:'我们聊点',end_ms:300});tasks.hold();
  tasks.input({delta:'别的',end_ms:500});tasks.release();await delay(180);
  assert.equal(queries[0].text,'我们聊点别的');assert.equal(hints[0].emotion,'caring');
  tasks.output('好啊');tasks.hold();tasks.input({delta:'还是接着上一次吧',end_ms:900});tasks.release();
  tasks.delegate(delegation);tasks.delegate(delegation);tasks.release();await delay(180);
  assert.equal(queries.length,2);
  assert.deepEqual(queries[1].history.map(x=>x.content),['我们聊点别的','好啊']);
  assert.deepEqual(posted.map(x=>x.type),['session.thinking.append','session.commentary.append']);
  assert.equal(posted[1].delegation_id,'once');
  tasks.cancel();
});
test('a new utterance and hangup both invalidate in-flight gestures',async()=>{
  const calls=[];
  const {tasks,posted,hints}=session((_,signal)=>new Promise(resolve=>calls.push({signal,resolve})));
  for(let i=1;i<=2;i++){
    tasks.hold();tasks.input({delta:'继续',end_ms:i*300});tasks.release();await delay(180);
  }
  tasks.cancel();
  for(const call of calls){assert.ok(call.signal.aborted);call.resolve({hint:{emotion:'happy'}});}
  await delay(10);assert.equal(calls.length,2);assert.deepEqual(posted,[]);assert.deepEqual(hints,[]);
});
test('arbitrary phrasing is accepted but a withdrawal or unknown tool is not',()=>{
  assert.ok(permits('Shall we head somewhere quieter?', 'change_scene'));
  assert.ok(permits('麻烦示范一下','play_gesture'));
  assert.equal(permits('换个地方，算了。','change_scene'),false);
  assert.equal(permits('请继续','unknown'),false);
});
test('gesture tools respect manual control, quiet mode, revision and rig acknowledgement',async()=>{
  const stage={daily:true,performance:{light:'dusk'}},seen=[];
  const avatar={stage,playConversationGesture:n=>{seen.push(n);return true;}};
  globalThis.window={avatar,DailyPanel:{roomRevision:1}};
  globalThis.document={getElementById:()=>({dataset:{environment:'atelier'}})};
  try{
    const run=async(target,revision=1)=>(await applyTool({tool:'play_gesture',target},{scene:'atelier',revision},new AbortController().signal)).ok;
    assert.equal(await run('wave',0),false);
    stage.action={source:'manual'};assert.equal(await run('wave'),false);
    stage.action=null;stage.quiet=true;assert.equal(await run('wave'),false);
    stage.quiet=false;assert.equal(await run('invalid'),false);
    assert.equal(await run('wave'),true);assert.deepEqual(seen,['wave']);
  }finally{delete globalThis.window;delete globalThis.document;}
});
