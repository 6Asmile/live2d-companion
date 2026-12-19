import {api,voicePackets} from './speaker.mjs';
import {roomState,applyTool} from './room.mjs';

// Pi selects the intent and target from the available tools. Keep a final
// veto for quoted, hypothetical and withdrawn instructions, regardless of room.
export function permits(text,name){
  if(!['change_scene','read_scene','focus_object','set_light','play_gesture'].includes(name))return false;
  const clause=text.split(/(?:[，,。；;！？!?]\s*|改成|改为|还是|而是)/u).filter(x=>x.trim()).at(-1)||'';
  return !!clause.trim()&&!/不要|不用|别再|别去|别换|不想|不需要|假如|假设|如果|不准|不许|先别|算了|取消|停止|“|「|他让我|她让我|他说|她说|不去|不换|别调|不用动|不要动|先不|别做/.test(clause);
}
export async function* piPackets(payload,signal,{delegated=false,spoken=false}={}){
  const room=roomState();
  let receipt=null;
  const packets=voicePackets('/api/studio/agent',{...payload,confirm:true,room,delegated,spoken},signal);
  for await(const item of packets){
    if(item.tool&&!receipt){
      const result=permits(payload.text,item.tool)?await applyTool(item,room,signal):{ok:false,...roomState()};
      receipt={...result,tool:item.tool,target:item.target};
      if(signal.aborted)throw new DOMException('取消','AbortError');
      await api('/api/scene-receipt',{ticket:item.ticket,...receipt},signal);
    }
    if(item.completed&&delegated&&receipt){yield {receipt};return;}
    if(receipt?.tool==='play_gesture'&&item.answer){
      for(const segment of item.answer.segments)segment.gesture='none';
    }
    if(!item.tool)yield item;
  }
}
export async function piReply(payload,signal,delegated=false){
  for await(const item of piPackets(payload,signal,{delegated})){
    if(delegated)return item.receipt||{hint:item.hint};
    if(item.answer)return item.answer;
  }
  throw Error('没有收到 Pi 的回复。');
}

// Live sometimes responds without delegating. Join transcript and delegation
// into one cancellable operation per settled turn, in either arrival order.
// The audio graph never waits for the side channel.
export function liveTasks(session,{enabled=false,timing,hint,feedback,request=piReply,revision=()=>roomState().revision}={}){
  const seen=new Set(),history=[];
  let serial=0,timer,end=-1,turn=null,held=false,stopped=false;
  const wait=({low:1800,medium:920,high:550})[timing]??920;
  const post=(type,id,content)=>{
    if(stopped||session.closing||session.cleaned||session.dc.readyState!=='open')return;
    session.dc.send(JSON.stringify({type:'session.'+type+'.append',event_id:'daily_'+(++serial),delegation_id:id,content}));
  };
  function fresh(){
    clearTimeout(timer);
    turn?.controller?.abort();
    if(turn?.text&&turn.controller){
      history.push({role:'user',content:turn.text});
      if(turn.reply||turn.result)history.push({role:'assistant',content:turn.reply||turn.result});
      if(history.length>6)history.splice(0,history.length-6);
    }
    return turn={text:'',id:null,updated:performance.now()};
  }
  function report(t){
    if(t!==turn||stopped||t.reported)return;
    if(!t.result&&!t.id)return;
    // Avoid prompting a second spoken acknowledgement if the assistant
    // already responded independently. Still give it the actual outcome.
    const silent=!t.id&&t.reply&&t.success;
    post(silent?'thinking':'commentary',t.id,t.result||'没有执行操作，根据用户原意继续对话。');
    t.reported=true;
  }
  async function run(){
    const t=turn;
    if(stopped||held||!t||t.controller)return;
    if(!enabled||!t.text.trim()){
      if(t.id)report(t);
      return;
    }
    const controller=t.controller=new AbortController();
    try{
      const result=await request({text:t.text.trim(),history:history.slice()},controller.signal,true);
      if(t!==turn||controller.signal.aborted)return;
      if(result?.hint)hint?.(result.hint);
      else if(result?.ok&&revision()===result.revision){
        t.success=true;t.result='本轮操作已确认。已经回应过就无需复述。'+JSON.stringify(result);
        feedback?.(({change_scene:'已换景',focus_object:'已看向物件',play_gesture:'已做动作',read_scene:'已查看',set_light:'已调光'})[result.tool]);
      }else{
        t.result='本轮操作未完成，不要声称成功。';
        feedback?.('操作未完成');
      }
    }catch{
      if(t!==turn||controller.signal.aborted)return;
      t.result='本轮联动未确认，不要声称成功。';
      feedback?.('联动未确认');
    }
    t.finished=true;report(t);
  }
  function schedule(ms){
    clearTimeout(timer);
    if(!held&&!stopped&&turn&&!turn.controller&&(enabled||turn.id))timer=setTimeout(run,ms);
  }
  return {
    cancel(){
      stopped=true;clearTimeout(timer);turn?.controller?.abort();turn=null;history.length=0;
    },
    hold(){
      held=true;clearTimeout(timer);
      if(turn?.controller)fresh();
    },
    release(){
      held=false;schedule(120);
    },
    output(delta){
      if(enabled&&turn)turn.reply=((turn.reply||'')+delta).slice(-600);
    },
    input(msg){
      if(stopped||(!enabled&&!turn?.id)||!msg.delta)return;
      if(Number.isFinite(msg.end_ms)&&msg.end_ms<=end)return;
      const t=!turn||turn.controller||turn.reported?fresh():turn;
      t.text=(t.text+msg.delta).slice(-2000);
      t.updated=performance.now();
      if(Number.isFinite(msg.end_ms))end=msg.end_ms;
      schedule(wait);
    },
    delegate(msg,active=enabled){
      const id=msg.delegation?.id;
      if(stopped||!id||msg.delegation.target!=='client'||seen.has(id))return;
      seen.add(id);
      if(seen.size>128)seen.delete(seen.values().next().value);
      post('thinking',id,'');
      if(!active||!enabled||end>=0&&msg.offset_ms<end-5000){
        queueMicrotask(()=>post('commentary',id,'未执行操作，请继续对话。'));return;
      }
      const t=turn||fresh();
      if(t.id||t.reported||performance.now()-t.updated>7500){
        post('commentary',id,'不重复执行操作，以最近一次确认的结果为准。');return;
      }
      t.id=id;
      if(t.finished)report(t);
      else schedule(t.text?Math.max(160,wait-(performance.now()-t.updated)):wait);
    }
  };
}
