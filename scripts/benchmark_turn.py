"""Measure a fresh side turn and optional follow-up motion in the local viewer."""
import argparse
from contextlib import ExitStack
from functools import partial
from math import ceil
import os
from pathlib import Path
from statistics import median

from playwright.sync_api import sync_playwright

from check_viewer import Quiet, ROOT, save, serve


READY = """addEventListener('avatar-loaded',()=>{
  // One frame for the new stage to render, another for presentation.
  requestAnimationFrame(()=>requestAnimationFrame(()=>{window.stageReadyAt=performance.now()}));
},{once:true})"""

TURN = """async side=>{
  const v=avatar,s=v.stage,gl=v.gl,ext=gl.getExtension('WEBGL_debug_renderer_info');
  function textures(){
    // Do not touch a lazy texture getter. The nape shares the crown atlas.
    const art=new Map(),profile=new Map();
    for(const l of [...v.layers,...s.extras]){
      if(l.prepare||!l.texels)continue;
      art.set(l.texture,l.texels);
      if(l.profile)profile.set(l.texture,l.texels);
    }
    // Estimate RGBA8 artwork with mipmaps, excluding render targets, normal
    // maps, contour fields and driver overhead. This is not a VRAM readout.
    const mib=m=>+([...m.values()].reduce((a,b)=>a+b,0)*16/3/1048576).toFixed(2);
    return {artMiB:mib(art),profileMiB:mib(profile),atlases:profile.size};
  }
  const before=textures(),frames=[];
  if(s.stance.yaw!==0||document.hidden)throw Error('Expected a visible frontal pose');
  const button=document.querySelector('#daily-actions [data-facing=profile-'+side+']');
  await new Promise(resolve=>requestAnimationFrame(start=>{
    let previous=start;
    button.click();
    function sample(now){
      frames.push({ms:+(now-previous).toFixed(2),yaw:+s.stance.yaw.toFixed(2)});
      previous=now;
      if(now-start<2000)requestAnimationFrame(sample);
      else resolve();
    }
    requestAnimationFrame(sample);
  }));
  if(document.hidden||gl.isContextLost()||gl.getError())throw Error('Invalid WebGL sample');
  if(s.stance.yaw!==(side==='left'?-90:90))throw Error('Profile did not settle');
  return {readyMs:+stageReadyAt.toFixed(1),before,after:textures(),frames,
    renderer:gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL||gl.RENDERER)};
}"""


SWEEP = """async side=>{
  const v=avatar,a=v.stage.stance,gl=v.gl,frames=[];
  const sign=side==='left'?-1:1;
  function aim(id) {
    document.querySelector('#daily-actions [data-facing='+id+']').click();
    if(a.aim!==id)throw Error('Facing button failed: '+id);
  }
  let span=0;
  await new Promise((resolve,reject)=>requestAnimationFrame(start=>{
    let previous=start,prevYaw=a.yaw,phase='across';
    try{aim(sign>0?'profile-left':'profile-right')}catch(e){reject(e);return}
    function step(now){
      try{
        if(document.hidden||gl.isContextLost()||now-start>10000)throw Error('Interrupted sweep');
        const yaw=a.yaw;
        frames.push({phase,ms:+(now-previous).toFixed(2),yaw:+yaw.toFixed(2),delta:+Math.abs(yaw-prevYaw).toFixed(3)});
        previous=now;prevYaw=yaw;
        if(phase==='across'&&yaw===-sign*90){
          phase='return';aim('profile-'+side);
        }else if(phase==='return'&&yaw*sign>=43){
          phase='brake';aim('front');
        }else if(phase==='brake'&&yaw===0){
          span=now-start;resolve();return;
        }
        requestAnimationFrame(step);
      }catch(e){reject(e)}
    }
    requestAnimationFrame(step);
  }));
  if(gl.getError())throw Error('WebGL failed during sweep');
  return {span,frames};
}"""


