"""Verify daily controls against the actual shader, rig and pointer routing."""
from preview import launch, shot


def check_spoken_turn(p, click):
    """Follow the bundled voice on the media clock, including a manual stop."""
    p.evaluate("""()=>{
      const v=avatar, clip=v.voice;
      const log=window.spokenTurn={left:0,right:0,open:0,jaw:0,frames:0,invalid:0,done:false};
      function record(){
        if(clip.ended){log.done=true;return;}
        if(!clip.paused){
          const mouth=v.profilePose?.mouth,yaw=v.stage.stance.yaw;
          log.frames++;
          log.jaw=Math.max(log.jaw,v.articulation.jaw);
          if(mouth){
            if(![mouth.open,mouth.gap,mouth.seam].every(Number.isFinite))log.invalid++;
            if(yaw===90)log.right=Math.max(log.right,mouth.open);
            if(yaw===-90)log.left=Math.max(log.left,mouth.open);
            log.open=Math.max(log.open,mouth.open);
          }
        }
        requestAnimationFrame(record);
      }
      clip.addEventListener('playing',record,{once:true});
    }""")
    click('[data-cue=speech]')
    p.wait_for_function('avatar.voice.currentTime>.1 && avatar.articulation.jaw>.07')
    click('#daily-actions [data-facing=profile-right]')
    p.wait_for_function('spokenTurn.right>.1')
    click('#daily-actions [data-facing=profile-left]')
    p.wait_for_function('spokenTurn.left>.1')
    click('#daily-actions [data-facing=front]')
    p.wait_for_function('spokenTurn.done && avatar.articulation.jaw===0 && avatar.stage.stance.yaw===0',
                        timeout=16000)
    result = p.evaluate('window.spokenTurn')
    assert result['invalid'] == 0 and result['open'] > .25 and result['jaw'] > .1, result
    p.evaluate('delete window.spokenTurn')
    click('[data-cue=speech]')
    p.wait_for_function('avatar.voice.currentTime>.1 && avatar.articulation.jaw>.07')
    click('#end-cue')
    assert p.evaluate('avatar.voice.paused && !avatar.voice.currentTime && !avatar.articulation.jaw')
    # Use a real click. Opening a URL cannot start the voiced take.
    cue = '[data-cue=spoken-turn]'
    click('#daily-actions [data-facing=oblique-left]')
    click(cue)
    p.wait_for_function("""()=>{
        const s=avatar.stage,a=s.action;
        return a?.name==='braid' && s.arms[a.side].templeDistance<12 &&
            Math.abs(s.stance.yaw)===90 && avatar.articulation.jaw>.1;
    }""")
    result['comb'] = p.evaluate("""()=>{
      const s=avatar.stage,a=s.action;
      return {side:a.side,yaw:s.stance.yaw,hand:s.arms[a.side].templeDistance,
              target:s.stance.aim,skew:avatar.voice.currentTime-a.t-a.voiceStart};
    }""")
    assert abs(result['comb']['skew']) < .25 and result['comb']['target']=='oblique-left', result
    assert p.locator(cue).get_attribute('aria-pressed') == 'true'
    click(cue)
    p.wait_for_function("avatar.voice.paused && !avatar.stage.action && !avatar.stage.performance.cue && avatar.stage.stance.yaw===-55")
    assert p.locator(cue).get_attribute('aria-pressed') == 'false'
    click('#daily-actions [data-facing=front]')
    return result


