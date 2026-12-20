import {BookProp} from './book-prop.mjs';
import {focus,roomState,target,registerObject} from './room.mjs';

// Only a page number is stored. The illustrations are existing scene plates.
const books={
  atelier:{title:'画室札记',pages:[
    ['atelier','一格光','下午四点，窗格的影子刚好落在书脊上。我沿着它画了一道线，再抬头，光已经往前走了。'],
    ['conservatory','借来的绿','花房里有两种绿。一种长在叶子上，另一种落在玻璃上。我把后面那种调得淡了一点。'],
    ['balcony','晾画的午后','风把画纸吹得鼓了起来。压住四角以后，纸上的云终于停了，天上的云还在走。'],
    ['observatory','最后一点蓝','留了一小块空白，原本想等天黑再填上。月亮从屋檐上升起来的时候，忽然觉得这样就很好。']
  ]},
  rain_study:{title:'听雨小录',pages:[
    ['rain_study','第一滴雨','窗边响了一声。我以为是谁来敲门，走近才发现，玻璃上多出一条弯弯的水痕。'],
    ['atelier','隔壁的灯','画室里还亮着一盏灯。雨越下越密，那一点暖色倒越发清楚了。'],
    ['balcony','晚风来信','雨停以后，阳台上留下半杯水和一片叶子。把叶子捞起来，背面竟然是干的。'],
    ['conservatory','天亮以后','清早去花房看了看。昨晚忘了关的那扇小窗下，薄荷又长出了两片叶子。']
  ]}
};
const $=id=>document.getElementById(id);
const key=id=>'daily.bookmark.'+id;
function bookmark(id){
  try{
    const page=Number(localStorage.getItem(key(id)));
    if(Number.isInteger(page)&&books[id]?.pages[page])return page;
  }catch{/* Reading still works without storage. */}
  return 0;
}