def sweep_stats(row):
    frames = row['frames']
    if {v['phase'] for v in frames} != {'across', 'return', 'brake'}:
        raise ValueError('Incomplete turn sequence')
    times = sorted(v['ms'] for v in frames)
    late = sum(ms > 25 for ms in times)
    return dict(fps=round(1000*len(frames)/row['span'], 2), p95Ms=times[ceil(.95*len(times))-1],
                maxMs=times[-1], over25Pct=round(100*late/len(times), 2),
                maxYawDelta=max(v['delta'] for v in frames))


def trial(browser, port, camera, side, sweep=False):
    # A new browser context per trigger. Never reuse a warmed page for the
    # opposite direction, and never send model or microphone requests.
    page = browser.new_page(viewport={'width': 1344, 'height': 832}, device_scale_factor=1)
    faults = []
    try:
        page.add_init_script(READY)
        page.on('pageerror', lambda exc: faults.append(str(exc)))
        page.route('**/api/**', lambda route: route.continue_() if route.request.method == 'GET' else route.abort())
        page.goto(f'http://127.0.0.1:{port}/?scene=atelier&look=celeste&panel=body&focus=1&view={camera}')
        page.wait_for_function('window.stageReadyAt && avatar.canvas.dataset.pose && avatar.stage?.drawList')
        page.wait_for_timeout(450)
        row = page.evaluate(TURN, side)
        if sweep:
            motion = page.evaluate(SWEEP, side)
            row['sweep'] = dict(**motion, metrics=sweep_stats(motion))
        if faults:
            raise RuntimeError(faults)
    finally:
        page.close()
    times = sorted(frame['ms'] for frame in row['frames'])
    row.update(camera=camera, side=side, maxMs=max(times), p95Ms=times[ceil(.95*len(times))-1])
    return row


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--before', type=Path, help='Optional earlier daily viewer directory with side views')
    parser.add_argument('--out', type=Path, default=ROOT/'work'/'turn-timing')
    parser.add_argument('--rounds', type=int, default=2, help='Each round covers both cameras and both sides')
    parser.add_argument('--sweep', action='store_true',
                        help='Follow the first turn with a full traverse and a reversal mid-turn')
    args = parser.parse_args()
    if args.rounds < 1 or args.before and not (args.before/'index.html').is_file():
        parser.error('Use positive rounds and a viewer directory containing index.html')
    args.out.mkdir(parents=True, exist_ok=True)
    with ExitStack() as stack:
        viewers = {'current': ROOT/'viewer'}
        if args.before:
            viewers['previous'] = args.before
        ports = {key: stack.enter_context(serve(partial(Quiet, directory=str(path.resolve())))).server_port
                 for key, path in viewers.items()}
        pw = stack.enter_context(sync_playwright())
        browser = pw.chromium.launch(executable_path=os.getenv('VIEWER_CHROME') or None,
                                     args=['--enable-unsafe-swiftshader', '--mute-audio'])
        stack.callback(browser.close)
        rows = []
        plan = [('portrait', 'left'), ('full', 'left'), ('full', 'right'), ('portrait', 'right')]
        for pair, (camera, side) in enumerate(plan*args.rounds):
            # Reverse the order again on the next round for the same shot.
            order = list(ports) if (pair+pair//len(plan)) % 2 else list(reversed(ports))
            for key in order:
                row = trial(browser, ports[key], camera, side, args.sweep)
                rows.append(dict(row, version=key, pair=pair))
                print(key, camera, side, 'ready', row['readyMs'], 'max', row['maxMs'], flush=True)
        summary = {}
        for key in ports:
            group = [r for r in rows if r['version'] == key]
            summary[key] = {k: round(median(r[k] for r in group), 2) for k in ('readyMs', 'maxMs', 'p95Ms')}
            if args.sweep:
                metrics = [row['sweep']['metrics'] for row in group]
                summary[key]['sweep'] = {k: round(median(m[k] for m in metrics), 2) for k in metrics[0]}
            print(key, 'medians', summary[key])
        save(args.out/'first-turn.json', dict(chromium=browser.version, medians=summary, trials=rows))


if __name__ == '__main__':
    main()
