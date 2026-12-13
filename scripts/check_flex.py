"""Replay hair motion at a fixed simulation rate or with a live mouse in Chromium.

Each lock records root, middle, tip, and the point used for the side-hair grip
in this order. 'inertia' compares ordinary vertices with the same pose at
pHair=0. 'total' also removes direct contact from the reference calculation.
All residuals are CSS pixels. Only the fixed-clock cases disable ambient wind.
"""
import argparse
import functools
import json
import math
import os
from pathlib import Path
import time

from playwright.sync_api import sync_playwright

from check_viewer import PROBE, ROOT, Quiet, open_page, save, serve

PATHS = json.loads((ROOT/'tests/motion-paths.json').read_text(encoding='utf8'))
# Use the exact triangle interpolation and camera conversion from the pose test.
POSE = PROBE.replace('window.probe={center,', 'window.probe={locate,screen,center,')
TEST = r"""controlled=>{
  const a=avatar, cv=a.canvas, traces=[], inputs=[];
  const sideLayers=['front_side_L','front_side_R'];
  // Compatible with the previous (single spring) rig for A/B replay.
  const restMarkers=a.hairRig?.markers||{
    front_side_L:[[.37,.27],[.377,.47],[.386,.64]],
    front_side_R:[[.626,.27],[.621,.47],[.618,.64]]
  };
  const marks={
    front_side_L:[...restMarkers.front_side_L,[.358,.547]],
    front_side_R:[...restMarkers.front_side_R,[.646,.547]]
  };
  const point=(id,uv)=>probe.screen(...probe.locate(id,...uv));
  const t0=performance.now();
  for(const type of ['pointerdown','pointermove','pointerup','pointercancel']) {
    cv.addEventListener(type,e=>inputs.push({
      type,x:e.clientX,y:e.clientY,stamp:e.timeStamp,trusted:e.isTrusted,
      now:performance.now()-t0,part:a.contact?.part||a.pointer.hitPart
    }));
  }
  function hit(u,v) {
    if(a.pickContact)return a.pickContact(u,v)?.layerId;
    // Earlier viewers only report a coarse "head" hit. Resolve the actual
    // frontmost opaque hair layer at each marker using the same triangle map.
    for(let i=a.layers.length-1;i>=0;i--){
      const l=a.layers[i];
      if(l.deformType!=='front_hair'||!l.visible||!l.alphaMap)continue;
      const q=HeadRig.pick(l.mesh,u,v);
      if(!q)continue;
      const {w,h,alpha}=l.alphaMap,[x,y,r,b]=l.bbox;
      const col=Math.floor((q[0]-x)/(r-x)*(w-1)),row=Math.floor((q[1]-y)/(b-y)*(h-1));
      if(alpha[row*w+col]*l.opacity>26)return l.id;
    }
    return null;
  }
  function sample(st,t){
    const result={ms:t,faceX:st.faceX*30,faceY:st.faceY*30,bodyX:st.bodyX*15,
      phase:a.contact?.phase,part:a.contact?.part||a.pointer.hitPart,
      side:a.contact?.side,held:a.pointer.leftDown,wind:st.wind};
    // No second simulation tick. The snapshot is sampled with and without
    // secondary motion, then without direct traction, restoring the GL buffers.
    for(const id of sideLayers){
      const l=a.layers.find(l=>l.id===id), uv=marks[id];
      const on=uv.map(p=>point(id,p));
      const visible=uv.map(p=>hit(...probe.locate(id,...p))||null);
      a.deformLayer(l,{...st,pHair:0});
      const off=uv.map(p=>point(id,p));
      const deform=a.hairRig?.deform;
      if(deform)a.hairRig.deform=()=>{};
      let rest;
      try {
        a.deformLayer(l,{...st,pHair:0,contact:null,pullX:0,pullY:0});
        rest=uv.map(p=>point(id,p));
      } finally {
        if(deform)a.hairRig.deform=deform;
        a.deformLayer(l,st);
      }
      result[id]=uv.map((p,i)=>({
        visible:visible[i],screen:on[i],
        inertia:on[i].map((v,j)=>v-off[i][j]),
        total:on[i].map((v,j)=>v-rest[i][j])
      }));
    }
    result.flips=probe.inspect().flips;
    traces.push(result);
  }
  if(controlled){
    probe.freeze();
    a.cancelInteraction();a.hairRig?.reset();
    a.bodyMotion?.reset();
    a.manualOverride.clear();
    a.toggles.physics=true;
    Object.assign(a.params,{faceX:0,faceY:0,faceZ:0,bodyX:0,bodyZ:0,gazeX:0,gazeY:0,wind:0});
    for(let i=0;i<30;i++)a.updateSimulation(1/60);
    a.render(a.updateSimulation(1/60));
  }else {
    const render=a.render.bind(a);
    a.render=st=>{render(st);sample(st,performance.now()-t0)};
  }
  let last=0;
  function replay(frames) {
    const p=a.pointer;
    const stamp=inputs.find(e=>e.type==='pointerdown').stamp;
    for(const [ms,event,dx,dy] of frames){
      if(event==='move'||event==='up'){
        const ev=new PointerEvent(event==='up'?'pointerup':'pointermove',{
          pointerId:p.pointerId,pointerType:'mouse',button:0,buttons:event==='up'?0:1,
          clientX:p.downX+dx,clientY:p.downY+dy});
        Object.defineProperty(ev,'timeStamp',{value:stamp+ms});
        cv.dispatchEvent(ev);
      }
      const st=a.updateSimulation((ms-last)/1000);
      a.render(st);
      sample(st,ms); last=ms;
    }
  }
  window.flex={replay,point,read:()=>({traces,inputs,segmented:!!a.hairRig,
    markerOrder:['root','middle','tip','grip'],markers:marks,
    glError:a.gl.getError(),userAgent:navigator.userAgent})};
}"""


