"""Replay identical head and garment trials with two local versions of the character."""
from __future__ import annotations

import argparse
import base64
from collections import defaultdict
import functools
import json
import os
from pathlib import Path
import subprocess
import tempfile
from unittest.mock import patch

from playwright.sync_api import sync_playwright
from check_viewer import ROOT, Quiet, serve
import companion_api as api


def capture(browser, viewer, dest, updated):
    handler = functools.partial(Quiet, directory=str(viewer.resolve()))
    paths = json.loads((ROOT / 'tests/motion-paths.json').read_text('utf8'))
    log = defaultdict(set)
    with serve(handler) as server:
        page = browser.new_page(viewport={'width': 1910, 'height': 1094})
        page.add_init_script("let seed=29;Math.random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)")
        page.goto(f'http://127.0.0.1:{server.server_port}/')
        page.wait_for_function('window.avatar?.layers?.length===28 && avatar.canvas.dataset.pose')
        n = page.evaluate((ROOT/'tests/compare-stage.js').read_text('utf8'), dict(paths=paths, updated=updated))
        cmd = ['ffmpeg', '-v', 'error', '-nostdin', '-y', '-framerate', '30', '-f', 'image2pipe', '-vcodec', 'mjpeg',
               '-i', 'pipe:0', '-c:v', 'libx264', '-threads', '4', '-preset', 'fast', '-crf', '13', '-pix_fmt', 'yuv420p', str(dest)]
        with subprocess.Popen(cmd, stdin=subprocess.PIPE) as pipe:
            for frame in range(n):
                data = page.evaluate('i=>compareFrame(i)', frame)
                pipe.stdin.write(base64.b64decode(data['jpeg']))
                log[data['id']].update(x for x in (data['part'],data['action']) if x)
            pipe.stdin.close()
            if pipe.wait():
                raise RuntimeError(dest)
        page.close()
    trial = {str(i):sorted(v) for i,v in log.items()}
    print('updated', updated, trial, flush=True)
    return trial


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--before', required=True, type=Path)
    parser.add_argument('--out', required=True, type=Path)
    opt = parser.parse_args()
    if not (opt.before / 'index.html').is_file():
        parser.error('--before must be a previous viewer directory')
    opt.out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as d, patch.object(api, 'CONFIG_PATH', Path(d)/'config.json'), sync_playwright() as w:
        browser = w.chromium.launch(executable_path=os.getenv('VIEWER_CHROME') or None,
            args=['--enable-unsafe-swiftshader','--mute-audio'])
        a,b = Path(d)/'a.mp4', Path(d)/'b.mp4'
        old = capture(browser, opt.before, a, False)
        new = capture(browser, ROOT/'viewer', b, True)
        browser.close()
        (opt.out/'comparison.json').write_text(json.dumps(dict(before=old,after=new), indent=2),encoding='utf8')
        dest = opt.out/'comparison.mp4'
        args = ['ffmpeg','-v','error','-nostdin','-y','-i',str(a),'-i',str(b),'-filter_complex','[0:v][1:v]hstack=inputs=2']
        opts = ['-c:v','libx264','-threads','4','-crf','16','-pix_fmt','yuv420p','-movflags','+faststart']
        subprocess.run(args+opts+[str(dest)],check=True)
        subprocess.run(['ffmpeg','-v','error','-nostdin','-y','-i',str(dest),'-vf','setpts=2*PTS','-r','15']+
                       opts+[str(opt.out/'comparison-slow.mp4')],check=True)


if __name__ == '__main__':
    main()
