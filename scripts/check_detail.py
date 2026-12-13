"""Close-up WebGL regressions and an isolated browser speech lifecycle test."""
import argparse
import base64
import functools
import os
from pathlib import Path
from playwright.sync_api import sync_playwright
from check_viewer import ROOT, PROBE, Quiet, save, serve

DETAIL = (ROOT/'tests/detail-probe.js').read_text(encoding='utf8')
SCENES = ('voice','demo','breath','skin','stroke','fabric','contact','return','look','blink')


def make_page(browser, url, record=False, speech=False):
    page = browser.new_page(viewport={'width':1910,'height':1094}, device_scale_factor=2 if record else 1)
    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.add_init_script('let seed=42; Math.random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)')
    page.route('**/api/config', lambda r:r.fulfill(json=dict(provider='demo', systemSpeech=False)))
    if speech:
        # Many speech engines provide only start/end. Omit all word boundaries.
        page.add_init_script("""(()=>{
            // Provide a voice without word boundary events. An empty voice list
            // is separately covered by the text-only fallback test.
            window.SpeechSynthesisUtterance=class {constructor(text){this.text=text;}};
            window.testSynth={speaking:false,getVoices:()=>[{lang:'zh-CN',name:'fixture'}],cancel(){this.speaking=false},
                speak(u){this.speaking=true;this.utterance=u;u.onstart();}};
            Object.defineProperty(window,'speechSynthesis',{value:testSynth});
        })()""")
        page.route('**/api/chat',lambda r:r.fulfill(json={'segments':[dict(
            text='你好，我们可以一起聊聊今天的事。',emotion='caring',gesture='none',intensity=.5)]}))
    page.goto(url)
    page.wait_for_function("window.avatar?.layers?.length && !document.querySelector('#open-settings').disabled")
    page.evaluate(PROBE)
    return page,errors


