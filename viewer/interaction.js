// Input distances are CSS pixels; attachment and displacement use full artwork UV.
(() => {
  'use strict';
  const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
  const head=part=>part==='crown'||part==='cheek';
  const coarse=part=>head(part)||part==='sideHair'?'head':part==='backHair'?'hair_back':'torso';
  function region(cfg,l,u,v) {
    const m=cfg.landmarks,side=l.side||(u<m.faceCenter.x?'L':'R');
    if(l.profile){
      if(l.profile==='lock')return {part:'sideHair',side};
      return {part:l.profile==='cheek'?'cheek':'crown',side};
    }
    if(l.role){
      const hit=window.DailyWardrobe?.region(l,u,v,side);
      if(hit)return hit;
    }
    if(l.slot){
      if(l.slot==='wisp')return {part:'sideHair',side};
      if(l.slot==='sleeve')return {part:v>.868?'wrist':v<.737?'sleeve':'forearm',side};
      if(l.slot==='hand')return {part:v>.83?'wrist':'hand',side};
      if(l.slot==='skirt'||l.slot==='tail')return {part:'hem',side};
      if(l.slot==='shoe')return {part:'shoe',side};
      if(['thigh','shin','knee'].includes(l.slot))return {part:l.slot,side};
      return null;
    }
    switch(l.deformType){
      case 'back_hair':return {part:'backHair',side};
      case 'front_hair':
        return {part:l.side && v>m.faceCenter.y+.025?'sideHair':'crown',side};
      case 'head_base':
        return {part:v<m.faceCenter.y-.015?'crown':'cheek',side};
      case 'neck':return {part:'armor',side};
      case 'body_base':{
        if(l.id.startsWith('shoulder_'))return {part:'shoulder',side};
        if(l.id.startsWith('arm_'))return {part:v<.536?'shoulder':'sleeve',side};
        const d=Math.abs(u-m.faceCenter.x);
        // Before split, use the original upper-arm zone. New layers take precedence.
        if(!cfg.garmentRig&&d>.156) {
          return {part:v<.56?'shoulder':'sleeve',side};
        }
        const rig=cfg.garmentRig;
        const top=rig?.beltTop?.y??.703,bottom=rig?.beltBottom?.y??.762;
        return {part:v>=bottom?'hem':v>=top?'belt':v>(rig?.armorBottom?.y??.595)?'waist':'armor',side};
      }
      default:return null;
    }
  }

  class Contact {
    constructor(hit,e,height,aspect,pose,previous){
      Object.assign(this,hit);
      this.liveU=this.grabU; this.liveV=this.grabV;
      this.pointerId=e.pointerId; this.downTime=e.timeStamp;
      this.width=height*aspect; this.height=height;
      this.downX=e.clientX; this.downY=e.clientY;
      this.deadZone=e.pointerType==='touch'?10:6;
      this.start={...pose};
      this.phase='press'; this.elapsed=this.releaseAge=0;
      this.dx=this.dy=this.travel=0;
      this.weight=.34;
      if(previous?.part===this.part && previous.side===this.side && previous.phase==='release' && previous.releaseAge<.24){
        this.weight=Math.max(.34,previous.weight);
        this.repeat=true;
      }
      this.axis=null; this.turns=0; this.lastTurn=0; this.extreme=0;
      this.allowStroke=head(this.part);
      this.history=[[this.downTime,0,0]];
    }
    // Deliberate movement owns only that axis. Tiny diagonal jitter must
    // not discard a manually set pitch during a horizontal turn.
    claimAxes(locks){
      if(Math.abs(this.dx*this.width)>this.deadZone)locks.delete('faceX');
      if(Math.abs(this.dy*this.height)>this.deadZone)locks.delete('faceY');
    }
    // Use a fixed principal direction, including vertical + diagonal strokes.
    move(x,y,now){
      const px=x-this.downX,py=y-this.downY;
      this.travel=Math.max(this.travel,Math.hypot(px,py));
      if(this.travel<=this.deadZone)return false;
      if(this.phase!=='stroke')this.phase='drag';
      this.dx=px/this.width; this.dy=py/this.height;
      this.history.push([now,this.dx,this.dy]);
      while(this.history.length>2&&this.history[1][0]<now-95)this.history.shift();
      if(!this.allowStroke)return true;
      if(Math.abs(this.dx)>.065||Math.abs(this.dy)>.05){
        this.allowStroke=false;
        this.phase='drag';
        return true;
      }
      if(!this.axis){
        const dist=Math.hypot(px,py);
        this.axis=[px/dist,py/dist];
        this.extreme=dist; this.direction=1; this.lastTurn=now;
      }
      const t=px*this.axis[0]+py*this.axis[1];
      if((t-this.extreme)*this.direction>=0)this.extreme=t;
      else if(Math.abs(t-this.extreme)>=Math.max(10,.016*this.width)){
        const gap=now-this.lastTurn;
        if(gap>=48){
          this.turns=gap<=485?this.turns+1:0;
          this.direction*=-1;
          this.extreme=t;this.lastTurn=now;
          if(this.turns>=2)this.phase='stroke';
        }
      }
      return true;
    }
    velocity(now){
      const h=this.history,last=h[h.length-1];
      if(now-last[0]>95||h.length<2)return [0,0];
      const first=h.find(s=>s[0]>=now-95)||last;
      const scale=1000/Math.max(24,now-first[0]);
      return [1,2].map(i=>clamp((last[i]-first[i])*scale,-2.7,2.7));
    }
    finish(now){
      this.kind=this.phase==='press'?(now-this.downTime>=400?'hold':'tap'):this.phase;
      this.speed=this.velocity(now);
      this.phase='release';
      this.releasedAt=now;
      this.fromWeight=Math.max(this.weight,this.kind==='tap'?.78:0);
      return {part:this.part,side:this.side,kind:this.kind,layerId:this.layerId,speed:this.speed,at:now};
    }
    update(dt){
      this.elapsed+=dt;
      if(this.phase==='release'){
        this.releaseAge+=dt;
        const tail=this.kind==='tap'?.44:this.kind==='stroke'?.55:.34;
        const t=Math.min(1,this.releaseAge/tail);
        this.weight=this.fromWeight*(1-t)**2*(1+2*t);
        return t<1;
      }
      if(this.phase==='press'&&this.elapsed>=.4)this.phase='hold';
      const target=this.phase==='hold'?.66:this.phase==='drag'&&head(this.part)?0:this.repeat?.88:1;
      this.weight+=(target-this.weight)*-Math.expm1(-dt/(target===1?.033:.061));
      return true;
    }
    attach(mesh){
      const {indices,weights}=this.pin;
      const p=mesh.deformedPos;
      this.liveU=this.liveV=0;
      for(let i=0;i<3;i++){
        this.liveU+=p[indices[i]]*weights[i];
        this.liveV+=p[indices[i]+1]*weights[i];
      }
    }
  }

  // These are additive channels. An active audio track remains the only
  // source for the jaw opening, even when a smile lifts the mouth corners.
  const neutral={x:0,y:0,z:0,gx:0,gy:0,lean:0,left:0,right:0,browL:0,browR:0,smile:0,blush:0};
  function reaction(c) {
    if(!c||c.weight<.001)return neutral;
    const face=head(c.part), stroke=c.phase==='stroke'||c.kind==='stroke';
    const dragging=c.phase==='drag'||c.kind==='drag';
    if(face&&dragging)return neutral;
    if(c.onPanel)return neutral;
    const a=c.weight, sign=c.side==='L'?-1:1;
    const o={...neutral};
    const pulse=1-.32*clamp((c.elapsed-.14)/.23,0,1);
    if(c.part==='hand'||c.part==='wrist'){
      o.gx=a*clamp((c.liveU-.5)*1.73,-1,1);
      o.gy=a*clamp((.32-c.liveV)*1.75,-1,.8);
      o.x=6*o.gx;o.y=5*o.gy;o.z=-sign*2*a;
      o.smile=.61*a;o.browL=o.browR=.23*a;o.blush=.13*a;
    }else if(stroke||c.part==='crown'){
      o.y=a*(stroke?-4:-3.5);
      o.z=sign*a*(stroke?2:.9);
      o.gy=a*(stroke?.26:.73);
      o.gx=sign*a*.12;
      o.left=o.right=(stroke?.6:.22)*a*pulse;
      o.browL=o.browR=.34*a;
      o.smile=(stroke?.92:.41)*a;
      o.blush=a*(stroke?.34:.14);
    }else if(c.part==='cheek'){
      const turn=c.phase==='release'?clamp((c.releaseAge-.07)/.19,0,1):0;
      o.x=sign*a*(-4+8*turn);
      o.z=-sign*a*3.5;
      o.gx=sign*a*.79;
      o.gy=-.25*a;
      o.left=(sign<0?.68:.09)*a*pulse;
      o.right=(sign>0?.68:.09)*a*pulse;
      o.browL=(sign<0?.75:-.12)*a;
      o.browR=(sign>0?.75:-.12)*a;
      o.smile=.55*a;
      o.blush=.26*a;
    }else {
      const hair=c.part==='sideHair'||c.part==='backHair';
      const armor=['belt','waist','hem','armor'].includes(c.part);
      const side=armor?clamp((c.u-.5)*9,-.65,.65):sign;
      o.gx=side*a*.76;
      o.gy=-a*(armor?.92:.53);
      o.x=side*a*(hair?2.3:5.5);
      o.y=-a*(armor?4.4:2.2);
      o.z=-side*a*(hair?1.4:2.35);
      o.lean=-side*a*(hair?.25:armor?.6:1.25);
      o.browL=(side<0?.56:.22)*a; o.browR=(side>0?.56:.22)*a;
      o.left=o.right=.13*a*pulse;
      o.smile=(hair?.45:.2)*a;
    }
    return o;
  }
  // Head/eye direction already has its own follow response. Eyelids, brows
  // and mouth corners previously jumped to a new target in a single draw
  // when a press became a drag or a second cheek was tapped.
  const channels=['left','right','browL','browR','smile','blush'];
  class ExpressionResponse {
    constructor(){
      this.values={};
      this.cheeks=[{side:'L',sign:1},{side:'R',sign:-1}];
      this.reset();
    }
    reset(){
      for(const key of channels)this.values[key]=0;
      for(const cheek of this.cheeks)cheek.amount=0;
      this.active=false;
    }
    step(contact,dt){
      if(!contact&&!this.active)return neutral;
      const target=reaction(contact);
      const feedback=target===neutral?{...target}:target;
      this.active=false;
      // The other cheek recovers at its own contact point. A new press must
      // never teleport a dimple or instantly snap the first cheek flat.
      for(const q of this.cheeks){
        const hit=contact?.part==='cheek' && contact.side===q.side && Number.isFinite(contact.u);
        if(hit){
          const carry=q.amount>0 ? Math.exp(-dt/.042) : 0;
          q.u=contact.u+((q.u??contact.u)-contact.u)*carry;
          q.v=contact.v+((q.v??contact.v)-contact.v)*carry;
        }
        const goal=hit?contact.weight:0;
        q.amount+=(goal-q.amount)*-Math.expm1(-dt/(goal>q.amount ? .034 : .054));
        if(q.amount<.0001)q.amount=0;
        else this.active=true;
      }
      for(const key of channels){
        const x=this.values[key],y=target[key];
        const lid=key==='left'||key==='right';
        const tau=lid ? (y>x ? .032 : .052) : key==='blush' ? .105 : .056;
        const v=x+(y-x)*-Math.expm1(-dt/tau);
        feedback[key]=this.values[key]=Math.abs(v)<.0001?0:v;
        if(this.values[key])this.active=true;
      }
      return feedback;
    }
  }
  const api={Contact,coarse,region,head,reaction,ExpressionResponse};
  if(typeof module!=='undefined')module.exports=api;
  else window.AvatarInput=api;
})();
