"""Vocal transport and renderer, no playlist, purchased audio, or live microphone."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from io import BytesIO
import array,json,os,random,wave

root=Path(os.environ.get('DAILY_QA_OUT','.'))
base='http://127.0.0.1:'+os.environ.get('DAILY_QA_PORT','8937')+'/'
out=BytesIO()
with wave.open(out,'wb') as w:
    w.setparams((1,2,24000,0,'NONE','NONE'))
    random.seed(42)
    # Broadband test signal with a two-second silence.
    w.writeframes(array.array('h',(random.randint(-8000,8000) if i<48000 or i>96000 else 0 for i in range(144000))).tobytes())

with sync_playwright() as pw:
    b=pw.chromium.launch(channel='chrome',args=['--enable-unsafe-swiftshader','--mute-audio'])
    p=b.new_page(viewport=dict(width=1440,height=950))
    errors=[];posts=[]
    def guard(route):
        req=route.request
        if req.method=='POST' or not req.url.startswith(base):
            posts.append(req.method)
            return route.abort()
        return route.continue_()
    p.route('http*/**',guard)
    p.on('pageerror',lambda e:errors.append(str(e)[:100]))
    p.on('dialog',lambda d:d.accept())
    p.goto(base+'?scene=atelier&view=bust&focus=0&look=celeste&panel=closed')
    p.wait_for_function("avatar?.stage?.drawList?.length&&window.dailyPlayer")
    p.set_default_timeout(12000)
    p.evaluate("""async()=>{window.r=await import('./daily/room.mjs');
      window.transport=dailyPlayer.vocal;
      window.act=async target=>await r.applyTool({tool:'vocal_control',target},r.roomState(),new AbortController().signal);}""")
    p.click('#player-menu > summary')
    assert p.evaluate("r.roomState().capabilities.vocal==='empty'")
    p.set_input_files('#vocal-file',dict(name='test-vocal.wav',mimeType='audio/wav',buffer=out.getvalue()))
    p.click('#vocal-play')
    p.wait_for_function("avatar.playerPose?.vocal&&avatar.playerPose?.open>.1")
    p.wait_for_function("avatar.articulation.aperture>.03")
    p.screenshot(path=root/'vocal25.png')
    p.evaluate('act("pause")')
    p.wait_for_function("transport.state==='paused'&&!avatar.playerPose")
    def timing(marks):
        p.set_input_files('#vocal-cues',dict(name='marks.json',mimeType='application/json',buffer=json.dumps(marks).encode()))
    timing([dict(start=0,end=1800,open=.87),dict(start=4100,end=5500,open=.66)])
    p.wait_for_function("document.querySelector('#vocal-label').textContent.includes('2 个')")
    timing([dict(start=4500,end=6600)])
    p.wait_for_function("document.querySelector('#vocal-label').textContent.includes('无效')")
    p.evaluate("transport.source.currentTime=2.4")
    p.evaluate('act("play")')
    p.wait_for_function('avatar.playerPose?.vocal&&avatar.playerPose.open===0')
    p.evaluate("transport.source.currentTime=4.15")
    p.wait_for_function('avatar.playerPose?.open>.6')
    p.evaluate('act("stop")')
    assert p.evaluate("transport.state==='paused'&&transport.source.currentTime===0")
    p.click('#vocal-play');p.click('#qq-preview')
    assert p.evaluate("transport.state==='paused'")
    p.click('#qq-preview');p.click('#vocal-clear')
    assert p.evaluate("transport.state==='empty'&&!transport.source.src")
    p.set_viewport_size(dict(width=390,height=844))
    p.wait_for_timeout(350)
    assert p.evaluate("document.body.scrollWidth<=innerWidth")
    p.screenshot(path=root/'vocal-mobile.png')
    assert not errors and not posts,(errors,posts)
    print('local vocal, automatic mouth, marked rest, seek, tool play/pause/stop, QQ exclusion and mobile passed')
    b.close()
