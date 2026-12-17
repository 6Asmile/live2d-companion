"""Check both arm branches in the real daily viewer and take over a held hand."""
from math import cos, dist, pi
from preview import launch


SETUP = """() => {
  const viewer=avatar, stage=viewer.stage;
  viewer.toggles.autoBlink=viewer.toggles.dragFollow=stage.settings.idle=false;
  stage.settings.tempo=1;
  const pixel=([x,y])=>{
    const {u,v}=viewer.screenToCharUV(0,0);
    const height=viewer.cam.zoom*viewer.canvas.getBoundingClientRect().height;
    return [(x/1024-u)*viewer.currentChar.aspect*height,(y/1536-v)*height];
  };
  window.advanceArm=(n,side)=>{
    let st;
    for(let i=0;i<n;i++)st=viewer.updateSimulation(1/120);
    viewer.render(st);DailyPanel.finished();
    if(viewer.gl.getError())throw Error('arm render failed');
    const arm=stage.arms[side],c=viewer.contact;
    return {name:stage.action?.name,part:c?.part,yaw:stage.stance.yaw,
      outward:arm.sign*(arm.W[0]-arm.E[0]),height:arm.E[1]-arm.S[1],
      palm:arm.sign*(arm.palm[0]-arm.S[0]),
      target:c?pixel([c.liveU*1024,c.liveV*1536]):null,shape:arm.shape,
      contact:arm.templeDistance,drawn:arm.view.to};
  };
  window.raiseArm=([side,facing,part])=>{
    viewer.cancelInteraction();stage.stopGesture();
    stage.settings.hold=true;stage.stance.face(facing);advanceArm(255,side);
    const arm=stage.arms[side];
    if(part==='hand')stage.gesture('braid',side);
    const peak=advanceArm(part==='hand'?258:3,side);
    const center=part==='hand'?arm.palm:arm.E;
    for(let i=0;i<60;i+=3)for(let j=0;j<20;j++){
      const t=j*Math.PI/10;
      const [x,y]=pixel([center[0]+i*Math.sin(t),center[1]+i*Math.cos(t)]).map(Math.round);
      if(document.elementFromPoint(x,y)!==viewer.canvas)continue;
      const uv=viewer.screenToCharUV(x,y),hit=viewer.pickContact(uv.u,uv.v);
      if(hit?.side===side&&hit.part===part){
        const path=[0,365,0,300,-90].map(d=>pixel([arm.S[0]+arm.sign*d,arm.S[1]+246]));
        return {x,y,peak,path};
      }
    }
    throw Error('Could not pick '+side+' '+part+' '+facing);
  };
  return stage.action?.side;
}"""


