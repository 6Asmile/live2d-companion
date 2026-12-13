"""Measure two local viewer builds at the same camera, DPR and synthetic head targets."""
from __future__ import annotations

import argparse
import functools
import os
from pathlib import Path
import statistics
import tempfile
from unittest.mock import patch

from playwright.sync_api import sync_playwright

from check_viewer import ROOT, Quiet, save, serve
import companion_api as api


INSTRUMENT = """
let seed=731;
Math.random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
(()=>{
  const tex=new Map();
  const impl=WebGL2RenderingContext.prototype;
  const bind=impl.texImage2D,clear=impl.deleteTexture;
  impl.texImage2D=function(...a){
    if(a[1]===0&&a[0]===this.TEXTURE_2D){
      const w=a.length===6?a[5].width:a[3],h=a.length===6?a[5].height:a[4];
      if(w*h){
        // The viewer allocates RGBA8 with the full mip pyramid.
        let x=w,y=h,total=0;
        while(x>1||y>1){total+=4*x*y;x=Math.max(1,x>>1);y=Math.max(1,y>>1);}
        tex.set(this.getParameter(this.TEXTURE_BINDING_2D),total+4);
      }
    }
    return bind.apply(this,a);
  };
  impl.deleteTexture=function(t){tex.delete(t);return clear.call(this,t);};
  window.textureStats=()=>({count:tex.size,estimatedTextureBytes:[...tex.values()].reduce((a,b)=>a+b,0)});
})();
"""

SAMPLE = """
async seconds=>{
  const v=avatar,gl=v.gl,r=gl.getExtension('WEBGL_debug_renderer_info');
  let last,start; const times=[];
  v.manualOverride.add('faceX');v.manualOverride.add('faceY');
  await new Promise(done=>{
    function frame(t){
      if(start===undefined)start=t;
      const elapsed=(t-start)/1000;
      v.params.faceX=23*Math.sin(2.45*elapsed);
      v.params.faceY=8*Math.cos(1.73*elapsed);
      if(last!==undefined&&elapsed>2.5)times.push(t-last);
      last=t;
      if(elapsed>=2.5+seconds)done();
      else requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  });
  return {times,draw:[v.canvas.width,v.canvas.height],dpr:devicePixelRatio,renderer:gl.getParameter(r?.UNMASKED_RENDERER_WEBGL||gl.RENDERER),
    textures:textureStats(),heapBytes:performance.memory?.usedJSHeapSize,mode:v.cameraMode,
    sources:v.performancePlayer?.sources.size||0,stage:!!v.stage,error:gl.getError(),hidden:document.hidden};
}
"""


def trial(browser, viewer, seconds):
    handler = functools.partial(Quiet,directory=str(viewer.resolve()))
    with serve(handler) as server:
        page = browser.new_page(viewport={'width':1910,'height':1094},device_scale_factor=1)
        page.add_init_script(INSTRUMENT)
        page.goto(f'http://127.0.0.1:{server.server_port}/?view=bust')
        page.wait_for_function('window.avatar?.layers?.length===28 && avatar.canvas.dataset.pose')
        page.evaluate("avatar.applyCameraMode('bust',true)")
        data = page.evaluate(SAMPLE,seconds)
        page.close()
    t = data.pop('times')
    data.update(frames=len(t),fps=round(1000/statistics.mean(t),2),above33=sum(n>33 for n in t),
                p50=round(statistics.median(t),3),p95=round(sorted(t)[int(len(t)*.95)],3))
    assert not (data['hidden'] or data['error'] or data['sources']) and data['mode']=='bust'
    return data


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--before',type=Path,required=True)
    parser.add_argument('--out',type=Path,required=True)
    parser.add_argument('--seconds',type=int,default=30)
    parser.add_argument('--trials',type=int,default=3)
    args=parser.parse_args()
    if not (args.before/'index.html').is_file():
        parser.error('--before must be a previous viewer directory')
    args.out.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory() as d,patch.object(api,'CONFIG_PATH',Path(d)/'config.json'),sync_playwright() as w:
        browser=w.chromium.launch(executable_path=os.getenv('VIEWER_CHROME') or None,
             args=['--enable-unsafe-swiftshader','--mute-audio','--enable-precise-memory-info'])
        result={'before':[],'after':[],'seconds':args.seconds,'chromium':browser.version}
        for i in range(args.trials):
            versions=[('before',args.before),('after',ROOT/'viewer')]
            for key,viewer in (versions if i%2==0 else versions[::-1]):
                t=trial(browser,viewer,args.seconds)
                assert t['stage']==(key=='after')
                result[key].append(t)
                print(key,t,flush=True)
                save(args.out/'performance.json',result)
        browser.close()
        a,b=[statistics.median(t['p95'] for t in result[key]) for key in ('before','after')]
        result.update(p95DeltaPct=round((b/a-1)*100,3))
        save(args.out/'performance.json',result)
        print('Median P95 delta %',result['p95DeltaPct'])


if __name__=='__main__':
    main()
