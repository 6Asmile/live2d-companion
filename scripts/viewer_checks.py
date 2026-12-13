"""End-to-end checks for the locally served viewer (check_viewer.py --mode check).

The chat API is exercised with an isolated, empty configuration. Screenshots are
evidence for review; numeric checks use the viewer's actual frame and WebGL state.
"""
import base64
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import companion_api
from check_viewer import PROBE, crop, open_page, save


def require(condition, message):
    if not condition:
        raise AssertionError(message)


def pose(page):
    return page.evaluate('JSON.parse(avatar.canvas.dataset.pose)')


def ready(page, char_id):
    page.wait_for_function("""id => window.avatar?.currentChar?.id === id &&
        document.getElementById('loading-overlay').classList.contains('hidden') &&
        avatar.layers.length === avatar.currentChar.layers.length &&
        avatar.layers.every((l,i)=>l.id===avatar.currentChar.layers[i].id) &&
        avatar.canvas.dataset.pose && JSON.parse(avatar.canvas.dataset.pose).character === id""", arg=char_id)
    page.evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))')


def select(page, char_id):
    page.locator(f'[data-char-id="{char_id}"]').click()
    ready(page, char_id)


def screenshot(page, out, name, face=False):
    page.screenshot(path=out/(name+'.png'), clip=crop(page) if face else None)


# Instrument allocation before boot, including handles not retained in the current mesh.
RESOURCES = """(() => {
    const proto=WebGL2RenderingContext.prototype, live={}, sizes=new Map();
    for (const kind of ['Buffer','VertexArray','Texture']) {
        const set=live[kind]=new Set();
        const create=proto['create'+kind],release=proto['delete'+kind];
        proto['create'+kind]=function(...args){
            const h=create.apply(this,args); if(h)set.add(h); return h;
        };
        proto['delete'+kind]=function(h){
            release.call(this,h);set.delete(h);sizes.delete(h);
        };
    }
    const upload=proto.texImage2D;
    proto.texImage2D=function(...args){
        upload.apply(this,args);
        const [target,level]=args;
        if(target===this.TEXTURE_2D && level===0){
            const src=args[5], w=args.length===6?src.width:args[3],h=args.length===6?src.height:args[4];
            sizes.set(this.getParameter(this.TEXTURE_BINDING_2D),w*h*4);
        }
    };
    window.currentGL=()=>({
        handles:Object.fromEntries(Object.entries(live).map(([k,v])=>[k,v.size])),
        rgba8BaseBytes:[...sizes.values()].reduce((x,y)=>x+y,0),
        layers:avatar.layers.length, error:avatar.gl.getError(),
        contextLost:avatar.gl.isContextLost(),stencil:avatar.gl.isEnabled(avatar.gl.STENCIL_TEST)
    });
})();"""


def characters(page, out, log):
    page.add_init_script(RESOURCES)
    page.reload()
    page.wait_for_function('window.avatar?.layers?.length>0')
    ready(page, 'asuna')
    page.evaluate(PROBE)
    ids=page.evaluate('CHARACTERS.map(c=>c.id)')
    require(len(set(ids)) == 6, ids)
    page.click('#btn-studio')
    cycles=log['cycles']=[]
    baseline=page.evaluate('currentGL()')
    log['initial']=baseline
    require(not baseline['error'] and not baseline['contextLost'],baseline)
    for repeat in range(2):
        cycle={}
        cycles.append(cycle)
        for char_id in ids[1:]+ids[:1]:
            select(page,char_id)
            page.click('[data-expr="wink"]')
            page.wait_for_function('JSON.parse(avatar.canvas.dataset.pose).eyeR < .2')
            page.click('[data-expr="normal"]')
            page.click('[data-motion="nod"]')
            page.wait_for_function("JSON.parse(avatar.canvas.dataset.pose).motion==='nod'")
            page.click('[data-motion="stop"]')
            page.wait_for_function('!JSON.parse(avatar.canvas.dataset.pose).motion')
            frame=cycle[char_id]=page.evaluate('currentGL()')
            require(not frame['error'] and not frame['contextLost'] and not frame['stencil'], frame)
            if not repeat:
                screenshot(page,out,'character-'+char_id)
    require(cycles[0]==cycles[1] and cycles[1]['asuna']==baseline, 'WebGL allocation counts changed')
    # An out-of-order async completion must not publish stale layers/audio.
    page.evaluate('''async ids=>{await Promise.all(ids.map(id=>avatar.loadCharacter(id)))}''', ids)
    ready(page,ids[-1])
    select(page,ids[0])
    log['afterConcurrentLoads']=page.evaluate('currentGL()')
    require(log['afterConcurrentLoads']==baseline,log['afterConcurrentLoads'])


