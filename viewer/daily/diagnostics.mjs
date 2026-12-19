export const toolNames=Object.freeze({
  change_scene:'切换场景',read_scene:'查看状态',focus_object:'注视物件',set_light:'调光',set_facing:'转身',
  set_view:'调整镜头',set_expression:'表情',release_expression:'放松表情',play_gesture:'动作',
  play_sequence:'连续表演',stop_performance:'停止表演',set_outfit:'换装',set_voice_style:'语气',end_call:'挂断'
});
const names={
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
  protocol:'格式异常',refused:'已拒绝',quiet:'已减弱动作',interrupted:'已打断',waiting:'等待',
  aborted:'中断',playing:'播放中',skipped:'已跳过',applied:'已应用',degraded:'已降级',duplicate:'忽略重复'
};
const codes=new Set([...Object.keys(names),...Object.keys(toolNames)]);
// Only closed enums and numeric fields ever cross the diagnostic boundary.
// Turn keys are remapped locally, not exported as server/provider IDs.
export function diagnostics(onChange=()=>{}){
  let enabled=true,session=0,serial=0,rows=[];
  const ids=new Map();
  const data=()=>rows.map(r=>({...r}));
  const clear=()=>{rows=[];ids.clear();onChange([]);};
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
    for(const k of ['ms','count','http','upstream','step','total']){
      const n=event[k];
      if(Number.isFinite(n)&&n>=0&&n<=3600000)row[k]=Math.round(n);
    }
    rows.push(row);
    if(rows.length>120)rows.shift();
    onChange(rows);
  }
  return {data,clear,add,enable(on){enabled=!!on;if(!on)clear();}};
}
let render=()=>{};
const log=diagnostics(rows=>render(rows));
export const trace=log.add;
export const resetTrace=log.clear;
export function mountDiagnostics(){
  const $=id=>document.getElementById(id);
  const panel=$('link-log');
  if(!panel)return;
  const list=$('link-events');
  render=rows=>{
    $('link-count').textContent=rows.length?String(rows.length):'';
    $('link-export').disabled=$('link-clear').disabled=!rows.length;
    if(!panel.open)return;
    list.replaceChildren();
    if(!rows.length)list.textContent=$('link-enable').checked?'暂无记录':'记录已关闭';
    for(const r of rows.slice().reverse()){
      const item=document.createElement('li');
      const key=document.createElement('span'),detail=document.createElement('span');
      key.textContent=new Date(r.at).toTimeString().slice(0,8)+(r.turn?' #'+r.turn:'');
      detail.textContent=[toolNames[r.tool],names[r.phase],names[r.status],names[r.reason],r.http,
        r.upstream?'上游 '+r.upstream:'',r.step?r.step+'/'+r.total:'',r.ms!=null?r.ms+' ms':''].filter(Boolean).join(' · ');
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
