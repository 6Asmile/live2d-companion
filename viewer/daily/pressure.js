/* A local, damped deformation in drawing units. Bones, gait contacts,
 * wrist transforms and joint targets are never changed by a tap. The
 * hit triangle is sampled before applying the response each frame. */
((root)=>{
  'use strict';
  const {clamp,fade}=typeof module==='object'?require('./motion.js'):root.DailyMotion;
  const {abs,min,max,cos,sin,exp}=Math;
  // tangent width, axial length, excursion in drawing pixels, angular
  // frequency, damping ratio, type of attachment
  const tissue={
    cheek:[55,50,6.2,32,.43,'face'],
    shoulder:[61,66,5.8,33,.49,'upper'],upper:[58,81,8.6,29,.4,'upper'],
    sleeve:[58,85,6.4,29,.45,'upper'],elbow:[49,57,3.1,38,.59,'fore'],
    forearm:[52,69,6.5,33,.46,'fore'],
    thigh:[86,102,11,26,.40,'thigh'],knee:[55,62,3.2,37,.55,'shin'],
    shin:[63,84,8.0,31,.44,'shin'],
    armor:[89,79,6.1,31,.56,'cloth'],waist:[89,85,7.4,29,.47,'cloth'],
    belt:[75,65,3.6,35,.55,'cloth']
  };
  const localFrame=(s,side,bone)=>{
    const a=s.arms[side],l=s.legs.sides[side==='L'?0:1];
    switch(bone){
      case 'upper':return [a.S,a.alpha];
      case 'fore':return [a.E,a.beta];
      case 'thigh':return [l.K,l.alpha];
      case 'shin':return [l.K,l.beta];
      default:return [[512,800],0];
    }
  };
  const enabled=s=>s.viewer.toggles?.physics!==false&&s.viewer.rigOptions?.touch!==false&&
    (s.settings.pressure??1)>0;
  // Exact underdamped step response; stable when the first frame after
  // pointer-up is long, and independent of display refresh rate.
  function converge(p,goal,dt){
    const [, , ,w,d]=p.params;
    const r=w*d,f=Math.sqrt(w*w-r*r),b=p.value-goal,v=p.speed;
    const decay=exp(-r*dt),c=cos(f*dt),q=sin(f*dt)/f;
    p.value=goal+decay*(b*c+(v+r*b)*q);
    p.speed=decay*(v*c-(r*v+w*w*b)*q);
  }
  class Pressure {
    constructor(){this.active=null;}
    press(stage,c){
      const params=tissue[c.part];
      if(!params||!enabled(stage)||!c.pin||!c.layerId){this.active=null;return;}
      const bone=params[5],side=c.side;
      const [base,angle]=localFrame(stage,side,bone);
      const x=c.grabU*1024-base[0],y=c.grabV*1536-base[1];
      const previous=this.active;
      const p=this.active={source:c,side,params,bone,layer:c.layerId,
        offset:x*cos(angle)-y*sin(angle),along:x*sin(angle)+y*cos(angle),
        value:0,speed:0,age:0,released:false,cancelled:false};
      if(previous?.layer===p.layer&&abs(p.along-previous.along)<params[1]*.6){
        p.value=previous.value*.63;p.speed=previous.speed*.33;
      }
    }
    release(c,cancel){
      const p=this.active;
      if(p&&(!c||c===p.source)){p.released=true;p.cancelled=cancel;}
    }
    step(stage,dt){
      const p=this.active;if(!p)return;
      if(!enabled(stage)){this.active=null;return;}
      const state=p.source.phase,held=!p.released&&state!=='release';
      const drag=state==='drag'||state==='stroke';
      const load=held?(drag?.26:state==='hold'?.69:1):0;
      // A click can begin and end between adjacent animation frames.
      // Integrate over both sides of the brief compression in that case.
      const first=p.cancelled?0:clamp(.071-p.age,0,dt);
      if(first>0)converge(p,1,first);
      if(dt>first)converge(p,load,dt-first);
      p.age+=dt;
      if(!held&&p.age>.09&&abs(p.speed)<.075&&abs(p.value)<.004){
        this.active=null;return;
      }
      p.force=clamp(p.value,-.46,1.23)*clamp(stage.settings.pressure??1,0,1.36);
      const [origin,a]=localFrame(stage,p.side,p.bone);
      p.x=origin[0]+p.offset*cos(a)+p.along*sin(a);
      p.y=origin[1]-p.offset*sin(a)+p.along*cos(a);
      p.ca=cos(a);p.sa=sin(a);
    }
    apply(layer){
      layer.pressure=null;
      const p=this.active;
      if(!p||!p.force)return;
      const hit=layer.id===p.layer,part=layer.part;
      const sewn=layer.sewn&&p.bone==='cloth'&&p.layer?.startsWith('celeste_');
      // Compress lining and skin under the contacted sleeve or stocking
      // together. Do not move the hair in front of an arm, or the far arm.
      const under=layer.side===p.side&&({
        fore:'base_lower',upper:'base_upper',thigh:'base_thigh',shin:'base_shin'
      })[p.bone]===part&&part!=null;
      if(!hit&&!under&&!sewn)return;
      const {deformedPos:out}=layer.mesh;
      const [rx,ry,travel]=p.params;
      let cx=p.x,cy=p.y;
      if(hit||sewn){
        const {indices,weights}=p.source.pin;
        cx=cy=0;
        for(let i=0;i<3;i++){
          const k=indices[i];
          if(k+1>=out.length)return;
          cx+=out[k]*1024*weights[i];cy+=out[k+1]*1536*weights[i];
        }
      }
      const face=p.bone==='face',fabric=p.bone==='cloth';
      const firm=layer.id==='body_base'||layer.material==='shoulder'||part?.startsWith('boot_')||
        (layer.slot==='shin'&&!part);
      const strength=p.force*(firm?.28:1);
      const inward=layer.profile==='cheek'?(layer.flipProfile?-1:1):(p.side==='L'?1:-1);
      const normal=face?inward:fabric?.12*inward:clamp(-p.offset/(rx*.55),-1,1);
      const amount=travel*strength*(sewn?.62:1),ca=p.ca,sa=p.sa;
      if(hit)layer.pressure=[cx,cy,min(rx,ry),strength];
      let peak=0;
      for(let k=0;k<out.length;k+=2){
        const x=out[k]*1024-cx,y=out[k+1]*1536-cy;
        const u=(x*ca-y*sa)/rx,v=(x*sa+y*ca)/ry;
        const d=u*u+v*v;
        if(d>5.4)continue;
        const bell=exp(-1.28*d),ring=exp(-2.9*(d-1.33)**2);
        // Push in locally, round out the adjacent section. The texture
        // follows these points, including its ink lines and occlusion edge.
        let du=amount*((normal*.74-u*1.19)*bell+.24*ring*u);
        let dv=amount*((face?-.34:fabric?.52:.19)*bell+.37*v*bell);
        if(sewn){
          const mobile=fade((layer.mesh.baseUV[k+1]*1536-667)/84);
          du*=mobile;dv*=mobile;
        }
        if(face){
          const edge=fade((abs(out[k]-.5)-.015)/.037);
          du*=.26+.74*edge;dv*=.51+.49*edge;
        }
        out[k]+=(du*ca+dv*sa)/1024;out[k+1]+=(dv*ca-du*sa)/1536;
        peak=max(peak,du*du+dv*dv);
      }
      // Conservative bounds are re-created from clean vertices next frame.
      const pad=Math.sqrt(peak),box=layer.bounds;
      if(hit)p.displacement=pad;
      if(box){
        box[0]-=pad/1024;box[2]+=pad/1024;
        box[1]-=pad/1536;box[3]+=pad/1536;
      }
    }
  }
  if(typeof module==='object')module.exports=Pressure;
  else root.DailyPressure=Pressure;
})(globalThis);
