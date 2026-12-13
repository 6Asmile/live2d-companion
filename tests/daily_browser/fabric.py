"""Compare paired meshes at the same simulation time so idle sway cannot mask a seam defect."""
from preview import launch, shot
from inputs import setup

HEM = """side=>{
  const v=avatar,s=v.stage,st=window.fabricState,sign=side==='L'?-1:1;
  const l=s.byId[st.contact.layerId];
  function compare(layer){
    const {deformedPos,baseUV,cols,rows}=layer.mesh;
    const before=deformedPos.slice();
    s.deform(v.gl,layer,{...st,contact:null});
    let middle=0,waist=0,far=0,rise=0,max=0,minArea=1e6,near=0;
    const scan=2*(cols+1);
    for(let k=0;k<before.length;k+=2){
      const x=baseUV[k]-.5,y=baseUV[k+1];
      const dx=(deformedPos[k]-before[k])*1024,dy=(deformedPos[k+1]-before[k+1])*1536;
      const d=Math.hypot(dx,dy);
      if(Math.abs(x)<.02)middle=Math.max(middle,d);
      if(y<.15)waist=Math.max(waist,d);
      if(sign*x<-.04)far=Math.max(far,d);
      if(sign*x>.13&&y>.75){rise=Math.max(rise,dy);near=Math.max(near,d);}
      max=Math.max(max,d);
      if(x<.499&&y<.999){
        // The left liner has mirrored UVs. Compare both triangles
        // against their own reference winding, including on that side.
        const vx=k+2,vy=k+scan,last=vy+2;
        const cross=(v,a,b,c)=>((v[b]-v[a])*(v[c+1]-v[a+1])-
          (v[b+1]-v[a+1])*(v[c]-v[a]))*1024*1536;
        for(const [a,b,c] of [[k,vx,vy],[last,vy,vx]])
          minArea=Math.min(minArea,cross(before,a,b,c)*Math.sign(cross(deformedPos,a,b,c)));
      }
    }
    s.deform(v.gl,layer,st);
    return {middle,waist,far,rise,max,minArea,near};
  }
  const pressed=compare(l),cover=compare(s.byId.cover),liner=compare(s.byId['liner_leg_'+side]);
  return {part:l.id,pressed,cover,liner,gl:v.gl.getError()};
}"""

LOCK = """side=>{
  const v=avatar,layer=id=>v.layers.find(l=>l.id===id);
  const m=layer('mouth_closed').bounds,l=layer('front_side_'+side),a=l.mesh.deformedPos,sign=side==='L'?-1:1;
  const h=v.hairRig.chains[l.id];
  let gap=1e5,root=0,tip=0;
  for(let i=0;i<a.length;i+=2){
    if(a[i+1]<m[1]-.006||a[i+1]>m[3]+.006)continue;
    gap=Math.min(gap,(a[i]-(sign<0?m[0]:m[2]))*sign*1024);
  }
  for(let k=0;k<h.curve.length;k+=3){
    const d=Math.hypot(h.curve[k]*1024,h.curve[k+1]*1536);
    if(k<=6)root=Math.max(root,d);
    if(k>=h.curve.length-18)tip=Math.max(tip,d);
  }
  return {gap,root,tip,gl:v.gl.getError()};
}"""

