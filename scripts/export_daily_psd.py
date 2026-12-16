"""Export clean layers in the live pose, with the runtime's eye masks.

Uses the local server and an isolated browser context. No project settings,
microphone or credentials are needed. Requires Playwright, Chromium and the
existing Node art-tools folder.
"""
from __future__ import annotations

import argparse
import base64
import json
import os
from pathlib import Path
import subprocess
import tempfile
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
W, H = 1360, 2770

BOOT = """([w,h])=>{
  const v=avatar,s=v.stage,gl=v.gl;
  if(v.canvas.width<w||v.canvas.height<h)throw Error('Increase the artboard viewport');
  v.autoFit=false;v.autoHand=false;
  s.quiet=true;s.settings.idle=false;s.settings.hold=false;s.stopGesture();s.locomotion.reset();
  v.time=1.9;v.params.wind=0;v.pointer.active=false;
  for(const key of ['faceX','faceY','faceZ','bodyX','bodyZ','eyeL','eyeR','mouth','gazeX','gazeY','brow']){
    v.manualOverride.add(key);v.params[key]=key.startsWith('eye')?1:0;
  }
  let st;for(let i=0;i<61;i++)st=v.updateSimulation(1/60);
  const r=v.canvas.height;
  Object.assign(v.cam,{zoom:1536/r,x:0,y:(h/2-768)/r});
  Object.assign(v.camTarget,v.cam);
  st.blush=0;st.mouth=0;st.eyeL=st.eyeR=1;
  v.castShadow=()=>{};
  const bind=v.bindSurface.bind(v),order=s.order.bind(s);
  let active='',alternate=null;
  s.order=layers=>{
    const a=order(layers);
    if(alternate&&!a.includes(alternate))a.push(alternate);
    return a;
  };
  v.bindSurface=(l)=>{
    const ok=!active||active===l.id;
    gl.colorMask(ok,ok,ok,ok);
    bind(l);
  };
  const canvas=document.createElement('canvas'),c=canvas.getContext('2d',{willReadFrequently:true});
  function draw(){
    gl.colorMask(true,true,true,true);
    v.render(st);
    gl.colorMask(true,true,true,true);
    if(gl.getError()!==gl.NO_ERROR)throw Error('WebGL readback failed');
  }
  const kx=(v.canvas.width-w)/2,ky=(v.canvas.height-h)/2;
  window.descriptorsFor=(gear)=>{
    active='';alternate=null;
    const fitted=gear==='training'||gear==='calibration';
    s.equip(fitted?'sport':gear,false);s.baseOnly=fitted;s.fitCheck=gear==='calibration';draw();
    return s.drawList.filter(l=>l.visible&&l.opacity>.002).map(l=>({id:l.id,side:l.side,part:l.part,slot:l.slot,role:l.role}));
  };
  window.captureOne=(id)=>{
    active=id;alternate=s.byId[id]||null;draw();
    const l=s.drawList.find(x=>x.id===id);
    if(id&&(!l||l.opacity<.002))return null;
    let left=0,top=0,width=w,height=h;
    if(l?.bounds){
      const [x,y,r,b]=l.bounds;
      left=Math.max(0,Math.floor(w/2-512+s.shift[0]+x*1024)-6);
      top=Math.max(0,Math.floor(s.shift[1]+1536*y)-6);
      width=Math.max(1,Math.min(w-left,Math.ceil(w/2-512+s.shift[0]+r*1024)-left+7));
      height=Math.max(1,Math.min(h-top,Math.ceil(b*1536+s.shift[1])-top+7));
    }
    canvas.width=width;canvas.height=height;
    c.drawImage(v.canvas,kx+left,ky+top,width,height,0,0,width,height);
    const data=c.getImageData(0,0,width,height).data;
    let u=width,v0=height,x1=0,y1=0,count=0;
    for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(data[(y*width+x)*4+3]){
      u=Math.min(u,x);x1=Math.max(x1,x);v0=Math.min(v0,y);y1=Math.max(y1,y);count++;
    }
    if(!count)return null;
    const cut=document.createElement('canvas');cut.width=x1-u+1;cut.height=y1-v0+1;
    cut.getContext('2d').drawImage(canvas,-u,-v0);
    return {left:left+u,top:top+v0,png:cut.toDataURL().split(',')[1],count};
  };
  window.spares=s.extras.filter(l=>l.slot==='hand'&&l.pose!=='edge'||
    l.slot==='shoe'&&l.role==='shoe'&&l.part!=='practice_sock'&&!l.part.endsWith('_front')||
    ['sock_tights','sock_thigh'].includes(l.part)).map(l=>({id:l.id,slot:l.slot,part:l.part,side:l.side}));
}"""

