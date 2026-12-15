"""Use the visible drawer and render the same state after a fixed time."""
from preview import launch, shot


def check(browser, out):
    p = launch(browser, 1490, 876, lock=True)
    try:
        click = lambda selector: p.locator(selector).first.click(timeout=4000)
        p.evaluate("""()=>{
          const v=avatar,s=v.stage;
          v.toggles.autoBlink=false;v.toggles.dragFollow=false;
          s.settings.idle=false;s.settings.hold=true;s.settings.tempo=1;
          document.querySelector('#chat-input').value='留着这行草稿';
          window.faceAndPalmVisible=arm=>{
            const {clientWidth:w,clientHeight:h}=v.canvas,z=h*v.cam.zoom/1536;
            const inside=([x,y])=>{
              const u=w/2+(v.charPos.x+v.cam.x)*h+(x+s.shift[0]-512)*z;
              const t=h/2-(v.charPos.y+v.cam.y)*h+(y+s.shift[1]-768)*z;
              return Math.abs(u-v.frameCenter)<v.frameWidth/2-12 && t>18 && t<h-54;
            };
            const face=v.layers.find(l=>l.id==='head_base');
            return [[452,400],[572,400],[512,587]].every(([x,y])=>
              inside(DailyPerformance.follow(face,x,y,[])))&&(!arm||inside(s.arms[s.action.side].palm));
          };
          window.sampleReaction=seconds=>{
            let st;
            for(let j=0;j<Math.round(seconds*60);j++)st=v.updateSimulation(1/60);
            v.render(st);DailyPanel.finished();
            if(v.gl.getError()||!Number.isFinite(st.smile+st.browTiltL+st.eyeR))throw Error('invalid frame');
            return {action:s.action?.name||'',take:s.performance.cue?.id||'',smile:st.smile,
              left:st.eyeL,right:st.eyeR,tilt:st.browTiltL,exp:v.activeExpr,head:v.params.faceY,
              pupil:v.gl.getUniform(v.texProg,v.uniforms.mimic)[0],
              jaw:st.jawOpen,selected:document.querySelector('[data-expr][aria-pressed=true]')?.dataset.expr};
          };
        }""")
        click('[data-view=portrait]')
        click('[data-page=faces]')
        assert p.evaluate("avatar.cameraMode==='portrait'")
        names = p.locator('#expression-list [data-expr]:visible').evaluate_all('b=>b.map(x=>x.dataset.expr)')
        assert len(names) == 14, names
        results = {}
        tick = lambda seconds: p.evaluate('t=>sampleReaction(t)', seconds)
        for name in names:
            click('[data-expr=' + name + ']')
            results[name] = tick(1.2)
            assert results[name]['exp'] == results[name]['selected'] == name, results[name]
            assert p.evaluate("avatar.cameraMode==='portrait'")
            if name in ('concerned', 'joy', 'sad', 'relieved'):
                shot(p, 'face-' + name)
        assert results['sad']['smile'] < -.88 and results['joy']['smile'] > .85
        assert results['curious']['pupil'] > results['surprised']['pupil'] + .06
        assert results['surprised']['jaw'] > results['joy']['jaw'] > results['sad']['jaw'] == 0
        assert results['relieved']['left'] < .01 and results['wink']['right'] < .06
        click('[data-view=bust]')
        for name, arm in [('welcome', 'wave'), ('listen', ''), ('comfort', 'hand_to_heart')]:
            click(f'#face-takes [data-cue={name}]')
            early = tick(.63)
            late = tick(1.41)
            assert late['action'] == arm and late['take'] == name, (name, late)
            if name == 'comfort':
                raised = tick(.64)
                assert early['smile'] < -.30 and late['head'] < -4 and late['left'] < .52, (early, late)
                assert raised['head'] > late['head'] + 2.5 and raised['smile'] > .55, raised
                assert raised['left'] > late['left'] + .24, raised
            if name == 'listen':
                assert late['head'] < -4 and late['left'] < .36, late
            shot(p, 'take-' + name)
            end = tick(3.15)
            assert not end['take'] and not end['action'] and abs(end['smile']) < .02, end
            assert p.locator('#end-take').is_disabled()
        click('[data-cue=welcome]')
        tick(.84)
        click('[data-cue=comfort]')
        p.evaluate('avatar.loop(avatar.lastFrameTime+500)')
        assert p.evaluate("avatar.stage.performance.cue?.id==='comfort' && avatar.stage.action?.name==='hand_to_heart'")
        tick(.86)
        click('[data-expr=curious]')
        after = tick(.55)
        assert after['exp'] == 'curious' and not after['action'] and not after['take'], after
        click('[data-cue=listen]')
        tick(.42)
        click('#end-take')
        assert not tick(.34)['take']
        assert p.locator('#chat-input').input_value() == '留着这行草稿'
        assert p.evaluate('avatar.voice.paused') and not p.audit, p.audit
        # A successful button press can still look inert if the old
        # camera only shows the fingers, collar or shoes.
        for view, kind, name, expected in [
            ('hands', 'cue', 'listen', 'bust'),
            ('fabric', 'expr', 'concerned', 'bust'),
            ('feet', 'expr', 'curious', 'bust'),
            ('portrait', 'cue', 'listen', 'portrait'),
            ('portrait', 'cue', 'comfort', 'bust'),
            ('portrait', 'cue', 'welcome', 'bust'),
        ]:
            click(f'[data-view={view}]')
            tick(.65)
            assert p.evaluate('avatar.cameraMode') == view
            click(f'[data-{kind}={name}]')
            pose = tick(1.72)
            assert p.evaluate('avatar.cameraMode') == expected, (view, name, p.evaluate('avatar.cameraMode'))
            assert p.locator(f'[data-view={expected}][aria-pressed=true]').count() == 1
            assert p.evaluate('arm=>faceAndPalmVisible(arm)', bool(pose['action'])), (view, name, pose)
            if kind == 'cue':
                assert pose['take'] == name, pose
                click('#end-take')
        click('[data-view=portrait]')
        click('[data-page=actions]')
        click('[data-group=hand]')
        assert p.evaluate("avatar.cameraMode==='portrait'")
        click('button[data-gesture=wave]')
        assert tick(1.1)['action'] == 'wave' and p.evaluate("avatar.cameraMode==='bust'")
        assert p.evaluate('faceAndPalmVisible(true)')
        click('#stop-gesture')
        click('[data-page=faces]')
        click('[data-expr=normal]')
        p.evaluate('avatar.stage.settings.idle=true')
        p.locator('#chat-input').fill('我有个问题')
        tick(.74)
        p.locator('#chat-input').fill('我有个问题想问你')
        tick(.54)
        assert p.evaluate("avatar.presence.elapsed>1.25 && avatar.stage.performance.delivery.y < -3.7")
        tick(2.85)
        assert p.evaluate("avatar.stage.performance.delivery.y===0 && avatar.voice.paused")
        assert p.locator('#chat-input').input_value() == '我有个问题想问你'
        assert not p.audit, p.audit
    finally:
        p.close()
    p = launch(browser, 390, 844, touch=True)
    try:
        p.locator('#open-acts').tap()
        p.locator('[data-page=faces]').tap()
        p.locator('[data-cue=welcome]').tap()
        p.wait_for_function("avatar.stage.action?.name==='wave' && avatar.stage.action.weight>.34")
        assert p.locator('#daily-drawer').is_hidden()
        # A phone following the same link as the README must also see the
        # performer immediately, even though the URL names a desktop panel.
        link=p.url.split('?')[0]+'?look=celeste&scene=classroom&view=bust&panel=faces&focus=1&gesture=welcome'
        p.goto(link,timeout=25000)
        p.wait_for_function("""window.avatar?.stage?.performance?.cue?.id==='welcome' &&
            avatar.stage.action?.name==='wave' && avatar.stage.outfit==='celeste'""")
        assert p.locator('#daily-drawer').is_hidden()
        p.emulate_media(reduced_motion='reduce')
        p.goto(link.replace('gesture=welcome','gesture=listen'),timeout=25000)
        p.wait_for_function('window.avatar?.stage?.drawList && avatar.stage.quiet')
        assert p.evaluate('!avatar.stage.action && !avatar.stage.performance.cue')
        assert not p.audit, p.audit
    finally:
        p.close()
    return dict(presets=names, reactions=3, framing=7, interruption=True, drafting=True, touch=True, reduced=True)
