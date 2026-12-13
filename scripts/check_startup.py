"""Repeat an actual character load on localhost. This test never sends a message."""
import argparse
import functools
import os
from pathlib import Path
import time
from playwright.sync_api import sync_playwright

from check_viewer import ROOT, Quiet, serve, save


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out',required=True,type=Path)
    parser.add_argument('--trials',default=25,type=int)
    args=parser.parse_args()
    args.out.mkdir(parents=True,exist_ok=True)
    rows=[]
    with serve(functools.partial(Quiet,directory=str(ROOT/'viewer'))) as server,sync_playwright() as w:
        browser=w.chromium.launch(executable_path=os.getenv('VIEWER_CHROME') or None,
            args=['--enable-unsafe-swiftshader','--mute-audio'])
        for n in range(args.trials):
            width,height=[(667,375),(1366,768),(390,844),(844,390),(1910,1094)][n%5]
            p=browser.new_page(viewport=dict(width=width,height=height),device_scale_factor=1)
            errors=[]
            p.on('pageerror',lambda e:errors.append(str(e)))
            p.on('requestfailed',lambda r:errors.append((r.url,r.failure)))
            p.on('response',lambda r:errors.append((r.url,r.status)) if r.status>=400 else None)
            focus=n%2
            start=time.monotonic()
            p.goto(f'http://127.0.0.1:{server.server_port}/?view=full&focus={focus}')
            try:
                p.wait_for_function('window.avatar?.stage?.drawList && avatar.canvas.dataset.pose',timeout=12000)
            except Exception as e:
                errors.append(str(e))
            row=p.evaluate("""()=>{
              const v=window.avatar;
              return {layers:v?.layers.length,additional:v?.stage?.extras.length,
                lost:v?.gl?.isContextLost(),error:v?.gl?.getError(),focus:v?.performancePlayer?.focusMode,
                assets:performance.getEntriesByType('resource').filter(r=>/\.png/.test(r.name)).length};
            }""")
            row.update(viewport=[width,height],ms=round((time.monotonic()-start)*1000),faults=errors)
            row['ok']=(row.get('layers')==28 and row.get('additional')==31 and not errors
                       and not row.get('lost') and not row.get('error') and row.get('focus')==bool(focus))
            rows.append(row)
            p.close()
            save(args.out/'startup.json',rows)
            if not row['ok'] or n%5==4:
                print(n+1,row,flush=True)
        browser.close()
    assert len(rows)>0 and all(r['ok'] for r in rows)


if __name__=='__main__':
    main()
