/* Side-view keys registered on the user's reference sheet. The portrait
 * remains a live set of independently projected layers. The near eyelid,
 * iris, brow and mouth are always the original high-resolution Flow cels.
 * Coordinates are in the 1024-wide rig unless tagged as sheet pixels. */
((root)=>{
  'use strict';
  const {clamp,fade,mix}=typeof module==='object'?require('./motion.js'):root.DailyMotion;
  const ramp=(x,a,b)=>fade((x-a)/(b-a));
  // Directional occlusion of the two hairlines, in the plane through
  // the ear. Use the same cut for ink, projected shadows and picking.
  const sweepStart=.325,sweepEnd=.588;
  function sweep(t,dir,x,y,theta){
    if(t<=sweepStart||t>=sweepEnd)return null;
    const a=dir*Math.cos(theta),b=dir*Math.sin(theta);
    return {a,b,c:-a*x-b*y,t};
  }
  const chart=l=>l.profile==='cap'?1:l.id==='front_hair'?-1:0;
  function visible(turn,l,x,y){
    const sign=chart(l);
    if(!turn||!sign)return 1;
    const edge=.385+.146*ramp(turn.a*x+turn.b*y+turn.c,-210,163);
    return sign>0?ramp(turn.t,edge-.045,edge+.012):1-ramp(turn.t,edge-.001,edge+.043);
  }
  const shader=`
  uniform vec4 u_profileSweep;
  float hairExposure(vec2 pt){
    float distanceToEar=dot(pt,u_profileSweep.xy)+u_profileSweep.z;
    float edge=.385+.146*smoothstep(-210.,163.,distanceToEar);
    float t=abs(u_profileSweep.w);
    return u_profileSweep.w>0. ? smoothstep(edge-.045,edge+.012,t)
                                : 1.-smoothstep(edge-.001,edge+.043,t);
  }`;
  function bind(v,l){
    const turn=v.profileSweep,sign=turn&&chart(l);
    if(sign)v.gl.uniform4f(v.uniforms.profileSweep,turn.a,turn.b,turn.c,turn.t*sign);
    else if(v.sweepBound)v.gl.uniform4f(v.uniforms.profileSweep,0,0,0,0);
    v.sweepBound=!!sign;
  }
  const dims={cheek:[26,44],cap:[39,44],tail:[15,24],lock:[13,56]};
  function descriptors(){
    const layers=Object.entries(dims).map(([name,[cols,rows]])=>({
      id:'profile_'+name,profile:name,cols,rows,src:'assets/asuna/daily/profile/'+name+'.png',
      boundsOnSheet:root.ProfileArt.crops[name].bounds,deformType:name==='cheek'?'head_base':'front_hair',
      cropped:true,hiddenInUI:true,bbox:[0,0,1,1]
    }));
    // Two depth passes share a single crown texture. Keep the visible
    // ear in front, then tuck the lower hair behind the neck and collar.
    const cap=layers.find(l=>l.profile==='cap');
    const [,top,,bottom]=cap.boundsOnSheet;
    const ear=(445-top)/(bottom-top);
    cap.clipUV=[0,0,1,ear];
    layers.push({...cap,id:'profile_nape',deformType:'back_hair',clipUV:[0,ear,1,1]});
    return layers;
  }
  function pose(s,st){
    const t=Math.abs(st.profile),dir=Math.sign(st.profile);
    const faceY=st.faceY||0,angle=(st.faceZ||0)*.82+(st.bodyZ||0)*.35;
    const pivot=s.body([514,608]);
    const neckX=pivot[0]+(st.faceX||0)*7.168;
    const neckY=pivot[1]+(st.breath||0)*8.448-Math.min(0,faceY)*6.144;
    const pitch=dir*faceY*.26;
    const theta=angle-pitch;
    return {t,dir,near:dir>0?'L':'R',skin:ramp(t,.376,.433),hair:ramp(t,.416,.492),
      sweep:sweep(t,dir,neckX+154*Math.sin(angle),neckY-154*Math.cos(angle),theta),
      cap:ramp(t,sweepStart,.357),lock:ramp(t,.406,.448),tail:ramp(t,.384,.453),
      settle:1-ramp(t,.366,.79),
      features:ramp(t,0,.897),roll:angle,pitch,cos:Math.cos(theta),sin:Math.sin(theta),
      pitchCos:Math.cos(pitch),pitchSin:Math.sin(pitch),
      neckX,neckY,cs:Math.cos(angle),sn:Math.sin(angle),open:st.jawOpen||0,
      smile:st.smile||0};
  }
  function coverage(p,l){
    const {t}=p;
    switch(l.deformType){
      case 'head_base':return 1-ramp(t,.411,.453);
      case 'front_hair':
        if(!l.side)return 1-ramp(t,.557,sweepEnd);
        return l.side!==p.near?1-ramp(t,.29,.369):1-ramp(t,.435,.479);
      case 'blush':return 1-p.skin;
    }
    if(l.side&&l.side!==p.near&&(l.deformType.startsWith('eye_')||l.deformType==='eyebrows'))
      return 1-ramp(t,.29,.403);
    return 1;
  }
  // The skull rolls about the neck. Pitch on the side is a second
  // rotation through the ear canal, shared by the eye, jaw and the braid.
  function point(p,x,y,out,k){
    const dx=x-514,dy=y-454;
    out[k]=p.neckX+dx*p.cos-dy*p.sin+154*p.sn;
    out[k+1]=p.neckY+dx*p.sin+dy*p.cos-154*p.cs;
  }
  // Sheet landmarks stay on the actual deformed triangles. This is
  // shared by the inspector and ornaments, including right-facing UVs.
  function marker(l,x,y){
    const [a,b,c,d]=l.boundsOnSheet;
    const t=(x-a)/(c-a);
    return [l,(l.flipProfile?1-t:t)*1024,(y-b)/(d-b)*1536];
  }
  function project(p,l,u,v,out,k){
    const dir=p.dir,near=p.near===l.side;
    const srcX=u*1024,srcY=v*1536;
    const oldX=out[k]*1024,oldY=out[k+1]*1536;
    const kind=l.deformType;
    let x,y=srcY,f;
    if(kind==='back_hair'){
      const drape=ramp(srcY,445,990);
      const root=ramp(srcY,304,562);
      x=514+(srcX-514)*(.37+.138*root+.235*drape)-dir*(68+27*root+60*drape);
      y+=128*(1-ramp(srcY,248,680));
      f=ramp(p.t,.015,.547);
    }else if(kind==='front_hair'){
      const d=ramp(srcY,432,965);
      const sideCenter=dir*(srcX-514);
      const front=110+(sideCenter-dir*38)*(sideCenter>dir*38?.215:(dir>0?.92:1.39));
      const contour=mix(-4+sideCenter*.89,front,ramp(srcY,251,382));
      const width=near?.61:.61-.39*ramp(p.t,.22,.367);
      x=514+dir*(l.side?(near?4:128)+(sideCenter+(near?122:-122))*width+d*(near?54:38):contour);
      f=ramp(p.t,.02,l.side?.555:.681);
    }else if(kind==='head_base'){
      const s=dir*(srcX-514);
      const chin=ramp(srcY,495,595);
      x=514+dir*(131-22*chin + s*(s>0?.16:1.49));
      y+=chin*p.open*12;
      f=ramp(p.t,.015,.64);
    }else if(kind.startsWith('eye_')||kind==='eyebrows'){
      const s=l.side==='L'?-1:1;
      const brow=kind==='eyebrows',pupil=kind==='eye_iris';
      const d=srcX-(514+62*s);
      if(near){
        x=514+dir*(brow?101:pupil?100:94)+d*(pupil?.51:brow?.88:.768);
        const corner=ramp(-16,31,-d*dir);
        y=437+(srcY-446)*(brow?.95:.89-.145*corner)+d*dir*.068;
        f=p.features;
      }else{
        x=514+dir*153+d*.11;
        y=435+(srcY-446)*.88;
        f=ramp(p.t,0,.527);
      }
    }else if(kind.startsWith('mouth_')){
      const d=srcX-516;
      // Only the near commissure is seen in a profile smile. Compress
      // the far half along the lip instead of leaving two separate dots.
      const closed=kind==='mouth_closed';
      const width=closed?(dir*d>0?.037:.79):.382;
      x=514+dir*((closed?132:125+2*p.open)-6*p.settle)+d*width;
      y=534+(srcY-541)*(closed&&dir*d>0?.06:.71)+dir*d*.072+p.open*2;
      f=ramp(p.t,.015,.86);
    }else return;
    const dx=x-514,dy=y-454;
    const spunX=514+dx*p.pitchCos+dy*p.pitchSin;
    const spunY=454+dy*p.pitchCos-dx*p.pitchSin;
    out[k]=mix(oldX,spunX,f)/1024;
    out[k+1]=mix(oldY,spunY,f)/1536;
  }
  function deform(v,l,st){
    const p=st.sidePose;
    if(!p){l.opacity=0;return;}
    const name=l.profile,lock=name==='lock',tail=name==='tail',skin=name==='cheek';
    l.flipProfile=p.dir>0;l.side=p.near;
    l.opacity=skin?p.skin:p[name];
    if(l.opacity<.005)return;
    const [a,b,c,d]=l.boundsOnSheet,{baseUV:uv,deformedPos:pos,posBuf}=l.mesh;
    const guide=v.hairRig?.chains['front_side_'+p.near];
    const drag=guide?.pullX||0;
    const swing=guide?.links.at(-1),trail=guide?.trail||0;
    const gravity=st.pHair||0;
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    for(let k=0;k<uv.length;k+=2){
      const x=mix(a,c,l.flipProfile?1-uv[k]:uv[k]);
      const y=mix(b,d,uv[k+1]);
      // The temple and braid recede together around the cranium. The
      // nose reaches the silhouette ahead of the ear during a turn.
      const wrap=15+51*ramp(x,134,330)-105*ramp(x,330,658);
      let px=514+((323-x)*.758-wrap*(1-p.features))*p.dir,py=200+(y-44)*.758;
      // The foreshortened ridge, chin and temple meet the previous
      // projection before the ear is exposed. The outer crown holds still.
      const feature=(13+14*(1-ramp(x,98,154)))*(1-ramp(x,242,336));
      px-=p.dir*p.settle*feature*(.40+.60*ramp(y,285,404));
      py+=p.settle*7*ramp(y,496,561)*(1-ramp(x,176,296));
      if(!skin){
        // Keep the incoming crown inside the preceding silhouette. The
        // braid travels round the back of the head before the tail opens.
        const crown=61*ramp(x,83,526)*(1-ramp(y,165,371));
        const braid=22*ramp(x,368,596)*ramp(y,180,367)*(1-ramp(y,412,570));
        px+=p.dir*(1-ramp(p.t,.331,.62))*(crown+braid);
      }
      if(skin){
        const hinge=ramp(y,437,557)*(1-.89*ramp(x,184,370));
        py+=hinge*p.open*14;
        px-=p.dir*hinge*p.open*3.6;
        const lip=ramp(y,440,477)*(1-ramp(y,492,538));
        px+=p.dir*lip*(.97*p.smile+1.27*p.open);
      }else if(lock){
        const tip=ramp(y,435,1125);
        const hand=mix(drag,trail,tip*.6);
        const wave=clamp(swing?.x||0,-.036,.036)*715+Math.sin(st.time*1.86+tip*1.76)*3.2;
        px+=tip*(clamp(hand,-.14,.14)*992+wave*gravity);
        py+=tip*(clamp(guide?.pullY||0,-.08,.04)*548-(guide?.shoulderLift||0)*13);
      }else if(tail){
        const free=ramp(Math.hypot(x-546,y-271),29,235);
        px+=p.dir*free*(1-ramp(p.t,.346,.698))*68;
        px+=free*gravity*(clamp(swing?.y||0,-.036,.036)*271+Math.sin(st.time*2.57)*3.6);
        py+=free*gravity*(clamp(swing?.x||0,-.036,.036)*383+Math.sin(st.time*3.13)*2.1);
      }
      point(p,px,py,pos,k);
      if(lock){
        const q=ramp(y,470,1130);
        pos[k]+=q*(p.roll-p.pitch)*215;
      }
      pos[k]/=1024;pos[k+1]/=1536;
      minX=Math.min(minX,pos[k]);maxX=Math.max(maxX,pos[k]);
      minY=Math.min(minY,pos[k+1]);maxY=Math.max(maxY,pos[k+1]);
    }
    const r=l.bounds||=new Float32Array(4);
    r[0]=minX;r[1]=minY;r[2]=maxX;r[3]=maxY;
    if(skin)v.stage?.pressure?.apply(l);
    v.gl.bindBuffer(v.gl.ARRAY_BUFFER,posBuf);v.gl.bufferSubData(v.gl.ARRAY_BUFFER,0,pos);
  }
  const api={descriptors,pose,coverage,project,point,marker,deform,bind,shader,visible};
  if(typeof module==='object')module.exports=api;else root.DailyProfile=api;
})(globalThis);
