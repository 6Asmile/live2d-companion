import {toolNames} from './diagnostics.mjs';

// Pi chooses what to do. This final veto handles withdrawals, quoted requests
// and mixed clauses. It cannot promote a transcript into a new command.
const scope={
  set_light:/灯|光照|光线|调光|照明|lighting|lights?/i,
  set_view:/镜头|全身|半身|取景|特写|画面|拉近|拉远|zoom|camera/i,
  set_expression:/表情|笑|脸|眼睛|神态|expression/i,
  play_gesture:/动作|手|臂|步|膝|腿|点头|摇头|腰|gesture|wave/i,
  set_outfit:/衣|装|裙|穿|outfit/i,
  set_facing:/转身|朝向|侧身|侧脸|侧面|turn around/i,
  change_scene:/换景|场景|背景|房间|去|移步|地方|环境|scene|room/i,
  focus_object:/看向|望向|盯着|look at/i,
  set_voice_style:/声调|语气|口吻|语调|说话|声线|tone|voice/i
};
const deny=/^(?:你|请|麻烦|就|先|还是|能不能|暂时|现在|我|我们|真的|可|千万|也|都|那|可以|了)*(?:不想|别|不要|不用|不需要|不必|不准|不许|不再|先不|不去|不换|不做|不调|禁止|算了|取消|停止|不可以)|^(?:please\s+)?(?:don['’]?t|do not|never|cancel|stop)\b/i;
const quoted=/[“「『"]|(?:他|她|别人|有人|刚才|假装|举例)(?:说|让我)|(?:复述|转述|引用|翻译|怎么说|举个例子)|\b(?:quote|hypothetically|translate)\b/i;
const doubtful=/假如|假设|如果(?!可以|方便|能的话)|要是|(?:会不会|能不能|是否).*(?:误|自动)|\bif\b/i;
export function explicitHangup(text){
  if(!text||quoted.test(text)||doubtful.test(text)||
     /[?？]|别|不|先等|等等|取消|假装|以后|稍后|一会儿|再过|如何|怎么|为什么|测试|说出|是不是|听到|能否|可以吗|不要|or not|\b(?:not|never|don['’]?t|how|could|would|can)\b/i.test(text))return false;
  const part=text.trim().replace(/[。!！，,.\s]+$/u,'').split(/[，。！,;；]/).at(-1).replace(/\s+/gu,'');
  return /^(?:嗯|好|那|行|就|先|现在|请|麻烦|可以|你|来|直接|帮我|给我|把|这个|这次|今天|到这儿|到这里|到这|电话|本次|通话|这通|我们)*(?:挂断|挂掉|挂了|挂电话|挂一下电话|结束(?:这次|当前|本次|这通)?通话|关闭通话|断开通话)(?:一下|这通|这次|电话|通话|了|吧|啦|啊|谢谢|咯|哈)*$/u.test(part)||
    /^(?:please\s+)?(?:hang up|end (?:this|the) call|disconnect (?:this|the) call)(?: now| please)?[.!]*$/i.test(text.trim());
}
export function wantsSavedStyle(text){
  return !quoted.test(text)&&!doubtful.test(text)&&!/(?:不|别|无需).{0,5}(?:记|保存|以后|下次|默认)|仅本次|这次就好|don['’]?t|do not/i.test(text)
    &&/记住|存下|保存|默认|以后(?:都|就|一直)|下次(?:也|还)|\b(?:remember|save|default|from now on)\b/i.test(text);
}
export function permits(text,name){
  if(!Object.hasOwn(toolNames,name)||typeof text!=='string'||!text.trim())return false;
  if(name==='end_call')return explicitHangup(text);
  const line=text.trim().replace(/如果(?:可以|方便|能的话)/g,'').replace(/(?:不必|不用|别)(?:多说|说话|解释|回答)(?:了)?/g,'');
  if(quoted.test(line)||doubtful.test(line))return false;
  const clauses=line.split(/[，,。；;！？!?\n]|(?:改成|改为|而是)/u).map(x=>x.trim()).filter(Boolean);
  if(!clauses.length)return false;
  if(/^(?:算了|取消|停下|先停|停止|别了|别动|不用了|不必了|cancel|stop)(?:吧|了)?$/i.test(clauses.at(-1)))
    return name==='stop_performance';
  if(name==='play_sequence')return true; // Each step is separately checked.
  const explicit=scope[name];
  return !clauses.some((part,i)=>{
    if(!deny.test(part))return false;
    if(name==='stop_performance'&&/^(?:取消|停下|停止|stop|cancel)/i.test(part))return false;
    if(name==='release_expression'&&/^(?:取消|停止|不用再保持)/.test(part))return false;
    if(i===0&&clauses.length===1)return true;
    // A veto concerning a different control does not cancel this action.
    if(explicit&&!explicit.test(part)&&Object.values(scope).some(re=>re.test(part)))return false;
    if(i<clauses.length-1&&/(?:改成|改为|而是)/.test(line)&&!deny.test(clauses.at(-1)))return false;
    return true;
  });
}