def run(browser, url, out, scene, sign, record, verify):
    name=scene+('-L' if sign<0 else '')
    page,errors=make_page(browser,url,record)
    page.evaluate(DETAIL,dict(scene=scene,sign=sign,record=record))
    rows=[]
    if record:
        folder=out/'frames'/name
        folder.mkdir(parents=True,exist_ok=True)
    index=0
    while True:
        data=page.evaluate('nextDetail()')
        rows.extend(data['rows'])
        for item in data['images']:
            (folder/f'{index:04}.jpg').write_bytes(base64.b64decode(item))
            index+=1
        if data['done']:
            break
    page.close()
    assert not errors and not data['error'],(errors,data['error'])
    assert not any(r['flips'] for r in rows),name
    sample=lambda ms:min(rows,key=lambda r:abs(r['t']-ms))
    jump=lambda field,lo,hi:max(abs(b[field]-a[field]) for a,b in zip(rows,rows[1:]) if lo<=b['t']<=hi)
    if scene=='voice':
        metrics=dict(peakChin=max(r['chin'] for r in rows),
            maxChinStep=jump('chin',0,5000),noseDrift=max(abs(r['nose']) for r in rows),
            shapes=sorted(set(k for r in rows for k,_ in r['layers'] if k!='mouth_closed')))
        if verify:
            assert 1.5<metrics['peakChin']<5 and metrics['maxChinStep']<1.65 and metrics['noseDrift']<.1,metrics
            assert len(metrics['shapes'])==3,metrics
    elif scene=='demo':
        metrics=dict(
            duration=(rows[-1]['t']+1000/60)/1000,peakNod=max(abs(r['y']) for r in rows),
            peakTilt=max(abs(r['z']) for r in rows),peakSway=max(abs(r['bodyX']) for r in rows),
            maxStep=max(jump(k,0,8200) for k in ['x','y','z','bodyX']),
            silent=[sample(t)['mouth'] for t in [680,2000,3600,5200,6800]])
        if verify:
            assert 1<metrics['peakNod']<8 and 1<metrics['peakTilt']<8 and .25<metrics['peakSway']<4,metrics
            assert metrics['maxStep']<.8 and max(metrics['silent'])<.1,metrics
    elif scene=='breath':
        metrics={k:max(r[k] for r in rows)-min(r[k] for r in rows) for k in ('collar','armor','buckle')}
        if verify:
            assert 4<metrics['collar']<11 and metrics['buckle']<.10,metrics
            assert abs(metrics['collar']-metrics['armor'])<.02,metrics
    elif scene=='stroke':
        focus=lambda t:sign*(sample(t)['fringeR']-sample(t)['fringeL'])
        metrics=dict(right=focus(1233),left=focus(1483),
                     phases=sorted({r.get('phase') for r in rows if r.get('phase')}),
                     parts=sorted({r.get('part') for r in rows if r.get('part')}))
        if verify:
            assert 'stroke' in metrics['phases'] and metrics['parts']==['crown'],metrics
            assert metrics['right']>.35 and metrics['left']<-.35,metrics
    elif scene=='fabric':
        metrics=dict(up=sample(1083)['foldY'],down=sample(1450)['foldY'],
                     released=sample(2680)['foldY'],
                     parts=sorted({r.get('part') for r in rows if r.get('part')}))
        if verify:
            assert metrics['parts']==['sleeve'] and metrics['up']<-1.5 and metrics['down']>1.5,metrics
            assert abs(metrics['released'])<.1,metrics
    elif scene=='skin':
        metrics=dict(peakLeft=max(r['pressL'] for r in rows),peakRight=max(r['pressR'] for r in rows),
                     swap=max(jump(k,305,698) for k in ['pressL','pressR']),
                     nose=max(abs(r['noseX']) for r in rows),
                     released=max(abs(rows[-1][k]) for k in ['pressL','pressR']))
        if verify:
            assert 2<min(metrics['peakLeft'],metrics['peakRight'])<5.5,metrics
            assert metrics['swap']<1.45 and metrics['nose']<.15 and metrics['released']<.02,metrics
    elif scene=='contact':
        metrics=dict(eyeSwap=max(jump(k,315,360) for k in ['eyeL','eyeR']),
                     eyeDrag=max(jump(k,735,880) for k in ['eyeL','eyeR']),
                     smileSwap=jump('smile',315,360),parts=sorted({r['part'] for r in rows if r.get('part')}))
        if verify:
            assert metrics['eyeSwap']<.23 and metrics['eyeDrag']<.23 and metrics['smileSwap']<.18,metrics
    elif scene=='return':
        metrics=dict(held=sample(1000)['x'],after600=sample(1620)['x'],after1100=sample(2120)['x'])
        if verify:
            assert abs(metrics['held'])>21 and abs(metrics['after600'])<1,metrics
    elif scene=='look':
        metrics=dict(x=[sample(t)['gazeX'] for t in (520,1050)],y=[sample(t)['gazeY'] for t in (1650,2210)])
        if verify:
            assert metrics['x'][0]*sign<-.08 and metrics['x'][1]*sign>.08 and metrics['y'][0]<-.08 and metrics['y'][1]>.08,metrics
    else:
        metrics=dict(closed=min(r['eyeL'] for r in rows),up=sample(360)['eyeL'],down=sample(1220)['eyeL'])
        if verify:
            assert metrics['closed']<.01 and metrics['down']+.04<metrics['up'],metrics
    save(out/(name+'.json'),dict(events=data['events'],rows=rows,metrics=metrics,crop=data['crop']))
    print(name,metrics,flush=True)
    return name,metrics


def silent_boundaries(browser,url,out,verify):
    p,errors=make_page(browser,url,speech=True)
    p.evaluate("""()=>{
        window.log=[];const a=avatar,render=a.render;
        a.render=function(st){render.call(a,st);let root=document.querySelector('#companion-chat');
          if(root.dataset.audioPlaying==='true')log.push([+root.dataset.audioTime,st.mouth,st.speechShape||null])};
    }""")
    p.fill('#chat-input','说说今天的事情')
    p.click('.chat-submit')
    p.wait_for_function("log.length>0 && log.at(-1)[0]>=2.1")
    records=p.evaluate('log')
    lifecycle={}
    if verify:
        p.evaluate('testSynth.utterance.onpause()')
        p.wait_for_timeout(125)
        paused=p.evaluate('log.length')
        p.wait_for_timeout(125)
        lifecycle['quiet']=p.evaluate('log.length')==paused and p.evaluate(
            'JSON.parse(avatar.canvas.dataset.pose).mouth')==0
        p.evaluate('testSynth.utterance.onresume()')
        p.wait_for_function('(i)=>log.length>i+4',arg=paused)
        resumed=p.evaluate('i=>log[i][0]-log[i-1][0]',paused)
        lifecycle['resumedGap']=resumed
        p.evaluate('testSynth.utterance.onboundary({charIndex:10})')
        p.wait_for_timeout(150)
        assert lifecycle['quiet'] and 0<=resumed<.13,lifecycle
    p.click('#stop-reply')
    p.wait_for_timeout(120)
    if verify:
        old=p.evaluate('log.length')
        p.evaluate('''()=>{
            const u=testSynth.utterance;
            u.onboundary({charIndex:15}); u.onresume(); u.onstart(); u.onend();
        }''')
        p.wait_for_timeout(90)
        lifecycle['lateIgnored']=p.evaluate('log.length')==old
        assert lifecycle['lateIgnored'],lifecycle
    state=p.evaluate("()=>[testSynth.speaking,JSON.parse(avatar.canvas.dataset.pose).mouth]")
    p.close()
    assert not errors and state==[False,0],(errors,state)
    late=[r[1] for r in records if r[0]>1]
    metrics=dict(peakAfterOne=max(late),abovePointTwo=sum(x>.2 for x in late)/len(late),stopped=state)
    save(out/'no-boundary.json',dict(samples=records,metrics=metrics,lifecycle=lifecycle))
    print('no-boundary',metrics,flush=True)
    if verify:
        assert metrics['peakAfterOne']>.4 and metrics['abovePointTwo']>.25
    return metrics


