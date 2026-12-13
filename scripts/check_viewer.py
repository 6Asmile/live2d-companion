"""Browser regression capture. Requires Playwright only on the test machine."""
import argparse
import functools
from contextlib import contextmanager
import json
import os
from pathlib import Path
import threading
from tempfile import TemporaryDirectory
from unittest.mock import patch
import companion_api as api
from playwright.sync_api import sync_playwright
import serve_asuna as app

ROOT = Path(__file__).resolve().parents[1]
PROBE = (ROOT / 'tests/pose-probe.js').read_text(encoding='utf-8')


class Quiet(app.Handler):
    def log_message(self, *args):
        pass


def save(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding='utf-8')


def open_page(browser, url, mobile=False):
    page = browser.new_page(viewport=dict(width=390, height=844) if mobile else dict(width=1440, height=900),
                            device_scale_factor=1, has_touch=mobile)
    page.on('pageerror', lambda e: print('PAGE ERROR', e))
    page.add_init_script('let seed=42; Math.random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)')
    page.goto(url)
    page.wait_for_function('window.avatar?.layers.length>0 && avatar.layers.length===avatar.currentChar.layers.length')
    page.evaluate(PROBE)
    page.wait_for_timeout(400)
    return page


def crop(page):
    x,y = page.evaluate('probe.center')
    return dict(x=round(x)-200, y=round(y)-175, width=400, height=360)


def capture(page, out, quick=False, poses=None):
    page.evaluate('probe.freeze()')
    pose_log = {}
    if poses is None:
        poses = {f'x{x}_y{y}':dict(faceX=x, faceY=y)
                 for y in ([0] if quick else [0,12,-12])
                 for x in ([-22,0,22] if quick else [-30,-22,-12,0,12,22,30])}
        poses['marks'] = dict(faceX=22)
    for name, pose in poses.items():
        pose_log[name] = page.evaluate('([p,m])=>probe.frame(p,m)', [pose,name=='marks'])
        page.screenshot(path=out/(name+'.png'), clip=crop(page))
    save(out/'poses.json',pose_log)
    print('Grid inversions', {k:v['flips'] for k,v in pose_log.items() if v['flips']},flush=True)


def drag(page,out):
    page.evaluate('''()=>{avatar.currentChar.idleMotionScale=0;
        Object.assign(avatar.toggles,{dragFollow:false,autoBlink:false,breathing:false});probe.trace()}''')
    x,y=page.evaluate('probe.center')
    w=page.evaluate('probe.width')
    page.mouse.move(x,y)
    page.mouse.down()
    for name,dx,dy,steps,wait in [('hold',.16,0,16,2000),('reverse',-.16,0,5,500),
                                 ('up',-.10,-.09,14,400),('down',.12,.09,24,400)]:
        page.mouse.move(x+w*dx,y+w*dy,steps=steps)
        page.wait_for_timeout(wait)
        page.screenshot(path=out/(name+'.png'),clip=crop(page))
    page.mouse.up()
    page.wait_for_timeout(950)
    page.screenshot(path=out/'released.png',clip=crop(page))
    save(out/'drag.json',page.evaluate('()=>({frames:probe.frames,inputs:probe.inputs})'))


def expressions(page,out):
    poses={}
    for x in (-22,0,22):
        for name,values in {
            'open':{},'half':dict(eyeL=.5,eyeR=.5),'shut':dict(eyeL=0,eyeR=0),
            'wink':dict(eyeL=0),'left':dict(gazeX=-1),'right':dict(gazeX=1),
            'up':dict(gazeY=1),'down':dict(gazeY=-1),
            **{k:dict(mouth=.87,vowel=k) for k in 'aoe'}
        }.items():
            poses[f'{x}_{name}']=dict(faceX=x,**values)
    capture(page,out,poses=poses)
    result=page.evaluate((ROOT/'tests/face-probe.js').read_text(encoding='utf-8'))
    save(out/'face.json',result)
    print({k:len(v) if isinstance(v,list) else v for k,v in result.items()})
    assert result['stencilBits']>=3 and result['error']==0
    assert all(not t['leaked'] and t['painted'] for t in result['stats'])
    assert not (result['flips'] or result['cracks'] or result['misses'])
    assert result['maxStep']<6