def no_stencil(page,out,log):
    """Use a real WebGL2 context with no stencil attachment for the fallback path."""
    page.add_init_script("""(()=>{
        const get=HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext=function(kind,options){
            return get.call(this,kind,kind==='webgl2'?{...options,stencil:false}:options);
        };
    })()""")
    page.reload()
    page.wait_for_function("""()=>window.avatar?.currentChar?.id==='asuna' &&
        document.querySelector('#loading-overlay').classList.contains('hidden')""")
    page.evaluate(PROBE)
    log['bits']=page.evaluate('avatar.gl.getParameter(avatar.gl.STENCIL_BITS)')
    log['eyes']=page.evaluate("avatar.layers.filter(l=>l.id.startsWith('eye_')).map(l=>l.id)")
    require(log['bits']==0 and {'eye_open_L','eye_open_R'}.issubset(log['eyes']) and
            not any('iris' in part for part in log['eyes']),log)
    page.evaluate('probe.freeze()')
    page.evaluate('probe.frame({faceX:-22,gazeX:-.75})')
    screenshot(page,out,'no-stencil',face=True)
    page.evaluate('probe.frame({eyeL:0,eyeR:0})')
    page.wait_for_function("""()=>avatar.layers.filter(l=>l.id.startsWith('eye_open_')).every(l=>l.opacity<.005) &&
        avatar.layers.filter(l=>l.deformType==='eye_closed' && l.opacity>.99).length===2""")
    screenshot(page,out,'no-stencil-blink',face=True)


def turn_samples(page,out,log):
    page.evaluate('''()=>{
        avatar.currentChar.idleMotionScale=0;
        Object.assign(avatar.toggles,{autoBlink:false,breathing:false,dragFollow:false});
        probe.trace();
    }''')
    x,y=page.evaluate('probe.center')
    width=page.evaluate('probe.width')
    samples=log['samples']=[]
    for steps in (1,16,96):
        page.mouse.move(x,y)
        page.mouse.down()
        require(page.evaluate("avatar.pointer.hitPart==='head'"), 'failed head grab')
        page.mouse.move(x+.16*width,y,steps=steps)
        page.wait_for_timeout(800)
        sample=pose(page)
        sample.update(steps=steps,deltaCSS=.16*width)
        screenshot(page,out,f'drag-{steps}',face=True)
        page.mouse.up()
        page.wait_for_timeout(600)
        sample['releasedX']=pose(page)['faceX']
        samples.append(sample)
        page.wait_for_timeout(400)
    save(out/'sampling-trace.json',page.evaluate('({frames:probe.frames,inputs:probe.inputs})'))
    for key,limit in [('eyeL',.03),('eyeR',.03),('blush',.03),('faceX',.5)]:
        vals=[row[key] for row in samples]
        require(max(vals)-min(vals)<=limit,f'{key} differs across pointer samples: {vals}')
    for row in samples:
        require(abs(row['faceZ'])<=3 and row['faceX']>=21.5, row)
        require(min(row['eyeL'],row['eyeR'])>=.96 and abs(row['releasedX'])<=1,row)


