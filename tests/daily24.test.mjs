import test from 'node:test';
import assert from 'node:assert/strict';
import {planCalls,webResult,lookup} from '../scripts/daily-pi/tools.mjs';
import {cardData} from '../viewer/daily/cards.mjs';
import {groupSteps} from '../viewer/daily/plan.mjs';
import {sampleCues,mediaTime,timeline} from '../viewer/daily/accompaniment.mjs';
const call=(name,target)=>({name,arguments:{target}});
test('Pi can propose an independent pair or express order explicitly',()=>{
  const steps=[call('set_light','moon'),call('set_view','full'),call('set_facing','right')];
  const plan=planCalls(steps);
  assert.equal(plan.tool,'play_sequence');
  assert.deepEqual(groupSteps(plan.steps).map(g=>g.length),[2,1]);
  assert.deepEqual(groupSteps(plan.steps.map(({tool,target})=>({tool,target}))).map(g=>g.length),[1,1,1]);
  for(const name of ['end_call','set_voice_style','play_sequence','read_scene','set_light'])
    assert.throws(()=>planCalls([steps[0],call(name,'')]));
  assert.equal(planCalls([{name:'show_card',arguments:{}}]),null);
});
test('search requires real search completion, valid citations, and only sends a standalone query',async()=>{
  const text='Evidence [1]',a={type:'url_citation',title:'A',url:'https://example.org/',start_index:9,end_index:12};
  const data={status:'completed',output:[{type:'web_search_call',status:'completed'},
    {type:'message',content:[{type:'output_text',text,annotations:[a,{...a,url:'javascript:alert(1)'}]}]}]};
  assert.equal(webResult(data).sources.length,1);
  assert.throws(()=>webResult({...data,output:data.output.slice(1)}));
  const cfg={model:'test',token:'synthetic',history:['SECRET']};
  const response=await lookup(cfg,'public question',null,async (url,init)=>{
    assert.equal(url,'https://api.openai.com/v1/responses');
    assert.ok(!init.body.includes('SECRET'));
    const payload=JSON.parse(init.body);
    assert.equal(payload.store,false);
    assert.equal(payload.tools[0].type,'web_search');
    return Response.json(data);
  });
  assert.equal(response.text,text);
  a.url='data:bad';
  assert.throws(()=>webResult(data));
});
test('paused, stale and instrumental sections close the mouth, seek changes phase immediately',()=>{
  const base={state:'playing',positionMs:3000,rate:1,ageMs:0};
  assert.equal(mediaTime(base,120),3120);
  assert.equal(mediaTime(base,4000),null);
  assert.equal(mediaTime({...base,state:'paused'},0),null);
  const cues=[{start:3000,end:3700,open:.7,shape:.3},{start:4700,end:5500,open:.5,shape:-.3}];
  assert.ok(sampleCues(cues,3230).open>.6);
  assert.equal(sampleCues(cues,4100).open,0);
  assert.equal(sampleCues(cues,4850).shape,-.3);
  assert.equal(sampleCues([],4000).open,0);
});

test('saved cards keep declared concurrency and the separate foot channel',()=>{
  const card={name:'姿态',steps:[{tool:'set_light',target:'dusk'},
    {tool:'play_gesture',target:'heart',footwork:'heel',expression:'joy',together:true}]};
  assert.deepEqual(cardData(card),card);
  assert.throws(()=>cardData({...card,steps:[card.steps[1]]}));
  assert.throws(()=>timeline([{start:80,end:200},{start:140,end:210}]));
  assert.throws(()=>timeline([{start:30,end:80,shape:4}]));
});
test('discard external instructions, never attach history to a sensitive query',async()=>{
  let called=false;
  for(const query of ['hello@example.org','密码 abc123','token 18600000000']){
    await assert.rejects(lookup({},query,null,()=>{called=true;}),/privacy/);
  }
  assert.equal(called,false);
});
