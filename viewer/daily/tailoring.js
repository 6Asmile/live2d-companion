/* Shared seam controls for fitted fabric, a jacket, and the rigid tunic.
 * Coordinates use the stage's 1024 x 1536 upper-body artboard. A garment
 * follows the same resting shoulder as its sleeve. Cloth does not feed
 * motion into the skeleton or into the next garment.
 */
((root)=>{
  'use strict';
  const {clamp,fade}=typeof module==='object'?require('./motion.js'):root.DailyMotion;
  const sideIds=['L','R'];
  const seam=()=>({x:0,y:0,dragX:0,dragY:0,weight:0});
  const toward=(x,target,dt,rate)=>x+(target-x)*-Math.expm1(-dt*rate);
  // Evaluate the underdamped response over dt. One held edge moves with
  // the hand, the unstitched ruffle catches up and swings past neutral.
  // All state advances here, never while rendering the mesh or a picking pass.
  class Border {
    constructor(contact){
      this.id=contact.layerId;this.u=contact.u;this.v=contact.v;
      this.x=this.y=this.vx=this.vy=this.pullX=this.pullY=0;
    }
    advance(c,dt,softness,reach){
      const satin=this.id==='satin_skirt';
      const dx=clamp((c?.dx||0)*1180*reach,-165,165);
      const dy=clamp((c?.dy||0)*776*reach,-80,89);
      const limit=Math.max(1,Math.hypot(dx/137,dy/87));
      this.pullX=dx*(c?.weight||0)/limit;
      this.pullY=dy*(c?.weight||0)/limit;
      const w=(satin?16.4:13.6)/Math.sqrt(softness),d=w*(satin?.49:.62);
      const freq=Math.sqrt(w*w-d*d),t=Math.max(0,dt);
      const k=Math.exp(-d*t),co=Math.cos(freq*t),si=Math.sin(freq*t)/freq;
      const a=this.x-this.pullX,b=this.y-this.pullY;
      this.x=this.pullX+k*((co+d*si)*a+si*this.vx);
      this.y=this.pullY+k*((co+d*si)*b+si*this.vy);
      this.vx=k*((co-d*si)*this.vx-w*w*si*a);
      this.vy=k*((co-d*si)*this.vy-w*w*si*b);
      // Limit only the *difference*. This preserves the grip at the press
      // site even if a mouse reverses direction in a single simulation tick.
      this.lagX=clamp(this.x-this.pullX,-73,73);
      this.lagY=clamp(this.y-this.pullY,-50,50);
      return c||Math.hypot(this.x,this.y,this.vx/w,this.vy/w)>.025;
    }
  }
  class Tailoring{
    constructor(){
      this.L=seam();this.R=seam();this.border=null;
      this.stretch=0;this.softness=0;this.pressure=0;
      this.chest=this.hip=this.twist=0;
    }
    step(s,st,dt){
      const k=s.settings?.softness||1,c=st.contact;
      const flexible=s.viewer.rigOptions?.cloth!==false&&s.viewer.toggles?.physics!==false;
      const cloth=flexible?clamp((st.pCloth||0)*3,0,1.2):0;
      this.softness=cloth*k;
      this.performance=s.performance;
      const a=s.stance;
      this.chest=a?a.sine*fade((Math.abs(a.chest)-.17)/.68):0;
      this.hip=a?.hipSin||0;
      // Travel down the pleats starts at the waistband. Keep the loose
      // edge a little behind the hip, also on a mid-step change of mind.
      this.trail=!cloth||s.quiet||s.jump||this.trail==null?this.hip:toward(this.trail,this.hip,dt,11/k);
      this.twist=clamp(this.trail-this.hip,-.19,.19)*Math.min(1,cloth);
      const id=s.gear.lower+'_skirt';
      if(!flexible||s.baseOnly||s.jump||!s.byId[id]?.silk||s.hiddenParts?.has(id)){
        this.border=null;
      }else{
        const pull=c?.layerId===id&&c.part==='hem'&&Number.isFinite(c.u+c.v)?c:null;
        if(pull&&pull.phase!=='release'&&this.source!==pull){
          this.border=new Border(pull);this.source=pull;
        }
        if(this.border&&(this.border.id!==id||
           !this.border.advance(pull,dt,k,s.settings?.drag||1)))this.border=null;
      }
      if(!this.border)this.source=null;
      // Spread a tug from the shoulder yoke to the waist. The entire
      // garment bears the load, including the loose folds at the sides.
      const touch=c?.part==='armor'||c?.part==='waist'?c.weight||0:0;
      this.pressure=toward(this.pressure,touch,dt,28);
      this.stretch=clamp(st.breathAnchor||0,-1,1)*.018;
      // The off-shoulder cardigan has a loose placket only on image right.
      // Its tip sits on the ribbed sleeve opening, just below the socket.
      // Move the joint field with that opening as the upper arm rotates.
      this.placket=!s.baseOnly&&s.gear.sleeves==='celeste'?
        fade((s.arms.R.shoulderAngle-.24)/1.45):0;
      for(const id of sideIds){
        const a=s.arms[id],b=this[id],p=s.body(a.art.shoulder);
        b.x=clamp(a.S[0]-p[0],-16,16);
        b.y=clamp(a.S[1]-p[1],-44,8);
        b.weight=toward(b.weight,-b.y,dt,16/k);
        const dir=id==='L'?-1:1;
        const lead=touch*(.76+.24*dir*clamp(((c?.grabU??.5)-.5)*7,-1,1));
        b.dragX=toward(b.dragX,lead*clamp((c?.dx||0)*116,-14,14),dt,19/k);
        b.dragY=toward(b.dragY,lead*clamp((c?.dy||0)*121,-16,16),dt,20/k);
      }
    }
    // In the Forge source the two straps enter the piping at 413 and
    // 618, with the side seams around 335 and 690. The inset is deepest
    // just below the armhole. Apply the same arc to the knot and pendant.
    bodice(x,y,out,k,plate){
      const s=this.chest;
      const yoke=fade((y-621)/119)*fade((1090-y)/239);
      const edge=fade(Math.abs(x)/178);
      const shell=fade((y-684)/118)*fade((1100-y)/157);
      const near=fade(.5-x*s/140);
      const neck=fade((y-607)/60)*fade((783-y)/73);
      const turn=plate?.62:1;
      // As the far edge recedes the yoke already foreshortens. Ease its
      // second contraction before the upper placket would reverse direction.
      const farRoll=s*s*(1-near);
      out[k]+=s*turn*(yoke*(16-9*edge)+shell*(15*near-7)*edge+neck*(8-15*edge)
        +farRoll*edge*(7*neck+3*shell))/1024;
      out[k+1]+=turn*((-x*s*.065+7*s*s*(1-edge))*yoke+neck*near*edge*s*s*6)/1536;
    }
    // Project the pleats around the pelvis, keeping the belt sewn down.
    // Query the radius in rest space: pulling the hem must not move the
    // point around the waist or alter the support leg.
    skirt(x,y,knight,out){
      const fall=fade((y-6)/(knight?393:595));
      const side=this.hip+this.twist*fall;
      const rim=fade(Math.abs(x)/(192+(knight?94:155)*fall));
      const front=1-rim;
      const radius=knight?77+31*fall:94+58*fall;
      const depth=radius*front-15*rim;
      const arc=1-.47*fall;
      out[0]=side*depth-x*arc*(1-Math.sqrt(1-side*side));
      out[1]=-x*side*(.093-.036*fall)+fall*side*side*(23*front-12*rim);
    }
    // The two white panels hang behind the hips. Their anchors follow
    // the belt, but the red piping recedes in the opposite direction to
    // the front pleats. Keep authored wind and pulls in the local frame.
    train(x,y,hand,out){
      const fall=fade(y/931);
      const side=this.hip+this.twist*fall*1.12;
      const radius=78*fade(y/462)+61*fall;
      out[0]=x*(Math.sqrt(1-side*side)-1)*(1-.24*fall)-side*radius;
      out[1]=-side*(x*.062+hand*47*fall)-side*side*18*fall;
    }
    // Fold the outboard fabric *after* projection, about the stitched
    // side seam on that row. Compressing both coordinates by the same
    // fraction keeps the weave tangent to the tilted placket. Both sides
    // keep positive width even as the far underarm goes behind the torso.
    wrap({cols,rows,baseUV,deformedPos:pos},sidePanel=false){
      if(!this.chest)return 0;
      const from=Math.round(cols*(334-207)/608),to=Math.round(cols*(692-207)/608);
      const right=this.chest>0,turn=fade(Math.abs(this.chest)/.78);
      const rise=clamp((right?this.L:this.R).weight/40);
      const back=sidePanel?fade((Math.abs(this.chest)-.28)/.50)*(43+9*rise):0;
      let extent=0;
      for(let r=0;r<=rows;r++){
        const start=r*(cols+1)*2,y=baseUV[start+1]*1536;
        const arc=turn*fade((y-687)/186);
        if(!arc)continue;
        const far=arc*(.59+.17*fade((y-926)/204)),near=.085*arc;
        // Unroll the existing cable knit behind the near arm. The shoulder
        // seam and front trim are fixed, the hem follows the pelvis.
        const width=back*fade((y-703)/142)*(1-.60*fade((y-981)/290));
        for(let c=0;c<=cols;c++){
          if(c>=from&&c<=to)continue;
          const away=(c>to)===right;
          const k=start+2*c,p=start+2*(c<from?from:to),t=away?far:near;
          pos[k]+=(pos[p]-pos[k])*t;
          pos[k+1]+=(pos[p+1]-pos[k+1])*t;
          if(!away&&width){
            const drape=width*fade(Math.abs(baseUV[k]-baseUV[p])*1024/86)/1024;
            pos[k]+=right?-drape:drape;
            extent=Math.max(extent,drape);
          }
        }
      }
      return extent;
    }
    vertex(l,u,v,out,k){
      if(this.chest&&(l.sewn||l.id==='body_base'||l.part==='collar_bridge'))
        this.bodice(u*1024-514,v*1536,out,k,l.id==='body_base');
      const side=u-.5,d=Math.abs(side),b=side<0?this.L:this.R;
      if(v<.374||v>.726||(!l.sewn&&d>.278))return;
      const base=l.part==='base_core'||l.part==='collar_bridge',plate=l.id==='body_base';
      // The medial end of a clavicle is seated at the sternum. Its outer
      // third rises with the shoulder socket, carrying the strap and the
      // exposed skin together. Retain the small rigid armour response.
      // Spread a 44 px shrug across at least 78 px of the pattern.
      // A narrower ramp can fold the outer seam on an overhead reach.
      const clavicle=fade((d-.029)/.139)*fade((v-.374)/.051);
      const cap=(plate?fade((d-.047)/.11)*fade((v-.399)/.048):clavicle)*fade((.612-v)/.135);
      // Attach the outer seam, then decay toward the placket and belt.
      // Do not drag the metal plate or stretch the calibration grid.
      const tension=fade((v-.411)/.073)*fade((.722-v)/.107);
      if(!plate&&l.part!=='base_core')this.performance?.offset(u,v,out,k);
      const flex=base||plate?0:this.softness*(l.part==='training_top'?.57:.95);
      const fold=tension*fade((d-.06)/.085)*(b.weight+b.y*.35);
      const x=side*this.stretch*tension;
      // The clavicle pivots about the sternum. Keep the painted skin and
      // the thin straps on one surface through the entire lift/release.
      const ridge=fade((d-.022)/.076)*fade((.162-d)/.066)
        *fade((v-.399)/.042)*fade((.525-v)/.065);
      const rise=clamp(-b.y,0,44);
      out[k]+=(cap*b.x*(plate?.10:.87)-Math.sign(side)*rise*ridge*(plate?0:.108))/1024+x*(plate?.12:1);
      out[k+1]+=(cap*b.y*(plate?.10:.969)-ridge*rise*(plate?0:.10))/1536;
      if(l.sewn&&this.placket&&side>.125){
        const edge=fade((side-.125)/.053)*fade((v*1536-650)/75)*fade((914-v*1536)/171);
        out[k]+=edge*this.placket*49/1024;
        out[k+1]-=edge*this.placket*25/1536;
      }
      if(flex>0){
        const pull=l.sewn?fade((v*1536-666)/91)*.13:1;
        const wrinkling=Math.sin(75*v+9*d);
        out[k]+=flex*(pull*tension*b.dragX+Math.sign(side)*fold*.086*wrinkling)/1024;
        out[k+1]+=flex*(pull*tension*(b.dragY+this.pressure*4)-fold*(.25+.072*wrinkling))/1536;
      }
    }
  }
  if(typeof module==='object')module.exports=Tailoring;else root.DailyTailoring=Tailoring;
})(globalThis);
