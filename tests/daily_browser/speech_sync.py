"""Drive a hand-written stream at real playback speed. No API traffic or mic."""
from preview import launch

FEED = r"""(()=>{
  window.syncRequests=[];
  window.dialogueBodies=[];
  const old=fetch.bind(window);
  let pump;
  const json=d=>Response.json(d);
  // Feed individual frames so a pause, packet boundary and a throttled
  // transport can be tested independently. No timers represent speech.
  const bytes=new TextEncoder();
  window.emit=(obj,cut=false)=>{
    const data=bytes.encode(JSON.stringify(obj)+'\n');
    if(!cut){pump.enqueue(data);return;}
    // Split in the middle of UTF-8 and also in the middle of Base64.
    for(let i=0;i<data.length;i+=37)pump.enqueue(data.slice(i,i+37));
  };
  window.noise=(index,ms,silent=false)=>{
    const data=new Int16Array(24*ms);
    let prev=0,seed=5;
    for(let i=0;i<data.length&&!silent;i++){
      seed=(Math.imul(1664525,seed)+1013904223)>>>0;
      prev=.85*prev+(seed/4294967296-.5)*8600;
      data[i]=Math.round(prev);
    }
    let encoded='';
    for(const b of new Uint8Array(data.buffer))encoded+=String.fromCharCode(b);
    emit({segment:index,pcm:btoa(encoded)},ms===60);
  };
  const reply={mode:'model',segments:[
    {text:'你好，很高兴见到你。',emotion:'happy',gesture:'wave',intensity:.72},
    {text:'慢慢说，我在听。',emotion:'caring',gesture:'nod',intensity:.48}
  ]};
  window.fetch=async(url,opt={})=>{
    if(url==='/api/config'&&!opt.method)return json({provider:'openai',hasKey:true,model:'fixture',
      baseUrl:'https://api.openai.com/v1',speechProvider:'realtime',voiceId:'marin',
      voices:{system:[],realtime:['marin']},spokenReply:true});
    if(url==='/api/chat'){
      syncRequests.push('text');
      return json(reply);
    }
    if(url!=='/api/studio/dialogue')return old(url,opt);
    const body=JSON.parse(opt.body);
    dialogueBodies.push(body);
    if(body.confirm!==true||!body.text||body.apiKey||body.voiceId)throw Error('bad dialogue request');
    syncRequests.push('voice');
    let source;
    const stream=new ReadableStream({start(c){source=pump=c;},cancel(){window.cancelled=(window.cancelled||0)+1;}});
    opt.signal.addEventListener('abort',()=>{
      try{source.error(new DOMException('Stopped','AbortError'));}catch{}
      window.aborted=(window.aborted||0)+1;
    },{once:true});
    if(!window.holdAnswer)emit({answer:reply},true);
    return new Response(stream,{headers:{'Content-Type':'application/x-ndjson'}});
  };
})()"""

PROBE = """()=>{
 const v=avatar,s=v.stage;
 s.settings.idle=false;s.settings.hold=false;s.settings.tempo=1;
 window.observed=[];
 const render=v.render;
 v.render=function(st){
   render.call(v,st);
   const audio=document.getElementById('companion-chat').dataset;
   const g=s.action;
   observed.push({open:st.lipOpen,jaw:st.jawOpen,playing:audio.audioPlaying==='true',
     t:Number(audio.audioTime||0),state:v.conversation?.state,mood:v.conversation?.emotion,
     motion:g?.name||null,position:g?.t||0,segment:audio.segment,stress:v.conversation?.prosody?.beat||0});
 };
}"""