def pointer_routes(page,out,log):
    x,y=page.evaluate('probe.center')
    page.evaluate('''()=>{avatar.toggles.dragFollow=false;
        avatar.canvas.addEventListener('pointerdown',e=>window.downID=e.pointerId)}''')
    for name,event in [('blur',"window.dispatchEvent(new Event('blur'))"),
                       ('lostcapture',"avatar.canvas.releasePointerCapture(downID)"),
                       ('repeated',"""(()=>{for(let i=0;i<2;i++){
                           avatar.canvas.dispatchEvent(new PointerEvent('pointercancel',{pointerId:downID}));
                           avatar.canvas.dispatchEvent(new PointerEvent('lostpointercapture',{pointerId:downID}));
                           window.dispatchEvent(new Event('blur'));
                       }})()"""),('outside',None)]:
        page.mouse.move(x,y)
        page.mouse.down()
        page.mouse.move(x+85,y+20,steps=6)
        require(page.evaluate("avatar.pointer.hitPart==='head' && avatar.pointer.leftDown"), name)
        if event:
            page.evaluate(event)
            page.mouse.move(x+86,y+21)
        else:
            page.mouse.move(1270,y,steps=6)
            page.mouse.up()
        require(page.evaluate("avatar.pointer.pointerId==null && !avatar.pointer.headDrag"),name)
        log[name]=page.evaluate('''()=>{const p=avatar.pointer;
            return {left:p.leftDown,right:p.rightDown,drag:p.dragMode,pull:[p.pullTargetX,p.pullTargetY],
                    motion:avatar.motion.name}}''')
        if event:
            page.mouse.up()
        require(log[name]==dict(left=False,right=False,drag=None,pull=[0,0],motion=None),log[name])
    page.mouse.move(x,y)
    page.mouse.down(button='right')
    page.mouse.move(x+24,y+15,steps=3)
    page.mouse.up(button='right')
    page.mouse.wheel(0,-120)
    page.wait_for_function('avatar.camTarget.zoom>avatar.currentChar.camera.bust.zoom')
    log['panZoom']=page.evaluate('({...avatar.camTarget})')
    require(abs(log['panZoom']['x'])>.01,log['panZoom'])
    page.click('#btn-studio')
    page.click('#btn-camera-mode')
    require(page.evaluate("avatar.cameraMode==='full'"), 'full camera mode')
    page.click('#btn-camera-mode')
    page.click('#btn-reset-view')
    page.click('#btn-studio')
    page.wait_for_function("Math.abs(avatar.cam.x)<.001 && Math.abs(avatar.cam.zoom-1.18)<.001")
    page.mouse.move(55,540)
    page.mouse.down()
    log['background']=page.evaluate('avatar.pointer.dragMode')
    page.mouse.move(96,540,steps=6)
    page.mouse.up()
    require(log['background']=='move_char' and page.evaluate('avatar.charPosTarget.x>.01'),log)
    page.click('#btn-studio')
    page.click('#btn-reset-view')
    page.click('#btn-studio')
    page.wait_for_function('Math.abs(avatar.charPos.x)<.001')


def dynamics(page,out,log):
    """Measure the release of the driven springs separately from idle wind."""
    x,y=page.evaluate('probe.center')
    page.evaluate("""()=>{
      const a=avatar;
      Object.assign(a.toggles,{autoBlink:false,breathing:false,dragFollow:false});
      a.currentChar.idleMotionScale=0;
      a.params.wind=0;
      probe.trace();
      const original=a.render.bind(a);
      window.hair=[];
      a.render=st=>{
        original(st);
        const marks=probe.inspect();
        // Compare the chain tips consumed by this renderer, in CSS pixels.
        const tip=id=>a.hairRig.chains[id].links.at(-1).x*st.pHair*probe.width/a.currentChar.aspect;
        hair.push({time:performance.now(),x:st.faceX*30,
          sideL:tip('front_side_L'),sideR:tip('front_side_R'),back:tip('back_left'),front:tip('front_hair'),
          flips:marks.flips,root:marks.points.root});
      };
    }""")
    page.mouse.move(x,y)
    page.mouse.down()
    page.mouse.move(x+116,y,steps=7)
    page.wait_for_timeout(420)
    page.mouse.move(x-116,y,steps=6)
    page.wait_for_timeout(220)
    page.mouse.up()
    page.wait_for_timeout(2150)
    trace=page.evaluate('hair')
    save(out/'spring-trace.json',trace)
    log['amplitudes']={k:max(abs(row[k]) for row in trace) for k in ('sideL','sideR','back','front')}
    log['residual']={k:abs(trace[-1][k]) for k in log['amplitudes']}
    require(min(log['amplitudes'].values())>.15 and max(log['residual'].values())<.15,log)
    require(not any(row['flips'] for row in trace),'hair grid fold during reversal')
    require(any(abs(row['sideL']-row['sideR'])>.08 for row in trace),'side springs locked')
    page.mouse.move(x,y+225)
    page.mouse.down()
    require(page.evaluate("avatar.pointer.hitPart==='torso'"),'torso hit')
    page.mouse.move(x+117,y+177,steps=18)
    page.wait_for_timeout(500)
    log['torso']=pose(page)
    require(abs(log['torso']['bodyZ'])>5 and page.evaluate(
        'avatar.currentChar.rigidArmor && !avatar.clothState.detached && avatar.params.physChest===0'),'torso')
    screenshot(page,out,'torso')
    page.mouse.up()
    page.wait_for_timeout(600)
    require(page.evaluate("hair.every(d=>!Object.keys(d.flips).length)"),'torso fold')
    save(out/'torso-trace.json',page.evaluate('({frames:probe.frames,inputs:probe.inputs})'))


