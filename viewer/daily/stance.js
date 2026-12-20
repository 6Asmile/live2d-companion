/* A front illustration supports a bounded three-quarter turn. Drive the
 * thorax, pelvis and arm sockets from a single rest-space surface. The feet
 * remain in the floor solver and the head retains its own projection. */
((root)=>{
  'use strict';
  const {fade,clamp,mix,rad}=typeof module==='object'?require('./motion.js'):root.DailyMotion;
  const follow=(a,b,dt,rate)=>a+(b-a)*-Math.expm1(-dt*rate);
  const direction=Object.freeze({left:-27,front:0,right:27,
    'oblique-left':-55,'oblique-right':55,'profile-left':-90,'profile-right':90});
  // Allocate more time where the far eye meets the silhouette. This
  // monotone coordinate has unit slope at the front and at either ear.
  const travel=y=>y+Math.sign(y)*(8*fade((Math.abs(y)-22)/26)+24*fade((Math.abs(y)-31)/46));
  function yawAt(distance){
    const d=Math.abs(distance);
    if(d<=22)return distance;
    if(d>=109)return distance-Math.sign(distance)*32;
    let y=22+(d-22)*55/87;
    for(let i=0;i<4;i++){
      const h=clamp((y-22)/26),u=clamp((y-31)/46);
      y-=(travel(y)-d)/(1+48*h*(1-h)/26+144*u*(1-u)/46);
    }
    return Math.sign(distance)*y;
  }
  // Integral of smoothstep. Evaluate at elapsed time, not once per
  // video frame, so a low refresh rate doesn't skip the eased endpoints.
  const easeDistance=t=>t*t*t*(1-.5*t);
  function beginTurn(from,to,velocity,pace){
    const origin=travel(from),end=travel(to);
    // On a reversal, spend the incoming velocity before moving the other
    // way. Bound the braking arc by the remaining room at the ear.
    const reverse=(end-origin)*velocity<0;
    const room=travel(90)-Math.sign(velocity)*origin;
    const brake=reverse?Math.min(.135,2*room/Math.abs(velocity)):0;
    const start=origin+velocity*brake*.5,initial=reverse?0:velocity;
    const path=end-start,d=Math.abs(path);
    const ramp=Math.min(.18/pace,Math.sqrt(d/1000)/pace,initial?d/Math.abs(initial):Infinity);
    const cruise=path-initial*ramp*.5;
    const time=Math.max(ramp,Math.abs(cruise)/(160*pace));
    return {to,origin,start,end,brake,velocity,initial,ramp,time,speed:cruise/time,elapsed:0};
  }
  function advanceTurn(turn,dt){
    turn.elapsed+=dt;
    const {elapsed,brake,ramp,time,initial,speed}=turn;
    const t=elapsed-brake;
    if(t<0){
      const u=elapsed/brake;
      turn.rate=turn.velocity*(1-fade(u));
      return yawAt(turn.origin+turn.velocity*brake*(u-easeDistance(u)));
    }
    if(t<ramp){
      turn.rate=mix(initial,speed,fade(t/ramp));
      return yawAt(turn.start+initial*t+(speed-initial)*ramp*easeDistance(t/ramp));
    }
    if(t<time){
      turn.rate=speed;
      return yawAt(turn.start+initial*ramp*.5+speed*(t-ramp*.5));
    }
    const remaining=(time+ramp-t)/ramp;
    if(remaining<=0){turn.rate=0;return turn.to;}
    turn.rate=speed*fade(remaining);
    return yawAt(turn.end-speed*ramp*easeDistance(remaining));
  }
  class Stance {
    static get directions(){return direction;}
    constructor(){
      this.aim='front';this.lead=this.head=this.chest=this.hip=0;
      this.yaw=this.rate=this.intent=this.profile=this.blinkRest=0;this.turnBlink=false;
      this.deep=this.yoke=this.relative=this.crossing=this.release=0;
      this.backAngle=this.backEnd=this.followHair=0;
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
    direct(dt,weight,atTemple=false,contact=null,preview=null,pace=preview ? .73 : 1){
      // A raised hand keeps planted feet steady. The temple is attached
      // to the moving skull, so the head is still free to look around.
      const angle=direction[preview||this.aim],before=Math.abs(this.yaw);
      this.gripped=Number.isFinite(contact?.startYaw);
      this.intent=angle;
      this.suspended=this.gripped||weight<.995||!!atTemple;
      let goal=angle*weight;
      this.waitingForFoot=!!this.support&&!this.gripped&&weight===1&&this.support.intent!==angle&&
        Math.abs(angle-this.support.yaw)>35;
      const leadEye=this.waitingForFoot?clamp((angle-this.support.yaw)/55,-1,1):0;
      if(this.waitingForFoot)goal=this.support.yaw+leadEye*16;
      if(this.gripped){
        // Vertical dragging pitches the same profile. Travel back toward
        // the front only as far as the user's horizontal displacement.
        const gap=contact.deadZone/contact.width,dx=contact.dx;
        const delta=contact.phase==='stroke'?0:Math.sign(dx)*Math.max(0,Math.abs(dx)-gap);
        goal=clamp(contact.startYaw+delta*436,-90,90);
      }
      this.crossing=follow(this.crossing,Math.abs(goal)>27||before>27||this.gripped?1:0,dt,11);
      const span=Math.abs(goal-this.yaw);
      if(span<(this.gripped?.001:1e-7)){
        this.yaw=goal;this.turn=null;this.rate=0;
      }else if(this.gripped||weight>0&&weight<1){
        // A pointer or walking blend moves the target every frame. It
        // owns the head immediately and must not keep restarting a turn.
        this.turn=null;
        const origin=travel(this.yaw);
        const delta=clamp((travel(goal)-origin)*-Math.expm1(-dt*13),-160*dt,160*dt);
        this.yaw=yawAt(origin+delta);
        this.rate=dt>0?delta/dt:0;
      }else{
        pace=clamp(pace,.35,1);
        if(this.turn?.to!==goal||this.turn.pace!==pace){
          this.turn=beginTurn(this.yaw,goal,this.rate,pace);
          this.turn.pace=pace;
        }
        this.yaw=advanceTurn(this.turn,dt);
        this.rate=this.turn.rate;
      }
      const now=Math.abs(this.yaw);
      this.profile=Math.sign(this.yaw)*clamp((now-27)/63);
      this.blinkRest=Math.max(0,this.blinkRest-dt);
      this.turnBlink=this.blinkRest===0&&((before<41&&now>=41)||(before>71&&now<=71));
      if(this.turnBlink)this.blinkRest=1.02;
      const anticipation=clamp(goal-this.yaw,-16,16);
      const target=clamp((Math.abs(goal)>27||this.profile?this.yaw+anticipation:goal)/27,-1,1);
      this.lead=follow(this.lead,target,dt,24);
      this.head=follow(this.head,this.lead,dt,10.4);
      this.gaze=clamp((this.lead-this.head)*1.42-this.head*.24+this.profile*.46+leadEye*.32,-.83,.83);
      return this;
    }
    step(st,dt,load=0){
      st.profile=this.profile;
      // The shoulder girdle settles a little later than the hip.
      this.release=follow(this.release,Math.abs(load),dt,10.5);
      if(this.release<1e-6)this.release=0;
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
      this.hip=follow(this.hip,this.waitingForFoot&&this.support?this.support.hip:
        this.chest*(.44+.04*fade(u)),dt,6.9);
      // Tresses clear the shoulder in two stages. Store the lag angle,
      // not a displacement in screen pixels, so zoom cannot add energy.
      this.backAngle=follow(this.backAngle,this.chest,dt,12);
      this.backEnd=follow(this.backEnd,this.backAngle,dt,7.5);
      this.followHair=clamp(this.chest-this.backEnd,-.48,.48);
      if(Math.abs(this.chest)<1e-6)this.chest=0;
      if(Math.abs(this.hip)<1e-6)this.hip=0;
      this.relative=yaw-this.chest;
      this.deep=fade((Math.abs(this.chest)-.465)/.43);
      this.yoke=fade((Math.abs(this.chest)-.31)/.72);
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
      // The near shoulder blade sits behind the sternum. Carry the
      // socket, skin and cloth together. The neck pivot and belt stay put.
      if(this.deep&&d*s<0){
        const blade=this.deep*fade(-d*s/135)*fade((y-613)/108)*fade((1102-y)/238);
        this.dx-=s*blade*18;
        this.dy-=blade*5;
      }
      // The shoulder girdle rolls over the rib cage. Bring the near
      // socket forward and wrap the far one behind the collar. This is
      // shared by the humerus, the skin join and the upper seam. The neck
      // pivot and waist stay fixed in the original skeleton.
      const yoke=this.yoke*fade((y-637)/73)*fade((850-y)/129);
      if(yoke){
        const outer=fade(Math.abs(d)/176);
        this.dx-=d*yoke*(.061+.033*outer);
        this.dy-=d*s*yoke*.022;
        this.dy+=this.release*outer*yoke*(4.8+clamp(d*s/89,-1,1)*2.1);
      }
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
      // The near elbow hangs beside the ribs while its wrist clears the
      // side seam. Let the other sleeve recede beneath the far armhole.
      return {upper:this.deep*(near?-.204:-.256),fore:this.deep*(near?-.279:-.303)};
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
