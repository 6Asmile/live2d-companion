// Channel ownership: gesture targets -> body follow -> short release -> materials.
// Angles use the editor's control units until the renderer consumes the pose.
(() => {
  'use strict';
  const clamp=(x,r)=>Math.max(-r,Math.min(r,x));
  const ease=t=>{t=clamp(Math.max(0,t),1);return t*t*(3-2*t);};
  const ramp=(t,start,end)=>ease((t-start)/(end-start));
  const follow=(current,goal,dt,tau)=>current+(goal-current)*-Math.expm1(-dt/tau);
  function accent(t,peak=.37,hold=.49){
    // Anticipation, emphasis, suspension and a small counter-movement.
    return -.095*ramp(t,0,.105)+1.095*ramp(t,.105,peak)
      -1.065*ramp(t,hold,.856)+.065*ramp(t,.856,1);
  }
  // A slightly shorter inhale, with a smooth turnaround at both extremes.
  // Relative phase modulation is small enough for time to stay monotonic.
  function breath(t) {
    const cycles=.259*t+.026*Math.sin(.72*t)+.2;
    const u=cycles-Math.floor(cycles);
    const q=u<.40?u/.40:(1-u)/.60;
    return -.78*(.94+.06*Math.sin(1.12*t))*Math.cos(Math.PI*q);
  }

  // Time a small performance to the six phrases of the example recording.
  // [pitch, roll, torso, beat centre]. The curves decay during real pauses.
  const beats=[[-4.8,1.5,.4,.45],[1.6,-3.8,-1.5,.53],[-3.6,2.6,.7,.40],
               [1.3,4.4,1.9,.59],[-2.8,-1.7,-.5,.32],[-4.1,-2.9,-1.5,.55]];
  function performanceAt(phrases,time) {
    const pose={pitch:0,roll:0,sway:0,eye:0,brow:0};
    for(let i=0;i<phrases.length;i++){
      const [start,end]=phrases[i];
      if(time<start-.16 || time>end+.18)continue;
      const [pitch,roll,sway,center]=beats[i%beats.length];
      const phase=(time-start+.08)/(end-start+.20);
      const emphasis=accent(phase,center-.06,center+.035);
      const lean=accent(phase,.39,.63);
      pose.pitch+=pitch*emphasis;
      pose.roll+=roll*lean;
      pose.sway+=sway*lean;
      pose.eye-=roll*.026*accent((time-start+.15)/(end-start+.16),.28,.49);
      pose.brow+=Math.max(0,emphasis)*.12;
    }
    return pose;
  }

  class BodyMotion {
    constructor(){this.reset();}
    reset(){
      this.waistX=this.waistZ=this.vx=this.vy=this.clock=0;
      this.support=this.goal=0;
      this.next=3.4;this.index=0;this.coast=null;
    }
    idle(dt,gain,phase){
      if(!gain)return 0;
      this.clock+=dt;
      if(this.clock>=this.next){
        this.index=(this.index+1)%6;
        this.goal=[0,.82,-.47,0,-.86,.44][this.index];
        this.next=this.clock+[3.6,4.7,2.8,4.3,5.1,3.8][this.index];
      }
      const amount=phase==='speaking'?.35:phase==='thinking'?.55:1;
      this.support=follow(this.support,this.goal*amount,dt,.72);
      return gain*this.support;
    }
    startRelease(contact){
      if(contact.kind!=='drag')return;
      const [x,y]=contact.speed;
      // The pose keeps its measured velocity. A fast hand leaving the stop can
      // add momentum; a pause eliminates the old impulse.
      this.coast={elapsed:0,vx:clamp(this.vx*.60+x*18,146),vy:clamp(this.vy*.60-y*14,110)};
    }
    head(p,locks,goalX,goalY,dt) {
      const oldX=p.faceX,oldY=p.faceY;
      const c=this.coast;
      if(c){
        // Analytic critically damped release around the moving idle/gaze target.
        const w=14, k=Math.exp(-w*dt);
        const x=p.faceX-goalX,y=p.faceY-goalY;
        const qx=c.vx+w*x,qy=c.vy+w*y;
        if(!locks.has('faceX'))p.faceX=clamp(goalX+(x+qx*dt)*k,30);
        if(!locks.has('faceY'))p.faceY=clamp(goalY+(y+qy*dt)*k,30);
        c.vx=(c.vx-w*qx*dt)*k;
        c.vy=(c.vy-w*qy*dt)*k;
        c.elapsed+=dt;
        if(c.elapsed>.56)this.coast=null;
      }else{
        if(!locks.has('faceX'))p.faceX=follow(oldX,goalX,dt,.108);
        if(!locks.has('faceY'))p.faceY=follow(oldY,goalY,dt,.108);
      }
      if(dt>0){
        this.vx=follow(this.vx,(p.faceX-oldX)/dt,dt,.038);
        this.vy=follow(this.vy,(p.faceY-oldY)/dt,dt,.038);
      }
    }
    lower(p,dt,locked){
      this.waistX=locked?p.bodyX:follow(this.waistX,p.bodyX*.56,dt,.292);
      this.waistZ=locked?p.bodyZ:follow(this.waistZ,p.bodyZ*.38,dt,.332);
    }
  }
  // Pointer coordinates use the canvas. Resolve them against the projected
  // face in isotropic head radii so pan, zoom and character movement cannot
  // invert the gaze. Small movements recruit the eyes before the neck.
  function sightLine(p,screenAspect,cam,offset,cfg) {
    const {faceCenter:m,faceRx:r}=cfg.landmarks;
    const unit=r*cfg.aspect*cam.zoom;
    const x=(p.nx*.5*screenAspect-cam.x-offset.x-(m.x-.5)*cfg.aspect*cam.zoom)/unit;
    const y=(p.ny*.5+cam.y+offset.y-(m.y-.5)*cam.zoom)/unit;
    return {headX:Math.tanh(x/3.45),headY:Math.tanh(y/2.95),
            eyeX:Math.tanh(x/1.86),eyeY:Math.tanh(y/1.68)};
  }
  // Normalised camera coordinates are measured in canvas heights. The
  // world point under the cursor stays fixed along the entire eased zoom.
  function zoomAt(target,cam,offset,x,y,factor,minZoom=.55) {
    const zoom=Math.max(minZoom,Math.min(3.6,target.zoom*factor));
    if(zoom===target.zoom)return;
    const ratio=zoom/cam.zoom;
    target.x=x-offset.x-(x-cam.x-offset.x)*ratio;
    target.y=y-offset.y-(y-cam.y-offset.y)*ratio;
    target.zoom=zoom;
  }
  const api={BodyMotion,accent,ramp,breath,performanceAt,sightLine,zoomAt};
  if(typeof module!=='undefined')module.exports=api;
  else window.AvatarMotion=api;
})();
