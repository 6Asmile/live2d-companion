"""Drive both side views and check the visible floor in the existing daily viewer."""
from preview import launch, shot


SETUP = """()=>{
  const v=avatar,s=v.stage;
  window.originalStage=s;
  s.settings.idle=false;
  v.toggles.dragFollow=false;
  v.toggles.autoBlink=false;
  document.querySelector('#fps-display').style.display='none';
  window.stepPose=(count=1)=>{
    let st;
    for(let n=0;n<count;n++)st=v.updateSimulation(1/60);
    v.render(st);
    const active=s.drawList.filter(l=>l.visible&&l.opacity>.008);
    for(const l of active){
      const {cols,rows,deformedPos:p}=l.mesh;
      if(!p.every(Number.isFinite))throw Error('bad vertex '+l.id);
      if(!l.profile&&!['head_base','front_hair','back_hair','eye_lash','eye_sclera','eye_iris','mouth_open',
                         'mouth_closed','eyebrows'].includes(l.deformType))continue;
      const stride=(cols+1)*2;
      const det=(a,b,c)=>(p[b]-p[a])*(p[c+1]-p[a+1])-(p[c]-p[a])*(p[b+1]-p[a+1]);
      for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
        const k=j*stride+2*i;
        if(det(k,k+2,k+stride)<=0||det(k+stride+2,k+stride,k+2)<=0)
          throw Error('inverted profile triangle '+[l.id,s.stance.yaw,i,j].join(','));
      }
    }
    if(v.gl.getError())throw Error('WebGL failed');
    window.lastStep=st;
    return {ids:active.map(l=>l.id),direction:s.stance.aim,yaw:s.stance.yaw,
      action:s.action?.name,stage:v.stage===originalStage,gear:s.outfit};
  };
  // The stencil or the bangs can hide an iris even if its layer has
  // full opacity. Compare the *painted* pixels with and without that
  // iris at the same instant, without changing the pose between draws.
  window.turnSamples=(count=100)=>{
    const values=[],src=v.canvas,patch=document.createElement('canvas');
    patch.width=patch.height=158;
    const c=patch.getContext('2d',{willReadFrequently:true});
    function painted(l){
      const b=l.bounds,z=src.height*v.cam.zoom;
      const x=src.width*.5+(v.charPos.x+v.cam.x)*src.height+(b[0]+b[2]-1)*z/3+s.shift[0]*z/1536;
      const y=src.height*.5-(v.charPos.y+v.cam.y)*src.height+(b[1]+b[3]-1)*z/2+s.shift[1]*z/1536;
      const read=()=>{
        c.clearRect(0,0,158,158);c.drawImage(src,Math.floor(79-x),Math.floor(79-y));
        return c.getImageData(0,0,158,158).data;
      };
      const original=read();
      l.visible=false;
      try{
        v.render(lastStep);
        const background=read();let pixels=0;
        for(let i=0;i<original.length;i+=4){
          if(Math.abs(original[i]-background[i])+Math.abs(original[i+1]-background[i+1])+
             Math.abs(original[i+2]-background[i+2])>66)pixels++;
        }
        return pixels;
      }finally{l.visible=true;v.render(lastStep)}
    }
    for(let i=0;i<count;i++){
      const {yaw}=stepPose();
      const chest=s.stance.chest*180/Math.PI,hip=s.stance.hip*180/Math.PI;
      if(Math.abs(yaw-chest)>51.01)throw Error('unshared turn '+[yaw,chest]);
      const frame={yaw,chest,hip};
      if(Math.abs(yaw)>=46&&Math.abs(yaw)<=55.5){
        const far=yaw<0?'left':'right';
        frame.pixels=painted(s.drawList.find(l=>l.id==='eye_'+far+'_iris'));
        if(frame.pixels<18)throw Error('premature occlusion '+JSON.stringify(frame));
        if(Math.abs(yaw)===55){
          frame.nearPixels=painted(s.drawList.find(l=>l.id==='eye_'+(yaw<0?'right':'left')+'_iris'));
          if(frame.nearPixels<=frame.pixels)throw Error('eye depth '+JSON.stringify(frame));
        }
      }
      values.push(frame);
    }
    return values;
  };
  // Sample the actual deformed triangle, then ask the regular picker to
  // identify its opaque ink. Both UV directions must work.
  window.pickSide=(part)=>{
    const l=s.byId['profile_'+part],a=v.canvas.getBoundingClientRect();
    const z=a.height*v.cam.zoom/1536;
    const [u,t,r,b]=l.boundsOnSheet;
    const [x,y]=part==='cheek'?[189,439]:[271,641];
    const f=(x-u)/(r-u);
    const [px,py]=DailyPerformance.follow(l,(l.flipProfile?1-f:f)*1024,(y-t)/(b-t)*1536,[]);
    const hit=v.pickContact(px/1024,py/1536);
    return {layer:hit?.layerId,part:hit?.part,side:hit?.side,
      x:a.left+a.width/2+(v.charPos.x+v.cam.x)*a.height+(px+s.shift[0]-512)*z,
      y:a.top+a.height/2-(v.charPos.y+v.cam.y)*a.height+(py+s.shift[1]-768)*z};
  };
  window.inspectGround=()=>{
    const img=document.querySelector('#daily-environment img:last-child').getBoundingClientRect();
    const box=v.canvas.getBoundingClientRect(),ground=document.querySelector('#daily-ground');
    const dst=ground.getBoundingClientRect(),g=ground.getContext('2d');
    const z=box.height*v.cam.zoom/1536;
    const coords=s.legs.sides.map(l=>{
      const x=box.left+box.width/2+(l.world[0]-512)*z+box.height*(v.cam.x+v.charPos.x);
      const y=box.top+box.height/2+(l.floor-768)*z-box.height*(v.cam.y+v.charPos.y);
      const alpha=g.getImageData((x-dst.left)*ground.width/dst.width,(y-dst.top)*ground.height/dst.height,1,1).data[3];
      return {u:(x-img.left)/img.width,v:(y-img.top)/img.height,alpha,x,y};
    });
    return {coords,ready:dst.width>0&&dst.height>0&&!ground.hidden,room:s.performance.scene};
  };
}"""