def check(browser, out):
    query = 'scene=atelier&look=celeste&view=bust&focus=1&gesture=braid'
    rows = []
    for touch in (False, True):
        requested, saved = ('R', 'L') if touch else ('L', 'R')
        seed_side = ("localStorage.setItem('companion.daily.control.v1', "
                     "JSON.stringify({side:'" + saved + "'}));")
        page = launch(browser, 990 if touch else 1440, 900, touch=touch, lock=True,
                      init=seed_side,
                      query=query + ('&hand=left&panel=body' if touch else '&hand=right&panel=hand'))
        try:
            assert page.evaluate(SETUP) == requested
            page.locator('#fps-display').dispatch_event('pointerenter')
            assert page.locator('#fps-display').get_attribute('title').startswith('WebGL 2 · ')
            assert page.locator('#daily-list').get_attribute('data-group') == ('body' if touch else 'hand')
            preference = """()=>[
                avatar.stage.settings.side,
                document.querySelector('#stage-actions [data-side][aria-pressed=true]').dataset.side,
                JSON.parse(localStorage.getItem('companion.daily.control.v1')).side,
                avatar.stage.action?.side
            ]"""
            assert page.evaluate(preference) == [requested, requested, saved, requested]
            channel = page.context.new_cdp_session(page) if touch else None
            for side in ('L', 'R'):
                near = 'profile-right' if side == 'L' else 'profile-left'

                def step(n):
                    return page.evaluate('([n,s])=>advanceArm(n,s)', [n, side])

                for facing, part in [('front', 'hand'), (near, 'hand'), (near, 'elbow')]:
                    seed = page.evaluate('config=>raiseArm(config)', [side, facing, part])
                    if part == 'hand':
                        assert seed['peak']['contact'] < 12, seed
                    x, y = seed['x'], seed['y']
                    dx = -12 if side == 'L' else 12
                    dy = -11
                    if touch:
                        channel.send('Input.dispatchTouchEvent', dict(type='touchStart',
                                     touchPoints=[dict(x=x, y=y, id=2)]))
                    else:
                        page.mouse.move(x, y)
                        page.mouse.down()
                    assert step(4)['part'] == part

                    def move(tx, ty):
                        if touch:
                            channel.send('Input.dispatchTouchEvent', dict(type='touchMove',
                                         touchPoints=[dict(x=tx, y=ty, id=2)]))
                        else:
                            page.mouse.move(tx, ty)
                        return step(4)

                    for j in range(1, 5):
                        move(x + dx*j/4, y + dy*j/4)
                    pose = step(47)
                    error = dist(pose['target'], (x+dx, y+dy))
                    assert not pose.get('name') and pose['part'] == part, pose
                    assert error < 9, (side, facing, part, error, pose)
                    if part == 'hand':
                        assert pose['shape'] == 'comb' and pose['outward'] < 0, pose
                    stops = []
                    if facing == 'front':
                        # Maintain capture while crossing the same elbow twice.
                        # Sample the cel that was actually drawn after settling.
                        px, py = x + dx, y + dy
                        for n, (tx, ty) in enumerate(seed['path']):
                            for k in range(1, 37):
                                w = (1 - cos(pi*k/36)) * .5
                                assert move(px + (tx-px)*w, py + (ty-py)*w)['part'] == part
                            settled = step(46)
                            miss = dist(settled['target'], (tx, ty))
                            assert miss < 13, (side, n, miss, settled)
                            if n == 1:
                                assert settled['drawn'] == 'easy', settled
                            stops.append(round(miss, 2))
                            px, py = tx, ty
                    if touch:
                        channel.send('Input.dispatchTouchEvent', dict(type='touchEnd', touchPoints=[]))
                    else:
                        page.mouse.up()
                    assert step(150)['shape'] == 'hang'
                    rows.append(dict(touch=touch, side=side, facing=facing,
                                     part=part, errorCssPx=round(error, 2), lateralStopsCssPx=stops))
                duration = page.evaluate("""side=>{
                  const s=avatar.stage;
                  s.settings.hold=false;s.gesture('braid',side);
                  return s.action.duration;
                }""", side)
                # At the old defective release frame the hand pointed backwards.
                pose = step(round(120 * duration * .85))
                assert pose['outward'] < -70 and pose['height'] > 120, pose
                if not touch:
                    page.screenshot(path=out / ('braid-release-' + near + '.png'))
                for name, hand in [('wave', 'open'), ('thumb', 'thumb'), ('promise', 'promise')]:
                    page.evaluate("""([name,side])=>{
                      const s=avatar.stage;
                      s.stopGesture();advanceArm(184,side);
                      s.settings.hold=true;s.gesture(name,side);
                    }""", [name, side])
                    sign = step(244)
                    assert sign['shape'] == hand and sign['palm'] < -195, (side, sign)
                    assert sign['yaw'] == (90 if side == 'L' else -90), sign
                    if not touch and name == 'wave':
                        page.screenshot(path=out / ('wave-' + near + '.png'))
            # Replaying the link by hand and adjusting speed must not
            # copy a one-off choice into the user's saved preferences.
            page.evaluate("""()=>{
              const stage=avatar.stage;
              stage.stopGesture();
              const speed=document.getElementById('daily-tempo');
              speed.value='110';speed.dispatchEvent(new Event('input'));
              document.querySelector('#daily-list [data-gesture=braid]').click();
            }""")
            assert page.evaluate(preference) == [requested, requested, saved, requested]
            for selected in (saved, requested):
                page.locator('#stage-actions [data-side=' + selected + ']').evaluate('b=>b.click()')
                assert page.evaluate(preference) == [selected]*4
            assert not page.audit, page.audit
        finally:
            page.close()
    return rows
