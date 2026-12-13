// Secondary motion for the split upper-body textures. All positions are
// full-canvas UV, including cropped layers. Rotations use isotropic coordinates.
(() => {
  'use strict';
  const sat = x => Math.min(1, Math.max(0, x));
  const smooth = (a,b,x) => { const t=sat((x-a)/(b-a)); return t*t*(3-2*t); };
  const limit = (x,bound) => x/Math.sqrt(1+(x/bound)**2);

  // A damped follower of the moving attachment. Trapezoidal integration uses
  // both ends of the input interval, including at low / uneven frame rates.
  class Follower {
    constructor(omega,damping) {
      this.omega=omega;
      this.damping=damping;
      this.reset();
    }
    reset(value) {
      this.previous=value;
      this.x=value || 0;
      this.velocity=0;
    }
    step(dt,target) {
      if(this.previous===undefined)this.reset(target);
      const k=this.omega*this.omega*dt, c=this.damping*this.omega*dt;
      const dv=k*((target+this.previous)*.5-this.x);
      const next=(this.velocity*(1-c-k*dt*.25)+dv)/(1+c+k*dt*.25);
      this.x+=dt*.5*(this.velocity+next);
      this.velocity=next;
      this.previous=target;
      return this.x;
    }
  }

  const ornamentWeight = (a,v) => smooth(a.ornament.y+.014,a.ornamentTip.y-.05,v);
  const sleeveWeight = (a,v) =>
    smooth(a.armpit.y+.056,a.sleeve.y,v)*(1-smooth(a.elbow.y+.036,a.cuff.y,v));
  const waistWeight = (g,v) => smooth(g.armorBottom.y+.006,g.beltTop.y-.009,v);
  const hemWeight = (g,u,v) => smooth(g.hemTop.y,g.hemBottom.y,v)
    *(.58+.42*smooth(.02,.24,Math.abs(u-g.hemTop.x)));

  // Signed torque of a touch on the visible side. Arm and ornament never
  // share drag state with the detachable outfits used by other characters.
  function direct(part,side,c) {
    if(!c || c.side!==side || (c.part!=='shoulder' && c.part!=='sleeve'))return 0;
    const outward=side==='L' ? -1 : 1;
    const dx=c.dx || 0, dy=c.dy || 0;
    // Fade the outward press bias into the signed drag. Pulling inward
    // should rotate the plate the other way, not just cancel the press.
    if(part==='shoulder'){
      const drag=Math.tanh((-dx+.48*outward*dy)/.045);
      const turn=-.016*outward*(1-Math.abs(drag))+.032*drag;
      return c.weight*turn*(c.part==='shoulder'?1:.21);
    }
    const drag=Math.tanh(dx/.046);
    const rise=Math.tanh(dy/.042);
    const bias=1-smooth(0,.84,Math.hypot(drag,rise));
    const shift=.0029*outward*bias+.0061*drag;
    return c.weight*shift*(c.part==='sleeve'?1:.69);
  }

  class ArmDynamics {
    constructor(side,stiffness) {
      this.side=side;
      this.hinge=new Follower(16*stiffness,.53);
      this.fold=new Follower(19*stiffness,.66);
      this.touchPlate=new Follower(21*stiffness,.50);
      this.touchCloth=new Follower(17*stiffness,.59);
      this.reset();
    }
    reset() {
      this.hinge.reset();
      this.fold.reset();
      this.touchPlate.reset(0);
      this.touchCloth.reset(0);
      this.angle=this.offset=0;
    }
    step(dt,st,anchor,wind) {
      const plate=direct('shoulder',this.side,st.contact);
      const cloth=direct('sleeve',this.side,st.contact);
      // The direct part follows the finger even with physics disabled. Only
      // the lag and release tail respond to the clothing intensity slider.
      this.angle=.096*(anchor-this.hinge.step(dt,anchor))-.009*wind
        +.35*(this.touchPlate.step(dt,plate)-plate);
      this.offset=.019*(this.fold.step(dt,anchor)-anchor)+.0019*wind
        +.43*(this.touchCloth.step(dt,cloth)-cloth);
    }
  }

  class GarmentRig {
    constructor(cfg) {
      this.cfg=cfg;
      this.rig=cfg.garmentRig;
      this.L=new ArmDynamics('L',1);
      this.R=new ArmDynamics('R',.95);
      this.skirt=new Follower(10,.61);
      this.reset();
    }
    reset() {
      this.L.reset();
      this.R.reset();
      this.skirt.reset();
      this.hemOffset=0;
      this.sampleLayer=this.sampleState=null;
    }
    step(dt,st) {
      if(!this.rig)return;
      const h=Math.max(0,Math.min(dt,.1));
      const x=st.bodyX||0, z=st.bodyZ||0;
      const anchor=x+2.6*z+.14*(st.faceX||0);
      const lower=(st.waistX??x)+1.9*(st.waistZ??z);
      const wind=st.wind||0, t=st.time||0;
      this.L.step(h,st,anchor,wind*Math.sin(2.4*t+.28));
      this.R.step(h,st,anchor,wind*Math.sin(2.2*t+1.03));
      this.hemOffset=.047*(this.skirt.step(h,lower)-lower)+.006*wind*Math.sin(1.95*t+.4);
      this.sampleLayer=this.sampleState=null;
    }

    // Only called for the optional inspector. The render loop does not
    // allocate per-vertex objects or advance any dynamics when re-sampling.
    weights(layer,u,v) {
      const g=this.rig, a=g?.[layer.side];
      const ornament=layer.material==='shoulder'&&a ? ornamentWeight(a,v) : 0;
      const sleeve=layer.material==='sleeve'&&a ? sleeveWeight(a,v) : 0;
      const torso=layer.material==='torso'&&g;
      const waist=torso?waistWeight(g,v):0;
      const hem=torso?hemWeight(g,u,v):0;
      return {rigid:1-Math.max(ornament,sleeve,hem),waist,ornament,sleeve,hem};
    }

    prepare(layer,st) {
      this.sampleLayer=layer;
      this.sampleState=st;
      const p=Math.max(0,st.pCloth||0);
      const gain=2*p/(.25+p);
      const upper=(st.bodyZ||0)*.45;
      this.cos=Math.cos(upper);
      this.sin=Math.sin(upper);
      // Remove the rigid chest rise progressively below the breastplate.
      // Bounce and deliberate body translation still move the entire outfit.
      this.rise=.01*(st.breathAnchor||0);
      const c=st.contact;
      this.press=this.pushX=this.pushY=0;
      if(layer.material==='torso'){
        // A second rigid transform for the belt, blended into the flexible
        // shirt between the chest plate and the top edge of the belt.
        const lower=(st.waistZ??st.bodyZ??0)*.45;
        this.cosDelta=Math.cos(lower)-this.cos;
        this.sinDelta=Math.sin(lower)-this.sin;
        this.shift=.028*((st.waistX??st.bodyX??0)-(st.bodyX||0));
        this.hem=limit(this.hemOffset*gain,.012);
        if(c?.part==='hem')this.press=c.weight;
      }else{
        const side=layer.side, arm=this[side];
        let angle;
        if(layer.material==='shoulder'){
          angle=limit(direct('shoulder',side,c)+arm.angle*gain,.025);
        }else{
          this.offset=limit(direct('sleeve',side,c)+arm.offset*gain,.00425);
          // The forearm rotates slightly downstream of the elbow. A rigid
          // hand follows this rotation, outside the sleeve wrinkle mask.
          angle=-1.7*this.offset;
          if(c?.part==='sleeve' && c.side===side)this.press=c.weight;
        }
        this.cosDelta=Math.cos(upper+angle)-this.cos;
        this.sinDelta=Math.sin(upper+angle)-this.sin;
      }
      if(this.press){
        this.u=c.u??c.grabU;
        this.v=c.v??c.grabV;
        this.pushX=Math.tanh((c.dx||0)/.045);
        this.pushY=Math.tanh((c.dy||0)/.035);
      }
    }

    // The engine supplies the upper-body rigid position in out[k..k+1].
    // Apply a residual relative to that frame, never an absolute translation
    // tied to a pointer position in screen space.
    deform(layer,st,i,u,v,out,k) {
      if(!this.rig || !layer.material)return;
      if(!i || layer!==this.sampleLayer || st!==this.sampleState)this.prepare(layer,st);
      const g=this.rig, aspect=this.cfg.aspect;
      let pivot, w, dx=0, dy=0;
      if(layer.material==='torso'){
        w=waistWeight(g,v);
        if(!w)return;
        pivot=this.cfg.landmarks.bodyPivot;
        out[k]+=w*this.shift;
        out[k+1]+=w*this.rise;
        const hem=hemWeight(g,u,v);
        if(hem){
          dx=hem*this.hem;
          if(this.press){
            const touch=this.press*hem*Math.exp(-((u-this.u)**2/.015+(v-this.v)**2/.012));
            dx+=touch*(.003*(u<this.rig.hemTop.x?-1:1)+.014*this.pushX);
            // The source ends at a horizontal cut, not a free skirt hem.
            // Keep that edge straight when tugging the visible upper folds.
            const edge=g.hemBottom.y;
            dy+=touch*(.009*this.pushY-.004)*(1-smooth(edge-.040,edge-.015,v));
          }
        }
      }else{
        const a=g[layer.side];
        if(layer.material==='shoulder'){
          pivot=a.ornament;
          w=ornamentWeight(a,v);
        }else{
          pivot=a.elbow;
          out[k+1]+=.55*this.rise*smooth(a.armpit.y+.035,a.elbow.y+.035,v);
          w=smooth(a.elbow.y-.021,a.elbow.y+.045,v);
          const cloth=sleeveWeight(a,v);
          if(cloth){
            // Preserve the painted elbow fold by compressing its two sides
            // in opposite directions, with the strongest change at contact.
            const dist=(v-a.elbow.y)/.042;
            const touch=this.press ? this.press*Math.exp(-((u-this.u)**2/.005+(v-this.v)**2/.007)) : 0;
            dx=cloth*this.offset*(.84+.16*touch);
            // Vertical pulls bunch the fabric under the fingertip. A
            // diagonal pull shares its travel budget with the sideways fold.
            const lift=this.pushY*(.00105+.0017*(1-Math.abs(this.pushX))**2);
            dy=cloth*(.35*this.offset*dist/(1+dist*dist)
                +touch*(lift-.00084*(1-Math.abs(this.pushY))));
          }
        }
      }
      const x=(u-pivot.x)*aspect, y=v-pivot.y;
      out[k]+=(w*(this.cosDelta*x-this.sinDelta*y)-this.sin*dy)/aspect + this.cos*dx;
      out[k+1]+=w*(this.sinDelta*x+this.cosDelta*y)+this.sin*dx*aspect+this.cos*dy;
    }
  }

  if(typeof module!=='undefined')module.exports=GarmentRig;
  else window.GarmentRig=GarmentRig;
})();
