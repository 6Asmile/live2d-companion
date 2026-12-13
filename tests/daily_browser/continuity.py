"""Pixel continuity at a fixed ankle, independent of easing or camera motion.
Use a deterministic 60-step yaw sweep, plus flexion and push-off. Compare
the integrated absolute change of alpha with the area of the previous shoe.
The WebGL program, garment ordering, texture lookup and deformation are live.
"""
from base64 import b64decode
from preview import launch
import ink_probe

SWEEP=r"""([set,side,n,plane])=>{
  const v=avatar,s=v.stage,src=v.canvas;
  v.autoFit=v.autoHand=false;
  s.settings.idle=false;s.quiet=true;
  s.equip(set==='practice'?'sport':set,false);s.baseOnly=set==='practice';
  s.locomotion.reset();s.stopGesture();
  let st;
  for(let i=0;i<55;i++)st=v.updateSimulation(1/60);
  const foot=s.legs.sides[side==='L'?0:1],sign=foot.sign;
  const w=288,h=254,z=.82;
  const cx=foot.world[0]+sign*47,cy=foot.world[1]+73;
  const cam={zoom:1536*z/src.height,x:(512-cx)*z/src.height,y:(cy-768)*z/src.height};
  Object.assign(v.cam,cam);Object.assign(v.camTarget,cam);
"""+ink_probe.PICK+r"""
  const old=s.order;
  let active;
  const cv=document.createElement('canvas');cv.width=w;cv.height=h;
  const g=cv.getContext('2d',{willReadFrequently:true});
  const strip=document.createElement('canvas');strip.width=w*7;strip.height=h;
  const q=strip.getContext('2d');
  q.fillStyle='#25212d';q.fillRect(0,0,w*7,h);
  const deltas=[],color=[],centers=[],fringes=[];
  let folds=0,minimum=Infinity;
  let prev=null,area=0,min=1e6,peak=0,glError=0,clip=0;
  s.order=function(...args){
    active=old.apply(this,args).find(l=>l.side===side&&l.role==='shoe');
    return [active];
  };
  try{
    for(let i=0;i<=n;i++){
      const f=i/n;
      foot.yaw=plane==='yaw'?f:.65;
      foot.tip=plane==='yaw'?0:(2*f-1);
      foot.heelLift=Math.max(0,foot.tip)*39;
      v.render(st);glError+=v.gl.getError();
      g.clearRect(0,0,w,h);
      g.drawImage(src,Math.floor((src.width-w)/2),Math.floor((src.height-h)/2),w,h,0,0,w,h);
      if(i%(n/6)===0)q.drawImage(cv,w*(i/(n/6)),0);
      const data=g.getImageData(0,0,w,h).data;
      if((i%3)===0)probe(active,data,i);
      let a=0,d=0,x=0,col=0,semi=0;
      const {cols,rows,deformedPos:points}=active.mesh;
      const areaTri=(k,j,r)=>sign*((points[j]-points[k])*(points[r+1]-points[k+1])-(points[r]-points[k])*(points[j+1]-points[k+1]))*1024*1536;
      for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){
       const k=2*((cols+1)*r+c),h=(cols+1)*2;
       const f=Math.min(areaTri(k,k+2,k+h),areaTri(k+h+2,k+h,k+2));
       if(f<=0)folds++;
       minimum=Math.min(f,minimum);
      }
      for(let k=0;k<w*h;k++){
        const j=k*4,l=data[j+3];a+=l;semi+=l>40&&l<215?1:0;x+=l*(k%w);
        if(l>75&&(k%w===0||k%w===w-1||k<w||k>w*(h-1)))clip++;
        if(prev){
          d+=Math.abs(l-prev[j+3]);
          col+=Math.abs(l*data[j]-prev[j+3]*prev[j])/255;
        }
      }
      if(prev){deltas.push(d/area);color.push(col/area);}
      // Relative area of translucent edges, including the soft sock cuff.
      fringes.push(semi*255/a);
      prev=data;area=a;min=Math.min(min,area/255);
      centers.push(x/area);peak=Math.max(peak,area/255);
    }
  } finally {s.order=old;}
  return {set,side,plane,n,hits,glError,clip,areaMin:min,areaMax:peak,
    maxJump:Math.max(...centers.slice(1).map((x,i)=>Math.abs(x-centers[i]))),
    folds,minimum,fringePeak:Math.max(...fringes),
    alphaPeak:Math.max(...deltas),intensityPeak:Math.max(...color),
    deltas,strip:strip.toDataURL()};
}"""

def collect(browser,port,folder,prefix='',check=True):
    p=launch(browser,1210,863,lock=True,port=port)
    rows=[]
    try:
        for style in ('knight','sport','sailor','practice','amber','iris','pearl'):
            for side in ('R','L'):
                for plane in (('yaw','pitch') if style in ('knight','amber','iris','pearl') else ('yaw',)):
                    data=p.evaluate(SWEEP,[style,side,60,plane])
                    strip=data.pop('strip')
                    if side=='R':
                        (folder/f'{prefix}{style}-{plane}.png').write_bytes(b64decode(strip.split(',')[-1]))
                    data.pop('deltas')
                    if check:
                        ink_probe.verify(data['hits'])
                        assert not data['clip'] and not data['glError'] and data['areaMin']>3000,data
                        assert data['folds']==0 and data['minimum']>.1,data
                        assert data['fringePeak']<(.17 if style=='practice' else .075),data
                        assert data['alphaPeak']<.065 and data['maxJump']<4.8,data
                    rows.append(data)
        if check:assert not p.audit,p.audit
        return rows
    finally:
        p.close()