def check(browser, out):
    page = launch(browser, 1366, 846, lock=True,
                  query='scene=conservatory&look=knight&view=portrait&panel=lighting&focus=1&facing=profile-left')
    page.set_default_timeout(10000)
    photos, floors, oblique = [], [], []
    try:
        page.evaluate(SETUP)
        page.wait_for_function("document.querySelector('#app').dataset.environment==='conservatory'")
        assert page.evaluate("avatar.cameraMode==='portrait' && avatar.stage.outfit==='knight'")
        click = lambda name: page.locator('#daily-lighting [data-facing='+name+']').click()
        for facing, sign, side, eye, far in [('profile-left', -1, 'R', 'right', 'left'),
                                             ('profile-right', 1, 'L', 'left', 'right')]:
            if sign == 1:
                click(facing)
                turning = page.evaluate('turnSamples()')
                yaw = [frame['yaw'] for frame in turning]
                assert yaw == sorted(yaw) and any(abs(n) < 7 for n in yaw), yaw
                for direction in [-1, 1]:
                    assert any(row['yaw'] * direction > 48 and row.get('pixels', 0) >= 18 for row in turning)
            frame = page.evaluate('stepPose(120)')
            assert frame['stage'] and frame['direction'] == facing and frame['yaw'] == sign * 90, frame
            visible = set(frame['ids'])
            assert {'profile_cap', 'profile_cheek', 'profile_tail', 'profile_lock', 'profile_nape',
                    'eye_'+eye+'_iris', 'mouth_closed'} <= visible, visible
            assert frame['ids'].index('profile_nape') < frame['ids'].index('neck') < frame['ids'].index('profile_cap')
            assert not {'head_base', 'front_hair', 'brow_'+far, 'eye_'+far+'_iris'} & visible, visible
            assert page.locator('[data-facing='+facing+'][aria-pressed=true]').count() == 2
            shot(page, facing)
            photos.append(facing)
            for part in ['cheek', 'lock']:
                hit = page.evaluate('name=>pickSide(name)', part)
                assert hit.get('layer') == 'profile_'+part and hit['side'] == side, (facing, part, hit)
                page.mouse.click(hit['x'], hit['y'])
                event = page.evaluate('stepPose(6)')
                assert event.get('action') == ('smile' if part == 'cheek' else 'braid'), (hit, event)
                assert page.evaluate('stepPose(260).yaw') == sign * 90
            cheek = page.evaluate("pickSide('cheek')")
            page.mouse.move(cheek['x'], cheek['y'])
            page.mouse.down()
            page.evaluate('stepPose(6)')
            assert page.evaluate("avatar.stage.pressure.active?.displacement>0")
            page.mouse.move(cheek['x'], cheek['y']-87, steps=5)
            nod = page.evaluate("()=>[stepPose(29).yaw,avatar.params.faceY]")
            assert nod[0] == sign * 90 and nod[1] > 2, nod
            page.mouse.move(cheek['x']-sign*98, cheek['y']-40, steps=6)
            turn = page.evaluate('stepPose(36).yaw')
            assert 38 < sign*turn < 80, turn
            page.mouse.up()
            assert page.evaluate('stepPose(120).yaw') == sign * 90
            closed = page.evaluate("""()=>{
              for(const [key,value] of Object.entries({eyeL:0,eyeR:0,mouth:.78})){
                const control=document.getElementById('param-'+key);
                control.value=value;control.dispatchEvent(new Event('input',{bubbles:true}));
              }
              return stepPose(12);
            }""")
            assert 'eye_'+eye+'_closed' in closed['ids'] and 'eye_'+eye+'_iris' not in closed['ids']
            assert 'mouth_a' in closed['ids'] and 'mouth_closed' not in closed['ids'], closed
            shot(page, facing+'-closed')
            for vowel in ['o','e','a']:
                shapes = page.evaluate("""vowel=>{
                  const control=document.getElementById('vowel');
                  control.value=vowel;control.dispatchEvent(new Event('change'));
                  return stepPose(4).ids.filter(id=>id.startsWith('mouth_'));
                }""", vowel)
                assert shapes == ['mouth_'+vowel], shapes
            page.evaluate("""()=>{
              for(const k of ['eyeL','eyeR','mouth'])avatar.manualOverride.delete(k);
              stepPose(65);
            }""")
        for side, sign in [('left', -1), ('right', 1)]:
            facing = 'oblique-'+side
            click(facing)
            frame = page.evaluate('stepPose(120)')
            assert frame['stage'] and frame['direction'] == facing and frame['yaw'] == sign * 55, frame
            assert page.locator('[data-facing='+facing+'][aria-pressed=true]').count() == 2
            assert page.evaluate("avatar.cameraMode==='portrait'")
            row = page.evaluate('turnSamples(1)[0]')
            assert 33 < row['chest'] * sign < 42 and 13 < row['hip'] * sign < 20, row
            oblique.append(row)
            shot(page, facing)
            photos.append(facing)
        click('profile-right')
        assert page.evaluate('stepPose(120).yaw') == 90
        page.evaluate("avatar.stage.gesture('salute','L')")
        salute = page.evaluate('stepPose(70)')
        assert salute.get('action') == 'salute' and salute['yaw'] == 27
        assert page.evaluate('stepPose(176).yaw') == 90
        page.evaluate("""()=>{
            const x=document.querySelector('#param-faceX');
            x.value='-4';x.dispatchEvent(new Event('input',{bubbles:true}));
        }""")
        assert page.evaluate("stepPose(120).yaw===0 && avatar.params.faceX===-4")
        click('front')
        neutral = page.evaluate('stepPose(120)')
        assert neutral['yaw'] == 0 and 'profile_cap' not in neutral['ids']
        page.locator('#to-daily-body').click()
        page.locator('#daily-actions [data-facing=oblique-left]').click()
        assert page.evaluate('stepPose(120).yaw') == -55
        page.locator('[data-cue=turn]').click()
        demo = page.evaluate("""()=>{
          const s=avatar.stage,values=[];
          for(let i=0;i<32;i++){
            const pose=stepPose(15);
            if(!pose.stage || pose.direction!=='oblique-left')throw Error('saved direction lost');
            values.push(pose.yaw);
          }
          return values;
        }""")
        assert {-90, -55, 55, 90} <= set(demo) and demo[-1] == -55, demo
        page.locator('#daily-actions [data-facing=front]').click()
        assert page.evaluate('stepPose(120).yaw') == 0
        page.locator('[data-page=lighting]').click()
        page.locator('[data-scene=classroom]').click()
        page.wait_for_function("document.querySelector('#app').dataset.environment==='classroom'")
        page.evaluate("avatar.stage.equip('celeste',false)")
        for w, h, focus in [(1280, 770, True), (1280, 770, False), (1580, 660, True), (390, 844, True)]:
            page.set_viewport_size(dict(width=w, height=h))
            page.evaluate('on=>DailyView.focus(on)', focus)
            page.wait_for_timeout(490)
            data = page.evaluate("""()=>{
              avatar.applyCameraMode('full',true);stepPose(90);return inspectGround();
            }""")
            assert data['ready'] and data['room'] == 'classroom', data
            a, b = data['coords']
            assert abs((a['u']+b['u'])/2-.315) < .014 and abs(a['v']-.902) < .04, data
            assert min(a['alpha'], b['alpha']) > 55, data
            assert 0 < a['x'] < b['x'] < w and 0 < a['y'] < h-46, data
            if w == 1280 and focus:
                # The canvas has no hit target over the desk itself. The
                # aisle and gaps under the desks must still pass events.
                hits = page.evaluate("""()=>{
                  const r=document.querySelector('#daily-environment img:last-child').getBoundingClientRect();
                  return [[405,571],[320,576],[559,557],[320,540],[281,663]].map(([x,y])=>
                    document.elementFromPoint(r.left+x*r.width/1280,r.top+y*r.height/720)===avatar.canvas);
                }""")
                assert hits == [True, False, False, True, True], hits
            shot(page, 'floor-'+str(w)+('-focus' if focus else '-chat'))
            floors.append(data)
        assert page.evaluate("""()=>{
          const v=avatar,d=document.querySelector('#daily-ground');
          const check=()=>{stepPose(4);return d.hidden};
          v.stage.hiddenParts.add('shadow_L');const layer=check();
          v.stage.hiddenParts.clear();
          v.stage.performance.light='normal';const map=check();v.stage.performance.light='dusk';
          v.applyCameraMode('feet',true);const feet=!check()&&getComputedStyle(v.canvas).clipPath==='none';
          v.applyCameraMode('portrait',true);const close=check();
          v.applyCameraMode('full',true);stepPose(6);
          const bg=document.getElementById('btn-bg');bg.click();bg.click();
          const chroma=check()&&v.bgMode===2&&getComputedStyle(v.canvas).clipPath==='none';
          return layer&&map&&chroma&&feet&&close&&v.stage===originalStage;
        }""")
        assert not page.audit, page.audit
    finally:
        page.close()
    return {'photos': photos, 'floors': floors, 'turning': turning, 'oblique': oblique,
            'demo': demo, 'phone': phone(browser)}