def frames(path, hz):
    t0, _, x0, y0 = path[0]
    for (start, _, x, y), (end, action, u, v) in zip(path, path[1:]):
        count = max(1, round((end-start)*hz/1000))
        for i in range(1, count+1):
            f = i/count
            event = action if i == count or action == 'move' else 'wait'
            yield [start-t0+(end-start)*f, event, x-x0+(u-x)*f, y-y0+(v-y)*f]


def stats(data, start, released):
    report = {}
    trace = data['traces']
    for name in ('front_side_L','front_side_R'):
        def norm(row, i, mode='inertia'):
            return math.hypot(*row[name][i][mode])

        # Isolate the reversal lobe from the subsequent return to rest.
        window = [r for r in trace if start <= r['ms'] <= start+440]
        peaks = [max(window, key=lambda r: norm(r, i)) for i in (1,2)]
        after = [r for r in trace if r['ms'] >= released]
        out = [r['ms']-released for r in after if norm(r,2) > .5]
        report[name] = dict(
            root=max(norm(r,0,'total') for r in trace),
            maxActive=max(norm(r,3,'total') for r in trace),
            peak=[norm(r,i) for i,r in enumerate(peaks,1)],
            peakMs=[r['ms'] for r in peaks], lag=peaks[1]['ms']-peaks[0]['ms'],
            visible=[r[name][i]['visible'] for i,r in enumerate(peaks,1)],
            hiddenFrames=[sum(r[name][i]['visible']!=name for r in trace) for i in (1,2)],
            lastAboveHalf=(out[-1] if out else 0) if not trace[-1]['wind'] else None,
            final=norm(trace[-1],2))
    return report


def path_for(mode, mirror):
    if mode == 'A':
        source = [[0,'down',-124,335],[80,'up',-124,335],[780,'end',-124,335]]
    elif mode == 'D':
        source = PATHS['D'][:3]+[[1480,'end',-169,335]]
    elif mode == 'B':
        source = PATHS['B'][:8]+[[1900,'end',-27,-61]]
    elif mode == 'Bvertical':
        source = PATHS['B'][8:]
    else:
        source = PATHS['C' if mode=='mouse' else mode]
    return [[t,e,-x if mirror else x,y] for t,e,x,y in source]


