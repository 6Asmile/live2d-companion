"""Isolate a rotating hand from torso and sleeve at a fixed wrist.
Check triangle winding, coverage, opacity and pointer registration.
"""
from base64 import b64decode
from preview import launch
import ink_probe

code=r"""([side,keys,n])=>{
 const v=avatar,s=v.stage,src=v.canvas,a=s.arms[side];
 v.autoFit=v.autoHand=false;s.settings.idle=false;s.quiet=true;
 s.equip('sport',false);s.locomotion.reset();s.stopGesture();s.gesture('wave',side);
 let st;
 for(let k=0;k<60;k++)st=v.updateSimulation(1/60);
 const old=s.order,scale=.96,w=224,h=218;
 const cam={zoom:1536*scale/src.height,
   x:(512-(a.W[0]+s.shift[0]))*scale/src.height,
   y:(a.W[1]-82+s.shift[1]-768)*scale/src.height};
 Object.assign(v.cam,cam);Object.assign(v.camTarget,cam);
 a.gamma=Math.PI;a.hand=[a.W[0],a.W[1],1,0,0,1];a.digits.angles.set([.043,-.035,.03,-.049,.048]);a.digits.curls.fill(.035);
 const strip=document.createElement('canvas');strip.width=w*(n+1);strip.height=h*keys.length;
 const g=strip.getContext('2d',{willReadFrequently:true});
"""+ink_probe.PICK+r"""
 const data=[];
 let folds=0, minimum=1e6;
 const triangle=(a,b,c,p)=>((p[b]-p[a])*(p[c+1]-p[a+1])-
         (p[b+1]-p[a+1])*(p[c]-p[a]))*1024*1536;
 let active;
 s.order=function(...args){const hand=old.apply(this,args).find(l=>l.side===side&&l.slot==='hand');active=hand;return [hand]};
 try{
  for(const [y,[from,to]] of keys.entries()){
    let prev=null;
    for(let i=0;i<=n;i++){
     a.view={from,to,t:i/n};a.shape=to;
     v.render(st);
     g.drawImage(src,Math.floor((src.width-w)/2),Math.floor((src.height-h)/2),w,h,i*w,y*h,w,h);
     const {cols,rows,deformedPos:pos}=active.mesh,step=2*(cols+1);
     for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){
       const k=r*step+c*2;
       const area=Math.min(triangle(k,k+2,k+step,pos),triangle(k+2+step,k+step,k+2,pos));
       minimum=Math.min(minimum,area);
       if(area<=0)folds++;
     }
     let diff=0,total=0,trans=0,open=0,clip=0;
     const rgba=g.getImageData(i*w,y*h,w,h).data;
     probe(active,rgba,i);
     for(let j=3;j<rgba.length;j+=4){
       const alpha=rgba[j];
       total+=alpha/255;trans+=alpha>38&&alpha<218?1:0;
       open+=alpha>218?1:0;
       if(prev)diff+=Math.abs(alpha-prev[j])/255;
       let k=j>>2;
       if(alpha>35&&(k%w===0||k%w===(w-1)||k<w||k>=w*(h-1)))clip++;
     }
     prev=rgba;
     data.push({from,to,i,area:Math.round(total),halo:+(trans/total).toFixed(3),delta:+(diff/total).toFixed(3),open,clip});
    }
  }
 }finally{s.order=old;}
 g.globalCompositeOperation='destination-over';g.fillStyle='#201c29';g.fillRect(0,0,strip.width,strip.height);
 return {data,hits,strip:strip.toDataURL(),err:v.gl.getError(),folds,minimum}
}"""

PAIRS = [
    ('hang','drape'), ('hang','easy'), ('hang','hold'), ('drape','pep'),
    ('drape','comb'), ('drape','gather'), ('drape','soft'), ('easy','open'),
    ('easy','offer'), ('drape','flat'), ('hang','pep'), ('comb','hang'),
    ('edge', 'flat'), ('edge', 'hold'), ('hold', 'peace'), ('open', 'peace'),
    ('hold', 'heart'), ('edge', 'soft'), ('flat', 'open'), ('hold', 'thumb'),
    ('hold', 'pinch'), ('edge', 'offer'), ('hold', 'point'), ('soft', 'edge'),
    ('easy','peace'), ('easy','comb'), ('easy','pep'), ('easy','drape'),
    ('comb','pep'), ('comb','open'), ('comb','hold'), ('hang','gather'),
    ('drape','back'), ('drape','hold'), ('hold','promise'), ('hold','ok'),
]

def check(browser, out):
    p=launch(browser,1536,1070,lock=True)
    results=[]
    try:
        for side in ('L','R'):
            frames=12
            sample=p.evaluate(code,[side,PAIRS,frames])
            strip=sample.pop('strip')
            (out/f'hands-{side}.png').write_bytes(b64decode(strip.split(',')[1]))
            data=sample.pop('data')
            peak=max(data,key=lambda x:x['halo'])
            change=max(data,key=lambda x:x['delta'])
            print(side,sample,peak,change,flush=True)
            ink_probe.verify(sample['hits'])
            assert sample['err']==0 and min(x['area'] for x in data)>2350
            assert max(x['clip'] for x in data)==0
            assert peak['halo']<.195 and change['delta']<.28,(peak,change)
            assert sample['folds']==0,sample
            results.append(dict(side=side,frames=len(data),pairs=len(PAIRS),peak=peak,
                                maxChange=change,**sample))
        assert not p.audit,p.audit
        return results
    finally:
        p.close()
