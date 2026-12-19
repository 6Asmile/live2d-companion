/* One navigation tree for the stage, expressions and the rig inspector.
 * The rail owns page selection. Nested views restore focus and scroll on Back.
 * Nothing in this file re-parents the canvas, the renderer or its inputs.
 */
((root)=>{
  'use strict';
  const $=id=>document.getElementById(id), body=document.body;
  const tools=$('stage-actions'), card=$('daily-drawer'),scroll=$('drawer-scroll');
  const pages=[...tools.querySelectorAll('[data-page]')];
  const details=[...tools.querySelectorAll('[data-detail]')];
  const compact=matchMedia('(max-width:1090px), (max-height:666px)');
  const phone=matchMedia('(max-width:680px) and (orientation:portrait)');
  const mobile=matchMedia('(max-width:680px), (max-height:520px)');
  const pos=new Map();
  let page='actions',sub='',opened=!compact.matches&&new URLSearchParams(location.search).get('panel')!=='closed';
  const primary=()=>pages.find(b=>b.dataset.page===page);
  const entry=()=>details.find(b=>b.dataset.detail===sub);
  const visible=()=>sub?$('detail-'+sub):$('daily-'+page);
  const remember=()=>{if(opened)pos.set(visible().id,scroll.scrollTop);};
  const focus=el=>el?.focus({preventScroll:true});
  const title=b=>b?.lastChild?.textContent.trim();
  for(const b of pages){
    b.setAttribute('aria-controls','daily-drawer');
    b.querySelector('svg')?.setAttribute('aria-hidden','true');
    b.type='button';
  }
  for(const b of details)b.type='button';
  function render(animate=true){
    body.classList.toggle('drawer-collapsed',!opened);
    body.classList.toggle('acts-open',opened&&compact.matches);
    if(root.avatar?.stage){
      const hideChat=body.classList.contains('stage-focus')||(opened&&compact.matches);
      $('stage-focus').textContent=hideChat?'显示对话':'收起对话';
      $('stage-focus').setAttribute('aria-pressed',String(hideChat));
    }
    $('open-acts').setAttribute('aria-expanded',String(opened));
    card.hidden=!opened;
    if(!opened||sub!=='surfaces')root.DailyPanel?.endMap();
    card.classList.toggle('nested',Boolean(sub));
    for(const b of pages){
      b.setAttribute('aria-pressed',String(opened&&b===primary()));
      b.setAttribute('aria-expanded',String(opened&&b===primary()));
    }
    for(const b of details)b.setAttribute('aria-expanded',String(opened&&b===entry()));
    const panel=visible();
    for(const el of scroll.querySelectorAll('.daily-panel,.drawer-leaf'))el.hidden=panel!==el;
    $('dress-msg').hidden=page!=='clothes';
    $('drawer-back').hidden=!sub;
    $('drawer-title').textContent=sub?entry().firstChild.textContent.trim():title(primary());
    $('drawer-back').setAttribute('aria-label','返回'+title(primary()));
    if(opened){
      scroll.scrollTop=pos.get(panel.id)||0;
      if(animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches&&panel.animate){
        panel.getAnimations().forEach(a=>a.cancel());
        panel.animate([{opacity:.72,transform:'translateX('+(sub?18:-8)+'px)'},{opacity:1,transform:'translateX(0)'}],
          {duration:205,easing:'cubic-bezier(.16,1,.3,1)'});
      }
      if(page==='parameters')root.dispatchEvent(new Event('inspect-parameters'));
    }
  }
  function close(restore=false){
    if(!opened)return;
    remember();opened=false;sub='';
    render(false);
    root.avatar?.resize();
    if(restore)focus(mobile.matches?$('open-acts'):primary());
  }
  function select(id,detail='',keyboard=false){
    const wasOpen=opened;
    remember();page=id;sub=detail;opened=true;
    render();
    if(!wasOpen)root.avatar?.resize();
    if(keyboard)focus($('drawer-title'));
  }
  function back(){
    if(!sub){close(true);return;}
    const b=entry();select(page);
    focus(b);
  }
  for(const b of pages)b.onclick=e=>{
    if(opened&&b===primary()&&!sub)close(true);
    else select(b.dataset.page,'',e.detail===0);
  };
  for(const b of details)b.onclick=()=>select(page,b.dataset.detail,true);
  $('drawer-back').onclick=back;
  $('drawer-close').onclick=()=>close(true);
  $('open-acts').onclick=()=>{if(opened)close(true);else {select(page);focus(primary());}};
  tools.addEventListener('keydown',e=>{
    const b=e.target.closest('[data-page]');
    if(!b||!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
    const choices=pages.filter(node=>node.offsetWidth>0);
    const next=e.key==='Home'?0:e.key==='End'?choices.length-1:
      (choices.indexOf(b)+(e.key==='ArrowUp'?-1:1)+choices.length)%choices.length;
    e.preventDefault();focus(choices[next]);
  });
  tools.addEventListener('click',e=>{
    if(e.target.closest('[data-expr],[data-motion],#face-takes [data-cue]')&&phone.matches)close();
  });
  root.addEventListener('keydown',e=>{
    if(!opened||e.defaultPrevented||e.key!=='Escape'||document.querySelector('dialog[open]'))return;
    e.preventDefault();back();
  });
  compact.addEventListener('change',()=>{
    remember();opened=!compact.matches;sub='';
    render(false);root.avatar?.resize();
  });
  root.addEventListener('avatar-loaded',()=>{
    if(!root.avatar.stage&&['clothes','lighting'].includes(page)){page='faces';sub='';}
    const b=details.find(n=>n.dataset.detail==='characters');
    b.querySelector('span').textContent=$('char-switcher').querySelector('.active')?.textContent||'';
    render(false);
  });
  render(false);
  root.DailyDrawer={
    closeIfCompact(){if(phone.matches)close();},
    exposeChat(){
      if(opened&&compact.matches){close();return true;}
      return false;
    },
    inspecting:()=>opened&&page==='parameters',
    select
  };
})(globalThis);
