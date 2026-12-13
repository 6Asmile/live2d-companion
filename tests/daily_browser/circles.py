from inputs import *
def turn(p,side,part,gear):
 t=p.evaluate(setup,[gear,part,side,'full'])
 if t.get('miss'):print('Missing',side,part);return
 a=t['initial'];s=1 if side=='R' else -1
 origin=p.evaluate('''side=>{
 const s=avatar.stage,a=s.arms[side],r=avatar.canvas.getBoundingClientRect(),h=r.height;
 return [r.left+r.width/2+(a.S[0]+s.shift[0]-512)*h*avatar.cam.zoom/1536+(avatar.charPos.x+avatar.cam.x)*h,r.top+h/2+(a.S[1]+s.shift[1]-768)*h*avatar.cam.zoom/1536-(avatar.charPos.y+avatar.cam.y)*h];
}''',side)
 p.mouse.move(t['x'],t['y']);p.mouse.down()
 frames=[]
 for j in range(121):
  k=math.pi*2*j/60
  r=(210 if part=='hand' else 120)*(1 if j<60 else .48)
  x=origin[0]+s*r*math.sin(k);y=origin[1]+r*math.cos(k)
  p.mouse.move(x,y)
  pose=p.evaluate("ticker(3)")
  frames.append(pose)
  if j in (3,15,22,29,31,34,37,43,48,52,60,90,105) and side=='R' and part=='hand':
   shot(p,'arm_'+str(j))
 p.mouse.up()
 tail=[p.evaluate('ticker(2)') for i in range(25)]
 near=lambda r:round(r,1)
 print(part,side,gear,'(upper, elbow, wrist, plate, forearm)',[(near(min(j[k] for j in frames)),near(max(j[k] for j in frames))) for k in ['upper','flex','wristAngle','plate','beta']],'end',round(tail[-1]['upper']),'bad',sum(1 for j in frames if j['gl'] or not j['under']),flush=True)
 return dict(side=side,part=part,gear=gear,frames=frames,tail=tail)
