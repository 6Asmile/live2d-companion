// One isolated Pi turn. The browser owns the displayed, acknowledged history.
// No filesystem, shell, MCP servers or ambient provider credentials.
import {Agent} from '@earendil-works/pi-agent-core';
import {createModels} from '@earendil-works/pi-ai';
import {openaiProvider} from '@earendil-works/pi-ai/providers/openai';
import {arr,bool,int,obj,oneOf,opt,union} from '@earendil-works/pi-schema';
import {createInterface} from 'node:readline';

const lines=createInterface({input:process.stdin,crlfDelay:Infinity});
const reader=lines[Symbol.asyncIterator]();
const send=event=>process.stdout.write(JSON.stringify(event)+'\n');
let agent,networkFailure=false,invalidTool=false;
try{
  const cfg=JSON.parse((await reader.next()).value);
  const models=createModels();
  models.setProvider(openaiProvider());
  const model=models.getModel('openai',cfg.model);
  if(model?.baseUrl!=='https://api.openai.com/v1')throw Error('unknown model');
  let didUse=false,requests=0;
  const targets=cfg.targets,sceneObjects=cfg.sceneObjects||{};
  const pick=(values,description)=>oneOf(values,{type:'string',description});
  const timing={
    durationMs:opt(int({minimum:0,maximum:20000,description:'明确指定持续时间时填毫秒数，到期释放。未指定时省略。'})),
    hold:opt(bool({description:'只在要求保持且没有指定持续时间时设为真。指定时长优先。'}))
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
    use_object:'只在明确要求操作虚拟物件时调用。开关窗 open_window/close_window，使用或收起望远镜 use_telescope/close_telescope，打开书 open_book，向后或向前翻一页 next_page/previous_page。询问状态用 read_scene，注视用 focus_object。不能控制现实设备。',
    set_outfit:'切换当前衣橱中的整套搭配。白银骑士 knight，星海学院 sailor，晴空运动 sport，琥珀花庭 amber，月下鸢尾 iris，杏仁奶霜 pearl，丁香微星 lilac，珍珠蔷薇 satin，月白开衫 celeste，月白吊带 silk，青瓷玉兰 jade。',
    set_voice_style:'改变通话语调 quiet、natural 或 lively。保持当前语气用 current。仅明确要求跨会话保存才设 remember。',
    end_call:'仅限用户明确要求立刻挂断当前这通电话。告别、提问、假设、引述、复述、改口、犹豫或不确定时绝不调用。',
    play_sequence:'按顺序执行多个操作。最多八步，总时长 22 秒以内。换景后按新场景的物件选择 focus_object。全部表情请直接使用 set_expression 的 all。'
  };
  // A single focus command is scoped to the current room. A sequence can
  // reach objects in other rooms, even if this room has none. The bridge
  // simulates every transition before the browser receives the plan.
  function sequenceSchema(){
    const allowed={...targets};
    const objects=[...new Set([...(targets.focus_object||[]),...Object.values(sceneObjects).flat()])];
    if(objects.length)allowed.focus_object=objects;
    const uses=[...new Set([...(targets.use_object||[]),...Object.values(cfg.sceneActions||{}).flat()])];
    if(uses.length)allowed.use_object=uses;
    const steps=[];
    for(const [name,values] of Object.entries(allowed)){
      if(['read_scene','play_sequence','set_voice_style','end_call'].includes(name))continue;
      const options=values.filter(x=>x!=='all');
      if(!options.length)continue;
      steps.push(obj({
        tool:pick([name],descriptions[name]),
        target:pick(options,'这一步的目标。无需目标时填空字符串。'),
        ...(name==='play_gesture'?gestures:name==='set_expression'?timing:{})
      }));
    }
    return obj({steps:arr(union(steps),{minItems:1,maxItems:8})});
  }
  function parameters(name){
    if(name==='play_sequence')return sequenceSchema();
    if(targets[name][0]==='')return obj({});
    const fields=name==='play_gesture'?gestures:name==='set_expression'?timing:
        name==='set_voice_style'?{remember:opt(bool({description:'明确要求记住此语气才为真。'}))}:{};
    return obj({target:pick(targets[name],'当前页面可用的目标。'),...fields});
  }
  const tools=Object.keys(targets).map(name=>({
    name,label:name,description:descriptions[name],parameters:parameters(name),
    async execute(id,args){
      didUse=true;
      send({...args,tool:name,target:args.target||''});
      const receipt=JSON.parse((await reader.next()).value);
      return {content:[{type:'text',text:JSON.stringify(receipt)}],details:receipt};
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
    '按目标分别理解否定和授权，只执行明确要求且没有撤回的部分。查询当前状态用 read_scene。复述、引用、设想、意图不清或闲聊不要操作。绝不猜测未列出的目标。'+
    '当前可见物件以当前场景信息 objects 为准。序列中的每次 change_scene 都会更新可见物件。换景后的物件清单 '+JSON.stringify(sceneObjects)+'，对应的 use_object 操作 '+JSON.stringify(cfg.sceneActions||{})+'。'+
    '只有工具返回 ok 为真才能说明已确认的部分。visible 表示动作已入镜，scheduled 表示等待收尾，均未结束。若部分完成只确认 completedSteps 步并说明停止原因。未收到 remembered 为真不能声称已记住。收到结果后直接回答，不再调用工具。'+
    '当前场景信息 '+JSON.stringify(cfg.room);
  agent=new Agent({initialState:{model,systemPrompt,messages,tools,thinkingLevel:'off'},toolExecution:'sequential',
    beforeToolCall:async({assistantMessage},signal)=>{
      if(signal?.aborted||didUse||assistantMessage.content.filter(b=>b.type==='toolCall').length!==1){
        invalidTool=true;
        return {block:true,terminate:true,reason:'一次只能提交一个动作计划，多个动作应放入同一序列。'};
      }
    },
    afterToolCall:async({result,isError})=>({
      isError:isError||result.details?.ok!==true,
      terminate:cfg.delegated===true
    }),
    getApiKey:p=>p==='openai'?cfg.token:undefined,
    streamFn:(m,context,opts)=>{
      if(invalidTool)throw Error('Invalid tool');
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
  agent.subscribe(event=>{
    // The SDK can reject unknown tools or invalid schemas before execute().
    // Preserve the distinction from an actual failed page receipt.
    if(event.type==='tool_execution_end'&&event.isError&&!didUse)invalidTool=true;
  });
  await agent.prompt(cfg.text);
  const msg=agent.state.messages.at(-1);
  if(invalidTool)send({failure:'invalid_tool'});
  else if(cfg.delegated&&didUse)send({completed:true});
  else if(msg?.role!=='assistant'||['error','aborted','toolUse'].includes(msg.stopReason))throw Error('incomplete');
  else send({reply:msg.content.filter(x=>x.type==='text').map(x=>x.text).join('')});
}catch(err){
  send({failure:err.message==='unknown model'?'model':invalidTool?'invalid_tool':networkFailure?'network':'turn'});
}finally{
  agent?.abort();
  lines.close();
  process.stdin.unref?.();
}