def zoom(browser,url,out,verify):
    p,errors=make_page(browser,url)
    p.evaluate("""()=>{
        const a=avatar;
        a.toggles.breathing=a.toggles.autoBlink=false;
        a.currentChar.idleMotionScale=0;
        a.cam.x+=.082;a.cam.y+=.036;
        a.charPos.x=a.charPosTarget.x=.12;
        Object.assign(a.camTarget,a.cam);
        const rect=a.canvas.getBoundingClientRect();
        const x=Math.round(probe.center[0]+.202*rect.height+63);
        const y=Math.round(probe.center[1]-.036*rect.height+42);
        const initial=a.screenToCharUV(x,y),q=()=>a.screenToCharUV(x,y);
        const start=a.cam.zoom;
        window.zoomTest={x,y,start,path:[]};
        const render=a.render;
        a.render=function(st){
          render.call(a,st);
          const {u,v}=q();
          zoomTest.path.push([a.cam.zoom,Math.hypot((u-initial.u)*a.currentChar.aspect,v-initial.v)*a.cam.zoom*rect.height]);
        };
    }""")
    xy=p.evaluate('[zoomTest.x,zoomTest.y]')
    p.mouse.move(*xy)
    for i in range(7):
        p.mouse.wheel(0,-120)
    p.wait_for_function('avatar.cam.zoom>zoomTest.start*1.6 && Math.abs(avatar.camTarget.zoom-avatar.cam.zoom)<.001')
    for i in range(7):
        p.mouse.wheel(0,120)
    p.wait_for_function('Math.abs(zoomTest.start-avatar.cam.zoom)<.00001 && Math.abs(zoomTest.start-avatar.camTarget.zoom)<.001')
    data=p.evaluate('zoomTest')
    # Pan and wheel in the very same input sequence. The pan should take
    # effect immediately, without cancelling a wheel impulse or vice versa.
    prior=p.evaluate('({x:avatar.cam.x,y:avatar.cam.y,h:avatar.canvas.clientHeight})')
    p.mouse.down(button='right')
    p.mouse.move(xy[0]+30,xy[1]+21,steps=3)
    p.mouse.up(button='right')
    after=p.evaluate('({x:avatar.cam.x,y:avatar.cam.y})')
    p.mouse.wheel(0,-120)
    p.wait_for_function('avatar.camTarget.zoom>zoomTest.start*1.08')
    pan=[(after['x']-prior['x'])*prior['h'],(prior['y']-after['y'])*prior['h']]
    p.close()
    assert not errors,errors
    metrics=dict(pan=pan,maxDrift=max(v for z,v in data['path']),count=len(data['path']),peakZoom=max(z for z,v in data['path']))
    save(out/'zoom.json',dict(**data,metrics=metrics))
    print('zoom',metrics,flush=True)
    if verify:
        assert metrics['maxDrift']<.15 and metrics['count']>10,metrics
        assert abs(pan[0]-30)<.15 and abs(pan[1]-21)<.15,metrics
    return metrics


