"""Run with Python Playwright and Chrome. All media, settings and API responses are local."""
from pathlib import Path
import os, json
from voice import loopback, sync_playwright

def check(url,out):
    cfg=dict(provider='openai',model='test',baseUrl='https://api.openai.com/v1',hasKey=True,scope='local-control',
             speechProvider='browser',voices={},piAvailable=True,liveTiming='low',liveVoice='bailin',liveModel='gpt-live-1.2')
    catalog=json.loads((Path(__file__).resolve().parents[2]/'scripts/live-voices.json').read_text('utf8'))
    cfg['voices']['live']=catalog
    result={}
    errors=[]
    def stub(r):
        request=r.request
        if not request.url.startswith(url):return r.abort()
        path=request.url[len(url):]
        if request.method=='POST':
            assert request.headers.get('x-daily-scope')==cfg['scope']
            if path=='api/config':
                body=request.post_data_json
                for k in ('liveModel','liveVoice','liveStyle','liveTiming'):cfg[k]=body[k]
            elif path=='api/studio/transcribe':return r.fulfill(json={'text':'后来的补充内容。'})
            else:raise AssertionError(path)
        if path=='api/config':return r.fulfill(json=cfg)
        return r.continue_()
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='chrome',args=['--enable-unsafe-swiftshader','--mute-audio','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required'])
        page=browser.new_page(viewport=dict(width=1420,height=938))
        page.set_default_timeout(14000)
        page.route('**/*',stub)
        # Local WebRTC loopback, with a separately controllable first mic.
        # Keep the normal emulated device for the later push-to-talk test.
        fixture=loopback.replace("delta:'你好'","delta:'你也在这里？'")
        fixture=fixture.replace('const s=await capture(a);','''
 let s;
 if(!window.micGain){
   const ctx=new AudioContext();await ctx.resume();
   const dest=ctx.createMediaStreamDestination(),tone=ctx.createOscillator();
   const gain=window.micGain=ctx.createGain();gain.gain.value=0;
   tone.connect(gain);gain.connect(dest);tone.start();s=dest.stream;
 }else s=await capture(a);''')
        page.add_init_script(fixture)
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.goto(url+'?scene=atelier&look=celeste&view=bust&focus=0')
        page.wait_for_function("avatar?.stage?.drawList&&!document.querySelector('#open-settings').disabled")
        page.click('#open-settings')
        assert page.input_value('#live-model')=='gpt-live-1.2'
        assert page.locator('#settings-live').is_visible()
        labels=page.locator('#live-voice option').all_text_contents()
        assert len(labels)==40 and all('男声' in x or '女声' in x for x in labels)
        page.select_option('#live-voice','willow')
        assert page.input_value('#live-voice')=='willow'
        result['taggedVoices']=len(labels)
        assert not page.locator('#model-key').is_visible()
        page.click('[data-settings=speech]')
        assert not page.locator('#tts-model').is_visible()
        page.click('#speech-models summary')
        assert page.locator('#tts-model').is_visible() and page.locator('#asr-model').is_visible()
        page.click('[data-settings=service]')
        assert page.locator('#model-key').is_visible()
        page.click('[data-settings=live]')
        assert page.input_value('#live-timing')=='low'
        page.check('#keep-reply')
        for width in [320,390,1420]:
            page.set_viewport_size({'width':width,'height':844 if width<400 else 938})
            page.evaluate("document.querySelector('#live-prefs').scrollIntoView({block:'center'})")
            page.wait_for_timeout(230)
            assert page.locator('#settings-dialog').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
            page.screenshot(path=str(out/f'settings-{width}.png'))
        page.click('#close-settings')
        page.click('#call');page.click('#agree')
        page.wait_for_function("avatar.conversation?.mouth>.08 && window.testChannel?.readyState==='open'")
        page.wait_for_function("avatar.conversationGesture?.name==='tilt'")
        def caption(start,text):
            page.evaluate("""([start,delta])=>testChannel.send(JSON.stringify({type:'session.output_transcript.delta',start_ms:start,end_ms:start+185,delta}))""",[start,text])
        caption(380,'，太好了！')
        page.wait_for_function("avatar.conversation?.emotion==='happy'")
        page.wait_for_function("avatar.stage.action?.source==='conversation'&&avatar.stage.action.name==='hand_to_heart'")
        result['motion']='tilt → hand_to_heart'
        caption(660,'不过，别担心，我在听。')
        page.wait_for_function("avatar.conversation?.emotion==='caring'&&avatar.conversation.mouth>.06")
        result['continuous']='happy → caring'
        page.evaluate('micGain.gain.value=.1')
        page.wait_for_function("avatar.conversation?.state==='listening'&&avatar.conversation.mouth===0")
        page.evaluate('micGain.gain.value=0')
        page.wait_for_timeout(1060)
        assert page.evaluate('avatar.conversation?.mouth===0')
        page.evaluate('micGain.gain.value=.1')
        page.wait_for_timeout(320)
        page.evaluate('micGain.gain.value=0')
        page.wait_for_timeout(1120)
        assert page.evaluate('avatar.conversation?.mouth===0')
        page.wait_for_function("avatar.conversation?.mouth>.08", timeout=4200)
        result['pause']='remote audio held across a breath and then resumed'
        page.click('#open-settings')
        page.select_option('#live-model','gpt-live-1.1')
        page.select_option('#live-voice','tanyang')
        page.select_option('#live-timing','medium')
        page.select_option('#live-style','quiet')
        page.click('#save-settings')
        page.wait_for_function("!document.querySelector('#settings-dialog').open")
        assert page.evaluate("testChannel.readyState==='open'&&!window.testClose")
        page.click('#call')
        page.wait_for_function("window.testClose&&testTracks.every(t=>t.readyState==='ended')")
        page.click('#open-settings')
        assert page.input_value('#live-model')=='gpt-live-1.1' and page.input_value('#live-voice')=='tanyang'
        assert page.input_value('#live-timing')=='medium'
        assert '别担心' in page.inner_text('#review-words')
        page.click('#review-play')
        page.wait_for_function("document.querySelector('#review-play').textContent==='停止回听'")
        page.click('#review-remove')
        assert page.locator('#review-card').is_hidden() and page.text_content('#review-words')==''
        page.click('#close-settings')
        result['settings']='changed without hangup'
        result['review']='played and cleared'
        page.click('#ptt');page.click('#agree')
        page.fill('#chat-input','甲'*1999)
        page.locator('#ptt').hover();page.mouse.down()
        page.wait_for_function("document.querySelector('#daily-voice-note').textContent.includes('录音中')")
        page.wait_for_timeout(680);page.mouse.up()
        page.wait_for_function("!document.querySelector('#draft-remainder').hidden")
        assert page.input_value('#chat-input')=='甲'*1999 and page.input_value('#draft-extra')=='后来的补充内容。'
        page.fill('#chat-input','')
        page.click('#draft-insert')
        assert page.input_value('#chat-input')=='后来的补充内容。'
        result['draft']='recovered'
        page.click('#clear-chat')
        for scene in ['atelier','observatory']:
            page.evaluate('s=>DailyPanel.selectScene(s)',scene)
            page.wait_for_function("s=>document.querySelector('#app').dataset.environment===s",arg=scene)
            for obj in ['telescope','moon' if scene=='observatory' else 'window']:
                page.evaluate("s=>document.querySelector('[data-object='+s+']').click()",obj)
                assert page.evaluate("!!avatar.roomInterest")
        result['scenes']='both rooms and four focus actions'
        if page.locator('#drawer-close').is_visible():page.click('#drawer-close')
        page.evaluate("document.querySelector('#stage-focus').click()")
        page.wait_for_timeout(750)
        for scene in ['observatory','atelier']:
            page.evaluate('s=>DailyPanel.selectScene(s)',scene)
            page.wait_for_function("s=>document.querySelector('#app').dataset.environment===s",arg=scene)
            page.wait_for_timeout(420)
            pos=page.evaluate("""async()=>{avatar.roomInterest=null;return (await import('/daily/room.mjs')).target('telescope')}""")
            page.mouse.click(pos['x'],pos['y'])
            page.wait_for_timeout(160)
            assert page.evaluate('!!avatar.roomInterest'),(scene,pos,page.evaluate("document.elementFromPoint("+str(pos['x'])+","+str(pos['y'])+").id"))
        result['picking']='two visible telescopes clicked'

        page.wait_for_timeout(450)
        assert not errors,errors
        result['gl']=page.evaluate('avatar.gl.getError()')
        assert not result['gl']
        browser.close()
    (out/'live-settings.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),'utf8')
    print(result)

if __name__=='__main__':
    out=Path(os.environ.get('DAILY_QA_OUT','work/live-settings'))
    out.mkdir(parents=True,exist_ok=True)
    check('http://127.0.0.1:'+os.environ.get('DAILY_QA_PORT','8967')+'/',out)
