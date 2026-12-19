import test from 'node:test';
import assert from 'node:assert/strict';
import {combineTranscript} from '../viewer/daily/agent.mjs';
import {Affect} from '../viewer/daily/affect.mjs';
import {diagnostics} from '../viewer/daily/diagnostics.mjs';
import {liveControls,controlCall,callState} from '../viewer/daily/call-controls.mjs';
import {permits,explicitHangup,wantsSavedStyle} from '../viewer/daily/intent.mjs';

test('voice commands and captions share spacing at transcript boundaries',()=>{
  assert.equal(combineTranscript('请结束本次',' 通话。'),'请结束本次通话。');
  assert.equal(combineTranscript('先 别',' 挂 断 ，'),'先别挂断，');
  assert.equal(combineTranscript('zoom',' out'),'zoom out');
});
test('veto the withdrawn operation, retaining independent requests',()=>{
  for(const [text,tool,allowed] of [
    ['请切换场景，不要动镜头','change_scene',true],
    ['请切换场景，不要动镜头','set_view',false],
    ['别切场景，改为换衣服','set_outfit',true],
    ['换到书房，不要开灯','change_scene',true],
    ['换到书房，不要开灯','set_light',false],
    ['不要换到书房，太吵了','change_scene',false],
    ['别做动作，好吗？','play_gesture',false],
    ['别挥手','play_gesture',false],
    ['如果方便，帮忙抬手','play_gesture',true],
    ['你能帮我做个动作吗','play_gesture',true],
    ['他让我换个地方','change_scene',false],
    ['停止表演','stop_performance',true],
    ['先给我看看别的','__proto__',false],
  ])assert.equal(permits(text,tool),allowed,text);
});
test('only immediate, unambiguous end-call requests qualify',()=>{
  for(const text of ['先别挂断','请你说“挂断一下吧”','你能挂断吗？','如果以后我要挂断','别挂，我会说挂断','你能不能挂断','你挂断我就走','我说完之前不能挂断','有空再见','晚安','她说要挂断','我想知道怎么挂电话','不要说话了','don’t hang up','这句话翻译一下，挂电话','以后听到这个词就挂断','我不想让你挂断','你刚才说挂断了吗'])
    assert.equal(explicitHangup(text),false,text);
  for(const text of ['请结束本次通话。','就聊到这里，你挂断一下吧。','帮我把电话挂掉吧','Hang up please.','请你挂断电话'])
    assert.equal(explicitHangup(text),true,text);
  assert.equal(wantsSavedStyle('语调柔和一点'),false);
  assert.equal(wantsSavedStyle('先不要记住这样的语气'),false);
  assert.equal(wantsSavedStyle('请记住这种语气'),true);
});
test('diagnostics do not serialize user content, service or session ids',()=>{
  const log=diagnostics();
  for(let i=0;i<143;i++)log.add({phase:'tool',tool:'play_gesture',turnId:'secret',status:'ok',
    count:i,reason:'secret',text:'secret',key:'secret',payload:{raw:'secret'},target:'secret',event_id:'secret'});
  assert.equal(log.data().length,120);
  assert.equal(log.data()[0].count,23);
  assert.equal(log.data()[0].turn,1);
  assert.ok(!JSON.stringify(log.data()).includes('secret'));
  log.enable(false);log.add({status:'ok'});assert.deepEqual(log.data(),[]);
});
test('continuity preserves warmth but releases surprise after a short reaction',()=>{
  const f=new Affect();
  f.remember('caring',.75,10);
  assert.equal(f.listen(1700).mood,'caring');
  assert.ok(f.listen(2800).level<f.listen(500).level);
  f.remember('surprised',.75,10);
  assert.equal(f.listen(1700).mood,'neutral');
  f.reset();assert.equal(f.listen(100).mood,'neutral');
});
test('a live instruction is confirmed only by its own acknowledgement',async()=>{
  const out=[];
  const c=liveControls({channel:{readyState:'open',send:item=>out.push(JSON.parse(item))},
    style:'natural',showPending(){},speaking:()=>false});
  try{
    const a=new AbortController();
    const request=controlCall({tool:'set_voice_style',target:'quiet'},'调低声音',a.signal,{delegated:true});
    const event=out[0];
    assert.equal(event.type,'session.instructions.append');
    c.message({type:'session.instructions.appended',client_event_id:'unrelated'});
    assert.equal(callState().voiceStyle,'natural');
    c.message({type:'session.instructions.appended',client_event_id:event.event_id});
    assert.deepEqual(await request,{ok:true,voiceStyle:'quiet',remembered:false});
    const bad=controlCall({tool:'set_voice_style',target:'lively'},'活泼一些',a.signal,{delegated:true});
    a.abort();
    assert.equal((await bad).ok,false);
    assert.equal(callState().voiceStyle,'quiet');
    assert.equal(await c.changeStyle('natural',a.signal),false);
  }finally{c.close();}
  assert.equal(callState().calling,false);
});
test('manual stop, late receipt and hangup intent cannot bleed into another session',async()=>{
  let ended=0;
  const c=liveControls({channel:{},style:'natural',showPending(){},speaking:()=>false,finish:()=>ended++});
  const abort=new AbortController();
  const intent=await controlCall({tool:'end_call',target:'current'},'请挂断',abort.signal,{delegated:true});
  assert.equal(intent.status,'scheduled');assert.ok(!c.ending);
  intent.commit();assert.ok(c.ending);c.cancelEnd();assert.ok(!c.ending);
  c.close();intent.commit();assert.ok(!c.ending);assert.equal(ended,0);
});