def surface(browser,url,out,verify):
    p,errors=make_page(browser,url)
    data=p.evaluate((ROOT/'tests/surface-probe.js').read_text(encoding='utf8'))
    p.close()
    assert not errors and not data['error'],(errors,data)
    print('surface',data,flush=True)
    save(out/'surface.json',data)
    if verify:
        assert data['samples']>0 and data['associated'] and data['stencil']>=5,data
        for m in data['snapshots']:
            assert m['empty']==m['edge']==0 and m['brightest']<.5,m
            assert m['eyes']>25 and m['torso']>500,m
    return data


def playback(browser,url,out,verify):
    p,errors=make_page(browser,url)
    data=p.evaluate("""async()=>{
        const a=avatar,button=document.querySelector('[data-motion="talk"]');
        const queue=[];
        a.voice={currentTime:0,paused:true,ended:false,
          play(){return new Promise((resolve,reject)=>queue.push(reject));},
          pause(){this.paused=true;}};
        button.click();
        button.click();
        queue[0](Error('superseded'));
        await new Promise(ok=>setTimeout(ok,32));
        const active=()=>[a.motion.name,button.classList.contains('active')];
        const again=active();
        queue[1](Error('unavailable'));
        await new Promise(ok=>setTimeout(ok,32));
        return {again,failed:active(),mouth:JSON.parse(a.canvas.dataset.pose).mouth};
    }""")
    p.close()
    assert not errors,errors
    if verify:
        assert data['again']==['talk',True] and data['failed']==[None,False] and data['mouth']==0,data
    save(out/'playback.json',data)
    print('playback',data,flush=True)
    return data



def collar(browser,url,out,verify):
    p,errors=make_page(browser,url,record=True)
    data=p.evaluate((ROOT/'tests/collar-probe.js').read_text(encoding='utf8'))
    p.close()
    assert not errors and not data['error'],(errors,data)
    print('collar',data,flush=True)
    save(out/'collar.json',data)
    if verify:
        assert all(r['count']>50 and r['bright']==0 and r['peak']<3 for r in data['rows']),data
    return data


def apertures(browser,url,out,verify):
    p,errors=make_page(browser,url)
    p.evaluate('probe.freeze()')
    table=[]
    for pitch in (-30,-18,0,18,30):
        for yaw in (-30,-22,0,22,30):
            row=p.evaluate("""([faceX,faceY])=>{
                const opens=[0,.05,.066,.07,.074,.076,.080,.084,.0869327358,.09,.095,
                  .10,.107,.11,.12,.14,.15,.16,.18,.19,.20,.25,.5,1];
                const issues=[];
                for(const open of opens){
                    const {flips}=probe.frame({faceX,faceY,eyeL:open,eyeR:open});
                    if(Object.keys(flips).length)issues.push({open,flips});
                }
                return {faceX,faceY,count:opens.length,issues,error:avatar.gl.getError()};
            }""",[yaw,pitch])
            table.append(row)
    p.close()
    assert not errors and all(not r['error'] for r in table),errors
    metrics=dict(poses=sum(r['count'] for r in table),inverted=sum(len(r['issues']) for r in table))
    save(out/'apertures.json',dict(rows=table,metrics=metrics))
    print('apertures',metrics,flush=True)
    if verify:
        assert not metrics['inverted'],[r for r in table if r['issues']][:2]
    return metrics


EXTRA = {'collar':collar,'apertures':apertures,'speech':silent_boundaries,'zoom':zoom,'surface':surface,'playback':playback}


def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--viewer',type=Path,default=ROOT/'viewer')
    ap.add_argument('--out',type=Path,required=True)
    ap.add_argument('--frames',action='store_true',help='record 30 FPS, DPR 2 JPEGs')
    ap.add_argument('--verify',action='store_true')
    ap.add_argument('--scenes',nargs='+',choices=SCENES+tuple(EXTRA),default=SCENES+tuple(EXTRA))
    args=ap.parse_args()
    args.out.mkdir(exist_ok=True,parents=True)
    results={}
    with serve(functools.partial(Quiet,directory=str(args.viewer.resolve()))) as server,sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=os.getenv('VIEWER_CHROME') or None)
        url=f'http://127.0.0.1:{server.server_port}/?view=bust'
        for scene in args.scenes:
            if scene in EXTRA:
                key='no-boundary' if scene=='speech' else scene
                results[key]=EXTRA[scene](b,url,args.out,args.verify)
            else:
                for sign in ([1] if scene in ('voice','demo','breath') else [1,-1]):
                    name,row=run(b,url,args.out,scene,sign,args.frames and sign==1,args.verify)
                    results[name]=row
            save(args.out/'summary.json',results)
        b.close()


if __name__=='__main__':
    main()