export function mountReading(){
  const link=document.querySelector('[data-detail=reading]'),leaf=$('detail-reading');
  const page=$('book-page'),next=$('book-next'),prev=$('book-prev'),auto=$('book-auto');
  const prop=new BookProp(),carry=$('book-carry');
  const tell=value=>$('book-note').textContent=value;
  let scene,book,index,timer,hand,look,down,showing=false;
  function available(){
    const v=window.avatar,s=v?.stage,chat=$('companion-chat').dataset;
    return s?.daily&&!s.quiet&&!s.performance?.cue&&!v.contact&&!v.pointer?.leftDown&&
      !v.conversationGesture&&(!s.action||s.action===hand||s.action.source==='idle')&&
      !document.hidden&&!$('call').classList.contains('on')&&
      (!chat.state||chat.state==='idle')&&chat.audioPlaying!=='true';
  }
  function pause(reason=''){
    clearTimeout(timer);timer=null;
    const v=window.avatar;
    if(hand&&hand===v?.stage?.action)v.stage.stopGesture();
    if(look&&look===v?.roomInterest)v.roomInterest=null;
    prop.stop();hand=look=null;
    carry.textContent='托起书本';carry.setAttribute('aria-pressed','false');
    auto.textContent='一起翻阅';auto.setAttribute('aria-pressed','false');
    tell(reason);
  }
  function mark(){
    $('bookmark-label').textContent=index?'续读 · 第 '+(index+1)+' 页':'翻开'+book.title;
  }
  function draw(dir=0){
    const [image,chapter,text]=book.pages[index];
    $('book-title').textContent=book.title;
    $('book-position').textContent=(index+1)+' / '+book.pages.length;
    $('book-chapter').textContent=chapter;
    $('book-text').textContent=text;
    $('book-plate').src='assets/asuna/daily/scenes/bg_'+image+'.webp';
    prev.disabled=!index;next.disabled=index===book.pages.length-1;
    mark();
    if(!dir)return;
    try{localStorage.setItem(key(scene),String(index));}catch{tell('当前浏览器无法保存书签');}
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
      page.getAnimations().forEach(a=>a.cancel());
      page.animate([{transform:'perspective(740px) rotateY('+dir*16+'deg)',opacity:.69},
        {transform:'none',opacity:1}],{duration:330,easing:'ease-out'});
    }
  }
  function follow(gesture,dir=1){
    if(!available()||!focus('book'))return;
    const v=window.avatar;
    look=v.roomInterest;
    const spot=target('book');
    if(gesture&&spot&&!v.stage.action&&['full','bust'].includes(v.cameraMode)){
      const side=v.screenToCharUV(spot.x,spot.y).u<.5?'L':'R';
      if(v.stage.gesture('present',side,'conversation')){
        hand=v.stage.action;
        if(Math.abs(v.stage.stance.yaw)<32&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
          hand.pageTurn=dir;
          prop.open(v,hand,spot,book.pages[index][0]);
        }
      }
    }
  }
  carry.onclick=()=>{
    if(hand?.carryBook){
      hand.hold=false;
      carry.setAttribute('aria-pressed','false');carry.textContent='托起书本';
      tell('已松手，正在放回');return;
    }
    pause();
    const v=window.avatar,stage=v.stage;
    if(!available()||!['full','bust'].includes(v.cameraMode)||Math.abs(stage.stance.yaw)>=32)
      return tell('请先回到正面半身或全身，空闲时再试');
    const spot=target('book');
    if(!spot||!focus('book'))return tell('请稍候再试');
    const side=v.screenToCharUV(spot.x,spot.y).u<.5?'L':'R';
    if(!stage.gesture('present',side,'command'))return tell('请稍候再试');
    hand=stage.action;hand.carryBook=hand.hold=true;look=v.roomInterest;
    prop.open(v,hand,spot,book.pages[index][0],()=>{
      if(hand?.carryBook){
        hand=look=null;carry.setAttribute('aria-pressed','false');carry.textContent='托起书本';tell('');
      }
    });
    carry.textContent='放回桌上';carry.setAttribute('aria-pressed','true');tell('翻页或开始聊天时会放下书本');
  };
  function advance(dir,automatic=false){
    if(!book||!book.pages[index+dir])return;
    if(!automatic)pause();
    index+=dir;draw(dir);follow(true,dir);
    if(automatic)schedule();
  }
  function schedule(){
    auto.textContent='暂停';auto.setAttribute('aria-pressed','true');
    tell('正在翻阅 · 可随时暂停');
    timer=setTimeout(()=>{
      if(!available())return pause('已暂停，书签已保留');
      if(next.disabled)return pause('已读完，再点一起翻阅可从头开始');
      advance(1,true);
    },Math.max(4700,book.pages[index][2].length*160));
  }
  function refresh(){
    const current=roomState();
    const id=current.objects.includes('book')&&Object.hasOwn(books,current.scene)?current.scene:null;
    link.hidden=!id;
    if(scene!==id){
      pause();scene=id;book=books[scene];index=bookmark(scene);
      if(book)mark();
      if(!leaf.hidden&&!book)window.DailyDrawer.select('lighting');
      showing=false;
    }
    if(showing&&!leaf.hidden)return;
    if(!leaf.hidden&&book){showing=true;draw();follow(false);}
    else if(showing){showing=false;pause();}
  }
  registerObject('book',name=>{
    const dir=name==='next_page'?1:name==='previous_page'?-1:0;
    const dest=index+dir;
    if(!book?.pages[dest])return;
    // A spoken request may open the reader while talking. During speech
    // the page can move, but the hand stays with the ongoing conversation.
    pause();window.DailyDrawer.select('lighting','reading');
    refresh();
    if(dir)advance(dir);
    return ()=>showing&&index===dest&&page.getClientRects().length>0;
  },()=>book?{bookPage:index+1}:{});
  const changed=new MutationObserver(refresh);
  changed.observe(leaf,{attributes:true,attributeFilter:['hidden']});
  changed.observe($('app'),{attributes:true,attributeFilter:['data-environment']});
  window.addEventListener('avatar-loaded',refresh);
  const interrupt=()=>{if(showing&&(timer||hand||look))pause('已暂停，书签已保留');};
  const watch=new MutationObserver(()=>{if(showing&&!available())interrupt();});
  watch.observe($('companion-chat'),{attributes:true,attributeFilter:['data-state','data-audio-playing']});
  watch.observe($('call'),{attributes:true,attributeFilter:['class']});
  $('gl-canvas').addEventListener('pointerdown',interrupt,{passive:true});
  $('stage-reduced').addEventListener('change',interrupt);
  document.addEventListener('visibilitychange',interrupt);
  prev.onclick=()=>advance(-1);next.onclick=()=>advance(1);
  auto.onclick=()=>{
    if(timer)return pause('已暂停，书签已保留');
    if(hand?.carryBook)pause();
    if(!available())return tell('可先手动翻页，空闲时再一起读');
    if(next.disabled){index=0;draw(-1);}
    follow(false);schedule();
  };
  page.onkeydown=e=>{
    if(['ArrowLeft','ArrowRight'].includes(e.key)){
      e.preventDefault();advance(e.key==='ArrowRight'?1:-1);
    }
  };
  page.onpointerdown=e=>{down=e.clientX;page.setPointerCapture(e.pointerId);};
  page.onpointercancel=()=>{down=null;};
  page.onpointerup=e=>{
    if(down!==null&&Math.abs(e.clientX-down)>40)advance(e.clientX<down?1:-1);
    down=null;
  };
  refresh();
}