def measure(browser, url, out, mode, mirror, hz):
    path=path_for(mode,mirror)
    name=mode+('-mirror' if mirror else '')
    page=open_page(browser,url)
    page.set_viewport_size(dict(zip(('width','height'),PATHS['viewport'])))
    page.evaluate('avatar.resize()')
    page.evaluate(POSE)
    page.evaluate(TEST,mode!='mouse')
    cx,cy=page.evaluate('probe.center')
    clip=dict(x=round(cx)-395,y=round(cy)-217,width=790,height=866)
    _,_,x0,y0=path[0]
    page.mouse.move(cx+x0,cy+y0)
    page.mouse.down()
    initial=page.evaluate('avatar.contact?.part || avatar.pointer.hitPart')
    start=path[2][0]-path[0][0] if mode in ('C','Cslow') else 0
    released=next(t for t,action,_,_ in path if action=='up')-path[0][0]
    if mode=='mouse':
        # Browser delivery can be slower than intended. Save actual stamps.
        for (t,_,x,y),(end,event,u,v) in zip(path,path[1:]):
            now=time.perf_counter()
            duration=(end-t)/1000
            if event=='move':
                while True:
                    f=min(1,(time.perf_counter()-now+.008)/duration)
                    page.mouse.move(cx+x+(u-x)*f,cy+y+(v-y)*f)
                    if f>=1:
                        break
                    time.sleep(.004)
            elif event=='up':
                page.mouse.up()
                page.screenshot(path=out/f'{name}-up.png',clip=clip)
            else:
                page.wait_for_timeout(duration*1000)
    else:
        targets={'A':[80],'B':[640],'Bvertical':[640],'D':[475],'C':[940,1110,1440],
                 'Cslow':[940,1110,1660]}[mode]
        batch=[]
        for frame in frames(path,hz):
            batch.append(frame)
            if targets and frame[0]>=targets[0]:
                page.evaluate('f=>flex.replay(f)',batch)
                page.screenshot(path=out/f'{name}-{targets.pop(0)}.png',clip=clip)
                batch=[]
        if batch:
            page.evaluate('f=>flex.replay(f)',batch)
        page.mouse.up()
    data=page.evaluate('flex.read()')
    page.close()
    if mode=='mouse':
        released=next(e['now'] for e in data['inputs'] if e['type']=='pointerup')
        start=released-150
    data.update(initial=initial,tickHz=None if mode=='mouse' else hz,path=path,
                reverseMs=start,releaseMs=released)
    result=stats(data,start,released)
    data['summary']=result
    save(out/f'{name}.json',data)
    print(name,initial,[(round(x['peak'][1],2),round(x['lag']),round(x['lastAboveHalf'] or 0),
          round(x['maxActive'],2),x['hiddenFrames']) for x in result.values()],flush=True)
    if data['glError'] or any(r['flips'] for r in data['traces']):
        raise AssertionError(f'{name}: WebGL error or inverted mesh')
    return name, dict(initial=initial,segmented=data['segmented'],tickHz=data['tickHz'],
                      frames=len(data['traces']),wind=data['traces'][0]['wind'],**result)


def verify(report, profile='classic', hz=60):
    for name, case in report.items():
        mode=name.split('-')[0]
        checks=[]
        direct=mode in ('A','D')
        expected='sideHair' if direct else 'crown'
        if not case['segmented'] or case['initial']!=expected:
            checks.append(f'missing solver or wrong contact, expected {expected}')
        left,right=case['front_side_L'],case['front_side_R']
        if direct:
            grip,other=(right,left) if name.endswith('-mirror') else (left,right)
            if grip['maxActive'] < (4 if mode=='A' else 10) or grip['maxActive'] < 2*other['maxActive']:
                checks.append('missing local displacement at the selected side')
        for row in [left,right]:
            if row['root']>1.5 or any(row['hiddenFrames']):
                checks.append('drifting root or occluded marker')
            if mode=='C':
                amplitude=(11,16) if profile=='soft' else (5,12)
                lag=(70-(1000/hz if hz<60 else 0),120) if profile=='soft' else (30,120)
                if not amplitude[0]<=row['peak'][1]<=amplitude[1] or not lag[0]<=row['lag']<=lag[1]:
                    checks.append('tip amplitude or delay outside the calibrated range')
                settle=(750,1250) if profile=='soft' else (450,1200)
                if row['final']>.5 or not settle[0]<=row['lastAboveHalf']<=settle[1]:
                    checks.append('unexpected settle time in the zero-wind reversal')
        if checks:
            raise AssertionError((name,checks,case))


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--viewer',type=Path,default=ROOT/'viewer')
    parser.add_argument('--out',type=Path,required=True)
    parser.add_argument('--mode',choices=['all','A','B','Bvertical','C','Cslow','D','mouse'],default='all')
    parser.add_argument('--profile',choices=['classic','soft'],default='classic')
    parser.add_argument('--hz',type=int,default=60)
    parser.add_argument('--verify',action='store_true',
                        help='Verify the calibrated new rig. Omit for the old viewer.')
    args=parser.parse_args()
    args.out.mkdir(parents=True,exist_ok=True)
    handler=functools.partial(Quiet,directory=str(args.viewer.resolve()))
    with serve(handler) as server,sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True,executable_path=os.getenv('VIEWER_CHROME') or None,
                                 args=['--enable-unsafe-swiftshader'])
        url=f'http://127.0.0.1:{server.server_port}/?view=bust&hair={args.profile}'
        modes=['A','B','Bvertical','C','Cslow','D','mouse'] if args.mode=='all' else [args.mode]
        report={}
        for mode in modes:
            for mirror in ((False,) if mode=='Bvertical' else (False,True)):
                name,row=measure(browser,url,args.out,mode,mirror,args.hz)
                report[name]=row
                save(args.out/'summary.json',report)
        browser.close()
        if args.verify:
            verify(report,args.profile,args.hz)


if __name__=='__main__':
    main()
