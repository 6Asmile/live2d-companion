"""0.20 integration. A local RTC peer and scripted Pi responses, no provider or physical mic."""
import json
import os
from pathlib import Path
from voice import loopback, sync_playwright


def check(base,out):
    cfg = dict(provider='openai',model='fixture',baseUrl='https://api.openai.com/v1',
               speechProvider='browser',hasKey=True,voices={},piAvailable=True,liveVoice='marin',
               liveTiming='high',liveStyle='natural',scope='test-local',chatEngine='pi')
    errors,requests,receipts,saves=[],[],[],[]
    planned=[]
    def stub(route):
        q=route.request
        if not q.url.startswith(base):
            errors.append('outbound');return route.abort()
        path=q.url[len(base):]
        if q.method=='GET':
            return route.fulfill(json=cfg) if path=='api/config' else route.continue_()
        assert q.headers['x-daily-scope']==cfg['scope']
        d=q.post_data_json
        if path=='api/studio/agent':
            assert d['delegated'] and d['room']['calling']
            requests.append(d['turnId'])
            action=planned.pop(0)
            row=dict(action,turnId=d['turnId'],ticket='ticket-'+str(len(requests)))
            return route.fulfill(content_type='application/x-ndjson',
                                 body=json.dumps(row)+'\n'+json.dumps({'completed':True})+'\n')
        if path=='api/scene-receipt':
            receipts.append(d)
            # Lose the last receipt deliberately. A local, verified hangup
            # should still release the mic and log that the reply was lost.
            if d.get('tool')=='end_call' and d.get('ok') and sum(
                    x.get('tool')=='end_call' and bool(x.get('ok')) for x in receipts)==2:
                return route.abort()
            return route.fulfill(json={'ok':True})
        if path=='api/voice-style':
            saves.append(d);return route.fulfill(json=dict(d,ok=True))
        errors.append(path)
        return route.abort()

    with sync_playwright() as pw:
        b=pw.chromium.launch(channel='chrome',args=['--enable-unsafe-swiftshader','--mute-audio',
            '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream',
            '--autoplay-policy=no-user-gesture-required'])
        p=b.new_page(viewport={'width':1450,'height':920},accept_downloads=True)
        p.set_default_timeout(17000)
        p.route('**/*',stub)
        p.on('pageerror',lambda e:errors.append(str(e)))
        fixture='\n'.join(line for line in loopback.splitlines() if "delta:'今天'" not in line)
        fixture=fixture.replace("dc.onmessage=e=>{", """dc.onmessage=e=>{
          const m=JSON.parse(e.data);
          if(m.type==='session.instructions.append')
            dc.send(JSON.stringify({type:'session.instructions.appended',client_event_id:m.event_id}));
        """)
        p.add_init_script(fixture)
        p.goto(base+'?scene=atelier&look=celeste&view=bust&focus=0&panel=closed')
        p.wait_for_function("window.avatar?.stage?.drawList&&!document.querySelector('#open-settings').disabled")
        p.click('#call');p.click('#agree')
        p.wait_for_function("window.testChannel?.readyState==='open'&&avatar.conversation?.mouth>.06")
        p.click('[data-page=faces]')
        p.click('[data-expr=shy]')
        p.wait_for_timeout(420)
        assert p.evaluate("testChannel.readyState==='open'&&testTracks.every(t=>t.readyState==='live')&&!window.testClose")
        p.click('#drawer-close')
        p.evaluate('testGain.gain.value=0')
        p.wait_for_timeout(650)
        def say(text,tool,target,expected=True,**extra):
            n=len(receipts)+1
            planned.append(dict(tool=tool,target=target,**extra))
            p.evaluate("""([n,delta])=>testChannel.send(JSON.stringify({type:'session.input_transcript.delta',
                         start_ms:n*3200,end_ms:n*3200+610,delta}))""",[n,text])
            for _ in range(170):
                p.wait_for_timeout(80)
                if len(receipts)>=n:break
            assert len(receipts)==n,(text,len(receipts),len(requests),errors,p.text_content('#daily-voice-note'))
            r=receipts[-1]
            print(n,tool,r.get('ok'),r.get('reason'),r.get('view'),r.get('completedSteps'),flush=True)
            assert r['ok']==expected and r['turnId']==requests[-1],r
            p.wait_for_timeout(270)
            return r
        say('把画面拉远，让我看到整个造型','set_view','full')
        assert p.evaluate("avatar.cameraMode==='full'")
        say('切回半身','set_view','bust')
        r=say('往旁边迈一步','play_gesture','step')
        assert r['view']=='full'
        say('先停一下','stop_performance','')
        say('换回半身，然后露出笑容','play_sequence','',
            steps=[dict(tool='set_view',target='bust'),dict(tool='set_expression',target='joy',durationMs=650)])
        assert p.evaluate("avatar.cameraMode==='bust'")
        say('语气舒缓点','set_voice_style','quiet')
        assert not saves
        say('以后都这样，请记住这个语气','set_voice_style','current',remember=True)
        assert saves==[{'liveStyle':'quiet'}]
        say('先别挂断','end_call','current',False)
        assert p.locator('#pending-end').is_hidden()
        say('请结束通话','end_call','current')
        p.evaluate("testChannel.send(JSON.stringify({type:'session.input_transcript.delta',end_ms:29440,delta:'。'}))")
        p.wait_for_timeout(95)
        p.click('#keep-talking')
        assert p.evaluate("!window.testClose")
        say('帮我挂断电话','end_call','current')
        p.wait_for_function('window.testClose&&testTracks.every(t=>t.readyState==="ended")')
        p.click('#open-settings')
        assert p.input_value('#live-style')=='quiet'
        p.click('#link-log summary')
        assert p.locator('#link-events li').count()>0
        p.locator('#link-log').scroll_into_view_if_needed()
        p.locator('#settings-dialog').screenshot(path=str(out/'events.png'))
        with p.expect_download() as event:p.click('#link-export')
        data=json.loads(Path(event.value.path()).read_text('utf8'))
        assert set().union(*(d.keys() for d in data))<={'phase','status','session','tool','reason','step','total','count','turn','ms','at','http','upstream'}
        assert any(d.get('tool')=='end_call' and d.get('status')=='cancelled' for d in data)
        assert any(d.get('phase')=='receipt' and d.get('status')=='failed' for d in data)
        p.click('#link-clear')
        assert p.locator('#link-events li').count()==0
        p.uncheck('#link-enable')
        assert not errors,errors
        assert len(set(requests))==len(receipts)==len(requests)
        result=dict(source='local RTC + simulated decisions',turns=len(requests),receiptAttempts=len(receipts),lostReceipts=1,
            styleSaves=len(saves),events=len(data),manualKeepsCall=True,ended=True,gl=p.evaluate('avatar.gl.getError()'))
        assert not result['gl']
        (out/'interaction20.json').write_text(json.dumps(result,indent=2),'utf8')
        print(result)
        b.close()


if __name__=='__main__':
    out=Path(os.environ.get('DAILY_QA_OUT','work/interaction20'))
    out.mkdir(parents=True,exist_ok=True)
    check('http://127.0.0.1:'+os.environ.get('DAILY_QA_PORT','8968')+'/',out)