def check(browser):
    p=launch(browser,1910,1094,lock=True)
    rows=[]; locks=[]; flounces=[]
    def bind(gear,part,side,training=False):
        script=setup.replace('a.render(st);','window.fabricState=st;a.render(st);')
        if training:script=script.replace('s.settings.idle=false;', 's.baseOnly=true;s.settings.idle=false;')
        point=p.evaluate(script,[gear,part,side,'full'])
        assert point.get('part')==part and point['side']==side, point
        return point

    def move(point,dx,dy):
        p.mouse.move(point['x'],point['y']);p.mouse.down()
        for j in range(1,10):
            p.mouse.move(point['x']+dx*j/9,point['y']+dy*j/9)
            p.evaluate("ticker(2)")
        p.evaluate("ticker(20)")

    try:
        p.evaluate("Object.assign(avatar.stage.settings,{softness:1.50,drag:1.45})")
        for side in ('L','R'):
            sign=-1 if side=='L' else 1
            for training in (False,True):
                point=bind('sport','hem',side,training)
                move(point,-82*sign,-93)
                x=p.evaluate(HEM,side)
                rows.append(dict(side=side,**x))
                shot(p,'shorts-'+x['part']+'-'+side)
                p.mouse.up();p.evaluate("ticker(64)")
                assert p.evaluate("!avatar.contact")
            for style in ('satin','jade'):
                for dx,dy in ((184*sign,-125),(-153*sign,116)):
                    point=bind(style,'hem',side)
                    move(point,dx,dy)
                    result=p.evaluate(HEM,side)
                    drag=result['pressed']
                    assert result['part']==style+'_skirt' and result['gl']==0,result
                    assert drag['minArea']>0 and drag['max']>13, (style,side,drag)
                    assert drag['waist']<1.2 and result['cover']['max']<1,drag
                    p.mouse.up();p.evaluate('ticker(85)')
                    assert p.evaluate('!avatar.contact')
                    flounces.append(dict(style=style,side=side,dx=dx,dy=dy,**drag))
            for angle in (-19,0,19):
                point=bind('sailor','sideHair',side)
                p.evaluate("""x=>{avatar.manualOverride.add('faceX');avatar.params.faceX=x}""",angle)
                # Re-pick on the turned face after it reaches the new pose.
                point=bind('sailor','sideHair',side)
                move(point,-216*sign,-89)
                held=p.evaluate(LOCK,side)
                p.mouse.up();p.evaluate("ticker(108)")
                rest=p.evaluate(LOCK,side)
                p.evaluate("avatar.manualOverride.delete('faceX')")
                locks.append(dict(side=side,angle=angle,held=held,rest=rest))
        print('paired hems',len(rows),'paired side locks',len(locks),flush=True)
        for row in rows:
            x=row['pressed']
            assert not row['gl'] and min(y['minArea'] for y in (x,row['cover'],row['liner']))>0
            assert max(x['waist'],x['far'],x['middle'],row['cover']['max'],row['liner']['max'])<1
            assert 43<x['rise']<=88
        for case in locks:
            x=case['held']
            assert 5<x['gap']<180 and x['tip']>24 and x['root']<1 and not x['gl'],case
            assert case['rest']['tip']<8
        assert not p.audit,p.audit
        # Full view should recover after an accidental vertical stage drag.
        # A deliberate right-button camera move must remain where the user put it.
        pan=[]
        for button in ('left','right'):
            point=p.evaluate(setup,['knight','blank','R','full'])
            x,y=point['x'],point['y']
            p.mouse.move(x,y);p.mouse.down(button=button)
            p.mouse.move(x+118,y+190,steps=12)
            p.evaluate('ticker(40)')
            during=p.evaluate('''()=>{const v=avatar;return [v.charPos.y,v.cam.y,v.canvas.clientHeight,v.charPos.x,v.cam.x]}''')
            p.mouse.up(button=button);p.evaluate('ticker(80)')
            result=p.evaluate('''()=>{
              const v=avatar,s=v.stage,r=v.canvas.getBoundingClientRect(),h=r.height;
              const floor=Math.max(...s.legs.sides.map(l=>l.floor));
              const sole=r.top+h/2+(floor-768)*h*v.cam.zoom/1536-(v.charPos.y+v.cam.y)*h;
              const top=document.querySelector('.view-options').getBoundingClientRect().top;
              return {sole,toolbar:top,clearance:top-sole,viewY:v.cam.y,posY:v.charPos.y,
                x:v.cam.x+v.charPos.x,fit:v.autoFit,gl:v.gl.getError()};
            }''')
            assert abs(result['x']-during[3]-during[4])*during[2]<1.5 and not result['gl'],result
            if button=='left':
                assert result['fit'] and -during[0]*during[2]>150 and result['clearance']>0, (result,during)
            else:
                assert not result['fit'] and abs(result['viewY']-during[1])*during[2]<1.5,(result,during)
            pan.append(dict(button=button,**result))
        assert not p.audit,p.audit
        import silk
        return {'hems':rows,'flounces':flounces,'hair':locks,'pan':pan,'silk':silk.check(browser)}
    finally:
        p.close()