def benchmark(page,out):
    info=page.evaluate('''()=>{const g=avatar.gl, debug=g.getExtension('WEBGL_debug_renderer_info');
        return {renderer:debug&&g.getParameter(debug.UNMASKED_RENDERER_WEBGL),
        browser:navigator.userAgent, layers:avatar.layers.length,
        canvas:[avatar.canvas.width,avatar.canvas.height]}}''')
    print(info,flush=True)
    x,y=page.evaluate('probe.center')
    page.mouse.move(x,y)
    page.mouse.down()
    page.evaluate('''()=>{const a=avatar;let draws=0; const gl=a.gl,draw=gl.drawElements.bind(gl);
        gl.drawElements=(...args)=>{draws++;draw(...args)};
        window.sample=duration=>new Promise(resolve=>{
          const start=performance.now(), ts=[], calls=[];
          function tick(t){
            ts.push(t);calls.push(draws);draws=0;
            const dx=probe.width*.16*Math.sin((t-start)/420);
            a.canvas.dispatchEvent(new PointerEvent('pointermove',{pointerId:1,clientX:probe.center[0]+dx,
              clientY:probe.center[1],buttons:1,pointerType:'mouse'}));
            if(t-start<duration)requestAnimationFrame(tick);
            else resolve({ts,calls:calls.slice(1),part:a.pointer.hitPart});
          }
          requestAnimationFrame(tick);
        });
    }''')
    page.evaluate('sample(3000)')
    info['runs']=[]
    for _ in range(3):
        result=page.evaluate('sample(30000)')
        ts=result['ts']
        ms=sorted(b-a for a,b in zip(ts,ts[1:]))
        stats=dict(fps=1000*len(ms)/(ts[-1]-ts[0]),p50=ms[len(ms)//2],p95=ms[int(len(ms)*.95)],
                   over33=sum(t>33.34 for t in ms),draws=sum(result['calls'])/len(ms),part=result['part'])
        print(stats,flush=True)
        info['runs'].append(dict(**stats,timestamps=ts))
        save(out/'perf.json',info)
    page.mouse.up()


@contextmanager
def serve(handler):
    # Never let old browser checks inherit an operator's configured provider.
    # A test that patched CONFIG_PATH explicitly owns its own fixture already.
    live=Path(os.environ.get('COMPANION_CONFIG',ROOT/'.local/config.json'))
    with TemporaryDirectory() as d:
        path=Path(d)/'config.json' if api.CONFIG_PATH==live else api.CONFIG_PATH
        with patch.object(api,'CONFIG_PATH',path), test_server(handler) as server:
            yield server


@contextmanager
def test_server(handler):
    with app.PreviewServer(('127.0.0.1',0),handler) as server:
        thread=threading.Thread(target=server.serve_forever,daemon=True)
        thread.start()
        try:
            yield server
        finally:
            server.shutdown()
            thread.join()


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--out',type=Path,required=True)
    parser.add_argument('--viewer',type=Path,default=ROOT/'viewer')
    parser.add_argument('--mode',choices=['all','quick','perf','drag','matrix','check','face'],default='all')
    args=parser.parse_args()
    out=args.out.resolve()
    out.mkdir(parents=True,exist_ok=True)
    handler=functools.partial(Quiet,directory=str(args.viewer.resolve()))
    with serve(handler) as server, sync_playwright() as pw:
        url=f'http://127.0.0.1:{server.server_port}/?view=bust'
        browser=pw.chromium.launch(headless=True,executable_path=os.getenv('VIEWER_CHROME') or None,
            args=['--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required'])
        if args.mode in ['all','quick','matrix']:
            page=open_page(browser,url)
            capture(page,out,args.mode=='quick')
            page.close()
        if args.mode in ['all','quick','drag']:
            page=open_page(browser,url)
            drag(page,out)
            page.close()
        if args.mode in ['all','perf']:
            page=open_page(browser,url)
            benchmark(page,out)
            page.close()
        if args.mode=='face':
            page=open_page(browser,url)
            expressions(page,out)
            page.close()
        if args.mode=='check':
            from viewer_checks import regression
            regression(browser,url,out)
        browser.close()


if __name__=='__main__':
    main()
