/* A front illustration supports a bounded three-quarter turn. Drive the
 * thorax, pelvis and arm sockets from a single rest-space surface. The feet
 * remain in the floor solver and the head retains its own projection. */
((root)=>{
  'use strict';
  const {fade,clamp}=typeof module==='object'?require('./motion.js'):root.DailyMotion;
  const follow=(a,b,dt,rate)=>a+(b-a)*-Math.expm1(-dt*rate);
  const direction={left:-1,front:0,right:1};
  class Stance {
    constructor(){
      this.aim='front';this.lead=this.head=this.chest=this.hip=0;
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
    direct(dt,weight){
      const target=direction[this.aim]*weight;
      this.lead=follow(this.lead,target,dt,24);
      this.head=follow(this.head,this.lead,dt,10.4);
      this.gaze=clamp((this.lead-this.head)*1.42-this.head*.24,-.83,.83);
      return this;
    }
    step(st,dt){
      const face=clamp(st.faceX||0,-1,1),body=clamp(st.bodyX||0,-1,1);
      const turn=face*fade((Math.abs(face)-.12)/.64);
      const goal=clamp(.36*turn+.22*body+.10*this.head,-.53,.53);
      this.chest=follow(this.chest,goal,dt,9.1);
      this.hip=follow(this.hip,this.chest*.44,dt,6.9);
      if(Math.abs(this.chest)<1e-6)this.chest=0;
      if(Math.abs(this.hip)<1e-6)this.hip=0;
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
      const depth=(31+31*fade((y-620)/166))*(1-.53*belt);
      const curve=1-fade(Math.abs(d)/196);
      const perspective=Math.min(1,Math.abs(d)/205);
      this.dx=d*(c-1)+s*(depth*curve-15*perspective*perspective);
      this.dy=-d*s*.078;
    }
    // Project after local sewing. Use the same displacement for every
    // overlapping garment at the same UV, irrespective of fabric physics.
    cloth(u,v,out,k){
      if(!(this.chest||this.hip))return;
      this.at(u*1024,v*1536);
      out[k]+=this.dx/1024;
      out[k+1]+=this.dy/1536;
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