def phone(browser):
    page = launch(browser, 390, 844, touch=True, lock=True,
                  query='scene=atelier&look=celeste&view=portrait&panel=lighting&focus=1&facing=profile-left')
    frames = []
    try:
        page.evaluate(SETUP)
        for width, height, direction in [(390, 844, -1), (320, 648, 1)]:
            if direction > 0:
                page.set_viewport_size(dict(width=width, height=height))
                page.locator('#open-acts').tap()
                page.locator('#daily-lighting [data-facing=profile-right]').tap()
            assert page.locator('#daily-drawer').is_hidden()
            page.wait_for_timeout(380)
            for pitch in [0, 26, -23]:
                result = page.evaluate("""pitch=>{
                  const v=avatar,s=v.stage;
                  v.params.faceY=pitch;v.manualOverride.add('faceY');
                  const pose=stepPose(120);
                  const h=v.canvas.clientHeight,w=v.frameWidth,z=h*v.cam.zoom/1536;
                  const point=k=>w/2+(k*1024-512+s.shift[0])*z+(v.cam.x-v.frameShift)*h;
                  const b=s.byId.profile_tail.bounds;
                  return {yaw:pose.yaw,left:point(b[0]),right:point(b[2]),width:w,pitch};
                }""", pitch)
                assert result['yaw'] == direction * 90 and result['width'] <= width+1
                assert 0 <= result['left'] < result['right'] <= result['width'], result
                frames.append(result)
                if pitch == 0:
                    shot(page, 'profile-mobile-'+str(width))
            page.locator('#open-acts').tap()
            name = 'oblique-left' if direction < 0 else 'oblique-right'
            button = page.locator('#daily-lighting [data-facing='+name+']')
            assert button.evaluate('el=>el.scrollWidth<=el.clientWidth')
            button.tap()
            assert page.locator('#daily-drawer').is_hidden()
            assert page.evaluate('stepPose(120).yaw') == direction * 55
        # Replaying from the compact drawer should use the entire portrait.
        # Reopening it mid-turn must let a new facing take over immediately.
        page.locator('#open-acts').tap()
        page.locator('[data-page=actions]').tap()
        page.locator('[data-group=body]').tap()
        page.locator('[data-cue=turn]').tap()
        assert page.locator('#daily-drawer').is_hidden()
        assert page.evaluate('stepPose(113).yaw') == 90
        page.locator('#open-acts').tap()
        page.locator('#daily-actions [data-facing=oblique-left]').tap()
        assert page.locator('#daily-drawer').is_hidden()
        assert page.evaluate('!avatar.stage.performance.cue && stepPose(120).yaw===-55')
        assert not page.audit, page.audit
    finally:
        page.close()
    return frames