def controls(page,out,log):
    page.click('#btn-studio')
    page.click('#btn-mesh')
    require(page.evaluate('avatar.toggles.showMesh'), 'mesh toggle')
    screenshot(page,out,'mesh')
    page.click('#btn-mesh')
    page.click('#btn-drag-follow')
    page.click('#btn-studio')
    page.click('#btn-parameters')
    slider=page.locator('#param-faceX')
    for key,value in [('Home',-30),('End',30)]:
        slider.press(key)
        page.wait_for_function('x=>JSON.parse(avatar.canvas.dataset.pose).faceX===x',arg=value)
        # Regrab actual deformed cheek and bangs vertices, not nominal UV positions.
        targets=page.evaluate("""()=>['head_base','front_hair'].map((id,i)=>{
            const a=avatar,l=a.layers.find(q=>q.id===id),m=l.mesh;
            const c=a.currentChar.landmarks.faceCenter;
            const goal=[c.x+(i?0:-Math.sign(a.params.faceX)*.064),c.y+(i?-.066:.035)];
            let best=Infinity,k;
            for(let j=0;j<m.baseUV.length;j+=2){
                const d=Math.hypot(m.baseUV[j]-goal[0],m.baseUV[j+1]-goal[1]);
                if(d<best){best=d;k=j}
            }
            return [probe.center[0]+probe.width*(m.deformedPos[k]-c.x),
                    probe.center[1]+probe.width*(m.deformedPos[k+1]-c.y)/a.currentChar.aspect];
        })""")
        for i,(x,y) in enumerate(targets):
            page.mouse.move(x,y)
            page.mouse.down()
            part=page.evaluate('avatar.pointer.hitPart')
            log[f'regrab{value}_{i}']=[x,y,part]
            page.mouse.move(x+10,y,steps=3)
            page.mouse.up()
            require(part=='head',log)
    slider.press('End')
    page.locator('#param-faceY').press('Home')
    page.locator('#param-gazeX').press('End')
    page.wait_for_function('avatar.params.gazeX===1 && avatar.params.faceY===-30 && avatar.params.faceX===30')
    log['manualOverrides']=page.evaluate('Array.from(avatar.manualOverride)')
    require({'faceX','faceY','gazeX'}.issubset(log['manualOverrides']),log)
    page.locator('#btn-reset-params').click()
    page.locator('#param-mouth').press('End')
    log['mouth']=[]
    for vowel in ('a','o','e'):
        page.locator('#vowel').select_option(vowel)
        page.wait_for_function("""v=>avatar.layers.some(l=>l.id==='mouth_'+v && l.opacity>.99) &&
            avatar.layers.every(l=>!l.id.startsWith('mouth_') || l.id==='mouth_'+v || l.opacity<.005)""",arg=vowel)
        log['mouth'].append(vowel)
        screenshot(page,out,'manual-'+vowel,face=True)
    page.locator('#param-mouth').press('Home')
    page.wait_for_function("avatar.layers.some(l=>l.id==='mouth_closed' && l.opacity===1)")
    log['mouth'].append('closed')
    cb=page.locator('#layer-list input').first
    cb.uncheck()
    require(page.evaluate('!avatar.layers.filter(l=>!l.hiddenInUI).at(-1).visible'), 'layer toggle failed')
    cb.check()
    page.click('#btn-reset-params')
    require(page.evaluate('avatar.manualOverride.size===0'), 'parameter reset failed')
    page.click('#btn-parameters')
    log['reset']=pose(page)


