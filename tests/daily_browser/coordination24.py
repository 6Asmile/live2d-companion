"""Interactive controls, instrumented frames and isolated Windows timeline fixture."""
from pathlib import Path
import os
import json
from playwright.sync_api import sync_playwright

base='http://127.0.0.1:'+os.environ.get('DAILY_QA_PORT','8937')+'/'
out=Path(os.environ.get('DAILY_QA_OUT','.'))
clock=dict(state='playing',positionMs=1000,ageMs=0,rate=1,durationMs=50000)
errors=[]


def route(r):
    req=r.request
    if not req.url.startswith(base) or req.method!='GET':
        errors.append('unexpected request')
        return r.abort()
    if req.url==base+'api/qq-timeline':
        assert req.headers['x-daily-player']=='timeline'
        return r.fulfill(json=clock)
    r.continue_()


with sync_playwright() as pw:
    b=pw.chromium.launch(channel='chrome',args=['--mute-audio','--enable-unsafe-swiftshader'])
    p=b.new_page(viewport=dict(width=1440,height=910),permissions=['clipboard-read','clipboard-write'])
    p.on('pageerror',lambda e:errors.append(str(e)[:180]))
    p.route('**/*',route)
    p.goto(base+'?scene=atelier&look=celeste&view=bust&focus=0&panel=closed')
    p.wait_for_function("window.avatar?.stage?.drawList?.length>0&&!document.querySelector('#call').disabled")
    p.set_default_timeout(10000)
    p.click('#player-menu summary')
    p.click('#qq-preview')
    p.wait_for_function('avatar.playerPose?.open>.3 && avatar.articulation.aperture>0')
    p.screenshot(path=out/'preview24.png')
    p.click('#qq-preview')
    p.click('#qq-follow')
    p.wait_for_function("dailyPlayer.state==='playing' && avatar.playerPose?.open===0")
    marks=[dict(start=950,end=1850,open=.65,shape=-.25),dict(start=3900,end=5000,open=.32)]
    p.set_input_files('#qq-cues',dict(name='marks.json',mimeType='application/json',buffer=json.dumps(marks).encode()))
    p.wait_for_function('avatar.playerPose?.open>.4')
    clock.update(state='paused')
    p.wait_for_function("dailyPlayer.state==='paused'&&!avatar.playerPose")
    clock.update(state='playing',positionMs=4200)
    p.wait_for_function("avatar.playerPose?.open===.32")
    clock.update(state='missing')
    p.wait_for_function("dailyPlayer.state==='stopped'&&!avatar.playerPose")
    p.click('#player-menu summary')
    print('preview, body only, local cues, pause, seek and lost player OK',flush=True)
    p.evaluate("""async()=>{
      const r=await import('/daily/room.mjs');
      window.tool=async item=>{
        const result=await r.applyTool(item,r.roomState(),new AbortController().signal);
        const {ok,reason,light,view,jewels,completedSteps,failedStep}=result;
        return {ok,reason,light,view,jewels,completedSteps,failedStep};
      };
    }""")
    result=p.evaluate("""()=>tool({tool:'play_sequence',steps:[
      {tool:'set_light',target:'moon'},{tool:'set_view',target:'full',together:true},
      {tool:'set_accessory',target:'off',together:true}]})""")
    assert result['ok'] and result['completedSteps']==3 and not result['jewels'],result
    p.evaluate("""()=>{window.promise=tool({tool:'play_gesture',target:'wave',side:'right',
      footwork:'tap',expression:'joy',durationMs:1700})}""")
    p.wait_for_function("avatar.stage.action?.footwork==='tap'&&avatar.stage.action?.weight>.6&&avatar.stageExpression?.name==='joy'")
    result=p.evaluate('()=>promise')
    assert result['ok'],result
    p.wait_for_function("avatar.stage.action?.t/avatar.stage.action?.duration>.425&&avatar.stage.locomotion.pose.L.lift>5&&avatar.stageExpression?.name==='joy'")
    p.screenshot(path=out/'paired24.png')
    p.evaluate("()=>tool({tool:'stop_performance',target:''})")
    result=p.evaluate("()=>tool({tool:'demonstrate',target:'volume'})")
    assert result['ok'],result
    p.evaluate("""()=>{window.promise=tool({tool:'play_sequence',steps:[
      {tool:'set_light',target:'dusk'},{tool:'set_expression',target:'joy',durationMs:2300},
      {tool:'set_view',target:'bust'}]})}""")
    p.wait_for_function("avatar.stageExpression?.name==='joy'")
    p.evaluate("()=>dispatchEvent(new CustomEvent('avatar-manual-control',{detail:{scope:'view'}}))")
    result=p.evaluate('()=>promise')
    assert result['reason']=='interrupted' and result['completedSteps']==1 and result['failedStep']==2,result
    print('parallel group, visible combined gesture, garment, manual takeover OK',flush=True)
    p.evaluate("""async()=>{
      const {displayCard}=await import('/daily/answers.mjs');
      window.card=displayCard;
      document.querySelector('#companion-chat').classList.add('has-conversation');
      card({kind:'code',title:'示例',text:'<img src=x onerror=alert(1)>'});
      card({kind:'web',title:'联网查证',text:'**资料** ([site](https://example.org))',sources:[
        {url:'javascript:alert(1)',end:1},{url:'https://example.org',title:'资料来源',end:37}]});
    }""")
    assert p.locator('.daily-answer img').count()==0
    assert p.locator('.daily-answer ol a').count()==1
    p.click('.daily-answer button')
    assert p.evaluate('navigator.clipboard.readText()')=='<img src=x onerror=alert(1)>'
    p.screenshot(path=out/'card24.png')
    p.evaluate("""()=>{for(let i=0;i<15;i++)card({kind:'note',title:'步骤',text:String(i)})}""")
    p.wait_for_timeout(180)
    p.eval_on_selector('#chat-messages','el=>el.scrollTop=0')
    p.wait_for_timeout(150)
    p.evaluate("()=>card({kind:'note',title:'下一条',text:'再试'})")
    p.wait_for_selector('#latest-message')
    assert p.eval_on_selector('#chat-messages','el=>el.scrollTop')==0
    p.click('#latest-message')
    p.eval_on_selector('#call',"el=>el.classList.add('on')")
    p.click('#compact-call')
    assert p.locator('#call').is_visible() and not p.locator('#chat-messages').is_visible()
    p.set_viewport_size(dict(width=390,height=844))
    p.wait_for_timeout(400)
    assert p.locator('#gl-canvas').bounding_box()['height']>620
    p.screenshot(path=out/'compact24.png')
    p.click('#compact-call')
    assert p.locator('#chat-messages').is_visible()
    assert not errors,errors
    assert p.evaluate('avatar.gl.getError()')==0
    print('safe cards, copy, history scroll, compact UI and resize OK')
    b.close()
