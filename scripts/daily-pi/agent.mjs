// One isolated Pi turn. The browser owns the displayed, acknowledged history.
// No filesystem, shell, MCP servers or ambient provider credentials.
import {Agent} from '@earendil-works/pi-agent-core';
import {createModels} from '@earendil-works/pi-ai';
import {openaiProvider} from '@earendil-works/pi-ai/providers/openai';
import {arr,bool,int,obj,oneOf,opt} from '@earendil-works/pi-schema';
import {createInterface} from 'node:readline';

const lines=createInterface({input:process.stdin,crlfDelay:Infinity});
const reader=lines[Symbol.asyncIterator]();
const send=event=>process.stdout.write(JSON.stringify(event)+'\n');
let agent,networkFailure=false;
try{
  const cfg=JSON.parse((await reader.next()).value);
  const models=createModels();
  models.setProvider(openaiProvider());
  const model=models.getModel('openai',cfg.model);
  if(model?.baseUrl!=='https://api.openai.com/v1')throw Error('unknown model');
  let didUse=false,requests=0;
  const targets=cfg.targets;
  const pick=(values,description)=>oneOf(values,{type:'string',description});
  const timing={
    durationMs:opt(int({minimum:0,maximum:20000,description:'持续毫秒，未指定时省略。'})),
    hold:opt(bool({description:'只有明确要求保持时才为真。'}))
  };
  const gestures={...timing,side:opt(pick(['left','right','auto'],'以角色自身左右为准。')),
    expression:opt(pick(['none',...(targets.set_expression||[]).filter(x=>x!=='all')],'与动作同时展示的单个表情。'))};
  const descriptions={
    read_scene:'查询角色、视角、表情、房间、灯光和可注视的物件。',
    set_view:'调整画面取景。全身 full，半身 bust，特写 portrait，衣装 fabric，手部 hands，脚步 feet。',
    set_facing:'切换朝向。front 正面，left/right 侧身，oblique 斜侧，profile 完全侧脸。',
    set_expression:'展示或保持面部表情。要依次看全部表情时使用 all。可与单个动作一起改用 play_gesture。',
    release_expression:'解除保持，恢复自然神态。',
    play_gesture:'展示指定姿势。可同时指定单个表情、左右手、时长与保持。普通聊天无需调用。',
    stop_performance:'停止当前动作或表演，不结束通话。',
    change_scene:'更换背景。画室 atelier，观星台 observatory，书房 rain_study，花房 conservatory，露台 balcony，教室 classroom，纯色 plain。',
    set_light:'切换光照。auto 恢复随景变化。',
    focus_object:'只看向当前场景内存在的物件。无法拿起、移动或看见真实世界物品。',
    set_outfit:'切换当前衣橱中的整套搭配。白银骑士 knight，星海学院 sailor，晴空运动 sport，琥珀花庭 amber，月下鸢尾 iris，杏仁奶霜 pearl，丁香微星 lilac，珍珠蔷薇 satin，月白开衫 celeste，月白吊带 silk，青瓷玉兰 jade。',
    set_voice_style:'改变通话语调 quiet、natural 或 lively。保持当前语气用 current。仅明确要求跨会话保存才设 remember。',
    end_call:'仅限用户明确要求立刻挂断当前这通电话。告别、提问、假设、引述、改口、犹豫或不确定时绝不调用。',
    play_sequence:'按顺序执行多个操作。最多八步，总时长 22 秒以内。全部表情请优先直接使用 set_expression 的 all。'
  };
  const ordered=Object.keys(targets).filter(k=>!['read_scene','play_sequence','set_voice_style','end_call'].includes(k));
  const step=obj({tool:pick(ordered,'本步骤操作'),target:pick([...new Set(ordered.flatMap(k=>targets[k]).filter(x=>x!=='all'))],'取对应操作可用的目标。无需参数时用空字符串。'),...gestures});
  function parameters(name){
    if(name==='play_sequence')return obj({steps:arr(step,{minItems:1,maxItems:8})});
    if(targets[name][0]==='')return obj({});
    const fields=name==='play_gesture'?gestures:name==='set_expression'?timing:
        name==='set_voice_style'?{remember:opt(bool({description:'明确要求记住此语气才为真。'}))}:{};
    return obj({target:pick(targets[name],'当前页面可用的目标。'),...fields});
  }
  const tools=Object.keys(targets).map(name=>({
    name,label:name,description:descriptions[name],parameters:parameters(name),
    async execute(id,args,signal){
      if(didUse||signal?.aborted)throw Error('Only one action per request');
      didUse=true;
      send({...args,tool:name,target:args.target||''});
      const receipt=JSON.parse((await reader.next()).value);
      return {content:[{type:'text',text:JSON.stringify(receipt)}],details:receipt,terminate:cfg.delegated};
    }
  }));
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
    '\n用户明确请你操作页面或查询时调用合适工具，每轮只调用一个。组合需求用 play_sequence，动作配表情用 play_gesture。'+
    '结合上文理解口语、省略、指代和语音转写误差，以最后的改口为准。只判断最新一句，不重做历史指令。'+
    '按目标分别理解否定和授权，只执行明确要求且没有撤回的部分。引用、设想、意图不清或闲聊不要操作。绝不猜测未列出的目标。'+
    '只有工具返回 ok 为真才能说明已确认的部分，未完成和部分完成要如实说明。未收到 remembered 为真不能声称已记住。收到结果后直接回答，不再调用工具。'+
    '当前场景信息 '+JSON.stringify(cfg.room);
  agent=new Agent({initialState:{model,systemPrompt,messages,tools,thinkingLevel:'off'},toolExecution:'sequential',
    getApiKey:p=>p==='openai'?cfg.token:undefined,
    streamFn:(m,context,opts)=>{
      if(++requests>(cfg.delegated?1:2))throw Error('Turn limit');
      return models.streamSimple(m,context,{...opts,maxRetries:0,fetch:async(url,init)=>{
        const u=new URL(typeof url==='string'?url:url.url??url.href);
        if(u.origin!=='https://api.openai.com')throw Error('Invalid endpoint');
        const r=await fetch(url,{...init,redirect:'error'}).catch(error=>{networkFailure=true;throw error;});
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
  send({failure:err.message==='unknown model'?'model':networkFailure?'network':'turn'});
}finally{
  agent?.abort();
  lines.close();
  process.stdin.unref?.();
}
