"""Drive both side views and check the visible floor in the existing daily viewer."""
from preview import launch, shot


SETUP = """()=>{
  const v=avatar,s=v.stage;
  window.originalStage=s;
  const profiles=s.extras.filter(l=>l.profile);
  if(profiles.length!==5||profiles.some(l=>l.prepare)||new Set(profiles.map(l=>l.texture)).size!==4)
    throw Error('profile textures are not ready or shared');
  if(profiles.some(l=>l.alphaMap.h!==ProfileViews.tiles[l.profile].rows)||
     new Set(profiles.map(l=>l.alphaMap.alpha.buffer)).size!==1)
    throw Error('profile pick strip failed to load');
  const head=v.layers.find(l=>l.id==='head_base').mesh;
  if(!head.leftBridge?.some(Boolean)||!head.rightBridge?.some(Boolean))
    throw Error('cheek correspondence unavailable at first interaction');
  let cheekPasses=0;
  const deform=v.deformLayer.bind(v);
  v.deformLayer=(l,st)=>{
    if(l.profile==='cheek')cheekPasses++;
    return deform(l,st);
  };
  s.settings.idle=false;
  v.toggles.dragFollow=false;
  v.toggles.autoBlink=false;
  document.querySelector('#fps-display').style.display='none';
  const verifyMeshes=layers=>{
    for(const l of layers){
      const {cols,rows,deformedPos:p}=l.mesh;
      if(!p.every(Number.isFinite))throw Error('bad vertex '+l.id);
      if(!l.profile&&!['head_base','front_hair','back_hair','eye_lash','eye_sclera','eye_iris','mouth_open',
                         'mouth_closed','eyebrows'].includes(l.deformType))continue;
      const stride=(cols+1)*2;
      const det=(a,b,c)=>(p[b]-p[a])*(p[c+1]-p[a+1])-(p[c]-p[a])*(p[b+1]-p[a+1]);
      for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
        const k=j*stride+2*i;
        if(det(k,k+2,k+stride)<=0||det(k+stride+2,k+stride,k+2)<=0)
          throw Error('inverted profile triangle '+[l.id,s.stance.yaw,v.params.faceY,i,j].join(','));
      }
    }
  };
  window.stepPose=(count=1)=>{
    let st;
    for(let n=0;n<count;n++)st=v.updateSimulation(1/60);
    cheekPasses=0;
    v.render(st);
    if(cheekPasses>1)throw Error('recomputed the cheek for shadow and paint');
    DailyPanel.finished();
    const active=s.drawList.filter(l=>l.visible&&l.opacity>.008);
    verifyMeshes(active);
    if(v.gl.getError())throw Error('WebGL failed');
    window.lastStep=st;
    return {ids:active.map(l=>l.id),direction:s.stance.aim,yaw:s.stance.yaw,
      action:s.action?.name,stage:v.stage===originalStage,gear:s.outfit};
  };
  // Paint the same simulation frame using the full shader and a complete
  // lattice for all four source views. No second camera or simulation tick.
  window.comparePaint=()=>{
    const gl=v.gl,fast=v.hairPass;
    if(!v.fastPortrait)throw Error('optimized path inactive');
    const plain=[],stats={max:0,alpha:0,over:0,changed:0,drawn:0,unculled:0};
    const read=()=>{
      v.render(lastStep);
      const frame=new Uint8Array(gl.drawingBufferWidth*gl.drawingBufferHeight*4);
      gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,frame);
      return frame;
    };
    try{
      const a=read();
      gl.bindVertexArray(null);
      for(const l of s.extras.filter(l=>l.profile)){
        const m=l.mesh,{cols,rows,triEbo,triCount}=m,ids=[];
        for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
          const k=y*(cols+1)+x,j=k+cols+1;
          ids.push(k,j,k+1,k+1,j,j+1);
        }
        plain.push({m,triEbo,triCount});
        stats.drawn+=triCount/3;
        if(l.id!=='profile_nape')stats.unculled+=2*cols*rows;
        m.triEbo=gl.createBuffer();m.triCount=ids.length;
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,m.triEbo);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint32Array(ids),gl.STATIC_DRAW);
      }
      v.hairPass=null;
      const b=read();
      for(let i=0;i<b.length;i++){
        const d=Math.abs(a[i]-b[i]);
        stats.max=Math.max(stats.max,d);
        if(i%4===3)stats.alpha=Math.max(stats.alpha,d);
        if(d>2)stats.over++;
        if(d)stats.changed++;
      }
      return stats;
    }finally{
      v.hairPass=fast;
      for(const {m,triEbo,triCount} of plain){
        gl.bindVertexArray(m.vao);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,triEbo);
        gl.deleteBuffer(m.triEbo);
        m.triEbo=triEbo;m.triCount=triCount;
      }
      v.render(lastStep);
      const error=gl.getError();if(error)throw Error('WebGL mismatch in reference comparison '+error);
    }
  };
  // Combining pitch with yaw used to turn a thin strip of the fringe
  // inside out near 57 degrees, just before it left the draw list.
  window.sweepTilt=()=>{
    const layers=v.layers.filter(l=>['front_hair','head_base','back_right','back_left'].includes(l.id));
    if(layers.length!==4)throw Error('missing frontal meshes');
    const tail=s.byId.profile_tail;
    layers.push(s.byId.profile_cap,s.byId.profile_lock,tail);
    const dt=1/120,previous=v.params.faceY,manual=v.manualOverride.has('faceY');
    v.manualOverride.add('faceY');
    let frames=0,pins=0;
    try{
      for(const pitch of [30,-30,16]){
        v.params.faceY=pitch;
        s.stance.face('profile-right');
        for(let i=0;i<260;i++)v.updateSimulation(dt);
        for(const side of ['profile-left','profile-right']){
          s.stance.face(side);
          const overlap=new Set();
          for(let i=0;i<264;i++){
            const st=v.updateSimulation(dt),yaw=s.stance.yaw;
            if(Math.abs(yaw)<27||Math.abs(yaw)>60)continue;
            if(Math.abs(Math.abs(yaw)-57)<1)overlap.add(Math.sign(yaw));
            st.head=HeadRig.pose(v.currentChar,st,v.rigOptions);
            st.sidePose=DailyProfile.pose(s,st);
            for(const l of layers)v.deformLayer(l,st);
            verifyMeshes(layers.filter(l=>l.opacity>.005));
            const p=st.sidePose;
            if(yaw<0&&p.t>.123&&p.t<.176){
              if(!p.backLayer||!tail.opacity)throw Error('missing knot transfer');
              const a=DailyPerformance.follow(p.backLayer,674,355,[]);
              const b=DailyPerformance.follow(...DailyProfile.marker(tail,544,230),[]);
              if(Math.hypot(a[0]-b[0],a[1]-b[1])>1.2)throw Error('detached braid '+[pitch,yaw,a,b]);
              pins++;
            }
            frames++;
          }
          if(overlap.size!==2)throw Error('missed fringe transition at '+pitch);
        }
      }
    }finally{
      v.params.faceY=previous;
      if(!manual)v.manualOverride.delete('faceY');
      s.stance.face('front');
      stepPose(195);
    }
    if(pins<12)throw Error('missed knot transitions');
    return frames;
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
    return {coords,band:dst.height/box.height,ready:dst.width>0&&dst.height>0&&!ground.hidden,room:s.performance.scene};
  };
}"""