LABELS = {
    'rear': '01  后发与接地阴影', 'knight': '02  白银骑士', 'sailor': '03  星海学院',
    'sport': '04  晴空运动', 'tartan': '05  松石格纹', 'amber': '06  琥珀花庭',
    'iris': '07  月下鸢尾', 'pearl': '08  杏仁奶霜', 'lilac': '09  丁香微星',
    'satin': '10  珍珠蔷薇', 'jade': '11  青瓷玉兰',
    'training': '12  训练服', 'calibration': '13  校准服', 'face': '14  面部与前发',
    'spares': '15  备用手型、鞋型和长裤',
    'celeste': '16  月白开衫', 'silk': '17  月白吊带',
}


def export(port: int, destination: Path, scratch: Path):
    manifest = {'width': W, 'height': H, 'groups': {k: {'name': n, 'layers': []} for k, n in LABELS.items()}}
    dest = manifest['groups']
    with sync_playwright() as api:
        browser = api.chromium.launch(executable_path=os.getenv('VIEWER_CHROME') or None,
                                      args=['--mute-audio', '--enable-unsafe-swiftshader'])
        try:
            page = browser.new_page(viewport={'width': 2330, 'height': H}, device_scale_factor=1)
            # Stop only the avatar clock before its first frame. A variable
            # number of idle ticks leaves different velocities in the hair
            # springs even after the 61 fixed steps in BOOT.
            page.add_init_script("""const raf=window.requestAnimationFrame;
              window.requestAnimationFrame=f=>f.toString().includes('this.loop')?0:raf(f)""")
            page.goto('http://127.0.0.1:%d/' % port)
            page.wait_for_function('window.avatar?.stage?.daily && avatar.currentChar && window.DailyPanel')
            page.evaluate(BOOT, [W, H])

            def capture(section, spec):
                row = page.evaluate('id=>captureOne(id)', spec['id'])
                if not row:
                    return
                file = section + '-' + spec['id'] + '.png'
                (scratch / file).write_bytes(base64.b64decode(row.pop('png')))
                dest[section]['layers'].append(dict(spec, file=file, **row))

            for group in ('knight', 'sailor', 'sport', 'amber', 'iris', 'pearl', 'lilac', 'satin', 'jade', 'training', 'calibration', 'celeste', 'silk', 'tartan'):
                if group == 'tartan':
                    page.locator('#daily-import').set_input_files(ROOT / 'viewer/assets/asuna/daily/Tartan.json')
                    page.wait_for_function('avatar.fitted')
                    gear = page.evaluate('avatar.stage.gear')
                else:
                    gear = group
                sequence = page.evaluate('gear=>descriptorsFor(gear)', gear)
                face = False
                for layer in sequence:
                    name = layer['id']
                    if name.startswith('celeste_ear') or name == 'celeste_spray':
                        capture(group, layer)
                        continue
                    if name == 'head_base':
                        face = True
                    if name.startswith(('shadow_', 'back_')):
                        if group == 'knight':
                            capture('rear', layer)
                    elif face:
                        if group == 'knight':
                            capture('face', layer)
                    else:
                        capture(group, layer)
                print(group, len(dest[group]['layers']), 'layers', flush=True)
                if group == 'knight':
                    ref = page.evaluate('captureOne("")')
                    (scratch / 'reference.png').write_bytes(base64.b64decode(ref.pop('png')))
                    manifest['reference'] = ref
                    for layer in page.evaluate('spares'):
                        capture('spares', layer)
        finally:
            browser.close()
    (scratch / 'layers.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
    subprocess.run(['node', str(ROOT / 'scripts/assemble_daily.cjs'), str(scratch.resolve()), str(destination.resolve())],
                   cwd=ROOT, check=True)


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--port', type=int, default=8937)
    p.add_argument('--out', type=Path, default=ROOT / 'work' / 'daily-layers.psd')
    p.add_argument('--keep-cuts', type=Path)
    args = p.parse_args()
    args.out.parent.mkdir(exist_ok=True, parents=True)
    if args.keep_cuts:
        args.keep_cuts.mkdir(parents=True, exist_ok=True)
        export(args.port, args.out, args.keep_cuts)
    else:
        with tempfile.TemporaryDirectory() as folder:
            export(args.port, args.out, Path(folder))

