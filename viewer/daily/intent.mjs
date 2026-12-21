import {toolNames} from './diagnostics.mjs';

// Pi chooses what to do. This final veto handles withdrawals, quoted requests
// and mixed clauses. It cannot promote a transcript into a new command.
const scope={
  demonstrate:/演示|展示|发丝|布料|衣料|耳坠/i,
  set_accessory:/珠宝|耳坠|首饰|配饰/i,
  vocal_control:/演唱|唱|人声|歌曲|音乐|播放|继续|暂停|停止|play|pause|stop|sing/i,
  follow_player:/跟随|音乐|播放|合唱|唱歌/i,
  set_light:/灯|光照|光线|调光|照明|lighting|lights?/i,
  set_view:/镜头|全身|半身|取景|特写|画面|拉近|拉远|zoom|camera/i,
  set_expression:/表情|笑|脸|眼睛|神态|expression/i,
  play_gesture:/动作|手|臂|步|膝|腿|点头|摇头|腰|gesture|wave/i,
  set_outfit:/衣|装|裙|穿|outfit/i,
  set_facing:/转身|朝向|侧身|侧脸|侧面|turn around/i,
  change_scene:/换景|换到|切到|转到|场景|背景|房间|书房|去|移步|地方|环境|scene|room/i,
  use_object:/窗|通风|望远镜|镜筒|书(?!房)|翻页|[上下]一页|window|telescope|book|page/i,
  focus_object:/看向|望向|盯着|look at/i,
  set_voice_style:/声调|语气|口吻|语调|说话|声线|tone|voice/i
};
const deny=/^(?:你|请|麻烦|就|先|还是|能不能|暂时|现在|我|我们|真的|可|千万|也|都|那|可以|了)*(?:不想|别|不要|不用|不需要|不必|不准|不许|不再|先不|不去|不换|不做|不调|禁止|算了|取消|停止|不可以)|^(?:please\s+)?(?:don['’]?t|do not|never|cancel|stop)\b/i;
const quoted=/[“”‘「」『』"《》]|(?:重复|照着念|照读|读一遍|念一遍|跟我读|跟我说|学我说|模仿|原话|台词|举例|教我说|你说[，,]|我说[，,]|再说一遍|解释一下|什么意思)|\b(?:repeat|read aloud|say the words|imitate)\b|(?:他|她|别人|有人|刚才|假装|举例)(?:说|让我)|(?:复述|转述|引用|翻译|怎么说|举个例子)|\b(?:quote|hypothetically|translate)\b/i;
const doubtful=/假如|假设|如果(?!可以|方便|能的话)|要是|(?:会不会|能不能|是否).*(?:误|自动)|\bif\b/i;
// A quoted imperative is still a quotation, including after ASR strips quotes.
// The final imperative must stand alone or follow recognizable closing language.
const readOnly=/(?:什么|哪[里儿套件个种]|多少|能做哪些|怎么(?:样|了)|有哪些|当前状态|[看查]看现在|\b(?:what|which|where)\b)/iu;
const recall=/查|告诉|看看|看一下|描述|说说|确认|问|什么|哪|多少|当前|what|where|which/i;
const speechAct=/翻译|重复|复述|转述|模仿|原话|读一遍|怎么说|跟我说|念一下|朗读|引用|问(?:了|我|你)|练习|转告|说[一两]?遍|(?:怎么|如何|能不能|可不可以|是否|(?:能|可以)帮我).*[吗呢]$|[？?]/i;
const sideName={left:'左',right:'右'};
function deniedSide(part){
  return /左(?:边|侧|手|臂|脚|腿)/.test(part)?'左':/右(?:边|侧|手|臂|脚|腿)/.test(part)?'右':'';
}
export function explicitHangup(text){
  if(typeof text!=='string'||!text.trim()||quoted.test(text)||doubtful.test(text)||speechAct.test(text)||
     /[?？]|别|不|先等|等等|取消|假装|以后|稍后|一会儿|再过|如何|怎么|为什么|测试|说出|是不是|听到|能否|可以吗|不要|or not|\b(?:not|never|don['’]?t|how|could|would|can)\b/i.test(text))return false;
  // Normalize an unambiguous object of a closing verb. A standalone
  // confirmation, an explanation, or a request about a later call still fails.
  const parts=text.trim().replace(/[。!！，,.\s]+$/u,'').split(/[，。！,;；]/)
    .map(p=>p.replace(/\s+/gu,'')).filter(Boolean);
  if(parts.length>1&&/^ok$/iu.test(parts[0]))parts.shift();
  if(parts.length>1&&/^结束(?:了|吧)?$/u.test(parts.at(-2)))parts.splice(-2,1);
  const part=(parts.pop()||'').replace(/(挂断|挂掉|结束|关闭|断开)(一下)?(?:当前|本次|这一次|本通|本场|这场)(?:电话|通话)(?=(?:了|吧|啦|啊|谢谢|咯|哈)*$)/u,'$1通话');
  if(parts.some(p=>!/^(?:嗯+|好[的啦了吧]?|行[了吧]?|那|现在|谢谢你?|再见|拜拜|辛苦了|晚安|就这样|(?:我们|咱们|今天|那|先|就|暂时|这次)*(?:聊|说)?到这[里儿]?(?:为止)?[吧了]?)$/u.test(p)))return false;
  return /^(?:嗯|好|那|行|就|先|现在|请|麻烦|可以|你|来|直接|帮我|给我|把|这个|这次|今天|到这儿|到这里|到这|电话|本次|通话|这通|我们)*(?:挂断|挂掉|挂了|挂电话|挂一下电话|结束(?:这次|当前|本次|这通)?通话|关闭通话|断开通话)(?:一下|这通|这次|电话|通话|了|吧|啦|啊|谢谢|咯|哈)*$/u.test(part)||
    /^(?:please\s+)?(?:hang up|end (?:this|the) call|disconnect (?:this|the) call)(?: now| please)?[.!]*$/i.test(text.trim());
}
export function wantsSavedStyle(text){
  return typeof text==='string'&&!quoted.test(text)&&!doubtful.test(text)&&!speechAct.test(text)&&!/(?:能否|是否|能不能|能记住|记得吗|记住吗|保存吗|忘[记掉]|删除|撤销)/.test(text)&&!/(?:不|别|无需).{0,5}(?:记|保存|以后|下次|默认)|仅本次|这次就好|don['’]?t|do not/i.test(text)
    &&/记住|存下|保存|默认|以后(?:都|就|一直)|下次(?:也|还)|\b(?:remember|save|default|from now on)\b/i.test(text);
}
// A title in book marks is not a quoted command. Only unwrap the selected
// title. A different or unknown title must never trigger a substitute.
const demoTitles={song_zh:/晚风敲窗/u,song_round:/fr[eè]re\s+jacques/iu};
function demoRequest(line,target){
  const selected=demoTitles[target];
  if(!/(?:唱|哼|来[一]?首|放[一]?首|播放|\b(?:sing|hum|play)\b)/iu.test(line)||
     /(?:别|取消|停止|暂停|算了|不(?:用|想|需要|许|要|准|会|可)|先不|以后|稍后|一会儿|会唱.{0,12}吗|怎么唱|能唱什么|翻唱|歌[词名]|[停关]掉|\b(?:not|don['’]?t|stop|pause|later|cancel)\b)/iu.test(line))return '';
  if(Object.entries(demoTitles).some(([key,pattern])=>key!==target&&pattern.test(line)))return '';
  return line.replace(/《([^《》]+)》/gu,(raw,title)=>selected.exec(title.trim())?.[0]===title.trim()?title:raw);
}
export function permits(text,name,item={}){
  if(!Object.hasOwn(toolNames,name)||typeof text!=='string'||!text.trim())return false;
  if(name==='end_call')return explicitHangup(text);
  if(name==='vocal_control'&&Object.hasOwn(demoTitles,item.target))text=demoRequest(text,item.target);
  const line=text.trim().replace(/如果(?:可以|方便|能的话)/g,'').replace(/(?:不必|不用|别)(?:多说|说话|解释|回答)(?:了)?/g,'');
  if(quoted.test(line)||doubtful.test(line))return false;
  const clauses=line.split(/[，,。；;！？!?\n]|(?:改成|改为|而是)/u).map(x=>x.trim()).filter(Boolean);
  if(!clauses.length)return false;
  if(/^(?:算了|取消|停下|先停|停止|别了|别动|不用了|不必了|cancel|stop)(?:吧|了)?$/i.test(clauses.at(-1)))
    return name==='stop_performance'||(name==='vocal_control'&&['stop','pause'].includes(item.target));
  if(name==='use_object'){
    const question=/请问|告诉我|是不是|有没有|是否|第几页|什么状态|哪一页|还是关|如何|怎么用|能用吗|\b(?:is|are|was|which|how|what)\b/iu;
    const asking=/(?:请|帮我|麻烦|能否|能不能|可以帮|could you|would you|can you|please)/iu;
    if(question.test(line)||/(?:吗|[?？])$/u.test(line.trim())&&!asking.test(line))return false;
  }
  if(name==='play_sequence')return true; // Each step is separately checked.
  if(name==='read_scene')return clauses.some(c=>!deny.test(c)&&recall.test(c))||!clauses.some(c=>deny.test(c));
  // Questions about the current state never imply permission to change it.
  const asks=c=>readOnly.test(c)&&!/^(?:请|麻烦|帮我|换|调|去|给我)/.test(c);
  if(clauses.some(asks)&&clauses.every(c=>deny.test(c)||asks(c)))return false;
  const rejected=clauses.filter(c=>deny.test(c)||/^(?:左|右)(?:边|侧|手|臂|脚|腿)(?:先|暂时)?(?:别|不要|不用|不动)/.test(c));
  if(name==='play_gesture'&&rejected.some(c=>deniedSide(c)&&deniedSide(c)===sideName[item.side]))return false;
  const explicit=scope[name];
  return !clauses.some((part,i)=>{
    if(!deny.test(part))return false;
    if(name==='play_gesture'&&deniedSide(part)&&sideName[item.side]&&deniedSide(part)!==sideName[item.side]&&
        clauses.some(c=>!deny.test(c)&&deniedSide(c)===sideName[item.side]))return false;
    if(name==='vocal_control'&&['stop','pause'].includes(item.target)&&/^(?:暂停|停止|先停|停下|stop|pause)/i.test(part))return false;
    if(name==='stop_performance'&&/^(?:取消|停下|停止|stop|cancel)/i.test(part))return false;
    if(name==='release_expression'&&/^(?:取消|停止|不用再保持)/.test(part))return false;
    if(i===0&&clauses.length===1)return true;
    // A veto concerning a different control does not cancel this action.
    if(explicit&&!explicit.test(part)&&Object.values(scope).some(re=>re.test(part)))return false;
    if(i<clauses.length-1&&/(?:改成|改为|而是)/.test(line)&&!deny.test(clauses.at(-1)))return false;
    return true;
  });
}
