"""Exercise all three cameras and verify neutral framing against a previous build."""
from __future__ import annotations

import argparse
import functools
import math
import os
from pathlib import Path
import tempfile
from unittest.mock import patch

from playwright.sync_api import sync_playwright
import companion_api as api
from check_viewer import ROOT, Quiet, save, serve

PROBE = (ROOT/'tests/stage-framing.js').read_text('utf8')
INPUT = (ROOT/'tests/stage-probe.js').read_text('utf8')
LAYOUT = (ROOT/'tests/stage-layout.js').read_text('utf8')
SIZES = [(1910,1094),(1366,768),(1280,720),(1024,768),(900,650),(768,1024),
         (390,844),(320,568),(844,390),(667,375),(412,915),(680,812),(681,812)]


def check(browser, viewer, out, legacy=False):
    results = {}
    handler=functools.partial(Quiet, directory=str(viewer.resolve()))
    with serve(handler) as server:
        for width,height in (SIZES[:2] if legacy else SIZES):
            p=browser.new_page(viewport={'width':width,'height':height}, device_scale_factor=1)
            faults=[]
            p.on('pageerror', lambda e:faults.append(str(e)))
            p.on('requestfailed', lambda r:faults.append((r.url,r.failure)))
            p.on('response', lambda r:faults.append((r.url,r.status)) if r.status>=400 else None)
            p.add_init_script('let seed=731; Math.random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)')
            p.goto(f'http://127.0.0.1:{server.server_port}/')
            try:
                p.wait_for_function('window.avatar?.layers?.length===28 && avatar.canvas.dataset.pose', timeout=12000)
            except Exception:
                print('Startup problem',width,height,faults,p.evaluate('''()=>({
                    layers:window.avatar?.layers?.length,err:window.avatar?.gl?.getError(),
                    lost:window.avatar?.gl?.isContextLost(),hidden:document.hidden,
                    info:document.getElementById('load-text')?.textContent,
                    badge:document.querySelector('.interact-badge')?.textContent
                })'''),flush=True)
                raise
            if not legacy:
                p.evaluate(INPUT)
            for view in (['bust'] if legacy else ['bust','full','stage']):
                key=f'{width}x{height}-{view}'
                r=p.evaluate(PROBE, view)
                results[key]=r
                print(('old ' if legacy else '')+key,r['canvas'],r['margin'],r['failures'],flush=True)
                p.screenshot(path=out/(('before-' if legacy else '')+key+'.png'))
            if not legacy:
                layout=p.evaluate(LAYOUT)
                print('transport',width,height,'failures',len(layout['failures']),flush=True)
                save(out/(key+'-transport.json'),layout)
                results[key]['failures'].extend(layout['failures'])
            if faults:
                raise RuntimeError(faults)
            p.close()
    return results


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out',required=True,type=Path)
    parser.add_argument('--before',type=Path,help='The old viewer directory, for registered landmark comparisons')
    opt=parser.parse_args()
    opt.out.mkdir(exist_ok=True,parents=True)
    with tempfile.TemporaryDirectory() as d,patch.object(api,'CONFIG_PATH',Path(d)/'config.json'),sync_playwright() as w:
        browser=w.chromium.launch(executable_path=os.getenv('VIEWER_CHROME') or None,
          args=['--enable-unsafe-swiftshader','--mute-audio','--autoplay-policy=no-user-gesture-required'])
        old=check(browser,opt.before,opt.out,True) if opt.before else {}
        new=check(browser,ROOT/'viewer',opt.out)
        browser.close()
    drift={k:{name:math.dist(new[k]['anchors'][name],p) for name,p in row['anchors'].items()} for k,row in old.items()}
    problems=[k for k,r in new.items() if (r['glError'] or r['overflow'] or r['failures'] or
        not k.endswith('bust') and min(r['margin'])<.04)]
    save(opt.out/'framing.json',dict(before=old,after=new,drift=drift,failures=problems))
    print('landmark drift',drift,'issues',problems)
    assert all(max(x.values())<=2 for x in drift.values()) and not problems


if __name__=='__main__':
    main()
