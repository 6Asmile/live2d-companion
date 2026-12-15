/* A front illustration supports a bounded three-quarter turn. Drive the
 * thorax, pelvis and arm sockets from a single rest-space surface. The feet
 * remain in the floor solver and the head retains its own projection. */
((root)=>{
  'use strict';
  const {fade,clamp,mix,rad}=typeof module==='object'?require('./motion.js'):root.DailyMotion;
  const follow=(a,b,dt,rate)=>a+(b-a)*-Math.expm1(-dt*rate);
  const direction={left:-27,front:0,right:27,'profile-left':-90,'profile-right':90};
  class Stance {
    constructor(){
      this.aim='front';this.lead=this.head=this.chest=this.hip=0;
      this.yaw=this.profile=this.blinkRest=0;this.turnBlink=false;
      this.deep=this.relative=this.crossing=0;
      this.dx=this.dy=this.neckX=this.neckY=0;
      this.sine=this.hipSin=0;this.cosine=this.hipCos=1;
    }
    face(id){
      if(!Object.hasOwn(direction,id))return false;
      this.aim=id;
      return true;
    }
    // The eyes acquire a new target while the head is still accelerating.
    // At rest they look slightly back towards the viewer. A gesture, drag
    // or automatic demo temporarily owns the gaze without losing the stance.
    direct(dt,weight,atTemple=false,contact=null){
      // Reacquire the front hair guides when the fingertips need to
      // meet the temple. The pose choice itself survives the gesture.
      const angle=direction[this.aim],before=Math.abs(this.yaw);
      this.gripped=Number.isFinite(contact?.startYaw);
      let goal=clamp(angle,atTemple?-27:-90,atTemple?27:90)*weight;
      if(this.gripped){
        // Vertical dragging pitches the same profile. Travel back toward
        // the front only as far as the user's horizontal displacement.
        const gap=contact.deadZone/contact.width,dx=contact.dx;
        const delta=contact.phase==='stroke'?0:Math.sign(dx)*Math.max(0,Math.abs(dx)-gap);
        goal=clamp(contact.startYaw+delta*436,-90,90);
      }
      this.crossing=follow(this.crossing,Math.abs(goal)>27||before>27||this.gripped?1:0,dt,11);
      // Ease out of the previous stance. A reversal can start anywhere
      // in the arc. Never let an outdated command carry the head past it.
      const span=Math.abs(goal-this.yaw);
      if(this.destination!==goal){
        this.travel=0;
        this.destination=goal;
      }
      this.travel+=dt;
      const speed=154-38*fade((before-35)/16)*fade((73-before)/12);
      const acceleration=this.gripped?1:.3+.7*fade(this.travel/.168);
      const step=Math.min(speed*dt*acceleration,span*-Math.expm1(-dt*10.8));
      this.yaw+=Math.sign(goal-this.yaw)*step;
      if(Math.abs(goal-this.yaw)<.018)this.yaw=goal;
      const now=Math.abs(this.yaw);
      this.profile=Math.sign(this.yaw)*clamp((now-27)/63);
      this.blinkRest=Math.max(0,this.blinkRest-dt);
      this.turnBlink=this.blinkRest===0&&((before<41&&now>=41)||(before>71&&now<=71));
      if(this.turnBlink)this.blinkRest=.82;
      const anticipation=clamp(goal-this.yaw,-16,16);
      const target=clamp((Math.abs(goal)>27||this.profile?this.yaw+anticipation:goal)/27,-1,1);
      this.lead=follow(this.lead,target,dt,24);
      this.head=follow(this.head,this.lead,dt,10.4);
      this.gaze=clamp((this.lead-this.head)*1.42-this.head*.24+this.profile*.46,-.83,.83);
      return this;
    }
    step(st,dt){
      st.profile=this.profile;
      // The old 27-degree portrait and the registered side keys share
      // one turn clock. Without this handoff the low-pass gaze controller
      // can still be looking left as the right-hand profile is revealed.
      const heading=Math.sign(this.yaw),u=Math.abs(this.profile);
      const arc=fade((Math.abs(this.yaw)-13)/24);
      const faceToward=(24.5/30)*Math.sin(clamp(this.yaw/40,-1,1)*Math.PI*.5);
      if(this.crossing>.001)st.faceX=mix(st.faceX||0,faceToward,this.crossing);
      if(arc)st.faceX=mix(st.faceX||0,heading*24.5/30,arc);
      const face=clamp(st.faceX||0,-1,1),body=clamp(st.bodyX||0,-1,1);
      const turn=face*fade((Math.abs(face)-.12)/.64);
      const small=clamp(.36*turn+.22*body+.10*this.head,-.53,.53);
      const goal=mix(small,heading*(.48+.419*fade(u)),fade(u/.35));
      this.chest=follow(this.chest,goal,dt,9.1+u*3);
      // Limit neck twist relative to the actual sternum, including the
      // first frame after a drag, a gesture or a change of direction.
      const yaw=this.yaw*rad;
      this.chest=clamp(this.chest,yaw-51*rad,yaw+51*rad);
      this.hip=follow(this.hip,this.chest*(.44+.04*fade(u)),dt,6.9);
      if(Math.abs(this.chest)<1e-6)this.chest=0;
      if(Math.abs(this.hip)<1e-6)this.hip=0;
      this.relative=yaw-this.chest;
      this.deep=fade((Math.abs(this.chest)-.465)/.43);
      this.sine=Math.sin(this.chest);this.cosine=Math.cos(this.chest);
      this.hipSin=Math.sin(this.hip);this.hipCos=Math.cos(this.hip);
      this.at(514,608);
      this.neckX=this.dx/1024;this.neckY=this.dy/1536;
      st.torsoYaw=this.chest;
    }
    // Centre front of the bodice lies in front of the shoulder axis. At
    // either arm socket the depth decays to zero. Blend to the pelvic yaw
    // towards the belt. Values are in pixels and never accumulate per draw.
    at(x,y){
      const belt=fade((y-774)/364);
      const s=this.sine+(this.hipSin-this.sine)*belt;
      const c=this.cosine+(this.hipCos-this.cosine)*belt;
      const d=x-514;
      const depth=(31+(31+9*this.deep)*fade((y-620)/166))*(1-.53*belt);
      const curve=1-fade(Math.abs(d)/(196+this.deep*32));
      const perspective=Math.min(1,Math.abs(d)/205);
      // In a deep turn the front of the rib cage passes in front of
      // the far shoulder. Carry the sternum, straps and jacket together.
      const rib=this.deep*fade((y-642)/171)*(1-.86*belt);
      this.dx=d*(c-1)+s*(depth*curve-15*perspective*perspective+rib*45);
      this.dy=-d*s*(.078+.043*this.deep*(1-belt));
    }
    // Project after local sewing. Use the same displacement for every
    // overlapping garment at the same UV, irrespective of fabric physics.
    cloth(u,v,out,k){
      if(!(this.chest||this.hip))return;
      this.at(u*1024,v*1536);
      out[k]+=this.dx/1024;
      out[k+1]+=this.dy/1536;
    }
    // A relaxed arm hangs in the shoulder frame. In profile its outer
    // angle is foreshortened, and the palm faces slightly forward.
    resting(side){
      const near=side*this.sine<0;
      return {upper:this.deep*(near?-.115:-.212),fore:this.deep*(near?-.189:-.24)};
    }
    joint(x,y,point){
      if(this.chest||this.hip){
        this.at(x,y);
        point[0]+=this.dx;
        point[1]+=this.dy;
      }
      return point;
    }
  }
  if(typeof module==='object')module.exports=Stance;else root.DailyStance=Stance;
})(globalThis);
