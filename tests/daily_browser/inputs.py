from preview import *
import math,base64
setup="""([gear,part,side,cam])=>{
 const a=window.avatar,s=a.stage;
 const flip=side==='L'?-1:1;
 const v=a.canvas.getBoundingClientRect(),hh=v.height;
 a.cancelInteraction();s.stopGesture();s.locomotion.reset();s.equip(gear,false);
 s.settings.idle=false;s.settings.hold=false;s.settings.side=side;s.quiet=true;
 a.pointer.active=false;a.applyCameraMode(cam,true);
 a.hairRig.reset();a.time=0;
 const toScreen=(x,y)=>[
    v.left+v.width/2+(x+s.shift[0]-512)*hh*a.cam.zoom/1536+(a.charPos.x+a.cam.x)*hh,
    v.top+hh/2+(y+s.shift[1]-768)*hh*a.cam.zoom/1536-(a.charPos.y+a.cam.y)*hh];
 window.ticker=(n=1,dt=1/60)=>{
   let st;for(let j=0;j<n;j++)st=a.updateSimulation(dt);
   a.render(st);
   const m=s.arms[side],c=a.contact,leg=s.legs.sides[side==='L'?0:1];
   const p=toScreen((c?.liveU||0)*1024,(c?.liveV||0)*1536);
   const pos=toScreen(...m.W);
   const result={part:c?.part,layer:c?.layerId,sx:p[0],sy:p[1],wrist:pos,
     pan:a.charPos.x*hh,x:s.shift[0]*hh*a.cam.zoom/1536,y:s.shift[1]*hh*a.cam.zoom/1536,face:a.params.faceX,
     upper:m.shoulderAngle*180/Math.PI,flex:m.bend*180/Math.PI,wristAngle:m.wristAngle*180/Math.PI,
     action:s.action?.name||'', shape:m.shape,alpha:m.alpha,beta:m.beta,angle:m.gamma,
     S:m.S,E:m.E,W:m.W,ankle:leg.A,knee:leg.K,hip:leg.H,shoe:leg.footPose,reach:leg.lift,
     left:s.legs.sides[0].world[0],right:s.legs.sides[1].world[0],near:leg.plant,
     pole:leg.alpha,under:s.legs.sides.some(l=>l.plant),gl:a.gl.getError(),
     plate:m.drape*180/Math.PI};
   return result;
 };
 const initial=window.ticker(55);
 const arm=s.arms[side],leg=s.legs.sides[side==='L'?0:1];
 const mid=(p,q,u)=>p.map((t,i)=>t+u*(q[i]-t));
 const spots={hand:arm.palm,wrist:arm.W,forearm:mid(arm.E,arm.W,.59),elbow:arm.E,upper:mid(arm.S,arm.E,.5),shoulder:arm.S,
   thigh:mid(leg.K,leg.H,.24),knee:leg.K,shin:mid(leg.K,leg.A,.55),shoe:[leg.A[0],leg.A[1]+85],
   sideHair:[512+flip*159,874],backHair:[512+flip*290,970],cheek:[512+flip*55,515],crown:[512,296],
   armor:[511,815],waist:[517,1018],hem:[512+flip*139,1486],belt:[512,1125]};
 if(part==='blank')return {x:v.left+v.width*.09,y:v.top+hh*.32,initial};
 const pos=spots[part],z=hh*a.cam.zoom/1536;
 for(let n=0;n<18;n++){
    for(let j=0;j<=(n?23:0);j++){
      const px=pos[0]+n*7*Math.sin(j*Math.PI/12),py=pos[1]+n*7*Math.cos(j*Math.PI/12);
      const [x,y]=toScreen(px,py),u=Math.round(x),v=Math.round(y);
      if(document.elementFromPoint(u,v)!==a.canvas)continue;
      const q=a.screenToCharUV(u,v),hit=a.pickContact(q.u,q.v);
      if(hit&&hit.part===part&&(['belt','armor','waist','hem','cheek','crown'].includes(part)||hit.side===side)){
         return {x:u,y:v,part,side:hit.side,layer:hit.layerId,initial,z};
      }
    }
 }
 return {miss:part,side,pos};
}"""
def probe(p,part,gear='knight',side='R',delta=(100,0),touch=False,snap='',cam='full',steps=13,settle=19,tap=False):
 t=p.evaluate(setup,[gear,part,side,cam])
 if t.get('miss'):
  print('miss',part,side,gear,cam,flush=True);return t
 x,y=t['x'],t['y']
 if touch:
  if not hasattr(p,'cdp'):p.cdp=p.context.new_cdp_session(p)
  def send(what,u,v):
   pts=[] if what=='touchEnd' else [dict(x=u,y=v,id=3)]
   p.cdp.send('Input.dispatchTouchEvent',dict(type=what,touchPoints=pts))
  send('touchStart',x,y)
 else:p.mouse.move(x,y);p.mouse.down()
 frames=[]
 frames.append(p.evaluate('ticker(1)'))
 def move(u,v):
  if touch:send('touchMove',u,v)
  else:p.mouse.move(u,v)
  frames.append(p.evaluate('ticker(2)'))
 if not tap:
  if isinstance(delta,list):
   for dx,dy in delta:move(x+dx,y+dy)
  else:
   for i in range(1,steps+1):move(x+delta[0]*i/steps,y+delta[1]*i/steps)
 end=p.evaluate('ticker('+str(settle)+')');frames.append(end)
 if snap:
  shot(p,snap)
 if touch:send('touchEnd',0,0)
 else:p.mouse.up()
 release=p.evaluate('ticker(6)')
 final=p.evaluate('ticker(72)')
 f=frames[0];d=[round(end[k]-f[k],1) for k in ['sx','sy','x','y','pan']]
 w=[round(end['wrist'][k]-f['wrist'][k],1) for k in [0,1]]
 data=dict(initial=t,part=part,gear=gear,side=side,mode=cam,frames=frames,release=release,final=final,drag=d,wrist=w)
 print(gear,part,side,d,w,round(end['upper']),round(end['flex']),round(end['reach']),end['shoe'],release.get('action',''),flush=True)
 return data
def batch(web,touch=False,kind='basic'):
 p=launch(web,390 if touch else 1910,844 if touch else 1094,touch=touch,lock=True)
 rows=[]
 px=60 if touch else 100
 for side in (['R','L'] if kind=='full' else ['R']):
  for part in ['sideHair','backHair','hem','forearm','elbow','upper','shoulder','hand','belt','cheek','shin','knee','thigh','shoe','blank']:
   dx=px*(1 if side=='R' else -1)
   dy={'hand':-px*2.8,'shoe':-px*.86,'knee':-px*.81,'elbow':-px*.58,'forearm':-px*.12,'thigh':-px*.52}.get(part,0)
   name='input_'+part+('_touch' if touch else '') if side=='R' and part in ['hand','hem','sideHair','belt','shoe','shoulder','cheek'] else ''
   r=probe(p,part,side=side,delta=(dx,dy),touch=touch,snap=name,steps=9,settle=38 if part=='belt' else 15)
   rows.append(r)
 (out/('touch.json' if touch else 'mouse.json')).write_text(json.dumps(rows,ensure_ascii=False),encoding='utf8')
 assert not p.audit,p.audit
 p.close()
 return rows
