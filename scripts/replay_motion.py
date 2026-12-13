"""Render identical time-stamped input on two viewers and compare body timing.

For real pointer capture and media playback also run check_interactions.py.
FFmpeg is only required with --video.
"""
import argparse
import base64
import functools
import json
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright

from check_viewer import Quiet, ROOT, PROBE, save, serve

paths = json.loads((ROOT/'tests/motion-paths.json').read_text(encoding='utf8'))
replay = (ROOT/'tests/replay-motion.js').read_text(encoding='utf8')


def run(browser, url, scene, mirror, capture):
    page = browser.new_page(viewport=dict(width=1910,height=1094),device_scale_factor=1)
    errors = []
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.add_init_script('let seed=42; Math.random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)')
    # The archived gestures are calibrated to the original 1.18 portrait.
    page.goto(url+'?view=bust')
    page.wait_for_function('window.avatar?.layers.length>0 && avatar.layers.length===avatar.currentChar.layers.length')
    page.evaluate(PROBE)
    page.evaluate(replay,dict(path=paths[scene],record=bool(capture),mirror=mirror,scene=scene))
    count=0
    while True:
        result=page.evaluate('replayBatch()')
        for data in result['imgs']:
            (capture/f'{count:04}.jpg').write_bytes(base64.b64decode(data))
            count+=1
        if result['end']:
            break
    page.close()
    if errors or result['log']['gl']:
        raise RuntimeError((errors,result['log']['gl']))
    return result['log']


def time_to_half(log,mirror):
    data=[s for s in log['samples'] if 180<=s['t']<=1050]
    times={}
    for k in ['gaze','face','body','waist']:
        if data[0][k] is None:
            continue
        d=[(s[k]-data[0][k])*mirror for s in data]
        threshold=max(d)/2
        times[k]=round(next(s['t'] for i,s in enumerate(data) if d[i]>=threshold)-180,1)
    return times


def report(logs,mirror):
    def trace(name):
        return logs[name+('-mirror' if mirror<0 else '')]
    c=trace('C')
    times=time_to_half(c,mirror)
    peaks=[]
    for name,when in [('C',1191),('Cslow',1690)]:
        # Directional excursion in the first 85 ms starting at the last
        # pre-release frame. This separates stationary and moving releases.
        rows=trace(name)['samples']
        last=next(s for s in reversed(rows) if s['t']<=when)
        peaks.append(round(max([0]+[mirror*(last['face']-s['face']) for s in rows
                                           if when<s['t']<=when+85]),3))
    return dict(t50=times,releaseTravel=peaks,flippedFrames=sum(bool(s['flips']) for s in c['samples']))


def encode(temp,out,scene):
    flags=['ffmpeg','-nostdin','-hide_banner','-loglevel','error','-y']
    for name in ('before','after'):
        flags+=['-framerate','30','-i',str(temp/name/scene/'%04d.jpg')]
    flags+=['-filter_complex','[0:v][1:v]hstack=inputs=2:shortest=1[v]','-map','[v]','-an',
            '-c:v','libx264','-preset','fast','-threads','4','-pix_fmt','yuv420p','-crf','16',
            '-movflags','+faststart',str(out/(scene+'.mp4'))]
    subprocess.run(flags,check=True)


def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--before',type=Path)
    ap.add_argument('--viewer',type=Path,default=ROOT/'viewer')
    ap.add_argument('--video',action='store_true')
    ap.add_argument('--verify',action='store_true')
    ap.add_argument('--out',type=Path,required=True)
    ns=ap.parse_args()
    if ns.video and not ns.before:
        ap.error('--video requires --before')
    out=ns.out.resolve()
    out.mkdir(parents=True,exist_ok=True)
    summaries={}
    with TemporaryDirectory(dir=out) as tmp,sync_playwright() as pw:
        temp=Path(tmp)
        b=pw.chromium.launch(executable_path=os.getenv('VIEWER_CHROME') or None,
                             args=['--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required'])
        for label,viewer in [('before',ns.before),('after',ns.viewer)]:
            if not viewer:
                continue
            target=out/label
            target.mkdir(exist_ok=True)
            logs={}
            with serve(functools.partial(Quiet,directory=str(viewer.resolve()))) as server:
                for scene in ['C','Cslow','A','B','D','Dsame','E','F','G']:
                    for sign in ([1,-1] if scene in ['C','Cslow','D','Dsame','B','G'] else [1]):
                        name=scene+('-mirror' if sign<0 else '')
                        frames=None
                        if ns.video and sign==1 and scene in ('A','B','C','Cslow','D','E'):
                            frames=temp/label/scene
                            frames.mkdir(parents=True)
                        result=run(b,f'http://127.0.0.1:{server.server_port}/',scene,sign,frames)
                        save(target/(name+'.json'),result)
                        logs[name]=result
                        print(label,name,'frames',len(result['samples']),'flips',
                              sum(bool(s['flips']) for s in result['samples']),flush=True)
            summaries[label]=[report(logs,i) for i in (1,-1)]
            print(label,summaries[label],flush=True)
            save(out/'summary.json',summaries)
            if label=='after' and ns.verify:
                for item in summaries[label]:
                    t=item['t50']
                    assert t['gaze']<t['face']<t['body']<t['waist'],item
                    assert item['releaseTravel'][0]>item['releaseTravel'][1]+.2,item
                for key,log in logs.items():
                    assert not any(r['flips'] for r in log['samples']),key
                for key in ('D','D-mirror','Dsame','Dsame-mirror'):
                    samples=logs[key]['samples']
                    parts=[next(s for s in samples if s['t']>=t) for t in (160,1540,2880)]
                    assert [s.get('part') for s in parts]==['sideHair','shoulder','sleeve'],(key,parts)
                    if key.startswith('Dsame'):
                        assert len({s['side'] for s in parts})==1,(key,parts)
                for key in ('B','B-mirror'):
                    assert any(r.get('phase')=='stroke' for r in logs[key]['samples']),key
                assert all(r['audio'] for r in logs['E']['samples'] if r['t']<2750)
                assert not logs['E']['samples'][-1]['audio']
        b.close()
        if ns.video:
            for scene in ('A','B','C','Cslow','D','E'):
                encode(temp,out,scene)


if __name__=='__main__':
    main()
