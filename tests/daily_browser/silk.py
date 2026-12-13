"""Stress the currently bound WebGL skirt mesh, including pull reversals at full gain."""
from preview import launch
RUN=r'''(gear)=>{
 const v=avatar,s=v.stage;
 s.equip(gear,false);s.quiet=true;s.settings.idle=false;s.settings.hold=false;
 s.settings.softness=1.5;s.settings.drag=1.45;
 const l=s.byId[gear+'_skirt'],{cols,rows,deformedPos:p}=l.mesh;
 let st;
 for(let i=0;i<60;i++)st=v.updateSimulation(1/60);
 st.wind=0;st.pCloth=1;
 const scan=2*(cols+1);
 const tri=(a,b,c)=>((p[b]-p[a])*(p[c+1]-p[a+1])-(p[b+1]-p[a+1])*(p[c]-p[a]))*1024*1536;
 let worst=999999,w=null,n=0,bad=0;
 let c={part:'hem',layerId:l.id,weight:1,u:.32,v:.8,phase:'drag'};
 st.contact=c;
 // Oppose the first and second cloth springs while reversing the grip.
 for(const u of [.12,.31,.5,.69,.88])for(const v0 of [.22,.42,.55,.70,.81,.925,.98]){
  Object.assign(c,{u,v:v0,side:u<.5?'L':'R'});
  for(let i=0;i<16;i++){
   const a=Math.PI*i/8;
   Object.assign(c,{dx:.30*Math.cos(a),dy:.14*Math.sin(a)});
   for(const k of [0,1,-1]){
    s.legs.tail=k*88;s.legs.swing=k*-89;s.legs.open=74*Math.abs(k);
    s.tailoring.border=null;s.tailoring.source=null;
    if(k){const t={...c,dx:-c.dx,dy:-c.dy};const temp={...st,contact:t};s.tailoring.step(s,temp,.38);Object.assign(t,c);s.tailoring.step(s,temp,1/60);}
    s.deform(v.gl,l,st);
    n++;
    let low=99999;
    for(let r=0;r<rows;r++)for(let col=0;col<cols;col++){
      const pos=r*scan+col*2;
      low=Math.min(low,tri(pos,pos+2,pos+scan),tri(pos+2+scan,pos+scan,pos+2));
    }
    if(low<=0)bad++;
    if(low<worst){worst=low;w=[u,v0,i,k];}
   }
  }
 }
 return {gear,worst,n,w,bad,gl:v.gl.getError()};
}'''

def check(browser):
    p=launch(browser,1632,984,lock=True)
    try:
        results=[]
        for gear in ('satin','jade'):
            result=p.evaluate(RUN,gear)
            assert result['n']==1680 and not result['bad'] and result['worst']>5,result
            assert not result['gl'] and not p.audit, (result,p.audit)
            results.append(result)
        return results
    finally:
        p.close()
