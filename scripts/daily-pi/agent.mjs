// One isolated Pi turn. The browser owns the displayed, acknowledged history.
// No filesystem, shell, MCP servers or ambient provider credentials.
import {Agent} from '@earendil-works/pi-agent-core';
import {createModels} from '@earendil-works/pi-ai';
import {openaiProvider} from '@earendil-works/pi-ai/providers/openai';
import {obj,oneOf} from '@earendil-works/pi-schema';
import {createInterface} from 'node:readline';

const lines=createInterface({input:process.stdin,crlfDelay:Infinity});
const reader=lines[Symbol.asyncIterator]();
const send=event=>process.stdout.write(JSON.stringify(event)+'\n');
let agent;
try{
  const cfg=JSON.parse((await reader.next()).value);
  const models=createModels();
  models.setProvider(openaiProvider());
  const model=models.getModel('openai',cfg.model);
  if(model?.baseUrl!=='https://api.openai.com/v1')throw Error('unknown model');
  let didUse=false,requests=0;
  function tool(name,description,choices){
    return {name,label:name,description,
      parameters:obj(choices?{target:oneOf(choices,{type:'string'})}:{}),
      async execute(id,args,signal){
        if(didUse||signal?.aborted)throw Error('Only one action per request');
        didUse=true;
        send({tool:name,target:args.target||''});
        const receipt=JSON.parse((await reader.next()).value);
        return {content:[{type:'text',text:JSON.stringify(receipt)}],details:receipt,terminate:cfg.delegated};
      }};
  }
  const tools=[
    tool('play_gesture','对方明确希望看到某个动作时演示。根据动作含义选一个最贴近的可用姿势。普通交流不调用。',cfg.gestures),
    tool('read_scene','查询当前房间、光线和可示意的物件。'),
    tool('change_scene','明确要求换房间时调用。画室 atelier，观星台 observatory，书房 rain_study，花房 conservatory，露台 balcony，教室 classroom。',
      ['atelier','observatory','rain_study','conservatory','balcony','classroom']),
    tool('set_light','仅在明确要求调整灯光时，切换暮光、烛光、月光、原画。',['dusk','candle','moon','original']),
    tool('focus_object','明确请你看向望远镜、窗外、月亮或书本时调用。',['telescope','window','moon','book'])
  ];
  const messages=cfg.history.map(({role,content})=>role==='user'?{role,content,timestamp:Date.now()}:
    {role,content:[{type:'text',text:content}],model:model.id,api:model.api,provider:model.provider,
      usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,
        cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},
      stopReason:'stop',timestamp:Date.now()});
  const task=cfg.delegated?
    '你是实时聊天的表演指导。语音由另一个模型回答。需要在页面执行操作时只调用工具。'+
    '其余情况只输出严格 JSON {"emotion":"neutral","gesture":"none","intensity":0.55}，不写台词或解释。'+
    '根据整句的真实意思，选适合回应的情绪 neutral,happy,caring,sad,curious,surprised,shy 及强度 0.15 到 0.85。'+
    '有交流重音时选一个自然的伴随动作 nod,tilt,hand_to_heart,present,thinking,smile,open_arms，安静倾听、要求静止或无合适动作时用 none。':
    cfg.instructions;
  const systemPrompt=task+
    '\n用户明确请你动作、换景、看向、调光或查询时必须调用合适工具，每次最多一个。'+
    '结合上文理解口语、省略、指代和语音转写误差，以最后的改口为准。只判断最新一句，不重做历史指令。'+
    '否定、撤回、引用、设想、意图不清或闲聊不要操作。'+
    '只有工具返回 ok 为真才能说操作成功。只看向物件，不声称拿起、坐下或看到用户。收到结果后直接回答，不再调用工具。'+
    '当前场景信息 '+JSON.stringify(cfg.room);
  agent=new Agent({initialState:{model,systemPrompt,messages,tools,thinkingLevel:'off'},toolExecution:'sequential',
    getApiKey:p=>p==='openai'?cfg.token:undefined,
    streamFn:(m,context,opts)=>{
      if(++requests>(cfg.delegated?1:2))throw Error('Turn limit');
      return models.streamSimple(m,context,{...opts,maxRetries:0,fetch:async(url,init)=>{
        const u=new URL(typeof url==='string'?url:url.url??url.href);
        if(u.origin!=='https://api.openai.com')throw Error('Invalid endpoint');
        const r=await fetch(url,{...init,redirect:'error'});
        send({status:r.status});
        return r;
      }});
    }
  });
  await agent.prompt(cfg.text);
  const msg=agent.state.messages.at(-1);
  if(cfg.delegated&&didUse)send({completed:true});
  else if(msg?.role!=='assistant'||['error','aborted','toolUse'].includes(msg.stopReason))throw Error('incomplete');
  else send({reply:msg.content.filter(x=>x.type==='text').map(x=>x.text).join('')});
}catch(err){
  send({failure:err.message==='unknown model'?'model':'turn'});
}finally{
  agent?.abort();
  lines.close();
  process.stdin.unref?.();
}
