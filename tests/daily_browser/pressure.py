"""Press the real WebGL viewer. Compare the same frame with and without the
local deformation. Arm motion, animation time and the camera are identical.
"""
from base64 import b64decode
from inputs import setup
from preview import launch

DIFF = r"""()=> {
  const v=avatar,s=v.stage,src=v.canvas,m=s.pressure;
  let state;
  for(let i=0;i<6;i++)state=v.updateSimulation(1/60);
  const q=m.active;
  if(!q)return {missing:true};
  const w=244,h=210,scale=1.08;
  const cam={...v.cam},target={...v.camTarget};
  const tile=document.createElement('canvas');tile.width=w*2;tile.height=h;
  const g=tile.getContext('2d',{willReadFrequently:true});
  g.fillStyle='#211924';g.fillRect(0,0,w*2,h);
  const frame={zoom:1536*scale/src.height,
    x:(512-q.x-s.shift[0])*scale/src.height,y:(q.y+s.shift[1]-768)*scale/src.height};
  Object.assign(v.cam,frame);Object.assign(v.camTarget,frame);
  const draw=index=>{
    v.render(state);
    g.drawImage(src,Math.round((src.width-w)/2),Math.round((src.height-h)/2),w,h,index*w,0,w,h);
    return g.getImageData(index*w,0,w,h).data;
  };
  try {
    m.active=null;
    const a=draw(0);
    m.active=q;
    const b=draw(1);
    let sum=0,changed=0,peak=0;
    for(let j=0;j<a.length;j+=4){
      const d=Math.max(Math.abs(a[j]-b[j]),Math.abs(a[j+1]-b[j+1]),Math.abs(a[j+2]-b[j+2]));
      sum+=d;peak=Math.max(peak,d);
      if(d>=3)changed++;
    }
    return {layer:q.layer,part:q.source.part,value:q.value,displacement:q.displacement,
            sum,changed,peak,frame:tile.toDataURL(),gl:v.gl.getError()};
  } finally {
    m.active=q;Object.assign(v.cam,cam);Object.assign(v.camTarget,target);
  }
}"""
AFTER = r"""()=>{
  const s=avatar.stage,values=[];
  for(let i=0;i<48;i++){
    const state=avatar.updateSimulation(1/60);
    if(i%6===0)avatar.render(state);
    values.push(s.pressure.active?.value||0);
  }
  return {undershoot:Math.min(...values),max:Math.max(...values),
          rest:!s.pressure.active,seconds:(values.findIndex((v,i)=>i>8&&v===0)+1)/60};
}"""

def check(browser, out):
    page = launch(browser,1760,1050,lock=True)
    results=[]
    try:
        for side in ('L','R'):
            for part in ('cheek','upper','forearm','thigh','shin','armor','waist','belt','shoulder','knee'):
                t=page.evaluate(setup,['sailor',part,side,'full'])
                assert not t.get('miss'),t
                page.mouse.move(t['x'],t['y'])
                page.mouse.down()
                row=page.evaluate(DIFF)
                page.mouse.up()
                assert row.get('part')==part,(part,row.get('part'))
                png=row.pop('frame')
                if side=='R':
                    (out/f'pressure-{part}.png').write_bytes(b64decode(png.split(',')[-1]))
                coast=page.evaluate(AFTER)
                assert row['gl']==0 and row['value']>.65 and .2<row['displacement']<20,row
                assert row['changed']>20 and row['sum']>675,row
                assert -.46<coast['undershoot']<-.005 and coast['rest'],(part,coast)
                results.append(dict(side=side,**row,**coast))
        page.evaluate("avatar.stage.settings.pressure=0")
        t=page.evaluate(setup,['sailor','cheek','R','full'])
        page.mouse.click(t['x'],t['y'])
        assert page.evaluate("ticker(4);!avatar.stage.pressure.active")
        page.evaluate("avatar.stage.settings.pressure=1")
        t=page.evaluate(setup,['sailor','forearm','R','full'])
        page.mouse.click(t['x'],t['y'])
        assert page.evaluate("ticker(4);avatar.stage.pressure.active.value>.45")
        page.evaluate("avatar.stage.equip('iris',false)")
        assert not page.evaluate("avatar.stage.pressure.active")
        assert not page.audit,page.audit
    finally:
        page.close()
    return results
