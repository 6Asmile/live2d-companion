export const toolNames=Object.freeze({
  search_web:'联网查证',show_card:'展示卡片',vocal_control:'演唱',follow_player:'音乐跟随',demonstrate:'演示',set_accessory:'首饰',
  change_scene:'切换场景',read_scene:'查看状态',focus_object:'注视物件',use_object:'操作物件',set_light:'调光',set_facing:'转身',
  set_view:'调整镜头',set_expression:'表情',release_expression:'放松表情',play_gesture:'动作',
  play_sequence:'连续表演',stop_performance:'停止表演',set_outfit:'换装',set_voice_style:'语气',end_call:'挂断'
});
const names={
  receiver:'接收端',expired:'超过等待时间',missing_audio:'未匹配音频',privacy:'私密信息未搜索',
  schema:'参数不匹配',conflict:'操作冲突',repeat:'重复计划',player_missing:'播放器未连接',
  search_failed:'联网请求失败',unverified:'缺少可靠来源',
  session:'通话',turn:'语音',input:'听写',hold:'倾听',release:'停声',start:'开始',cancel:'中止',
  audio:'音频',request:'请求',decision:'判断',hint:'神态',delegation:'委托',tool:'操作',step:'表演',
  result:'结果',receipt:'回执',agent:'联动',error:'失败',made:'已生成',done:'完成',completed:'完成',
  failed:'失败',ok:'已确认',cancelled:'已取消',scheduled:'等待收尾',sent:'已发送',pending:'等待',
  started:'开始',closed:'结束',rejected:'未执行',discard:'清除旧回复',manual:'手动接管',other:'其它',
  style_pending:'等待语气确认',visible:'已入镜',not_visible:'未入镜',load_failed:'素材加载失败',
  invalid_request:'请求参数异常',configuration:'检查模型设置',upstream_auth:'模型凭证不可用',
  upstream_rate:'模型服务限流',agent_runtime:'Pi 运行异常',agent_protocol:'模型返回异常',
  invalid_tool:'指令不可用',receipt_timeout:'回执超时',scene:'场景异常',service:'服务异常',
  local:'本机连接异常',unavailable:'暂不可用',cancelled_by_user:'手动中止',
  mic:'麦克风不可用',webrtc:'实时连接中断',view_locked:'取景已锁定',timeout:'超时',invalid:'格式异常',validation:'参数异常',unsupported:'暂不支持',not_requested:'未明确要求',
  busy:'正忙',not_live:'通话未连接',save_failed:'保存失败',style_unconfirmed:'语气未确认',
  accepted:'已接收',stale:'已过期',network:'连接异常',upstream:'模型服务',model:'模型不可用',
  expression:'表情',parameter:'参数',gesture:'姿势',resume:'继续播放',resumed:'已恢复',muted:'暂缓',
  checking:'边播边确认',continued:'保持播放',tentative:'疑似插话',drained:'已播完',speech:'已转写',sustained:'持续说话',overflow:'暂存耗尽',
  suspect:'可能插话',confirmed:'已确认',cleared:'已清除',voice:'声音',onset:'开始播放',caption:'字幕',mouth:'口型',
  protocol:'格式异常',refused:'已拒绝',quiet:'已减弱动作',interrupted:'已打断',waiting:'等待',
  aborted:'中断',playing:'播放中',skipped:'已跳过',applied:'已应用',degraded:'已降级',duplicate:'忽略重复'
};
const codes=new Set([...Object.keys(names),...Object.keys(toolNames)]);
// Only closed enums and numeric fields ever cross the diagnostic boundary.
// Turn keys are remapped locally, not exported as server/provider IDs.
export function diagnostics(onChange=()=>{}){
  let enabled=true,session=0,serial=0,rows=[];
  const ids=new Map(),turns=new Map();
  const summaries=()=>Array.from(turns.values(),t=>({...t}));
  const data=()=>rows.map(r=>({...r}));
  const clear=()=>{rows=[];ids.clear();turns.clear();onChange([]);};
  function add(event){
    if(!enabled)return;
    const {phase,turnId}=event;
    if(phase==='session'&&event.status==='pending'){session++;ids.clear();}
    const row={at:Date.now(),session};
    if(turnId){
      if(!ids.has(turnId))ids.set(turnId,++serial);
      if(ids.size>120)ids.delete(ids.keys().next().value);
      row.turn=ids.get(turnId);
    }
    for(const k of ['phase','status','tool','reason']){
      const v=event[k];
      if(v)row[k]=codes.has(v)?v:'other';
    }
    for(const k of ['ms','count','http','upstream','step','total','lossPermille','jitterMs','concealedPermille']){
      const n=event[k];
      if(Number.isFinite(n)&&n>=0&&n<=3600000)row[k]=Math.round(n);
    }
    if(row.turn){
      const summary=turns.get(row.turn)||{turn:row.turn,session,at:row.at};
      foldTurn(summary,row);
      turns.set(row.turn,summary);
      if(turns.size>60)turns.delete(turns.keys().next().value);
    }
    rows.push(row);
    if(rows.length>120)rows.shift();
    onChange(rows);
  }
  return {data,summaries,clear,add,enable(on){enabled=!!on;if(!on)clear();}};
}
// Delivery and performance are separate. A receipt for a rejected action
// is a valid receipt. A failed receipt cannot undo an action already shown.
function foldTurn(s,r){
  const {phase,status}=r;
  if(phase==='request')s.requestAt=r.at;
  if(phase==='tool'){
    if(r.tool)s.tool=r.tool;
    if(r.ms!=null)s.waitMs=r.ms;
    if(r.reason)s.category=r.reason;
  }
  if(phase==='caption'&&status==='discard')s.discard=r.reason;
  if(phase==='receiver'&&status==='degraded')s.jitterMs=Math.max(s.jitterMs||0,r.jitterMs||0);
  if(phase==='step'){s.step=r.step;s.total=r.total;}
  if(r.total)s.total=r.total;
  if(r.step&&(r.status==='failed'||r.status==='rejected')){s.failedStep=r.step;s.total=r.total??s.total;}
  if(phase==='result'){
    s.tool=r.tool;s.result=status;s.reason=r.reason;s.runMs=r.ms;s.count=r.count;
  }
  if(phase==='receipt')s.receipt=status;
  if(phase==='hint'||phase==='decision'){
    s.decision=phase;s.degraded=status==='degraded';
    if(!s.tool)s.waitMs=r.ms;
  }
  if(phase==='session'&&r.tool==='end_call')s.result=status;
  if((phase==='agent'||phase==='turn')&&['cancelled','failed','style_pending'].includes(status)){
    s.status=status;
    if(!s.result)s.reason=r.reason;
  }
  if(phase==='turn'&&status==='done')s.done=true;
  if(phase==='audio'&&['playing','caption','mouth'].includes(status)&&s[status]==null)s[status]=r.at;
  if(r.http)s.http=r.http;
  if(phase==='audio'&&['resumed','discard'].includes(status))s.audio=status;
}
export function describeTurn(s){
  const title=toolNames[s.tool]||(s.decision==='hint'?'神态建议':s.decision==='decision'?'对话':'本轮');
  const state=s.result||s.status||(s.decision?(s.degraded?'degraded':'completed'):'pending');
  const count=s.failedStep?'第 '+s.failedStep+' 步受阻':s.total&&[s.step,s.count].some(Number.isFinite)?
    (s.count??s.step)+'/'+s.total+' 步':'';
  const ms=n=>Number.isFinite(n)?n+' ms':'';
  const delta=s.mouth-s.playing;
  return [title,names[state],names[s.reason],count,s.http,names[s.audio],
    s.category!==s.reason&&names[s.category],names[s.discard],s.jitterMs!=null?'抖动 '+ms(s.jitterMs):'',
    Number.isFinite(delta)?'口型 '+(delta>=0?'+':'')+delta+' ms':'',
    s.waitMs!=null?'等待 '+ms(s.waitMs):'',s.runMs!=null?'执行 '+ms(s.runMs):'',
    s.receipt&&'回执'+names[s.receipt]].filter(Boolean).join(' · ');
}
let render=()=>{};
const log=diagnostics(rows=>render(rows));
export const trace=log.add;
export const resetTrace=log.clear;
export function mountDiagnostics(){
  const $=id=>document.getElementById(id);
  const panel=$('link-log');
  if(!panel)return;
  const list=$('link-events'),group=$('link-group');
  group.onchange=()=>render(log.data());
  render=rows=>{
    const recent=log.summaries();
    const byTurn=group.checked&&recent.length>0;
    $('link-count').textContent=byTurn?recent.length+' 轮':rows.length?rows.length+' 条':'';
    $('link-export').disabled=$('link-clear').disabled=!rows.length;
    if(!panel.open)return;
    list.replaceChildren();
    if(!rows.length)list.textContent=$('link-enable').checked?'暂无记录':'记录已关闭';
    for(const r of (byTurn?recent:rows.slice()).reverse()){
      const item=document.createElement('li');
      const key=document.createElement('span'),detail=document.createElement('span');
      key.textContent=new Date(r.at).toTimeString().slice(0,8)+(r.turn?' #'+r.turn:'');
      detail.textContent=byTurn?describeTurn(r):[toolNames[r.tool],names[r.phase],names[r.status],names[r.reason],r.http,
        r.upstream?'上游 '+r.upstream:'',r.step?r.step+'/'+r.total:'',r.ms!=null?r.ms+' ms':''].filter(Boolean).join(' · ');
      if(r.result==='rejected'||r.status==='failed'||r.receipt==='failed')item.className='issue';
      item.append(key,detail);list.append(item);
    }
  };
  panel.ontoggle=()=>render(log.data());
  $('link-enable').onchange=e=>{log.enable(e.target.checked);render(log.data());};
  $('link-clear').onclick=log.clear;
  $('link-export').onclick=()=>{
    const url=URL.createObjectURL(new Blob([JSON.stringify(log.data(),null,2)],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download='daily-events.json';a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1500);
  };
  render(log.data());
}