def emotion_frames(page,out,log):
    page.evaluate("""async()=>{
        const {ConversationDirector}=await import('./conversation-director.mjs');
        window.directorTest=new ConversationDirector(avatar);
        Object.assign(avatar.toggles,{autoBlink:false,dragFollow:false,breathing:false});
        avatar.currentChar.idleMotionScale=0;
    }""")
    for name in ('neutral','happy','caring','sad','curious','surprised','shy'):
        page.evaluate("""emotion=>directorTest.beginSegment({
            text:'demo',emotion,gesture:'none',intensity:.8})""",name)
        page.wait_for_timeout(650)
        frame=pose(page)
        log[name]=frame
        require(frame['emotion']==name and frame['conversation']=='speaking',frame)
        require(abs(frame['brow']-page.evaluate('avatar.exprTarget.brow'))<.03,frame)
        screenshot(page,out,'emotion-'+name,face=True)
    require(len({(round(v['eyeL'],2),round(v['brow'],2),round(v['blush'],2))
                 for v in log.values() if isinstance(v,dict) and 'eyeL' in v})==7, 'moods collapsed into identical poses')
    page.evaluate('directorTest.interrupt()')


def audio(page,out,log):
    page.click('#btn-studio')
    # Sample the envelope at the exact clock used inside updateSimulation. This
    # avoids comparing two adjacent audio frames after serializing a screenshot.
    page.evaluate("""()=>{
        const a=avatar, update=a.updateSimulation.bind(a);
        window.wav=[];
        a.updateSimulation=dt=>{
            const t0=a.voice?.currentTime, st=update(dt), t1=a.voice?.currentTime;
            if(a.voice&&!a.voice.paused&&a.motion.name==='talk'){
                const env=a.voiceEnvelope,k=Math.floor(t0*env.rate);
                if(k===Math.floor(t1*env.rate))wav.push([t0,st.mouth,env.frames[k]?.[0]||0]);
            }
            return st;
        };
    }""")
    page.click('[data-motion="talk"]')
    page.wait_for_function('wav.some(x=>x[1]>.5)')
    x,y=page.evaluate('probe.center')
    page.mouse.move(x,y)
    page.mouse.down()
    page.mouse.move(x+109,y,steps=12)
    page.wait_for_timeout(350)
    log['held']=pose(page)
    require(log['held']['audioPlaying'] and log['held']['faceX']>10,log['held'])
    screenshot(page,out,'talk-drag',face=True)
    page.mouse.up()
    page.wait_for_function('wav.length>20 && avatar.voice.currentTime>1')
    page.click('[data-motion="stop"]')
    page.wait_for_function('avatar.voice.paused && !JSON.parse(avatar.canvas.dataset.pose).audioPlaying')
    log['stopped']=pose(page)
    log['timeMouthExpected']=page.evaluate('wav')
    require(log['stopped']['mouth']==0 and log['stopped']['audioTime']==0,log['stopped'])
    require(all(abs(m-expected)<.001 for _,m,expected in log['timeMouthExpected']), 'audio envelope drift')
    page.click('[data-motion="talk"]')
    page.wait_for_function('avatar.voice.currentTime>.1 && !avatar.voice.paused')
    page.evaluate('window.originalAudio=avatar.voice')
    select(page, page.evaluate('CHARACTERS[1].id'))
    log['switchStopsAudio']=page.evaluate('originalAudio.paused && !avatar.voice')
    require(log['switchStopsAudio'],log)


