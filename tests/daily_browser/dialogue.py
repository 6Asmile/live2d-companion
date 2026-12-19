"""Exercise the real chat form and output clock with synthetic local replies."""
from preview import launch, shot
from speech_sync import FEED


def check(browser):
    page = launch(browser, 1340, 880, init=FEED, query='scene=atelier&view=bust&look=celeste&focus=0')
    page.set_default_timeout(8500)
    message = page.locator('#chat-input')
    stop = page.locator('#stop-reply')
    panel = page.locator('#reply-timing')
    assistant = page.locator('.chat-message.assistant')
    expected = []

    def send(text, *, hold=False):
        count = assistant.count()
        page.evaluate("hold=>window.holdAnswer=hold", hold)
        message.fill(text)
        message.press('Enter')
        page.wait_for_function('text=>dialogueBodies.at(-1)?.text===text', arg=text)
        payload = page.evaluate("dialogueBodies.at(-1)")
        assert payload['history'] == expected[-12:], payload
        assert set(payload) == {'text', 'history', 'confirm'}
        if hold:
            return
        assistant.nth(count).locator('p').first.wait_for()
        reply = ''.join(assistant.nth(count).locator('p').all_text_contents())
        assert reply
        expected.extend([dict(role='user', content=text), dict(role='assistant', content=reply)])

    def idle():
        page.wait_for_function("document.querySelector('#stop-reply').disabled")
        assert page.evaluate("avatar.conversation.mouth===0&&!document.querySelector('.current-sentence')")

    def last_timing():
        return panel.locator('dd').all_text_contents()

    try:
        assert panel.is_hidden()
        send('还没收到回答', hold=True)
        stop.click()
        send('等配音时停止')
        stop.click()
        idle()
        send('说到一半停止')
        page.evaluate('noise(0,980)')
        page.wait_for_function('avatar.conversation.mouth>.08')
        stop.click()
        idle()
        send('配音失败')
        page.evaluate("emit({error:'模拟错误'})")
        idle()
        assert panel.is_hidden()

        # A long silent lead into the second line is real audio, not an underrun.
        send('第二句晚开口')
        page.evaluate("""noise(0,540);emit({endSegment:0});noise(1,740,true);noise(1,550);
              emit({endSegment:1});emit({done:true})""")
        page.wait_for_function("document.querySelector('#companion-chat').dataset.segment==='0' && avatar.conversation.mouth>.08")
        page.wait_for_function("""()=>{
          const d=document.querySelector('#companion-chat').dataset;
          return d.segment==='0'&&d.audioTime>0.35&&d.audioTime<0.74&&
            d.audioPlaying==='false'&&avatar.conversation.mouth<.01
        }""")
        assert '缓冲' not in page.locator('#voice-detail').inner_text()
        idle()
        assert last_timing()[-1] == '无', last_timing()

        send('等下一包')
        page.evaluate('noise(0,460)')
        page.wait_for_function("document.querySelector('#voice-detail').textContent.includes('缓冲')")
        page.evaluate("""noise(0,440);emit({endSegment:0});noise(1,340);
              emit({endSegment:1});emit({done:true})""")
        idle()
        stats = last_timing()
        assert all(s.endswith(' ms') for s in stats) and stats[-1].startswith('1 次'), stats
        assert int(stats[-1].split()[-2]) >= 200
        assert panel.evaluate("p=>!p.hidden")
        page.click('#speech-replay')
        idle()
        assert last_timing() == stats and page.evaluate("dialogueBodies.length") == 6

        page.click('#voice-detail')
        summary = panel.locator('summary')
        summary.focus()
        summary.press('Enter')
        assert panel.evaluate('p=>p.open')
        for w, h in [(1340, 880), (390, 844), (320, 700)]:
            page.set_viewport_size(dict(width=w, height=h))
            page.locator('#save-settings').scroll_into_view_if_needed()
            assert page.evaluate("""()=>['settings-dialog','reply-timing'].every(id=>{
              const n=document.getElementById(id);return n.scrollWidth<=n.clientWidth+1
            })""")
            assert summary.is_visible()
            shot(page, 'reply-timing-'+str(w))
        page.set_viewport_size(dict(width=1340, height=880))
        saved = []
        def save(route):
            body = route.request.post_data_json
            saved.append(body)
            route.fulfill(json={**body, 'hasKey': True, 'spokenReply': True,
                                'voices': {'realtime': ['marin']}})
        page.route('**/api/config', save)
        page.select_option('#buffering', 'smooth')
        page.click('#save-settings')
        page.locator('#settings-dialog').wait_for(state='hidden')
        assert len(saved) == 1 and saved[0]['buffering'] == 'smooth'
        assert not set(saved[0]).intersection({'timing','firstPacket','firstSpeech','gapMs','gaps'})
        assert page.locator('#reply-mode').text_content() == '均衡'

        for n in range(4):
            send('连续打断'+str(n))
            stop.click()
        assert len(page.evaluate("dialogueBodies.at(-1).history")) == 12
        assert last_timing() == stats
        page.click('#clear-chat')
        expected.clear()
        assert panel.evaluate('p=>p.hidden') and not any(last_timing())
        send('清空后第一句')
        page.evaluate("noise(0,260,true);emit({endSegment:0});noise(1,260,true);emit({endSegment:1});emit({done:true})")
        idle()
        assert last_timing()[2:] == ['未测得', '无']
        assert page.locator('#reply-mode').text_content() == '平稳'
        assert page.evaluate("dialogueBodies.length") == 11
        assert not page.audit, page.audit
        return dict(beforeText=0, interruptedPairs=True, window=12, silentLeadGaps=0,
                    delayedPacket=stats, cleared=True, widths=[1340, 390, 320])
    finally:
        page.close()