def check(browser, out):
    page = launch(browser, 1366, 846, lock=True,
                  query='scene=conservatory&look=knight&view=portrait&panel=lighting&focus=1&facing=profile-left')
    page.set_default_timeout(10000)
    photos, floors, oblique, paint = [], [], [], []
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
            assert page.evaluate("avatar.lipEdge.length === 17 && avatar.lipEdge.every(Number.isFinite)")
            paint.append(page.evaluate("comparePaint()"))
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
            paint.append(page.evaluate("comparePaint()"))
            shot(page, facing)
            photos.append(facing)
        for result in paint:
            assert result['alpha'] <= 1 and result['max'] <= 6 and result['over'] < 40, result
            assert 0 < result['drawn'] < result['unculled'], result
        click('profile-right')
        assert page.evaluate('stepPose(120).yaw') == 90
        page.evaluate("avatar.stage.gesture('salute','L')")
        salute = page.evaluate('stepPose(70)')
        assert salute.get('action') == 'salute' and salute['yaw'] == 90
        assert page.evaluate('avatar.stage.arms.L.templeDistance < 12')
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
          for(let i=0;i<80;i++){
            const pose=stepPose(6);
            if(!pose.stage || pose.direction!=='oblique-left')throw Error('saved direction lost');
            values.push(pose.yaw);
          }
          return values;
        }""")
        assert {-90, 90} <= set(demo) and demo[-1] == -55, demo
        crossing = demo[demo.index(-90):demo.index(90)]
        assert crossing == sorted(crossing) and all(
            not 42 < abs(a) < 64 or b-a > 4 for a, b in zip(crossing, crossing[1:])), crossing
        page.locator('#daily-actions [data-facing=front]').click()
        assert page.evaluate('stepPose(120).yaw') == 0
        # A cheek drag pauses the route. The next leg of the sweep starts
        # from the actual release pose, even after a long press.
        page.locator('[data-cue=turn]').click()
        assert page.evaluate('stepPose(80).yaw') == -90
        point = page.evaluate("pickSide('cheek')")
        page.mouse.move(point['x'], point['y'])
        page.mouse.down()
        page.mouse.move(point['x']+98, point['y']-9, steps=6)
        assert -82 < page.evaluate('stepPose(160).yaw') < -30
        assert page.evaluate("avatar.stage.performance.cue?.route[0]==='profile-left'")
        page.mouse.up()
        assert page.evaluate("stepPose(120); avatar.stage.performance.cue?.route[0]==='profile-right'")
        page.locator('#end-cue').click()
        assert page.evaluate('stepPose(150).yaw') == 0
        pivot = turn_feet(page)
        tilt_frames = page.evaluate('sweepTilt()')
        assert tilt_frames > 0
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
            assert 0 < data['band'] < .45, data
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
    return {'photos': photos, 'floors': floors, 'turning': turning, 'oblique': oblique, 'paint': paint,
            'demo': demo, 'pivot': pivot, 'tilt_frames': tilt_frames, 'phone': phone(browser)}


def turn_feet(page):
    turns = []
    # A held temple gesture used to win every tick and strand the route
    # at 27 degrees. The turn button owns this transition.
    page.locator('#daily-hold').check()
    page.locator('[data-gesture=braid]').click()
    assert page.evaluate('stepPose(130).action') == 'braid'
    page.locator('#mark-points').click()
    for pinned in (False, True):
        page.locator('#daily-planted').set_checked(pinned)
        page.locator('[data-cue=pivot]').click()
        assert page.evaluate("avatar.cameraMode==='full'")
        results = page.evaluate("""()=>{
          const s=avatar.stage;
          const steps={L:0,R:0};
          const lift={L:0,R:0};
          const start=s.legs.sides.map(l=>l.world[0]);
          const marker=[...document.querySelectorAll('#daily-points text')]
            .find(x=>x.textContent.includes('换步')).parentNode;
          const xs=[];
          let peak=0,frames=0,excursion=0;
          while(s.performance.cue&&frames++<400){
            const pose=stepPose(2);
            DailyPanel.trace(avatar,lastStep);
            if(frames>20&&marker.style.display!=='none')xs.push(+marker.querySelector('circle').getAttribute('cx'));
            const [left,right]=s.legs.sides;
            if(!left.plant&&!right.plant)throw Error('no support');
            for(const [i,l] of s.legs.sides.entries()){
              if(l.lift>0&&!lift[l.id])steps[l.id]++;
              lift[l.id]=l.lift;
              excursion=Math.max(excursion,Math.abs(l.world[0]-start[i]));
            }
            peak=Math.max(peak,Math.abs(pose.yaw));
          }
          const end=stepPose(90);
          return {steps,excursion,peak,frames,end:end.yaw,markers:xs.length,
            travel:Math.max(...xs)-Math.min(...xs),rest:s.legs.sides.every((l,i)=>
            l.plant&&Math.abs(l.world[0]-start[i])<.1)};
        }""")
        assert results['frames'] < 400 and results['peak'] == 90, results
        assert results['rest'] and results['end'] == 0, results
        assert set(results['steps'].values()) == {0 if pinned else 2}, results
        assert (results['excursion'] == 0 if pinned else results['excursion'] > 60), results
        assert results['markers'] > 30 and (pinned or results['travel'] > 10), results
        turns.append(results)
    page.locator('#mark-points').click()
    page.locator('#daily-planted').uncheck()
    # Reverse the order too. A held gesture started after the turn must
    # release the route and clear its button, even with one shoe in flight.
    page.locator('[data-cue=pivot]').click()
    assert -90 < page.evaluate('stepPose(58).yaw') < -40
    page.locator('[data-gesture=braid]').click()
    interrupted = page.evaluate('stepPose(145)')
    assert interrupted.get('action') == 'braid' and interrupted['yaw'] == 0, interrupted
    assert page.evaluate('!avatar.stage.performance.cue && avatar.stage.legs.sides.every(l=>l.plant)')
    assert page.locator('[data-cue=pivot]').get_attribute('aria-pressed') == 'false'
    page.locator('#stop-gesture').click()
    page.locator('#daily-hold').uncheck()
    return turns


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
        arrival = page.evaluate("""()=>{
          let before=avatar.stage.stance.yaw;
          for(let n=1;n<=60;n++){
            const yaw=stepPose().yaw;
            if(yaw<=before)throw Error('stopped on the way to profile '+[n,before,yaw]);
            if(yaw===90)return n;
            before=yaw;
          }
        }""")
        assert 30 <= arrival <= 50, arrival
        assert page.evaluate('0 < stepPose(30).yaw && avatar.stage.stance.yaw < 90')
        page.locator('#open-acts').tap()
        page.locator('#daily-actions [data-facing=oblique-left]').tap()
        assert page.locator('#daily-drawer').is_hidden()
        assert page.evaluate('!avatar.stage.performance.cue && stepPose(120).yaw===-55')
        # Track the entire near-side change of support, including the
        # point of maximum stride, not just each settled side key.
        margin = page.evaluate("""()=>{
          const v=avatar,s=v.stage,h=v.canvas.clientHeight,w=v.frameWidth;
          document.querySelector('[data-cue=turn]').click();
          let margin=w,peak=0;
          for(let n=0;n<420;n+=3){
            const f=stepPose(3),tail=s.byId.profile_tail;
            if(tail.opacity<.06||!f.ids.includes(tail.id))continue;
            const point=x=>w/2+(x*1024-512+s.shift[0])*h*v.cam.zoom/1536+
              (v.cam.x+v.charPos.x-v.frameShift)*h;
            margin=Math.min(margin,point(tail.bounds[0]),w-point(tail.bounds[2]));
            peak=Math.max(peak,Math.abs(s.shift[0]));
          }
          return {margin,peak,done:!s.performance.cue};
        }""")
        assert margin['margin'] > 0 and margin['peak'] > 60 and margin['done'], margin
        assert not page.audit, page.audit
    finally:
        page.close()
    return frames