def chat(page,out,log):
    page.wait_for_function("document.getElementById('model-status').dataset.mode==='demo'")
    page.evaluate("""()=>{
        const el=document.querySelector('#companion-chat');
        window.states=[el.dataset.state];
        new MutationObserver(()=>states.push(el.dataset.state)).observe(el,{attributes:true,attributeFilter:['data-state']});
    }""")
    page.click('#voice-toggle')
    require(page.locator('#voice-toggle').get_attribute('aria-pressed')=='false','voice toggle failed')
    page.fill('#chat-input','今天任务终于完成了！')
    page.wait_for_function("avatar.conversation.state==='listening'")
    page.press('#chat-input','Enter')
    page.wait_for_function("avatar.conversation.state==='speaking' && avatar.conversation.emotion==='happy'")
    page.wait_for_timeout(300)
    log['first']=pose(page)
    require(log['first']['mouth']==0, 'silent-mode lip movement')
    x,y=page.evaluate('probe.center')
    page.mouse.move(x,y)
    page.mouse.down()
    page.mouse.move(x+90,y,steps=5)
    page.wait_for_timeout(200)
    log['drag']=pose(page)
    require(log['drag']['conversation']=='speaking' and log['drag']['faceX']>8,log['drag'])
    page.mouse.up()
    page.wait_for_function("avatar.conversation.emotion==='curious'")
    screenshot(page,out,'conversation')
    page.wait_for_function("avatar.conversation.state==='idle'")
    page.locator('[data-prompt]').nth(1).click()
    page.wait_for_function("avatar.conversation.emotion==='caring'")
    page.locator('[data-prompt]').nth(2).click()
    page.wait_for_function("avatar.conversation.emotion==='shy'")
    page.click('#stop-reply')
    page.wait_for_function("avatar.conversation.state==='idle'")
    page.wait_for_timeout(1100)
    log['stopped']=pose(page)
    log['interruptions']=page.locator('.interrupted').count()
    require(log['stopped']['conversation']=='idle' and log['stopped']['mouth']==0 and
            log['interruptions']>=2,log)
    page.click('#btn-studio')
    for action in ('[data-expr="wink"]','[data-motion="tilt"]','[data-char-id]'):
        page.locator('[data-prompt]').first.click()
        page.wait_for_function("avatar.conversation?.state==='speaking'")
        target=page.locator(action)
        (target.nth(1) if action=='[data-char-id]' else target).click()
        page.wait_for_function("document.querySelector('#stop-reply').disabled && !avatar.conversation")
        log[action]=True
    ready(page,page.evaluate('CHARACTERS[1].id'))
    page.click('#clear-chat')
    require(page.locator('.chat-message').count()==0,'clear-chat failed')
    log['states']=page.evaluate('states')
    require(set(log['states'])=={'idle','thinking','speaking','listening'},log['states'])



def chat_wav_fixture(page,out,log):
    """Real chat/playback/abort path with local prerecorded WAV replacing system TTS."""
    log['fixture']='demo.wav + demo-envelope.json, no system synthesis'
    config=page.request.get(page.url+'api/config').json()
    config['systemSpeech']=True
    track=page.request.get(page.url+'assets/asuna/demo.wav').body()
    envelope=page.request.get(page.url+'assets/asuna/demo-envelope.json').json()
    fixture=dict(audio=base64.b64encode(track).decode(),mime='audio/wav',
                 frames=[f[0] for f in envelope['frames']],rate=envelope['rate'])
    page.route('**/api/config',lambda route:route.fulfill(json=config))
    page.route('**/api/tts',lambda route:route.fulfill(json=fixture))
    page.reload()
    ready(page,'asuna')
    page.wait_for_function("document.querySelector('#model-status').dataset.mode==='demo'")
    page.evaluate("""()=>{
        window.played=[];
        const play=HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play=function(){
            played.push(this);
            return play.call(this);
        };
    }""")
    for key,selector in [('stop','#stop-reply'),('slider','#param-faceX')]:
        page.locator('[data-prompt]').first.click()
        page.wait_for_function("""()=>{
            const chat=document.querySelector('#companion-chat').dataset;
            return chat.audioPlaying==='true' && +chat.audioTime>.15 &&
                JSON.parse(avatar.canvas.dataset.pose).mouth>.18;
        }""")
        require(page.evaluate("played.at(-1).src.startsWith('blob:')"),'chat audio not loaded')
        if key=='slider':
            page.click('#btn-parameters')
            page.locator(selector).press('End')
        else:
            page.click(selector)
        page.wait_for_function("""()=>document.querySelector('#companion-chat').dataset.audioPlaying==='false' &&
            document.querySelector('#stop-reply').disabled && played.every(a=>a.paused) &&
            JSON.parse(avatar.canvas.dataset.pose).mouth===0""")
        page.wait_for_timeout(200)
        log[key]=pose(page)
        require(log[key]['mouth']==0 and not log[key]['motion'],log[key])
    require(page.evaluate('played.length===2 && played.every(a=>a.paused)'),'stale segment resumed')


