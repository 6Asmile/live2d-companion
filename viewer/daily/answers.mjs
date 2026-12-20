// One log for typed replies, Live subtitles, and tool results. User scrolling
// owns the viewport until they return to the end or choose "最新消息".
const $=id=>globalThis.document?.getElementById?.(id);
let follow=true;
export function followLog(){
  const list=$('chat-messages'),jump=$('latest-message');
  if(!list)return;
  if(follow)list.scrollTop=list.scrollHeight;
  if(jump)jump.hidden=follow||list.scrollHeight<=list.clientHeight+24;
}
export function setupAnswers(){
  const list=$('chat-messages'),jump=$('latest-message'),root=$('companion-chat'),compact=$('compact-call');
  function readPosition(){
    follow=list.scrollHeight-list.scrollTop-list.clientHeight<36;
    if(follow)jump.hidden=true;
  }
  list.addEventListener('scroll',readPosition,{passive:true});
  jump.onclick=()=>{follow=true;followLog();};
  new MutationObserver(()=>{
    if(!list.childElementCount)follow=true;
    followLog();
  }).observe(list,{subtree:true,childList:true,characterData:true});
  const menu=$('player-menu');
  document.addEventListener('pointerdown',event=>{if(!menu.contains(event.target))menu.open=false;});
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&menu.open)menu.open=false;});
  const opt=$('web-enabled');
  opt.checked=localStorage.getItem('daily:web')!=='off';
  opt.onchange=()=>localStorage.setItem('daily:web',opt.checked?'on':'off');
  new ResizeObserver(()=>{
    const style=document.body.style;
    if(root.classList.contains('compact-call'))style.setProperty('--call-height',Math.ceil(root.getBoundingClientRect().height+20)+'px');
    else style.removeProperty('--call-height');
  }).observe(root);
  function toggle(small){
    if(small)$('player-menu').open=false;
    root.classList.toggle('compact-call',small);
    compact.setAttribute('aria-pressed',String(small));
    compact.textContent=small?'展开对话':'简洁通话';
    followLog();
  }
  compact.onclick=()=>toggle(!root.classList.contains('compact-call'));
  const sync=()=>{
    compact.hidden=!$('call').classList.contains('on');
    if(compact.hidden)toggle(false);
  };
  new MutationObserver(sync).observe($('call'),{attributes:true,attributeFilter:['class']});
  sync();
}
function element(name,text){
  const node=document.createElement(name);
  if(text!=null)node.textContent=text;
  return node;
}
// Strip only provider citation decoration. Never convert arbitrary markdown
// into links: only annotated sources can produce an anchor.
function appendEvidence(node,value){
  const clean=value.replace(/\(?\[[^\]\n]{0,180}\]\(https?:\/\/[^\s)]+\)\)?/gu,'');
  clean.split(/\*\*([^*\n]+)\*\*/gu).forEach((part,index)=>{
    if(part)node.append(index%2?element('strong',part):document.createTextNode(part));
  });
}
function reference(source){
  try{
    const u=new URL(source.url);
    if(!['http:','https:'].includes(u.protocol)||u.username||u.password)return;
    const link=element('a',source.title||u.hostname);
    link.href=u.href;
    link.target='_blank';
    link.rel='noopener noreferrer';
    link.referrerPolicy='no-referrer';
    return link;
  }catch{return;}
}
export function displayCard(card){
  const list=$('chat-messages');
  if(!list||!card?.text||!['web','note','code'].includes(card.kind))return false;
  const block=element('article'),header=element('header'),text=element(card.kind==='code'?'pre':'div');
  block.className='daily-answer';
  header.append(element('strong',card.title));
  const links=[];
  if(card.kind==='web'){
    let end=0;
    for(const source of card.sources||[]){
      const link=reference(source);
      if(!link)continue;
      links.push(link);
      const index=links.length,mark=reference(source);
      mark.textContent='['+index+']';
      mark.title=link.textContent;
      mark.setAttribute('aria-label','来源 '+index+' '+link.textContent);
      if(Number.isInteger(source.end)&&source.end>=end&&source.end<=card.text.length){
        appendEvidence(text,card.text.slice(end,source.end));
        end=source.end;
      }
      text.append(mark);
    }
    if(!links.length)return false;
    appendEvidence(text,card.text.slice(end));
  }else{
    text.textContent=card.text;
    const copy=element('button','复制');
    copy.type='button';
    copy.onclick=async()=>{
      try{await navigator.clipboard.writeText(card.text);copy.textContent='已复制';}
      catch{
        const range=document.createRange();range.selectNodeContents(text);
        const selection=getSelection();selection.removeAllRanges();selection.addRange(range);
        copy.textContent='已选中，请复制';
      }
    };
    header.append(copy);
  }
  block.append(header,text);
  if(links.length){
    const sources=element('ol');
    for(const link of links){
      const li=element('li');li.append(link);sources.append(li);
    }
    block.append(sources);
  }
  list.append(block);
  followLog();
  return true;
}

let ticket,clear;
export function toolStatus(id,message,transient=false){
  const node=$('show-progress');
  if(!node||!message&&ticket!==id)return;
  ticket=id;clearTimeout(clear);
  node.textContent=message;node.hidden=!message;
  if(transient)clear=setTimeout(()=>toolStatus(id,''),4500);
}
