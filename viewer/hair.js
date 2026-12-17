// Residual motion in character space. The head rig still owns the projected
// silhouette, including the attachment of each lock to the turning temple.
(() => {
  'use strict';
  const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
  const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
  const mix=(a,b,t)=>a+(b-a)*t;
  const limit=(x,r)=>x/Math.sqrt(1+x*x/(r*r));

  // Rest centre lines traced on the original full-canvas UVs. The back
  // curtain is broad, so the lateral guides follow its visible outer edges.
  const guides={
    front_hair: [[.49,.15],[.488,.192],[.49,.23],[.493,.27]],
    front_side_L: [[.37,.27],[.385,.343],[.389,.414],[.370,.493],[.353,.57],[.386,.64]],
    front_side_R: [[.626,.27],[.617,.343],[.613,.414],[.628,.493],[.648,.57],[.618,.64]],
    back_left: [[.429,.174],[.374,.27],[.367,.375],[.33,.466],[.277,.56],[.206,.66],[.155,.742]],
    back_center: [[.502,.15],[.502,.26],[.502,.38],[.502,.50],[.502,.62],[.502,.73],[.502,.84]],
    back_right: [[.58,.174],[.632,.27],[.64,.375],[.68,.466],[.733,.56],[.804,.66],[.85,.742]]
  };
  const markers={
    front_side_L: [[.37,.27],[.377,.47],[.386,.64]],
    front_side_R: [[.626,.27],[.621,.47],[.618,.64]],
    front_hair: [[.49,.15],[.49,.219],[.493,.27]],
    back_left: [[.429,.174],[.332,.466],[.155,.742]],
    back_center: [[.502,.15],[.502,.5],[.502,.83]],
    back_right: [[.58,.174],[.678,.466],[.85,.742]]
  };

  // Generalized coordinates are link angle and angular velocity. Integrating
  // them instead of free particles enforces link length even at low FPS.
  class Chain {
    constructor(layer,aspect) {
      this.id=layer.id;
      this.path=guides[layer.id];
      this.aspect=aspect;
      this.side=layer.side==='L'?-1:layer.side==='R'?1:0;
      this.back=layer.deformType==='back_hair';
      this.fringe=layer.id==='front_hair';
      const n=this.path.length;
      this.arc=new Float64Array(n);
      this.links=[];
      this.wave=new Float64Array(4);
      for(let j=0;j<n;j++){
        const [u,v]=this.path[j], [x,y]=this.path[Math.max(0,j-1)];
        const dx=(u-x)*aspect,dy=v-y;
        if(j)this.arc[j]=this.arc[j-1]+Math.hypot(dx,dy);
        this.links.push({dx,dy,theta:0,speed:0,x:0,y:0,twist:0});
      }
      this.length=this.arc[n-1];
      this.omega=this.fringe?39:this.back?20:this.side<0?24:23;
      this.restOmega=this.omega;this.damping=1;
      this.radius=this.fringe?.079:this.back?.194:.136;
      this.vertices=[];
      this.stride=layer.cols+1;
      this.bounds=layer.bbox;
      this.rows=layer.rows;
      if(this.side)this.curve=new Float32Array((layer.rows+1)*3);
      // Every mesh row intersects one guide segment. Interpolating arc length
      // along that segment avoids changes of segment near the curled tips.
      const [x0,y0,x1,y1]=layer.bbox;
      for(let r=0;r<=layer.rows;r++){
        const v=mix(y0,y1,r/layer.rows);
        let j=1;
        while(j<n-1 && v>this.path[j][1])j++;
        const [ax,ay]=this.path[j-1], [bx,by]=this.path[j];
        const t=clamp((v-ay)/(by-ay),0,1);
        const arc=mix(this.arc[j-1],this.arc[j],t);
        for(let c=0;c<=layer.cols;c++){
          const u=mix(x0,x1,c/layer.cols);
          const lateral=(u-mix(ax,bx,t))*aspect;
          // Shared side-lock pixels at the temples and overlapping columns
          // of the rear curtain must stay welded under all three drivers.
          let w;
          if(this.side)w=smooth(.318,.411,v);
          else if(this.fringe)w=smooth(.16,.227,v)*(1-smooth(.052,.094,Math.abs(u-.493)));
          else w=smooth(.23,.39,v);
          const seam=this.back?smooth(.057,.19,Math.abs(u-.502)):1;
          const centerT=clamp((v-.15)/.69,0,1);
          const inward=mix(.002,.014,smooth(.339,.414,v));
          const shoulder=smooth(.403,.447,v)*(1-smooth(.51,.605,v));
          const q=clamp(arc/this.length,0,1)*3;
          this.vertices.push({j,t,arc,w,seam,centerT,inward,shoulder,node:Math.min(2,q|0),phase:q-Math.min(2,q|0),lateral:clamp(lateral,-.03,.03)});
        }
      }
      this.reset();
    }

    reset(){
      for(const q of this.links)q.theta=q.speed=q.x=q.y=q.twist=0;
      this.pullX=this.pullY=this.vx=this.vy=this.grip=0;
      this.near=this.shoulderLift=this.drape=0;this.contact=null;this.curve?.fill(0);this.wave.fill(0);
      this.sweep=0;this.brushSpeed=0;this.trail=0;this.tv=0;
      this.released=false;
      this.strokeU=.493;
    }

    // A pointer stays attached to its captured rest position. Project the
    // grip onto two adjacent guide nodes and interpolate by arc length.
    hold(c){
      const u=c.u,v=c.v;
      let best=Infinity;
      for(let j=1;j<this.path.length;j++){
        const [x,y]=this.path[j-1], q=this.links[j];
        const dx=(u-x)*this.aspect,dy=v-y;
        const t=clamp((dx*q.dx+dy*q.dy)/(q.dx*q.dx+q.dy*q.dy),0,1);
        const d=(dx-q.dx*t)**2+(dy-q.dy*t)**2;
        if(d<best){
          best=d;
          this.segment=j;
          this.fraction=t;
          this.grip=mix(this.arc[j-1],this.arc[j],t);
        }
      }
    }

    setContact(c){
      if(c && c!==this.contact){
        this.hold(c);
        if(this.fringe && Math.abs(this.pullX)+Math.abs(this.pullY)<.00025)this.strokeU=c.u;
        this.released=false;
      }
      this.contact=c;
      if(!c || this.released || c.phase!=='release')return;
      this.released=true;
      // A quick tap can start and finish between animation frames.
      const tap=c.kind==='tap', dir=this.side||(this.id==='back_left'?-1:1);
      const speedX=tap ? (this.fringe?0:.078*dir) : clamp((c.speed?.[0]||0)*.12,-.19,.19);
      const speedY=tap ? (this.fringe?.062:.021) : clamp((c.speed?.[1]||0)*.08,-.12,.12);
      this.vx+=speedX;
      this.vy+=speedY;
      // Only the two neighbouring links inherit angular momentum. Rest
      // length and bend limits then carry it on to the ungripped tips.
      const impulse=clamp(speedX*6,-1.05,1.05);
      const j=this.segment;
      if(j>1)this.links[j-1].speed+=(1-this.fraction)*impulse;
      this.links[j].speed+=this.fraction*impulse;
    }

    // Bend the side lock along its measured guide instead of pulling one
    // region of the canvas across the jaw. Each segment retains its own
    // length. Above the jaw the temple limits inward motion much sooner
    // than outward motion. Below the hand the free end follows the trail.
    projectLock(){
      const side=this.side,points=this.curve;
      const [x0,v0,x1,v1]=this.bounds,dv=(v1-v0)/this.rows;
      const up=clamp(-this.pullY*10,-.55,1);
      const inward=smooth(-.034,.034,-side*this.pullX);
      let x=0,y=0,angle=0;
      for(let r=1;r<=this.rows;r++){
        const b=this.vertices[r*this.stride],link=this.links[b.j];
        const v=v0+(r-.5)*dv;
        const lift=smooth(.34,.49,v);
        const passage=mix(smooth(.319,.425,v),smooth(.381,.522,v),inward);
        const below=smooth(this.grip-.026,this.grip+.095,b.arc);
        const grip=mix(this.pullX,this.trail,below*.78);
        const guided=1.24*Math.tanh(grip*6.86);
        const arc=guided*(1-.86*below)+side*up*.34*(1-1.7*below);
        const target=arc*passage;
        angle+=clamp(target-angle,-dv*10,dv*10);
        const tangent=Math.atan2(link.dx,link.dy);
        const a=clamp(tangent+angle,-1.13,1.13);
        const d=dv/Math.cos(tangent);
        // A downward tug straightens a strand but does not pull its
        // root off the temple. An upward tug folds it back at the tip.
        const stretch=1-clamp(up,-.4,1)*lift*.073;
        x+=d*(stretch*Math.sin(a)-Math.sin(tangent));
        y+=d*stretch*Math.cos(a)-dv;
        const i=r*3;
        points[i]=x;points[i+1]=y;points[i+2]=angle;
      }
    }

    // Four progressively slower transport nodes feed a travelling bend into
    // the existing length-constrained guides. Adjacent lag is signed, so
    // a reversing head creates an S while a held pose becomes motionless.
    relay(h,velocity,speed,enabled){
      const p=this.wave;
      if(!enabled||this.fringe){p.fill(0);return;}
      const delay=(this.back?.057:.042)*Math.sqrt(this.flex)/this.rate;
      let drive=.024*Math.tanh(velocity*4.5)*speed;
      for(let j=0;j<4;j++){
        const previous=p[j];
        p[j]+=(drive-p[j])*-Math.expm1(-h/(delay*(1+j*.18)));
        drive=previous;
      }
    }
    advance(h,drive,roll,wind){
      const c=this.contact;
      const w=this.omega, gravity=.23;
      const damping=this.fringe?1.25:this.back?1.16:.99;
      const maxAngle=this.fringe?.112:this.back?.088:.134;
      const freedom=this.extended&&this.loose?this.flex:0;
      let px=0,py=0, angle=0;
      for(let j=1;j<this.links.length;j++){
        const q=this.links[j];
        const f=this.arc[j]/this.length;
        // Gravity biases the free end toward vertical. Bending stiffness
        // transmits the preceding link's turn with a finite propagation time.
        const target=drive+wind*(.6+f)-roll*.34;
        const forcing=j===1?target:angle+wind*.075*f+freedom*.086*wind*f;
        const torque=forcing-(1-gravity)*q.theta-gravity*Math.sin(q.theta);
        q.speed=clamp(q.speed+h*(w*w*torque-this.damping*damping*(1-.065*freedom)*w*q.speed),-6,6);
        const next=q.theta+h*q.speed;
        q.theta=clamp(next,Math.max(-maxAngle,angle-.11),Math.min(maxAngle,angle+.11));
        if(next!==q.theta)q.speed*=.33;
        angle=q.theta;
        // Convert the articulated coordinates to offsets from the drawn
        // curve. Only these offsets are added after the rigid projection.
        const s=Math.sin(angle),d=Math.cos(angle)-1;
        px+=q.dx*d+q.dy*s;
        py+=q.dy*d-q.dx*s;
        q.x=px;
        q.y=py;
        q.twist=s;
      }
      // Direct pressure remains available when secondary motion is muted.
      const pressed=c && c.phase!=='release';
      const sign=this.side||(this.id==='back_left'?-1:1);
      const weight=pressed?c.weight:0;
      // The captured triangle stays fixed. Only a short petting stroke is
      // allowed to slide its pressure patch along neighbouring bangs.
      if(this.fringe && pressed){
        const target=c.u+(c.phase==='stroke'?clamp(c.dx,-.055,.055):0);
        this.strokeU=mix(this.strokeU,target,-Math.expm1(-h/.023));
      }
      const loose=this.extended&&!this.fringe;
      const reach=loose?(this.back?.174:.202)*this.sensitivity:.025;
      const x=pressed?weight*((this.fringe?0:sign*.004)+reach*Math.tanh(c.dx*(loose?3.82:21))):0;
      const y=pressed?weight*((this.fringe?.004:.001)+(loose?.086*this.sensitivity:.009)*Math.tanh(c.dy*(loose?7:29))):0;
      const k=pressed?49:loose?17/Math.sqrt(this.flex):19;
      const speed=loose?2.65:.58;
      const drag=loose&&!pressed?1.04:1.42;
      this.vx=clamp(this.vx+h*((x-this.pullX)*k*k-drag*k*this.vx),-speed,speed);
      this.vy=clamp(this.vy+h*((y-this.pullY)*k*k-drag*k*this.vy),-speed*.63,speed*.63);
      this.pullX+=h*this.vx;
      this.pullY+=h*this.vy;
      if(loose){
        // A second damped spring carries the impulse down the free length
        // after the grip point. The follicle remains welded to the head.
        const wt=23/Math.sqrt(this.flex);
        this.tv+=h*((this.pullX-this.trail)*wt*wt-1.09*wt*this.tv);
        this.trail+=this.tv*h;
        if(Math.abs(this.trail)+Math.abs(this.tv)<1e-7)this.trail=this.tv=0;
      }
    }
  }

  class HairRig {
    constructor(cfg){
      this.aspect=cfg.aspect;
      this.chains=Object.create(null);
      this.markers=markers;
      for(const l of cfg.layers){
        if(guides[l.id])this.chains[l.id]=new Chain(l,cfg.aspect);
      }
      this.list=Object.values(this.chains);
      // Guide strips sample the original painted locks. Their dynamics are
      // independent, with a welded temple and a shared pressure attachment.
      this.strands={};
      for(const l of cfg.layers){
        const g=this.chains[l.id];
        if(!g||g.id==='back_center')continue;
        const weights=g.fringe?[.84,1.15,.92,1.08]:g.back?[.75,.89]:[.57,.86];
        this.strands[l.id]=weights.map((rate,index)=>{
          const guide=new Chain(l,cfg.aspect);
          guide.ratio=rate;guide.damping=.91+index*.057;
          return guide;
        });
      }
      this.profile('classic');
      this.reset();
    }
    profile(name,speed=1,rebound=1){
      this.soft=name==='soft';
      this.follow=clamp(speed,.65,1.45);
      this.rebound=clamp(rebound,.70,1.40);
      for(const g of this.list){
        g.omega=g.restOmega*(g.side&&this.soft?.72:1)*this.follow;
        g.damping=1/this.rebound;
        for(const a of this.strands[g.id]||[])a.omega=g.restOmega*a.ratio*this.follow;
      }
    }
    reset(){
      this.ready=false;
      this.vx=this.vy=this.time=0;
      this.rearLead=this.rearTrail=this.rearYoke=0;
      for(const g of this.list)g.reset();
      for(const group of Object.values(this.strands))for(const a of group)a.reset();
    }
    step(dt,st){
      // Use the head's pivot and angular acceleration, not the camera zoom.
      // Teleporting or resuming after a suspended tab must not impart energy.
      if(dt>.15)this.reset();
      dt=clamp(dt,1e-5,1/15);
      const roll=.82*st.faceZ+.35*st.bodyZ;
      const x=(st.charX||0)+(st.travelX||0)+.019*st.bodyX+.14*st.bodyZ+.12*roll+.045*st.faceX+.028*(st.sideTravel||0);
      const y=-(st.charY||0)+(st.travelY||0)+(st.bounceY||0)-.01*(st.breath||0)-.023*st.faceY;
      const vx=this.ready?clamp((x-this.x)/dt,-1.25,1.25):0;
      const vy=this.ready?clamp((y-this.y)/dt,-.9,.9):0;
      // The rear sheets share one contact with the near shoulder blade.
      // Follow the thorax instead of the camera, and let the lower ends
      // follow a moment later without pulling the nape or the braid.
      const draped=st.daily&&this.soft&&st.pHair>0;
      const turn=draped?st.torsoYaw||0:0;
      const close=st.arms?.[turn>0?'L':'R'];
      const load=turn*smooth(.32,.81,Math.abs(turn))*smooth(3,40,close?.control?.lift||0);
      if(!this.ready||!draped){
        this.rearLead=this.rearTrail=turn;
        this.rearYoke=load;
      }else{
        this.rearLead=mix(this.rearLead,turn,-Math.expm1(-dt*15*this.follow));
        this.rearTrail=mix(this.rearTrail,this.rearLead,-Math.expm1(-dt*8*this.follow));
        this.rearYoke=mix(this.rearYoke,load,-Math.expm1(-dt*14*this.follow));
      }
      this.x=x;this.y=y;this.ready=true;
      const n=Math.ceil(dt*240),h=dt/n,alpha=-Math.expm1(-h/.044);
      const c=st.contact;
      for(const g of this.list){
        const hit=c && (g.fringe?c.part==='crown':
          g.side?c.part==='sideHair' && c.side===(g.side<0?'L':'R'):
          c.part==='backHair' && c.layerId===g.id);
        g.extended=Boolean(st.daily);g.rate=this.follow;
        g.loose=this.soft;g.sensitivity=st.daily?.drag||1;g.flex=st.daily?.softness||1;
        g.setContact(hit?c:null);
        if(g.extended&&g.side){
          const r=st.brush,combing=!hit&&r?.side===(g.side<0?'L':'R');
          const force=combing?g.side*r.w*(.043-.011*r.u):0;
          const before=g.sweep;
          g.sweep=mix(before,force,-Math.expm1(-dt*(combing?16:8)));
          g.brushSpeed=clamp((g.sweep-before)/dt,-.47,.47);
        }
        if(g.side&&this.soft){
          // Only a moving forearm close to this lock contributes. Pressure
          // falls to zero away from the shoulder and never translates roots.
          const a=st.arms?.[g.side<0?'L':'R'];
          // Rest on the raised clavicle. The lower lock catches up after
          // the point of contact. Do not pull against a hand holding it.
          const raised=hit||!g.extended?0:smooth(4,43,a?.control?.lift||0);
          const prev=g.shoulderLift;
          g.shoulderLift=mix(prev,raised,-Math.expm1(-dt*(raised>prev?19:10)));
          g.drape=mix(g.drape,prev,-Math.expm1(-dt*8.3));
          let pressure=0;
          if(a&&a.front){
            const dx=a.W[0]-a.E[0],dy=a.W[1]-a.E[1],dd=dx*dx+dy*dy+1;
            for(let j=2;j<g.path.length;j++){
              const x=g.path[j][0]*1024-a.E[0],y=g.path[j][1]*1536-a.E[1];
              const t=clamp((dx*x+dy*y)/dd,0,1);
              const dist=Math.hypot(x-dx*t,y-dy*t);
              const reach=1-smooth(38,105,dist);
              if(reach>Math.abs(pressure))pressure=reach*(g.side*(x-dx*t)>0?1:-1);
            }
          }
          g.near=mix(g.near,pressure,1-Math.exp(-dt*(pressure?17:9)));
        }
      }
      for(let i=0;i<n;i++){
        this.time+=h;
        const ax=(vx-this.vx)*alpha/h,ay=(vy-this.vy)*alpha/h;
        this.vx+=ax*h;this.vy+=ay*h;
        const wind=(st.wind||0)*(.028+.021*Math.sin(this.time*3.7)+.014*Math.sin(this.time*5.2));
        const drive=-.148*this.vx-.0058*ax;
        const lift=-.056*this.vy-.0021*ay;
        for(const g of this.list){
          const direction=g.side||(g.id==='back_left'?-1:1);
          const gain=g.back?.66:g.fringe?.72:1;
          const input=(gain*drive+direction*lift)*(g.extended&&this.soft?1.3*g.flex:1);
          const acting=st.articulation??1;
          const relay=clamp((st.wave??1)*acting,0,1.5);
          g.relay(h,-this.vx+direction*this.vy*.27+(g.side?g.vx*.16+g.brushSpeed*.83:0),relay,
            g.extended&&this.soft&&st.pHair>0&&relay>0);
          g.advance(h,input*(this.soft&&g.side?1.65:1)*acting,roll,wind);
          if(this.soft){
            const list=this.strands[g.id];
            if(list)for(let k=0;k<list.length;k++){
              const q=list[k];
              q.advance(h,input*(g.side?1.7:g.fringe?.87:1.05),roll,wind*(.91+k*.045));
            }
          }
        }
      }
      for(const g of this.list)if(g.side&&g.extended)g.projectLock();
    }

    deform(layer,st,i,u,v,out,k){
      const g=this.chains[layer.id],b=g.vertices[i];
      if(!b.w)return;
      const a=g.links[b.j-1],z=g.links[b.j];
      const twist=mix(a.twist,z.twist,b.t);
      const gain=st.pHair<=.6?st.pHair:.6+limit(st.pHair-.6,.55);
      let x=mix(a.x,z.x,b.t)*gain;
      let y=(mix(a.y,z.y,b.t)-twist*b.lateral*.48)*gain;
      if(this.soft&&g.side){
        const t=smooth(.36,.60,v);
        x+=g.near*g.side*.017*t*gain;
        y-=Math.abs(g.near)*.006*t*gain;
        const shoulder=b.shoulder*g.shoulderLift;
        const tail=smooth(.48,.636,v)*g.drape;
        x-=g.side*(shoulder*.0059+tail*.0036)*gain;
        y-=(shoulder*.0097+tail*.0046)*gain;
      }
      if(this.soft&&(g.fringe||(g.back&&this.strands[g.id]))){
        const strands=this.strands[g.id];
        const pos=g.fringe?clamp((u-.397)*15,0,3):smooth(.19,.32,Math.abs(u-.5));
        const j=Math.floor(pos),r=smooth(0,1,pos-j);
        const a=strands[j].links,z=strands[Math.min(j+1,strands.length-1)].links;
        const vx=mix(mix(a[b.j-1].x,a[b.j].x,b.t),mix(z[b.j-1].x,z[b.j].x,b.t),r);
        const vy=mix(mix(a[b.j-1].y,a[b.j].y,b.t),mix(z[b.j-1].y,z[b.j].y,b.t),r);
        const w=g.fringe?.77:smooth(.31,.69,v)*.86;
        x=mix(x,vx*gain,w);
        y=mix(y,vy*gain,w);
      }
      if(g.back){
        // Common motion on all overlapping pixels, free lateral guides only
        // beyond the seams. Back layers remain behind the face and armour.
        const center=this.chains.back_center;
        const tail=center.links[center.links.length-1];
        const dist=(b.centerT*center.length-center.grip)/center.radius;
        const shared=1/(1+dist*dist*2.5);
        x=mix(tail.x*b.centerT*gain+center.pullX*shared,x,b.seam);
        y=mix(tail.y*b.centerT*gain+center.pullY*shared,y,b.seam);
        if(g.extended&&this.soft&&gain>0){
          const free=smooth(.32,.73,v),yoke=smooth(.31,.49,v)*(1-smooth(.51,.74,v));
          const delayed=(this.rearTrail-this.rearLead)*free;
          x+=gain*(.17*delayed-.043*this.rearYoke*yoke);
          y-=gain*(.017*Math.abs(delayed)+.024*Math.abs(this.rearYoke)*yoke);
        }
      }
      if(g.extended&&!g.fringe){
        if(this.soft&&gain>0){
          const wave=mix(g.wave[b.node],g.wave[b.node+1],b.phase);
          const travel=wave-g.wave[0]*.78;
          const free=smooth(.12,1,b.arc/g.length);
          x+=travel*free*gain*(g.back?1.74:2.12)*b.seam;
          y-=Math.abs(travel)*free*gain*.21*b.seam;
        }
        const f=clamp((b.arc-g.grip)/Math.max(.05,g.length-g.grip),0,1);
        const near=smooth(.017,Math.max(.105,g.grip),b.arc);
        const fall=near*(1-.29*f)*b.seam;
        const flex=this.soft?g.flex:0;
        const pull=mix(g.pullX,g.trail,Math.min(.86,f*.73*flex));
        if(!g.side)x+=pull*fall;
        if(g.side&&g.sweep){
          const u=smooth(.05,.36,b.arc)*b.seam;
          x+=g.sweep*u;y-=Math.abs(g.sweep)*.26*u;
        }
        if(!g.side)y+=fall*(g.pullY*(1-.28*f)-pull*pull*.61);
        // Not all locks are held. The adjacent rear sections follow a
        // fraction of a pulled strand, preserving their shared seam.
        if(g.back&&g.id!=='back_center'){
          const neighbour=this.chains[g.id==='back_left'?'front_side_L':'front_side_R'];
          if(neighbour)x+=(neighbour.trail*.18+neighbour.sweep*.21)*b.seam*b.centerT;
        }
      }else if(Math.abs(g.pullX)+Math.abs(g.pullY)>1e-7){
        const d=(b.arc-g.grip)/g.radius;
        let falloff=b.seam/(1+d*d*2.5);
        if(g.fringe){
          const lateral=(u-g.strokeU)/.047;
          falloff/=1+lateral*lateral*1.55;
          x+=g.pullY*falloff*lateral*.58;
        }
        x+=g.pullX*falloff;
        y+=g.pullY*falloff;
      }
      // One-sided soft limits in the lock's local rest frame. The fringe
      // can overlap the forehead, the locks skirt the ear then slide over
      // the shoulder plate. Never push a resting vertex off the drawn pose.
      if(g.side){
        const flex=g.extended&&this.soft?g.flex:0;
        const passage=smooth(.385,.545,v);
        const cap=g.side*x<0?b.inward*(1+flex*.92*passage):.027-.005*b.shoulder+.052*flex;
        x=limit(x,cap);
        y=limit(y,.011+.011*flex)*(1-.27*b.shoulder);
        if(g.extended){
          const j=Math.floor(i/g.stride)*3,q=g.curve,theta=q[j+2];
          // Transport the cross section with the tangent so the visible
          // lock keeps its width even when it swings nearly horizontal.
          x+=q[j]+b.lateral*(Math.cos(theta)-1);
          y+=q[j+1]-b.lateral*Math.sin(theta);
        }
      }else if(g.fringe){
        // The receding temple has very little projected width at an
        // extreme manual turn. Ease the residual into its attachment
        // there without limiting the turn or the exposed locks.
        const far=(u-.502)*Math.sign(st.faceX);
        const room=1-.84*smooth(.64,.98,Math.abs(st.faceX))*smooth(.005,.045,far);
        x=limit(x,.005)*room;
        y=limit(y,.004)*room;
      }else{
        const free=g.extended?clamp((Math.abs(g.pullX)+Math.abs(g.trail))/.078,0,1):0;
        x=limit(x,.028+(g.extended&&this.soft?.042*g.flex:0)+.147*free);
        y=limit(y,.013+.058*free);
      }
      out[k]+=x*b.w/this.aspect;
      out[k+1]+=y*b.w;
    }
  }
  if(typeof module!=='undefined')module.exports=HairRig;
  else window.HairRig=HairRig;
})();
