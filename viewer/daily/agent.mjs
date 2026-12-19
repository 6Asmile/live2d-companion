import {api,voicePackets} from './speaker.mjs';
import {roomState,applyTool} from './room.mjs';

// Tools may change only this page. Ambiguous chat never authorizes a side effect.
export function permits(text,name){
  if(/不要|不用|别再|别去|别换|不想|不需要|假如|假设|如果|不准|不许|先别|算了|取消|停止|“|「|他让我|她让我|他说|她说|不去|不换|别调|不用动|不要动|先不/.test(text))return false;
  const room=/画室|观星台|星星|星空|花房|教室|露台|书房|房间|场景|背景|地方/;
  const wants={
    change_scene:()=>room.test(text)&&/带|去|换|回|切|到|想看|一起看|陪我看/.test(text),
    focus_object:()=>/看|瞧|指|望向/.test(text)&&/窗|月亮|望远镜|书/.test(text),
    read_scene:()=>/哪|什么|有没|几|吗|么|[？?]/.test(text),
    set_light:()=>/打开|开灯|换|切|调|改|点亮|关灯|用/.test(text)&&/灯|光|烛火|原画/.test(text)
  };
  return Object.hasOwn(wants,name)&&wants[name]();
}
export async function* piPackets(payload,signal,{delegated=false,spoken=false}={}){
  const room=roomState();
  let receipt=null;
  const packets=voicePackets('/api/studio/agent',{...payload,confirm:true,room,delegated,spoken},signal);
  for await(const item of packets){
    if(item.tool&&!receipt){
      receipt=permits(payload.text,item.tool)?await applyTool(item,room,signal):{ok:false,...roomState()};
      if(signal.aborted)throw new DOMException('取消','AbortError');
      await api('/api/scene-receipt',{ticket:item.ticket,...receipt},signal);
    }
    if(item.completed&&delegated&&receipt){yield {receipt};return;}
    if(!item.tool)yield item;
  }
}
export async function piReply(payload,signal,delegated=false){
  for await(const item of piPackets(payload,signal,{delegated})){
    if(delegated)return item.receipt;
    if(item.answer)return item.answer;
  }
  throw Error('没有收到 Pi 的回复。');
}
export function liveTasks(session){
  const seen=new Set();
  let task=null,utterance='',end=-1,serial=0,updated=0;
  const cancel=()=>{task?.abort();task=null;};
  const post=(type,id,content)=>{
    if(session.closing||session.cleaned||session.dc.readyState!=='open')return;
    session.dc.send(JSON.stringify({type:'session.'+type+'.append',event_id:'daily_'+(++serial),delegation_id:id,content}));
  };
  return {cancel,
    input(msg){
      if(end>=0&&msg.end_ms<=end)return;
      if(end<0||msg.start_ms-end>1150||performance.now()-updated>1800){cancel();utterance='';}
      utterance=(utterance+msg.delta).slice(-1200);
      end=msg.end_ms;updated=performance.now();
      if(/取消|算了|别换|别去|停下/.test(utterance.slice(-10)))cancel();
    },
    async delegate(msg,enabled){
      const id=msg.delegation?.id;
      if(!id||msg.delegation.target!=='client'||seen.has(id))return;
      seen.add(id);
      if(seen.size>128)seen.delete(seen.values().next().value);
      cancel();
      const abort=task=new AbortController();
      try{
        post('thinking',id,'');
        await new Promise(resolve=>setTimeout(resolve,220));
        if(abort.signal.aborted)return;
        const text=utterance.trim();utterance='';
        if(!enabled||!text||performance.now()-updated>5000||Math.abs(msg.offset_ms-end)>5000||
           !['change_scene','read_scene','focus_object','set_light'].some(t=>permits(text,t))){
          post('commentary',id,'当前没有执行场景操作，请直接根据对话回应。');return;
        }
        const r=await piReply({text,history:[]},abort.signal,true);
        if(!abort.signal.aborted)post('commentary',id,r?.ok&&roomState().revision===r.revision?
          '场景操作已确认。当前状态 '+JSON.stringify(r):'未执行或场景已被用户改变，不要声称成功。');
      }catch{
        if(!abort.signal.aborted)post('commentary',id,'本次操作未获得确认，继续聊天。');
      }finally{if(task===abort)task=null;}
    }
  };
}