def check(browser, out):
    p = launch(browser, 1536, 945)
    try:
        p.set_default_timeout(7000)
        click = lambda sel: p.locator(sel).first.click()
        p.evaluate("""()=>{
          window.refs=[avatar,avatar.canvas,avatar.gl,avatar.stage,document.querySelector('#companion-chat'),location.href];
          document.querySelector('#chat-input').value='draft';
        }""")
        assert p.evaluate("""()=>{
          const s=avatar.stage,layer=s.byId.celeste_top;
          return !!layer.prepare && s.drawList.every(l=>!l.prepare && l.mesh && l.texture);
        }""")
        click('[data-page=clothes]')
        click('[data-outfit=celeste]')
        click('[data-view=bust]')
        p.wait_for_timeout(900)
        assert p.evaluate("""()=>{
          const s=avatar.stage,piece=s.byId.celeste_top;
          return !piece.prepare && !!piece.texture && !!piece.mesh && s.extras.some(l=>l.prepare);
        }""")
        click('[data-page=lighting]')
        p.wait_for_function("Array.from(document.querySelectorAll('[data-lamp] img')).every(x=>x.naturalWidth>0)")
        click('[data-scene=classroom]')
        p.wait_for_function("""document.querySelector('#daily-environment img:last-child')?.naturalWidth===1280 &&
            avatar.stage.performance.scene==='classroom' && avatar.keyShadow<0""")
        assert '晨光' in p.locator('#light-caption').inner_text()
        assert not p.locator('[data-lamp=dusk][aria-pressed=true]').count()
        click('#daily-lighting [data-facing=right]')
        p.wait_for_function('avatar.params.faceX>15')
        shot(p, 'morning')
        click('#daily-lighting [data-facing=front]')
        click('#daily-follow-light')
        x, y = p.evaluate("""()=>{
          const v=avatar,h=v.canvas.getBoundingClientRect();
          return [h.left+v.frameCenter,h.top+h.height*.37];
        }""")
        p.mouse.move(x-135, y)
        p.wait_for_function('avatar.stage.performance.spot.weight>.94 && avatar.keyShadow>0')
        p.mouse.move(x+135, y)
        p.wait_for_function('avatar.stage.performance.spot.x>.08 && avatar.keyShadow<0')
        p.locator('[data-scene=classroom]').hover()
        p.wait_for_function('avatar.stage.performance.spot.weight===0')
        click('#daily-follow-light')
        for lamp in ['original', 'candle', 'dusk', 'moon']:
            click('[data-lamp='+lamp+']')
            p.wait_for_function('name=>avatar.stage.performance.light===name', arg=lamp)
            assert p.locator('#daily-follow-light').is_disabled() == (lamp == 'original')
        shot(p, 'lighting')
        click('[data-detail=surfaces]')
        for mode in ['normal', 'depth', 'material', 'albedo']:
            click('[data-lamp='+mode+']')
            p.wait_for_function('mode=>avatar.stage.performance.light===mode', arg=mode)
        click('#drawer-back')
        assert p.evaluate("avatar.stage.performance.light==='moon'")
        click('#to-daily-body')
        click('#mark-points')
        p.wait_for_function("document.querySelector('#daily-points.marked path')?.getAttribute('d')")
        click('#mark-points')
        spoken = check_spoken_turn(p, click)
        for cue in ['posture', 'volume', 'turn', 'jewels', 'hair', 'light']:
            click('[data-cue='+cue+']')
            if cue != 'light':
                p.wait_for_function('id=>avatar.stage.performance.cue?.id===id', arg=cue)
        click('#end-cue')
        assert p.evaluate("""()=>refs[0]===avatar&&refs[1]===avatar.canvas&&refs[2]===avatar.gl&&
          refs[3]===avatar.stage&&refs[4]===document.querySelector('#companion-chat')&&refs[5]===location.href&&
          document.querySelector('#chat-input').value==='draft'&&avatar.stage.outfit==='celeste'&&
          avatar.cameraMode==='bust'""")
        click('[data-page=clothes]')
        click('[data-outfit=silk]')
        p.wait_for_timeout(500)
        anchor = p.evaluate("""()=>{
          const v=avatar,s=v.stage,h=v.canvas.getBoundingClientRect(),z=h.height*v.cam.zoom/1536;
          const [x,y]=DailyPerformance.follow(s.byId.celeste_bow,512,758,[]);
          return [h.left+h.width*.5+(x-512+s.shift[0])*z+(v.cam.x+v.charPos.x)*h.height,
                  h.top+h.height*.5+(y-768+s.shift[1])*z-(v.cam.y+v.charPos.y)*h.height];
        }""")
        p.mouse.move(*anchor)
        p.mouse.down()
        p.mouse.move(anchor[0]+96, anchor[1]-74, steps=9)
        p.wait_for_function("avatar.stage.performance.rx.x>6", timeout=3000)
        hold = p.evaluate("""()=>[avatar.contact.layerId,avatar.contact.onPanel,
                       avatar.stage.locomotion.base,avatar.stage.performance.rx.x]""")
        p.mouse.up()
        assert hold[1] and abs(hold[2]) < .01, hold
        p.wait_for_function("Math.abs(avatar.stage.performance.rx.x)<.01", timeout=2500)
        # The bow probe uses the sleeveless outfit. Both editions share
        # the camisole, but only the cardigan has the knitted side panels.
        assert p.evaluate("""()=>avatar.stage.outfit==='silk' &&
            !avatar.stage.drawList.some(l=>l.part==='celeste_panels')""")
        # Use identical input state for every single-frame material readback.
        readback = """()=>{
          const v=avatar,s=v.stage,p=s.performance,gl=v.gl;
          const st=v.updateSimulation(.01);
          const img=document.createElement('canvas');img.width=120;img.height=164;
          const ctx=img.getContext('2d',{willReadFrequently:true}),results=[];
          for(const mode of DailyLight.modes){
            p.light=mode;v.render(st);
            ctx.clearRect(0,0,120,164);ctx.drawImage(v.canvas,0,0,120,164);
            const d=ctx.getImageData(0,0,120,164).data;
            let rgb=0,alpha=0;
            for(let j=0;j<d.length;j+=4){
              alpha+=d[j+3];rgb+=d[j]+2*d[j+1]+4*d[j+2];
            }
            results.push([rgb,alpha]);
          }
          p.light='original';
          let nonfinite=0,drift=0;
          for(let i=0;i<90;i++){
            const q=v.updateSimulation(1/60);
            q.faceX=Math.sin(i/14);q.faceY=.45*Math.cos(i/11);q.head=null;v.render(q);
            for(const layer of s.drawList){
              const pts=layer.mesh.deformedPos;
              for(let k=0;k<pts.length;k++)if(!Number.isFinite(pts[k]))nonfinite++;
              if(layer.sewn){
                const base=s.byId.celeste_top.mesh.deformedPos;
                for(let k=0;k<pts.length;k++)drift=Math.max(drift,Math.abs(base[k]-pts[k]));
              }
            }
          }
          return {results,nonfinite,drift,gl:gl.getError()};
        }"""
        silk = p.evaluate(readback)
        click('[data-outfit=celeste]')
        p.wait_for_function("""()=>avatar.stage.outfit==='celeste' &&
            avatar.stage.drawList.filter(l=>l.part==='celeste_panels').length===2""")
        stats = p.evaluate(readback)
        for sample in (silk, stats):
            assert sample['gl']==0 and sample['nonfinite']==0 and sample['drift']<1e-5, sample
            assert len({v[0] for v in sample['results'][:4]})==4
            assert len({v[1] for v in sample['results']})==1
        panels = p.evaluate("""()=>{
          const v=avatar,s=v.stage,p=s.performance;
          let drift=0;
          const q=s.byId,left=q.celeste_panel_L,right=q.celeste_panel_R;
          if(left.texture!==right.texture||left.mesh===right.mesh||
             left.mesh.deformedPos.buffer===right.mesh.deformedPos.buffer)
            throw Error('The two cuts must share ink but keep independent picking buffers');
          const checkTurn=direction=>{
            s.stance.face('profile-'+direction);
            let state;
            for(let i=0;i<153;i++)state=v.updateSimulation(1/60);
            if(s.stance.yaw!==(direction==='left'?-90:90))throw Error('incomplete turn '+direction);
            const far=direction==='left'?left:right,near=far===left?right:left;
            const expected=q.celeste_top;
            for(const lamp of ['original','normal','dusk']){
              p.light=lamp;
              v.render(state);
              const order=s.drawList;
              if(!(order.includes(far)&&order.indexOf(far)<order.indexOf(expected)&&
                   order.indexOf(expected)<order.indexOf(near)))throw Error('cardigan depth');
              for(const layer of [left,right,q.celeste_bow,q.celeste_left,q.celeste_right]){
                const pts=layer.mesh.deformedPos,base=expected.mesh.deformedPos;
                for(let k=0;k<pts.length;k++)drift=Math.max(drift,Math.abs(base[k]-pts[k]));
              }
            }
          };
          checkTurn('left');checkTurn('right');
          return {drift,gl:v.gl.getError()};
        }""")
        assert panels['gl']==0 and panels['drift']<1e-5, panels
        assert not p.audit, p.audit
        return dict(controls=7, classroom=True, cursor=True, hold=hold, frames=180,
                    panels=panels, silk=silk, spoken=spoken, **stats)
    finally:
        p.close()