def touch(page,out,log):
    screenshot(page,out,'narrow')
    log['viewport']=page.evaluate('[innerWidth,innerHeight,document.documentElement.scrollWidth]')
    require(log['viewport']==[390,844,390],log)
    cdp=page.context.new_cdp_session(page)
    x,y=page.evaluate('probe.center')
    for ending in ('touchCancel','touchEnd'):
        def dispatch(name,points):
            cdp.send('Input.dispatchTouchEvent',dict(type=name,touchPoints=points))
        dispatch('touchStart',[dict(x=x,y=y,id=1)])
        for k in range(1,8):
            dispatch('touchMove',[dict(x=x+8*k,y=y,id=1)])
        page.wait_for_timeout(400)
        log[ending]=pose(page)
        require(page.evaluate("avatar.pointer.leftDown && avatar.pointer.hitPart==='head'") and
                log[ending]['faceX']>10,log[ending])
        if ending=='touchEnd':
            badge=log['dragBadge']=page.locator('#interact-badge').bounding_box()
            require(badge and badge['x']>=0 and badge['x']+badge['width']<=390,badge)
            screenshot(page,out,'narrow-drag')
        dispatch(ending,[])
        page.wait_for_function('!avatar.pointer.leftDown && !avatar.pointer.dragMode && !avatar.pointer.headDrag')
        page.wait_for_timeout(500)
    page.tap('#btn-parameters')
    page.locator('#param-faceX').tap()
    screenshot(page,out,'narrow-parameters')
    page.tap('#btn-parameters')
    page.tap('#btn-studio')
    screenshot(page,out,'narrow-studio')
    boxes=log['studioLayout']=page.evaluate('''()=>{
        const rect=selector=>document.querySelector(selector).getBoundingClientRect();
        return {toolbarBottom:rect('.top-bar').bottom, panelTop:rect('.left-panel').top,
                switcherRight:rect('#char-switcher').right}
    }''')
    require(boxes['panelTop']>=boxes['toolbarBottom'] and boxes['switcherRight']<=390,boxes)
    page.locator('#char-switcher button').last.tap()
    ready(page,page.evaluate('CHARACTERS.at(-1).id'))
    page.locator('#char-switcher button').first.tap()
    ready(page,'asuna')
    page.tap('[data-expr="wink"]')
    page.wait_for_function("avatar.activeExpr==='wink'")
    page.tap('#btn-studio')
    page.tap('#voice-toggle')
    page.locator('[data-prompt]').first.tap()
    page.wait_for_function("avatar.conversation?.state==='speaking'")
    page.tap('#stop-reply')
    page.wait_for_function("avatar.conversation.state==='idle'")
    log['narrowControls']=True


def regression(browser,url,out):
    """Run each case in its own context and keep evidence even on failure."""
    report={}
    with TemporaryDirectory() as tmp, patch.object(companion_api,'CONFIG_PATH',Path(tmp)/'config.json'):
        for case in (turn_samples,pointer_routes,dynamics,controls,touch,emotion_frames,audio,chat,chat_wav_fixture,no_stencil,characters):
            row=report[case.__name__]={'passed':False}
            page=None
            try:
                page=open_page(browser,url,mobile=case is touch)
                page.set_default_timeout(5500)
                errors=[]
                page.on('pageerror',lambda error: errors.append(str(error)))
                def diagnostics(msg):
                    if msg.type in ('warning','error') and 'WebGL' in msg.text:
                        row.setdefault('glLog',[]).append(msg.text[:250])
                page.on('console',diagnostics)
                case(page,out,row)
                require(not errors,errors)
                require(page.evaluate('avatar.gl.getError()===0 && !avatar.gl.isContextLost()'),'WebGL error')
                row['passed']=True
                print('PASS',case.__name__,flush=True)
            except Exception as error:
                row['failure']=str(error)
                print('FAIL',case.__name__,error,flush=True)
                if page and not page.is_closed():
                    screenshot(page,out,'failure-'+case.__name__)
            finally:
                if page:
                    page.context.close()
                save(out/'checks.json',report)
    failed=[key for key,value in report.items() if not value['passed']]
    require(not failed,f'Viewer regressions: {failed}')