def browser_voice(browser):
    # No synthesizer, user voice or network on the test machine is required.
    page = launch(browser, 1250, 820, init="""(()=>{
      const old=fetch.bind(window);
      window.fetch=(url,opt)=>{
        if(url==='/api/config')return Promise.resolve(Response.json({provider:'demo',speechProvider:'browser'}));
        if(url!=='/api/chat')return old(url,opt);
        return Promise.resolve(Response.json({mode:'demo',requested:true,segments:[
          {text:'你好，很高兴和你聊天。',emotion:'happy',gesture:'wave'}]}));
      };
      window.SpeechSynthesisUtterance=class {constructor(text){this.text=text;}};
      Object.defineProperty(window,'speechSynthesis',{value:{
        getVoices:()=>[{lang:'zh-CN'}],speak(u){window.current=u;},cancel(){}
      }});
    })()""")
    try:
        page.set_default_timeout(5500)
        page.evaluate(PROBE)
        page.fill('#chat-input', '你好')
        page.press('#chat-input', 'Enter')
        page.wait_for_function("!!window.current")
        page.wait_for_timeout(260)
        assert page.evaluate("observed.every(x=>!x.motion&&x.open===0)")
        page.evaluate("current.onstart()")
        page.wait_for_function("avatar.conversation?.mouth>.09&&avatar.stage.action?.name==='wave'")
        page.evaluate("current.onboundary({charIndex:3});current.onpause()")
        page.wait_for_timeout(235)
        at = page.evaluate("observed.at(-1)")
        assert at['open']<.02 and not at['playing'], at
        page.wait_for_timeout(260)
        assert page.evaluate("observed.at(-1).t") == at['t']
        page.evaluate("current.onresume()")
        page.wait_for_function("observed.at(-1).playing&&observed.at(-1).open>.08")
        page.evaluate("current.onend()")
        page.wait_for_function("avatar.conversation?.state==='idle'&&avatar.conversation.mouth===0")
        assert page.locator('#speech-replay span').inner_text()=='试听口型'
        assert not page.audit, page.audit
        return dict(delayedStart=True, pause=at['t'], resumed=True, idle=True)
    finally:
        page.close()


