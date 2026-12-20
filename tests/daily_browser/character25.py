"""Local Web Audio test only. No microphone, paid models, or private dialogue."""
from pathlib import Path
import os,json,base64
from playwright.sync_api import sync_playwright
import array,math

out=Path(os.environ.get('DAILY_QA_OUT','.'))
base='http://127.0.0.1:'+os.environ.get('DAILY_QA_PORT','8937')+'/'
captured=[]
errors=[]
cfg=dict(provider='openai',model='test',baseUrl='https://api.openai.com/v1',hasKey=True,scope='test',
    voices={'realtime':['sage'],'role':['Serena','Vivian']},voiceId='sage',speechProvider='realtime',spokenReply=False,callMode='character',
    liveTiming='low',expressionLevel='balanced')
pcm=base64.b64encode(array.array('h',(int(math.sin(i*.060)*5600) for i in range(24000))).tobytes()).decode()
def route(r):
    q=r.request
    if not q.url.startswith(base):return r.abort()
    path=q.url[len(base):]
    if path=='api/config':
        if q.method=='POST':cfg.update(q.post_data_json)
        return r.fulfill(json=cfg)
    if path=='api/local-asr':return r.fulfill(json={'ready':True})
    if q.method!='POST':return r.continue_()
    if path=='api/studio/local-transcribe':
        assert q.headers['x-studio-voice']=='local'
        captured.append((path,len(q.post_data_buffer)))
        return r.fulfill(json={'text':'今天真开心。'})
    if path=='api/chat':
        captured.append((path,None))
        return r.fulfill(json={'mode':'model','segments':[dict(text='你也来了呀。',emotion='happy',intensity=.8,gesture='wave')]})
    if path=='api/studio/speech':
        data=q.post_data_json
        captured.append((path,data))
        packets=[dict(pcm=pcm,segment=0)]*3+[dict(endSegment=0),dict(done=True)]
        return r.fulfill(body=''.join(json.dumps(x)+'\n' for x in packets),content_type='application/x-ndjson')
    errors.append(path);return r.abort()
with sync_playwright() as pw:
    b=pw.chromium.launch(channel='chrome',args=['--enable-unsafe-swiftshader','--mute-audio','--autoplay-policy=no-user-gesture-required'])
    p=b.new_page(viewport=dict(width=1440,height=950))
    p.route('**/*',route)
    p.on('pageerror',lambda e:errors.append(str(e)[:100]))
    p.add_init_script("""(()=>{
      localStorage.setItem('daily.dictation','local');
      Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{
        const ctx=new AudioContext();await ctx.resume();
        const input=ctx.createOscillator(),dest=ctx.createMediaStreamDestination();
        input.frequency.value=193;
        const gain=window.gain=ctx.createGain();gain.gain.value=0;
        input.connect(gain);gain.connect(dest);input.start();
        window.track=dest.stream.getAudioTracks()[0];
        return dest.stream;
      }});
    })()""")
    p.goto(base+'?scene=atelier&view=bust&focus=0&look=celeste&panel=closed')
    p.wait_for_function("avatar?.stage?.drawList?.length&&!document.querySelector('#call').disabled")
    p.set_default_timeout(13000)
    p.click('#open-settings');p.click('[data-settings=speech]')
    p.select_option('#preview-mood','curious')
    p.fill('#preview-line','你也来了呀。')
    for level in ('subtle','expressive'):
        p.click('[data-dynamics='+level+']')
        p.wait_for_function("avatar.conversation?.mouth>.05")
        assert captured[-1][1]['expressionLevel']==level
        assert captured[-1][1]['segments'][0]['emotion']=='curious'
        if level=='expressive':p.screenshot(path=out/'voice25.png')
    p.select_option('#speech-provider','role')
    assert not p.is_visible('#tts-model') and not p.is_visible('#paid-speech')
    p.select_option('#voice-id','Vivian')
    p.click('#gpt-test')
    p.wait_for_function("avatar.conversation?.mouth>.05")
    assert captured[-1][1]['speechProvider']=='role' and captured[-1][1]['voiceId']=='Vivian'
    captured.pop()
    p.click('#close-settings');p.wait_for_timeout(350)
    p.click('#call');p.click('#agree')
    p.wait_for_function("document.querySelector('#daily-voice-note').textContent.includes('正在听')")
    def speak(ms):
        p.evaluate('gain.gain.value=.12');p.wait_for_timeout(ms);p.evaluate('gain.gain.value=0')
    speak(570);p.wait_for_timeout(1250)
    assert len(captured)==2,captured
    speak(480)
    p.wait_for_function("document.querySelector('#companion-chat').dataset.audioPlaying==='true'")
    assert [x[0] for x in captured[2:]]==['api/studio/local-transcribe','api/chat','api/studio/speech'],captured
    assert captured[-1][1]['segments'][0]['intensity']==.8
    print('captured pcm bytes',captured[2][1],flush=True)
    assert captured[2][1]>54000
    p.evaluate('gain.gain.value=.15')
    p.wait_for_function("document.querySelector('#companion-chat').dataset.audioPlaying==='false'")
    p.evaluate('gain.gain.value=0')
    p.click('#call')
    p.wait_for_function("track.readyState==='ended' && !document.querySelector('#call').classList.contains('on')")
    p.wait_for_timeout(2400)
    assert len(captured)==5,captured
    assert not errors,errors
    print('A/B same sentence, 1250 ms pause, one ASR turn, intensity, interruption, hangup and idle OK')
    b.close()
