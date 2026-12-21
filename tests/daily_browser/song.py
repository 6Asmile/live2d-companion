"""Opt-in playback check with the two locally rendered songs. No model calls."""
import os,json
from pathlib import Path
from playwright.sync_api import sync_playwright
base='http://127.0.0.1:'+os.environ.get('DAILY_QA_PORT','8937')+'/'
out=Path(os.environ.get('DAILY_QA_OUT','.'))
errors=[]
with sync_playwright() as pw:
    b=pw.chromium.launch(channel='chrome',args=['--mute-audio','--enable-unsafe-swiftshader'])
    page=b.new_page(viewport={'width':1450,'height':920})
    def guard(route):
        req=route.request
        if not req.url.startswith(base) or req.method!='GET':
            errors.append(req.method)
            return route.abort()
        route.continue_()
    page.route('http*/**',guard)
    page.on('pageerror',lambda e:errors.append(str(e)[:180]))
    page.goto(base+'?scene=atelier&look=celeste&view=bust&focus=0&panel=closed')
    page.set_default_timeout(10500)
    page.wait_for_function("window.avatar?.stage?.drawList?.length&&!document.querySelector('#call').disabled")
    page.click('#player-menu > summary')
    page.click('#song-load')
    page.click('#vocal-play')
    page.wait_for_function("avatar.playerPose?.vocal&&avatar.articulation?.aperture>.08&&document.querySelector('#song-lyrics .current')")
    page.wait_for_timeout(1800)
    page.screenshot(path=out/'window.png')
    page.evaluate('dailyPlayer.vocal.source.currentTime=4.45')
    page.wait_for_function("dailyPlayer.vocal.source.currentTime>4.54&&dailyPlayer.vocal.source.currentTime<4.82&&avatar.playerPose.open===0")
    page.wait_for_function("document.querySelector('#song-lyrics').textContent.startsWith('一颗星')&&avatar.playerPose.open>.15")
    page.evaluate('dailyPlayer.vocal.source.currentTime=13.3')
    page.wait_for_function("document.querySelector('#song-lyrics .current')?.textContent==='好'&&avatar.playerPose.phrase.sustain>0")
    page.click('#vocal-play')
    page.wait_for_function("document.querySelector('#song-lyrics').hidden&&!avatar.playerPose")
    page.click('#song-editor summary')
    page.screenshot(path=out/'editor.png')
    page.fill('#song-text','错字')
    page.click('#song-render')
    assert '行' in page.inner_text('#song-progress')
    page.click('#song-reset')
    page.click('#song-editor summary')
    page.set_viewport_size({'width':390,'height':844})
    page.wait_for_timeout(500)
    page.click('#vocal-play')
    page.evaluate('dailyPlayer.vocal.source.currentTime=14.9')
    page.wait_for_function("document.querySelector('#song-lyrics .current')&&document.querySelector('#song-lyrics').textContent.startsWith('等你')")
    page.screenshot(path=out/'window390.png')
    assert page.evaluate('document.body.scrollWidth<=innerWidth')
    page.click('#vocal-badge')
    if not page.locator('#player-menu').evaluate('e=>e.open'):page.click('#player-menu > summary')
    page.click('#round-load')
    page.wait_for_function("document.querySelector('#vocal-label').textContent.includes('Frère')")
    assert page.is_hidden('#song-tools')
    page.click('#vocal-play')
    page.wait_for_function('avatar.playerPose?.open>.3')
    assert page.is_hidden('#song-lyrics')
    page.click('#vocal-stop')
    page.click('#vocal-clear')
    page.evaluate("""async()=>{
        const r=await import('/daily/room.mjs');
        window.snapshot=r.roomState;
        window.act=(target,state=snapshot())=>r.applyTool({tool:'vocal_control',target},state,new AbortController().signal);
    }""")
    assert page.evaluate("snapshot().capabilities.songPicks")==[]
    assert not page.evaluate("act('song_zh').then(x=>x.ok)")
    page.check('#song-allow')
    assert page.evaluate("snapshot().capabilities.songPicks")==['song_zh','song_round']
    page.evaluate('window.saved=snapshot()')
    page.uncheck('#song-allow')
    assert not page.evaluate("act('song_zh',saved).then(x=>x.ok)")
    page.check('#song-allow')
    for target,other in [('song_zh','song_round'),('song_round','song_zh')]:
        res=page.evaluate("target=>act(target)",target)
        assert res['ok'] and res['capabilities']['vocal']=='playing',res.get('reason')
        assert not res['capabilities']['songPicks']
        assert not page.evaluate("target=>act(target).then(x=>x.ok)",other)
        assert page.evaluate("act('pause').then(x=>x.ok)")
        assert not page.evaluate("target=>act(target).then(x=>x.ok)",other)
        assert page.evaluate("act('play').then(x=>x.ok)")
        assert page.evaluate("act('stop').then(x=>x.ok)")
        page.click('#vocal-clear')
    # Exercise the browser's Pi stream, intent checks and playback receipts.
    # A local stub deliberately asks to play even on the negative request.
    receipts=[]
    def stub(route):
        req=route.request.post_data_json
        assert req['room']['capabilities']['songPicks']==['song_zh','song_round']
        assert not req['delegated']
        event=dict(tool='vocal_control',target='song_zh',ticket='test',turnId=req['turnId'])
        route.fulfill(content_type='application/x-ndjson',body=json.dumps(event)+'\n')
    def receive(route):
        receipts.append(route.request.post_data_json)
        route.fulfill(json={'ok':True})
    page.route(base+'api/studio/agent',stub)
    page.route(base+'api/scene-receipt',receive)
    for text,ok in [('别唱了',False),('请唱《晚风敲窗》',True)]:
        page.evaluate("""async text=>{
            const {piPackets}=await import('/daily/agent.mjs');
            for await(const _ of piPackets({text},new AbortController().signal)){}
        }""",text)
        assert receipts[-1]['ok']==ok and receipts[-1]['target']=='song_zh'
        assert page.evaluate("dailyPlayer.vocal.state==='playing'")==ok
    assert len(receipts)==2 and receipts[0]['reason']=='not_requested'
    page.click('#vocal-stop')
    print('Chrome, SOFA lyrics, rest, seek, hold, invalid lines, mobile, switch, Pi opt-in and receipts, errors:',errors)
    assert not errors
    b.close()
