// Preload in the test process only. No fetch ever reaches a remote endpoint.
import assert from 'node:assert/strict';

let requests=0;
globalThis.fetch=async (_url,init)=>{
  requests++;
  if(process.env.PI_TEST_CASE==='web'&&requests===2){
    const body=JSON.parse(init.body);
    assert.equal(body.tools[0].type,'web_search');
    assert.equal(body.input,'public data');
    return Response.json({status:'completed',output:[{type:'web_search_call',status:'completed'},
      {type:'message',content:[{type:'output_text',text:'demo [1]',annotations:[
        {type:'url_citation',title:'test',url:'https://example.org/',start_index:5,end_index:8}]}]}]});
  }
  assert.equal(requests,1);
  const body=JSON.parse(init.body);
  const get=name=>body.tools.find(t=>t.name===name);
  assert.equal(get('focus_object'),undefined); // the initial room has no props
  const variants=get('play_sequence').parameters.properties.steps.items.anyOf;
  const targets=name=>variants.find(t=>t.properties.tool.enum.includes(name))?.properties.target.enum;
  assert.deepEqual(targets('change_scene'),['observatory']);
  assert.deepEqual(targets('focus_object').sort(),['moon','telescope']);
  assert.equal(get('use_object'),undefined);
  assert.deepEqual(targets('use_object').sort(),['close_telescope','use_telescope']);
  assert.equal(targets('end_call'),undefined);
  const steps=[{tool:'change_scene',target:'observatory'},{tool:'focus_object',target:'moon'}];
  if(process.env.PI_TEST_CASE==='scope')steps[1]={tool:'use_object',target:'use_telescope'};
  if(process.env.PI_TEST_CASE==='bad-args')steps[1].target='not_available';
  const calls=[{type:'function_call',id:'fc_1',call_id:'call_1',name:'play_sequence',arguments:JSON.stringify({steps})}];
  if(process.env.PI_TEST_CASE==='two-calls')calls.push({...calls[0],id:'fc_2',call_id:'call_2'});
  if(process.env.PI_TEST_CASE==='parallel'){
    calls[0].name='set_light';calls[0].arguments=JSON.stringify({target:'moon'});
    calls.push({...calls[0],id:'fc_2',call_id:'call_2',name:'set_view',arguments:JSON.stringify({target:'full'})});
  }
  if(process.env.PI_TEST_CASE==='card'){
    assert.equal(get('search_web'),undefined);
    calls[0].name='show_card';calls[0].arguments=JSON.stringify({kind:'code',title:'test',text:'<b>safe</b>'});
  }
  if(process.env.PI_TEST_CASE==='web'){
    calls[0].name='search_web';calls[0].arguments=JSON.stringify({query:'public data'});
  }
  const events=[{type:'response.created',response:{id:'resp_1'}}];
  for(const [output_index,item] of calls.entries()){
    events.push({type:'response.output_item.added',item:{...item,arguments:''},output_index},
      {type:'response.output_item.done',item,output_index});
  }
  events.push({type:'response.completed',response:{id:'resp_1',status:'completed',output:calls}});
  return new Response(events.map(e=>'data: '+JSON.stringify(e)+'\n\n').join(''),
    {status:200,headers:{'content-type':'text/event-stream'}});
};
