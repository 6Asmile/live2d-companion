#!/usr/bin/env python3
"""Register the existing aligned Asuna artwork in the dongpen viewer.

All sheets use one recorded canvas transform. No image generation or new
character design is performed by this importer.
"""
import argparse
import hashlib
import json
import shutil
from pathlib import Path
import numpy as np
from PIL import Image

ROOT=Path(__file__).resolve().parents[1]
TARGET=ROOT/'viewer/assets/asuna/layers'
WORK=ROOT/'work/asuna'

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--source',type=Path,default=ROOT/'source/asuna_refined')
    args=ap.parse_args();SOURCE=args.source.resolve()
    TARGET.mkdir(parents=True,exist_ok=True);(WORK/'raw').mkdir(parents=True,exist_ok=True)
    m=json.loads((SOURCE/'parts/rig_manifest.json').read_text());w,h=m['canvasW'],m['canvasH'];nh=round(h*1024/w);pad=(1536-nh)//2
    def point(x,y):return {'x':x/w,'y':(y*nh/h+pad)/1536}
    def layer_image(name):
        l=next(x for x in m['layers'] if x['id']==name);x,y,_,_=l['bbox'];im=Image.new('RGBA',(w,h));im.paste(Image.open(SOURCE/'parts'/l['file']),(round(x*w),round(y*h)));return im
    def combine(names):
        im=Image.new('RGBA',(w,h))
        for n in names:im=Image.alpha_composite(im,layer_image(n))
        return im
    def normalize(im):
        canvas=Image.new('RGBA',(1024,1536));canvas.paste(im.resize((1024,nh),Image.Resampling.LANCZOS),(0,pad));return canvas
    layers=[];registered={}
    def save(id,name,file,im,kind,grid=(30,36),hidden=False,extra=None):
        im=normalize(im);im.save(TARGET/file);a=np.array(im.getchannel('A'));ys,xs=np.where(a>8)
        if not len(xs):raise ValueError('Empty part: '+id)
        bbox=[max(0,int(xs.min())-4)/1024,max(0,int(ys.min())-4)/1536,min(1024,int(xs.max())+5)/1024,min(1536,int(ys.max())+5)/1536]
        definition=dict(id=id,name=name,src='assets/asuna/layers/'+file,deformType=kind,cols=grid[0],rows=grid[1],bbox=bbox)
        if hidden:definition['hiddenInUI']=True
        if extra:definition.update(extra)
        layers.append(definition);registered[id]=im
    save('back_hair','后发','02_back_hair.png',combine(['back_left','back_center','back_right']),'back_hair')
    # Armor stays dressed and uses the common body skeleton. Clothing removal
    # and chest soft-body simulation are not suitable for this reference outfit.
    save('body_base','红白制服、胸甲与手臂','03b_body_base.png',combine(['neck','torso','arm_left','arm_right','shoulder_left','shoulder_right']),'body_base',(54,76))
    save('head_base','脸部皮肤与耳朵','04_head_base.png',layer_image('face'),'head_base',(38,42))
    layers.append(dict(id='blush',name='脸红',procedural='blush',deformType='blush',surfaceZ=0,cols=18,rows=12,bbox=[.36,.29,.65,.36]))
    for side,suffix,index in [('left','L',5),('right','R',6)]:
        save('eye_open_'+suffix,'睁眼 '+suffix,f'{index:02}_eye_open_{suffix}.png',combine(['eye_'+side+'_'+x for x in ['sclera','iris','lash']]),'eye_open_'+suffix,(22,18))
    for side,suffix,index in [('left','L',7),('right','R',8)]:
        save('eye_closed_'+suffix,'闭眼 '+suffix,f'{index:02}_eye_closed_{suffix}.png',layer_image('eye_'+side+'_closed'),'eye_closed_'+suffix,(18,12),True)
    save('eyebrows','眉毛','09_eyebrows.png',combine(['brow_left','brow_right']),'eyebrows',(32,12))
    save('mouth_closed','闭嘴','10_mouth_closed.png',layer_image('mouth_closed'),'mouth_closed',(14,10))
    save('mouth_open','张嘴','11_mouth_open.png',layer_image('mouth_a'),'mouth_open',(16,14),True)
    # Separate side locks keep their own roots while using the kit's head surface.
    save('front_side_L','左侧发束','12a_side_left.png',layer_image('side_left'),'front_hair',(22,40),extra={'rootY':point(0,540)['y'],'noAhoge':True})
    save('front_side_R','右侧发束','12b_side_right.png',layer_image('side_right'),'front_hair',(22,40),extra={'rootY':point(0,540)['y'],'noAhoge':True})
    save('front_hair','头顶与刘海','12_front_hair.png',layer_image('bangs'),'front_hair',(36,34),extra={'rootY':point(0,200)['y']})
    def eye(x,y):return dict(**point(x,y),rx=72/w,ry=53*nh/h/1536)
    lm=dict(headPivot=point(880,895),faceCenter=point(880,610),faceRx=255/w,faceRy=300*nh/h/1536,bodyPivot=point(876,1880),eyeL=eye(772,618),eyeR=eye(983,617),browL=point(762,525),browR=point(998,525),mouth=point(884,780),chinTip=point(880,858),neckCenterX=880/w,neckHalfW=60/w,collarRimY=point(0,935)['y'],hairRootY=point(0,200)['y'],bangsRootY=point(0,200)['y'],ahogeMinY=point(0,150)['y'],ahogeMaxY=point(0,300)['y'],chestCenter=point(876,1200),chestL=dict(**point(790,1200),rx=.07,ry=.04),chestR=dict(**point(965,1200),rx=.07,ry=.04),cheekL=dict(**point(748,688),rx=.035,ry=.015),cheekR=dict(**point(1018,688),rx=.035,ry=.015),sleeveL=dict(x0=300/w,x1=660/w,y0=point(0,1200)['y'],y1=point(0,2250)['y']),sleeveR=dict(x0=1090/w,x1=1450/w,y0=point(0,1200)['y'],y1=point(0,2250)['y']),skirt=dict(waistY=point(0,1800)['y'],hemY=.95,legX=.5))
    cfg=dict(id='asuna',name='亚丝娜',aspect=1024/1536,rigidArmor=True,chestOnClothes=False,detachableClothes=False,idleMotionScale=.25,headYawGain=.60,headPitchGain=.55,defaults={'physChest':0,'physCloth':.25,'physHair':.55,'wind':.08},camera=dict(bust=dict(x=0,y=-.11,zoom=1.18),full=dict(x=0,y=0,zoom=.9)),interactionHint='拖动头部：视线与转头<br />拖动身体：姿态联动<br />轻点头发：点头回应<br />右键平移 · 滚轮缩放',landmarks=lm,layers=layers)
    cfg.update(singleNod=True,motionDurations={'nod':1.9,'tilt':2.6},voice={'src':'assets/asuna/demo.wav','envelope':'assets/asuna/demo-envelope.json'})
    for f in ['demo.wav','demo-envelope.json']:shutil.copyfile(SOURCE/'source'/f,TARGET.parent/f)
    (ROOT/'viewer/asuna.js').write_text('window.CHARACTERS.unshift('+json.dumps(cfg,ensure_ascii=False,indent=2)+');\n')
    (WORK/'landmarks.json').write_text(json.dumps(lm,ensure_ascii=False,indent=2)+'\n')
    (WORK/'character.json').write_text(json.dumps(cfg,ensure_ascii=False,indent=2)+'\n')
    neutral=Image.new('RGBA',(1024,1536))
    for l in layers:
        if l['id'] in registered and not l['id'].startswith('eye_closed') and l['id']!='mouth_open':neutral=Image.alpha_composite(neutral,registered[l['id']])
    neutral.save(WORK/'neutral.png')
    # Independent original reference, under exactly the same affine transform.
    from chroma_key import chroma_key_green
    master=normalize(Image.fromarray(chroma_key_green(Image.open(SOURCE/'source/P00_master.jpg'))))
    black=Image.new('RGB',(1024,1536));black.paste(master,mask=master.getchannel('A'));black.save(WORK/'raw/source_2x3.png')
    # Compatibility filenames for the kit's mandatory static alignment checker.
    transparent=Image.new('RGBA',(1024,1536));transparent.save(TARGET/'03a_clothes_back.png');transparent.save(TARGET/'03c_clothes_front.png')
    report=dict(source='existing aligned Flow outputs, retained without regeneration',sourceCanvas=[w,h],runtimeCanvas=[1024,1536],transform=dict(scaleX=1024/w,scaleY=nh/h,padY=pad),layers=len(layers),sourceHashes={str(f.relative_to(SOURCE)):hashlib.sha256(f.read_bytes()).hexdigest() for f in [SOURCE/'source/P00_master.jpg',SOURCE/'parts/rig_manifest.json']},outputHashes={f.name:hashlib.sha256(f.read_bytes()).hexdigest() for f in TARGET.glob('*.png')})
    (WORK/'import-report.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps(dict(layers=len(layers),canvas=[1024,1536],contentHeight=nh,padY=pad)))

if __name__=='__main__':main()