def check(browser, out):
    browser_result = browser_voice(browser)
    page = launch(browser, 1300, 806, query='scene=atelier&view=bust&look=celeste', init=FEED)
    def send(text):
        page.locator('#chat-input').fill(text)
        page.locator('#chat-input').press('Enter')
    try:
        page.set_default_timeout(7000)
        page.evaluate(PROBE)
        send('第一轮')
        page.wait_for_function("syncRequests.length===1 && document.querySelector('.chat-message.assistant p')")
        page.wait_for_timeout(360)
        assert page.evaluate("""observed.every(x=>!x.playing&&!x.motion&&x.open<.01&&x.state!=='speaking')
            && !document.querySelector('.current-sentence')""")
        page.evaluate("noise(0,340,true);noise(0,60);noise(0,360)")
        page.wait_for_function("observed.some(x=>x.mood==='happy'&&x.open>.12&&x.motion==='wave')")
        page.wait_for_function("observed.at(-1).t>.74&&!observed.at(-1).playing&&observed.at(-1).open<.015")
        stopped = page.evaluate("observed.at(-1)")
        page.wait_for_timeout(340)
        held = page.evaluate("observed.at(-1)")
        assert abs(held['position']-stopped['position']) < .025 and held['open'] < .015, held
        assert held['mood'] == 'happy'
        # The second transcript and all PCM are now available, but its
        # expression should wait until the second line actually sounds.
        page.evaluate("""noise(0,530);emit({endSegment:0});
          noise(1,190,true);noise(1,680);noise(1,260,true);emit({endSegment:1});emit({done:true})""")
        page.wait_for_function("observed.at(-1).t>.96&&observed.at(-1).playing&&observed.at(-1).open>.1")
        assert page.evaluate("observed.at(-1).mood==='happy' && observed.at(-1).segment==='0'")
        page.wait_for_function("""observed.at(-1).mood==='caring'&&observed.at(-1).open>.12&&
          document.querySelector('.current-sentence')?.textContent.includes('慢慢说')""")
        page.wait_for_function("avatar.conversation?.state==='idle'&&document.getElementById('stop-reply').disabled")
        result = page.evaluate("""()=>{
          const a=observed, first=a.find(x=>x.state==='speaking'), second=a.find(x=>x.mood==='caring');
          const end=a.filter(x=>x.t>1.01&&x.segment==='1');
          return {frames:a.length,first:first.t,second:second.t,beat:Math.max(...a.map(x=>x.stress)),
            tail:Math.max(...end.map(x=>x.open)),peak:Math.max(...a.map(x=>x.open)),
            jaw:Math.max(...a.map(x=>x.jaw)),gl:avatar.gl.getError()};
        }""")
        assert .33 <= result['first'] <= .54 and .18 <= result['second'] <= .40, result
        assert result['peak']>.25 and result['beat']>.15 and result['jaw']>.13
        assert result['tail']<.04 and result['gl']==0
        result['stallDelta'] = abs(held['position']-stopped['position'])
        result['browserVoiceEvents'] = browser_result
        page.locator('#chat-input').fill('未发送的草稿')
        assert page.locator('#speech-replay span').inner_text()=='重播回复'
        page.locator('#speech-replay').click()
        page.wait_for_function("avatar.conversation.mouth>.12 && avatar.conversation.emotion==='happy'")
        page.wait_for_function("avatar.conversation.mouth>.12 && avatar.conversation.emotion==='caring'")
        page.locator('#speech-replay').click()
        assert page.evaluate("""syncRequests.length===1 && !document.querySelector('.current-sentence') &&
          document.querySelector('#chat-input').value==='未发送的草稿'&& avatar.conversation.mouth===0""")
        page.locator('#clear-chat').click()
        assert page.locator('#speech-replay span').inner_text()=='试听口型'
        page.locator('#speech-replay').click()
        page.wait_for_function("avatar.conversation.mouth>.09 && avatar.stage.action?.name==='wave'")
        page.wait_for_function("""avatar.conversation.mouth>.09 && avatar.conversation.emotion==='curious' &&
          document.getElementById('daily-voice-note').textContent.includes('消息')""")
        page.wait_for_function("document.querySelector('#stop-reply').disabled")
        assert page.evaluate("""syncRequests.length===1&&avatar.conversation.mouth===0&&
          !document.querySelector('#daily-voice-note').textContent&&!document.querySelector('#chat-messages').textContent""")
        result['replaysWithoutNetwork']=2

        send('第二轮')
        page.wait_for_function("syncRequests.length===2")
        page.locator('#stop-reply').click()
        page.wait_for_function("window.aborted>=1 && avatar.conversation?.state==='idle'")
        assert page.evaluate("!document.querySelector('.current-sentence')&&avatar.conversation.mouth===0")

        send('第三轮')
        page.wait_for_function("syncRequests.length===3")
        page.evaluate("noise(0,1350)")
        page.wait_for_function("avatar.conversation.mouth>.12")
        page.locator('#stop-reply').click()
        page.wait_for_timeout(280)
        assert page.evaluate("avatar.conversation.mouth===0&&observed.at(-1).open===0")
        send('第四轮')
        page.wait_for_function("syncRequests.length===4")
        page.evaluate("emit({error:'服务暂停',kind:'mock'})")
        page.wait_for_function("document.querySelector('#chat-error').textContent.includes('服务暂停')")
        assert page.evaluate("""document.querySelectorAll('.chat-message.assistant').length===3 &&
          !document.querySelector('.current-sentence')&&avatar.conversation.mouth===0""")

        # A later error must not truncate a buffered, complete first line.
        send('保留完整的一句')
        page.wait_for_function("syncRequests.length===5")
        page.evaluate("""observed.length=0;noise(0,820);emit({endSegment:0});noise(1,400);
            emit({error:'第二句断流',kind:'mock'})""")
        page.wait_for_function("document.querySelector('#chat-error').textContent.includes('第二句断流')")
        complete = page.evaluate("""()=>({
          last:Math.max(...observed.filter(x=>x.open>.08&&x.segment==='0').map(x=>x.t)),
          tail:observed.some(x=>x.open>.08&&x.segment==='1'),
          stopped:avatar.conversation.mouth===0&&!document.querySelector('.current-sentence')
        })""")
        assert .67 < complete['last'] <= .821 and not complete['tail'] and complete['stopped'], complete
        assert page.locator('#speech-replay span').inner_text()=='试听口型'
        result['failedSecondLine']=complete
        send('缓冲中手动停止')
        page.wait_for_function("syncRequests.length===6")
        page.evaluate("""noise(0,1900);emit({endSegment:0});emit({error:'忽略过期错误',kind:'mock'})""")
        page.wait_for_function("avatar.conversation.mouth>.10")
        page.locator('#stop-reply').click()
        page.wait_for_timeout(220)
        assert page.evaluate("""avatar.conversation.mouth===0 && observed.at(-1).open===0 &&
            !document.querySelector('#chat-error').textContent""")
        page.locator('#voice-toggle').click()
        send('静音阅读')
        page.wait_for_function("avatar.conversation?.state==='speaking'&&avatar.conversation?.emotion==='happy'")
        page.wait_for_timeout(180)
        assert page.evaluate("avatar.conversation.mouth===0 && observed.at(-1).open===0")
        page.locator('#stop-reply').click()
        result['requests']=page.evaluate('syncRequests')
        assert result['requests']==['voice']*6+['text']
        assert not page.audit, page.audit
        return result
    finally:
        page.close()
