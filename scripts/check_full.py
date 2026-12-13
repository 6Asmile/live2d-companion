"""Check both cameras at the same fixed neck and upturned-eye poses."""
import argparse
import functools
import os
from pathlib import Path

from playwright.sync_api import sync_playwright

from check_neck import MEASURE, POSES, VIEWPORT
from check_viewer import PROBE, ROOT, Quiet, open_page, save, serve


# The ordinary face probe checks gaze extremes at zero pitch. Also isolate
# each eye on its own at the exact six poses used to measure the neck, so
# one disappearing far eye cannot be hidden by the other eye in the count.
EYES = """poses => {
  const a=avatar, gl=a.gl, r=a.canvas.getBoundingClientRect();
  const vis=a.layers.map(l=>l.visible);
  const w=360,h=230;
  const left=Math.round(probe.center[0]-r.left-w/2);
  const bottom=Math.min(r.height-h,Math.round(r.height-probe.center[1]+r.top-h/2));
  if(left<0 || bottom<0 || left+w>r.width || bottom+h>r.height)
    throw Error('Eye region clipped');
  const read=(side,pose,iris)=>{
    for(const l of a.layers)l.visible=l.side===side &&
      (l.deformType==='eye_sclera' || (iris && l.deformType==='eye_iris'));
    const frame=probe.frame(pose);
    if(Object.keys(frame.flips).length)throw Error('Inverted eye grid');
    const rgba=new Uint8Array(w*h*4);
    gl.readPixels(left,bottom,w,h,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
    return rgba;
  };
  const rows=[];
  try{
    for(const [name,base] of Object.entries(poses))for(const side of ['L','R']){
      for(const open of [1,.5,.18])for(const [gx,gy] of [[-1,0],[1,0],[0,-1],[0,1]]){
        const pose={...base,eyeL:open,eyeR:open,gazeX:gx,gazeY:gy};
        const mask=read(side,pose,false), iris=read(side,pose,true);
        let painted=0,leaked=0,aperture=0;
        for(let i=3;i<mask.length;i+=4){
          if(mask[i])aperture++;
          if(!mask[i] && iris[i])leaked++;
          if(mask[i] && Math.abs(mask[i-3]-iris[i-3])>8)painted++;
        }
        rows.push({name,side,open,gx,gy,aperture,painted,leaked});
      }
    }
    if(gl.getError()!==gl.NO_ERROR)throw Error('Eye readback failed');
    return rows;
  }finally{
    a.layers.forEach((l,i)=>l.visible=vis[i]);
    probe.frame();
  }
}"""


def camera(page, mode, out):
    out.mkdir(parents=True, exist_ok=True)
    page.evaluate('mode=>avatar.applyCameraMode(mode,true)', mode)
    # The projected screen origin and width are captured on probe creation.
    page.evaluate(PROBE)
    cfg = page.evaluate('''()=>({camera:avatar.cameraMode,zoom:avatar.cam.zoom,
      preset:(avatar.stage?.camera(avatar.cameraMode)||avatar.currentChar.camera[avatar.cameraMode]).zoom,
      dpr:devicePixelRatio,center:probe.center,stencil:avatar.stencilBits})''')
    if cfg['camera'] != mode or cfg['zoom'] != cfg['preset'] or cfg['dpr'] != 1 or cfg['stencil'] < 3:
        raise AssertionError(cfg)
    cx, cy = cfg['center']
    clip = dict(x=round(cx)-230, y=max(0,round(cy)-215), width=460, height=465)
    # Calibrated limits refer to the original 1910 × 1094 bust view at 1.18.
    # Preserve native pixels too; never compare unscaled lengths across cameras.
    factor = 1.18/cfg['zoom']
    rows = {}
    for key, pose in POSES.items():
        raw = page.evaluate(MEASURE, pose)
        rows[key] = dict(pose=pose, raw=raw, bustEquivalent=dict(
            center=round(raw['center']*factor, 2), longest=round(raw['max']*factor, 2),
            area=round(raw['area']*factor*factor, 2)))
        page.screenshot(path=out/f'{key}.png', clip=clip)
        if key == 'x0_y0':
            page.screenshot(path=out/'viewport.png')
    save(out/'neck.json', dict(**cfg, poses=rows))
    errors = []
    neutral = rows['x0_y0']['bustEquivalent']
    if not 10 <= neutral['center'] <= 18:
        errors.append('neutral neck height')
    for key, row in rows.items():
        norm = row['bustEquivalent']
        if (norm['center'] > 36 or norm['longest'] > 45
                or norm['area'] > 2*neutral['area'] or row['raw']['flips']):
            errors.append(key)
    eyes = page.evaluate(EYES, POSES)
    save(out/'eyes.json', eyes)
    failures = [r for r in eyes if r['leaked'] or not r['painted']]
    if failures:
        errors.append(f'{len(failures)} eye samples, first {failures[0]}')
    summary = dict(**cfg, centerPx={k: v['raw']['center'] for k, v in rows.items()},
                   eyeSamples=len(eyes), leaked=sum(r['leaked'] for r in eyes),
                   minPainted=min(r['painted'] for r in eyes), errors=errors)
    if mode == 'full':
        # Repeat the existing neutral-pitch iris, neck centerline and full
        # rotation sweep in full view. The standard --mode face covers bust.
        sweep = page.evaluate((ROOT/'tests/face-probe.js').read_text(encoding='utf-8'))
        save(out/'sweep.json', sweep)
        if (sweep['error'] or sweep['flips'] or sweep['misses'] or sweep['cracks']
                or sweep['maxStep'] >= 6 or any(r['leaked'] or not r['painted'] for r in sweep['stats'])):
            errors.append('full rotation sweep')
        summary['sweep'] = dict(poses=sweep['count'], eyes=len(sweep['stats']),
                                cracks=len(sweep['cracks']), flips=len(sweep['flips']))
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--viewer', type=Path, default=ROOT/'viewer')
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    handler = functools.partial(Quiet, directory=str(args.viewer.resolve()))
    with serve(handler) as server, sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, executable_path=os.getenv('VIEWER_CHROME') or None,
                                     args=['--enable-unsafe-swiftshader'])
        page = open_page(browser, f'http://127.0.0.1:{server.server_port}/')
        failures = []
        page.on('pageerror', lambda e: failures.append(str(e)))
        page.set_viewport_size(VIEWPORT)
        page.evaluate('()=>{probe.freeze(); avatar.resize()}')
        report = dict(viewport=VIEWPORT, browser=browser.version, pageErrors=failures)
        for mode in ('bust', 'full'):
            report[mode] = camera(page, mode, args.out/mode)
            print(mode, report[mode], flush=True)
        save(args.out/'summary.json', report)
        browser.close()
        if failures or any(report[mode]['errors'] for mode in ('bust', 'full')):
            raise AssertionError('Camera regression, see summary.json')


if __name__ == '__main__':
    main()
