"""Image-space checks on real WebGL frames. Only the local viewer is loaded.
Run via scripts/check_daily.py --only surfaces. Each material uses the actual
alpha masks and bone transforms. No camera or model calls are made.
"""
from base64 import b64decode
import json
from preview import launch

# Walk the four-connected components after discarding dim cast shadows.
# Ignore isolated highlights below 18 pixels on this resolution.
COVERAGE = r"""()=>{
 const v=window.avatar,src=v.canvas,s=v.stage,cv=document.createElement('canvas');
 const w=608,h=710,z=.258;
 cv.width=w;cv.height=h;
 const g=cv.getContext('2d',{willReadFrequently:true,alpha:true});
 const fg=new Uint8Array(w*h),q=new Int32Array(w*h);
 function check(){
   const pixels=g.getImageData(0,0,w,h).data;
   let total=0;let outside=0;
   for(let i=0;i<fg.length;i++){
     fg[i]=pixels[4*i+3]>=176?1:0;total+=fg[i];
     if(fg[i]&&(i<2*w||i>(h-2)*w||i%w<2||i%w>w-3))outside++;
   }
   const areas=[];
   for(let i=1;i<fg.length-1;i++)if(fg[i]){
     let x1=w,y1=h,x2=0,y2=0;
     let head=0,tail=1;q[0]=i;fg[i]=0;
     while(head<tail){
       const p=q[head++],x=p%w,y=Math.floor(p/w);
       if(x<x1)x1=x;if(x>x2)x2=x;if(y<y1)y1=y;if(y>y2)y2=y;
       if(fg[p+1]){fg[p+1]=0;q[tail++]=p+1;}
       if(fg[p-1]){fg[p-1]=0;q[tail++]=p-1;}
       if(fg[p+w]){fg[p+w]=0;q[tail++]=p+w;}
       if(fg[p-w]){fg[p-w]=0;q[tail++]=p-w;}
     }
     if(tail>17)areas.push([tail,x1,y1,x2,y2]);
   }
   return {total,areas:areas.sort((a,b)=>b[0]-a[0]),outside};
 }
 window.batch=([gear,mlist,sel,n,training])=>{
   s.equip(gear,false);v.autoFit=v.autoHand=false;
   s.baseOnly=!!training;s.fitCheck=training==='calibration';s.settings.idle=false;s.quiet=false;s.settings.hold=false;s.settings.tempo=1;
   s.settings.side=sel;
   let min=1e10,max=0,indices=[],worstCount=0,worst=null,gl=0,total=0;
   for(const name of mlist){
     s.stopGesture();s.locomotion.reset();s.gesture(name,sel);
     const time=s.action.duration,step=time/n/6;
     for(let i=0;i<n;i++){
       let st;
       for(let k=0;k<6;k++)st=v.updateSimulation(step);
       const cam={zoom:1536*z/src.height,x:0,y:(1330-768)*z/src.height};
       Object.assign(v.cam,cam);Object.assign(v.camTarget,cam);
       v.render(st);gl+=v.gl.getError();
       g.clearRect(0,0,w,h);
       g.drawImage(src,Math.floor((src.width-w)/2),Math.floor((src.height-h)/2),w,h,0,0,w,h);
       const frame=check();total++;
       if(frame.total<min)min=frame.total;if(frame.total>max)max=frame.total;
       if(frame.areas.length!==1||frame.outside){
         indices.push([name,i,frame.areas.slice(1),frame.outside]);
         const size=frame.areas[1]?.[0]||frame.outside||1;
         if(size>worstCount){worstCount=size;worst=[name,i,cv.toDataURL()];}
       }
     }
   }
   return {min,max,indices,worst,total,gl};
 };
 return [src.width,src.height,Object.keys(DailyMotion.catalog)];
}"""

# Make the fully covered foot invisible without touching its clothing.
# Any strong change in the red channel means the foot showed through.
FOOTWEAR = r"""()=>{
 const v=avatar,s=v.stage,src=v.canvas;
 const cv=document.createElement('canvas');cv.width=508;cv.height=400;
 const g=cv.getContext('2d',{alpha:true,willReadFrequently:true});
 const w=cv.width,h=cv.height;
 const z=.50;
 function capture(st){
  v.render(st);g.clearRect(0,0,w,h);
  g.drawImage(src,Math.floor((src.width-w)/2),Math.floor((src.height-h)/2),w,h,0,0,w,h);
  return g.getImageData(0,0,w,h);
 }
 window.shoes=([style,sock,count,side])=>{
  s.equip(style==='practice'?'sport':{shoes:style,socks:sock,cape:false},false);
  s.baseOnly=style==='practice';
  s.settings.idle=false;s.quiet=false;s.settings.hold=false;s.settings.tempo=1;s.settings.side=side;
  v.autoFit=v.autoHand=false;
  let frames=0,hits=0,worst=0,sum=0,name='',worstUrl='',maxError=0;
  const cam={zoom:1536*z/src.height,x:0,y:(2230-768)*z/src.height};
  Object.assign(v.cam,cam);Object.assign(v.camTarget,cam);
  const l=s.byId['base_foot_'+side];
  const id=l.id;
  for(const move of ['ankle','walk','heel','knee','step','backstep','forward','tap','shoe']){
    s.stopGesture();s.locomotion.reset();s.gesture(move,side);
    const dt=s.action.duration/count/6;
    for(let j=0;j<count;j++){
      let st;
      for(let k=0;k<6;k++)st=v.updateSimulation(dt);
      const normal=capture(st);
      s.hiddenParts.add(id);
      const alt=capture(st);
      s.hiddenParts.delete(id);
      let bad=0,err=0;
      const a=normal.data,b=alt.data;
      for(let k=0;k<a.length;k+=4){
        const d=Math.abs(a[k]*a[k+3]-b[k]*b[k+3])/255;
        if(d>63){bad++;err+=d;}
      }
      frames++;if(bad>1)hits++;sum+=bad;
      maxError=Math.max(maxError,err);
      if(bad>worst){
        worst=bad;name=move+' '+j;
        g.putImageData(normal,0,0);worstUrl=cv.toDataURL();
      }
    }
  }
  return {style,sock,side,frames,hits,sum,worst,name,worstUrl,maxError};
 };
 return [src.width,src.height];
}"""


def check_silhouettes(browser, out):
    page = launch(browser, 1376, 772, lock=True)
    silhouettes = []
    try:
        w, h, actions = page.evaluate(COVERAGE)
        assert w >= 608 and h >= 710 and len(actions) == 30, (w, h)
        outfits = [
            ('knight', 'knight'), ('sailor', 'sailor'), ('sport', 'sport'), ('training', 'sailor'),
            ('sleeveless', dict(top='sailor', lower='sport', sleeves='bare',
                                shoes='trainer', socks='crew', cape=False, plates=False)),
            ('mixed', dict(top='sport', lower='knight', sleeves='sailor',
                           shoes='loafer', socks='tights', cape=True, plates=True)),
            ('training-mix', dict(top='training', lower='training', sleeves='bare',
                                  shoes='trainer', socks='tights', thigh='tights', knee='plain',
                                  cape=False, plates=False)),
            ('segments', dict(top='sailor', lower='training', sleeves='sailor',
                              shoes='trainer', socks='crew', thigh='knight', knee='knight',
                              cape=False, plates=False)),
            ('calibration', 'sport'), ('amber','amber'), ('iris','iris'), ('pearl','pearl'), ('lilac','lilac'),
            ('satin', 'satin'), ('jade', 'jade'), ('celeste', 'celeste'), ('silk', 'silk')
        ]
        for key, outfit in outfits:
            for side in ('L', 'R'):
                test = page.evaluate('args => batch(args)', [outfit, actions, side, 12, key if key in ('training','calibration') else ''])
                if test['worst']:
                    action, frame, raw = test['worst']
                    test['worst'] = [action, frame]
                    (out/f'gap-{key}-{side}.png').write_bytes(b64decode(raw.split(',')[1]))
                assert not test['gl'] and test['min'] > 30000, (key, side, test['gl'], test['min'])
                silhouettes.append(dict(outfit=key, side=side, **test))
            print('Silhouettes', key, sum(r['total'] for r in silhouettes if r['outfit'] == key), flush=True)
        assert not page.audit, page.audit
    finally:
        page.close()
    (out/'silhouettes.json').write_text(json.dumps(silhouettes, indent=2), encoding='utf-8')
    flags = [(r['outfit'], r['side'], r['worst']) for r in silhouettes if r['indices']]
    assert not flags, flags
    return dict(silhouettes=sum(r['total'] for r in silhouettes), disconnected=len(flags))


def check(browser, out):
    figures = check_silhouettes(browser, out)
    shoes = []
    page = launch(browser, 1336, 710, lock=True)
    try:
        w, h = page.evaluate(FOOTWEAR)
        assert w >= 508 and h >= 400
        for style in ('loafer', 'trainer', 'boot', 'practice', 'mary','butterfly','latte'):
            for sock in (('crew',) if style=='practice' else ('navy', 'crew', 'knight', 'tights','sun','moon','rose')):
                for side in ('L', 'R'):
                    result = page.evaluate('args => shoes(args)', [style, sock, 12, side])
                    png = result.pop('worstUrl')
                    if png:
                        (out/f'foot-{style}-{sock}-{side}.png').write_bytes(b64decode(png.split(',')[1]))
                    shoes.append(result)
            print('Foot coverage', style, sum(r['frames'] for r in shoes if r['style']==style), flush=True)
        assert not page.audit, page.audit
    finally:
        page.close()
    (out/'shoes.json').write_text(json.dumps(shoes, indent=2), encoding='utf-8')
    leaks = [(r['style'], r['sock'], r['side'], r['name']) for r in shoes if r['hits']]
    assert not leaks, leaks
    return dict(**figures, shoeFrames=sum(r['frames'] for r in shoes), footShowsThrough=len(leaks))
