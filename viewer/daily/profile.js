/* Four Flow views registered on the user's turnaround sheet. The portrait
 * remains a live set of independently projected layers. The near eyelid,
 * iris, brow and mouth are always the original high-resolution Flow cels.
 * Coordinates are in the 1024-wide rig unless tagged as sheet pixels. */
((root)=>{
  'use strict';
  const {clamp,fade,mix}=typeof module==='object'?require('./motion.js'):root.DailyMotion;
  const ramp=(x,a,b)=>fade((x-a)/(b-a));
  // Directional occlusion of the two hairlines, in the plane through
  // the ear. Use the same cut for ink, projected shadows and picking.
  const sweepStart=.135,sweepEnd=.698;
  function sweep(t,dir,x,y,theta){
    if(t<=sweepStart||t>=sweepEnd)return null;
    const a=dir*Math.cos(theta),b=dir*Math.sin(theta);
    // The far eye turns behind the nose, inside the silhouette.
    const bridge=160-32*ramp(t,.306,.455)-8*ramp(t,.455,.585);
    return {a,b,c:-a*x-b*y,t,dir,bridge};
  }
  const farEye=(turn,l)=>turn&&turn.t>.306&&l.side===(turn.dir>0?'R':'L')
    &&(l.deformType?.startsWith('eye_')||l.deformType==='eyebrows');
  const chart=l=>l.profile==='cap'?1:l.id==='front_hair'?-1:0;
  // Each atlas contains two independent directions across and two
  // angles down. Change the fringe and braid on their own longitudinal
  // rows, with the same sampling window in rendering and hit testing.
  function sample(lookup,l,u,v){
    const x=(u+(l.flipProfile?1:0))*.5;
    const f=ramp(l.turnKey+.21*(v-.46)+.17*(u-.5),.651,.707);
    if(!f)return lookup(l.alphaMap,x,v*.5,0);
    if(f===1)return lookup(l.alphaMap,x,.5+v*.5,0);
    return mix(lookup(l.alphaMap,x,v*.5,0),lookup(l.alphaMap,x,.5+v*.5,0),f);
  }
  const strand=(t,l,dir)=>t&&l.deformType==='front_hair'&&!l.profile&&l.side===(dir>0?'L':'R')
    ?ramp(t,.186,.248):0;
  function visible(turn,l,x,y,u,v,amount=turn?.t||0){
    if(farEye(turn,l))return ramp(turn.bridge-(turn.a*x+turn.b*y+turn.c),-.6,.86);
    if(amount&&l.id==='back_right'&&Number.isFinite(u))
      return 1-ramp(amount,.15,.258)*ramp(u*1024,673,681)*(1-ramp(v*1536,532,555));
    if(turn&&Number.isFinite(v)){
      const overlap=strand(amount,l,turn.dir);
      if(overlap)return 1-overlap*(1-ramp(v*1536,464,551));
      if(l.id==='head_base'){
        const h=v*1536-444,x=(u*1024-513)*turn.dir,edge=119.3-.34*h;
        return 1-ramp(h,-24,-12)*(1-ramp(h,71,82))*ramp(Math.abs(x),edge-.4,edge+.63)*
          (x>0?ramp(amount,.044,.242):ramp(amount,.196,.266));
      }
    }
    const sign=chart(l);
    if(!turn||!sign)return 1;
    const edge=.166+.235*ramp(turn.a*x+turn.b*y+turn.c,-187,178);
    return sign>0?ramp(turn.t,edge-.024,edge+.003):1-ramp(turn.t,edge-.001,edge+.029);
  }
  const shader=`
  uniform vec4 u_profileSweep;
  uniform vec4 u_turnMask;
  uniform vec3 u_eyePlane;
  uniform vec2 u_profileViews;
  vec2 viewUV(vec2 uv){
    return (uv+vec2(max(0.,u_profileViews.x),0.))*.5;
  }
  float viewBlend(vec2 uv){
    return smoothstep(.651,.707,u_profileViews.y+.21*(uv.y-.46)+.17*(uv.x-.5));
  }
  vec4 sampleProfile(vec2 uv,float bias){
    if(u_profileViews.x==0.)return texture(u_tex,uv,bias);
    vec2 p=viewUV(uv);
    float f=viewBlend(uv);
    vec4 a=texture(u_tex,p,bias);
    vec4 b=texture(u_tex,p+vec2(0.,.5),bias);
    return mix(a,b,f);
  }
  vec4 profileInk(vec2 uv){
    if(u_profileViews.x==0.)return textureLod(u_tex,uv,0.);
    vec2 p=viewUV(uv);
    return mix(textureLod(u_tex,p,0.),textureLod(u_tex,p+vec2(0.,.5),0.),viewBlend(uv));
  }
  float bridgeToProfile(){
    // The silhouette owns the nose by 53 degrees, a little before
    // the entire cheek has changed over. Retire the frontal mark,
    // its highlight and its relief together to avoid two nose tips.
    return smoothstep(.342,.411,abs(u_turnMask.x));
  }
  // Crop the ear painted into the clean face at the traced cheek
  // outline. The profile supplies the ear on the visible temple.
  vec4 frontSkin(vec4 paint,vec2 uv){
    float t=abs(u_turnMask.x);
    vec2 q=v_uv*vec2(1024.,1536.)-vec2(513.,444.);
    float lateral=sign(u_turnMask.x)*q.x;
    float ear=smoothstep(-24.,-12.,q.y)*(1.-smoothstep(71.,82.,q.y));
    float edge=119.3-.34*q.y;
    float hide=ear*(lateral>0.?smoothstep(.044,.242,t):smoothstep(.196,.266,t))
                     *smoothstep(edge-.4,edge+.63,abs(lateral));
    float plane=bridgeToProfile();
    vec2 bridge=(uv-vec2(.49,.713))/vec2(.045,.042);
    float mark=1.-smoothstep(.61,1.21,length(bridge));
    vec4 skin=textureLod(u_tex,uv+vec2(.064*sign(u_turnMask.x),0.),0.);
    return mix(paint,skin,plane*mark)*(1.-hide);
  }
  float hairExposure(vec2 pt){
    float distanceToEar=dot(pt,u_profileSweep.xy)+u_profileSweep.z;
    float edge=.166+.235*smoothstep(-187.,178.,distanceToEar);
    float t=abs(u_profileSweep.w);
    return u_profileSweep.w>0. ? smoothstep(edge-.024,edge+.003,t)
                                : 1.-smoothstep(edge-.001,edge+.029,t);
  }`;
  function bind(v,l){
    const turn=v.profileSweep,sign=turn&&chart(l);
    if(l.viewAtlas)v.gl.uniform2f(v.uniforms.profileViews,l.flipProfile?1:-1,l.turnKey);
    else if(v.viewsBound)v.gl.uniform2f(v.uniforms.profileViews,0,0);
    v.viewsBound=!!l.viewAtlas;
    const clip=farEye(turn,l);
    if(clip)v.gl.uniform3f(v.uniforms.eyePlane,-turn.a,-turn.b,turn.bridge-turn.c);
    else if(v.eyePlaneBound)v.gl.uniform3f(v.uniforms.eyePlane,0,0,0);
    v.eyePlaneBound=!!clip;
    const skin=turn&&l.id==='head_base'?turn.t*turn.dir:0;
    const tie=l.id==='back_right'?ramp(v.profileAmount,.15,.258):0;
    const lock=turn?strand(turn.t,l,turn.dir):0;
    const sleeve=l.overBodice?1:0,mask=skin||tie||lock||sleeve;
    if(mask||v.boundTurnMask)v.gl.uniform4f(v.uniforms.turnMask,skin,tie,lock,sleeve);
    v.boundTurnMask=!!mask;
    if(sign)v.gl.uniform4f(v.uniforms.profileSweep,turn.a,turn.b,turn.c,turn.t*sign);
    else if(v.sweepBound)v.gl.uniform4f(v.uniforms.profileSweep,0,0,0,0);
    v.sweepBound=!!sign;
  }
  const dims={cheek:[30,96],cap:[39,44],tail:[15,24],lock:[13,56]};
  function descriptors(){
    const layers=Object.entries(dims).map(([name,[cols,rows]])=>({
      id:'profile_'+name,profile:name,cols,rows,src:'assets/asuna/daily/profile/'+name+'.png',
      boundsOnSheet:root.ProfileArt.crops[name].bounds,deformType:name==='cheek'?'head_base':'front_hair',
      cropped:true,hiddenInUI:true,bbox:[0,0,1,1]
    }));
    for(const l of layers){
      const atlas=root.ProfileViews?.tiles[l.profile];
      if(!atlas)continue;
      l.pigment='assets/asuna/daily/profile/'+atlas.file;
      l.viewAtlas=true;
    }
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
    // Stage.body already includes the chest's entire breath displacement
    // (the sum of both neck contributions in the frontal face renderer).
    const keys=st.head?.keys??s.viewer?.rigOptions?.keys??true;
    const neckY=pivot[1]-(keys?Math.min(0,faceY):faceY)*6.144;
    const pitch=dir*faceY*.26;
    const theta=angle-pitch;
    return {t,dir,near:dir>0?'L':'R',skin:ramp(t,.38,.466),hair:ramp(t,.218,.337),
      match:ramp(t,.257,.415),oblique:1-ramp(t,.406,.898),
      sweep:sweep(t,dir,neckX+154*Math.sin(angle),neckY-154*Math.cos(angle),theta),
      cap:ramp(t,sweepStart,.16),lock:ramp(t,.177,.222),tail:ramp(t,.153,.261),
      settle:1-ramp(t,.456,.94),orbit:1-ramp(t,0,.97),
      features:ramp(t,-.05,.983),roll:angle,pitch,cos:Math.cos(theta),sin:Math.sin(theta),
      pitchCos:Math.cos(pitch),pitchSin:Math.sin(pitch),
      neckX,neckY,cs:Math.cos(angle),sn:Math.sin(angle),open:st.jawOpen||0,
      smile:st.smile||0};
  }
  function coverage(p,l){
    const {t}=p;
    switch(l.deformType){
      case 'head_base':return 1-ramp(t,.436,.464);
      case 'front_hair':
        if(!l.side)return 1-ramp(t,.423,.444);
        return l.side!==p.near?1-ramp(t,.514,.687):1-ramp(t,.252,.302);
      case 'blush':return 1-p.skin;
    }
    if(l.side&&l.side!==p.near&&(l.deformType.startsWith('eye_')||l.deformType==='eyebrows'))
      return 1-ramp(t,.499,.575);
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
  function ridgeOffset(x,y){
    const ridge=1-ramp(x,139,236);
    const bridge=22-19*ramp(y,311,360)+20*ramp(y,361,422)+ramp(y,421,493)
      -7*ramp(y,354,397)*(1-ramp(y,401,422));
    return mix(21,bridge,ridge);
  }
  // Match the two skin meshes to the actual nose, lips and chin of
  // the chosen side. Only the far half of each row needs correction.
  function cheekEnvelope(p,y){
    const {start,step,rows}=root.ProfileArt.bridge;
    const edges=root.ProfileViews?.edges;
    if(!edges)return 0;
    if(!p.envelope){
      const index=p.dir>0?1:0;
      const mid=edges[index],end=edges[index+2];
      p.envelope=Float32Array.from(rows,([,,x],i)=>{
        const h=start+i*step;
        const sheetY=(h-1.62*ramp(h,516,593)-200)/.758+44;
        const rest=(323-x)*.758-p.settle*ridgeOffset(x,sheetY);
        return ramp(h,312,393)*(mix(end[i],mid[i],p.oblique)-rest);
      });
    }
    const h=200+(y-44)*.758;
    const f=clamp((h+1.62*ramp(h,516,593)-start)/step,0,rows.length-1);
    const i=Math.floor(f);
    return mix(p.envelope[i],p.envelope[Math.min(i+1,rows.length-1)],f-i);
  }
  // Bind each frontal skin vertex to a horizontal scan of the side key.
  // Only the short interval with two skin materials needs this mapping.
  // Store the correspondence in rest space, independent of head motion.
  function transfer(x,y,dir){
    const {start,step,rows}=root.ProfileArt.bridge;
    const f=clamp((y-start)/step,0,rows.length-1),i=Math.floor(f);
    const top=rows[i],next=rows[Math.min(i+1,rows.length-1)];
    const a=dir>0?0:1,b=1-a;
    const near=mix(top[a],next[a],f-i),far=mix(top[b],next[b],f-i);
    const nose=mix(top[2],next[2],f-i),ear=mix(top[3],next[3],f-i);
    const u=(x-513)*dir,center=.91-.352*ramp(y,516,594);
    const v=u>0?center+clamp(u/far)*(1-center):center*(1-clamp(-u/near));
    // Retain a positive tangent on the unused, transparent grid as well.
    return mix(ear,nose,v)-.64*(Math.min(0,u+near)+Math.max(0,u-far));
  }
  function cheekPoint(p,x,y,out,k){
    const hinge=ramp(y,437,557)*(1-.89*ramp(x,184,370));
    const lip=ramp(y,440,477)*(1-ramp(y,492,538));
    const cheek=x<312?(1-ramp(x,184,312))*cheekEnvelope(p,y):0;
    const offset=(323-x)*.758-p.settle*ridgeOffset(x,y)+cheek-hinge*p.open*3.6+
      lip*(.97*p.smile+1.27*p.open);
    out[k]=514+p.dir*offset;
    out[k+1]=200+(y-44)*.758+p.settle*1.2*ramp(y,495,561)+hinge*p.open*14;
  }
  function project(p,l,u,v,out,k){
    const dir=p.dir,near=p.near===l.side;
    const srcX=u*1024,srcY=v*1536;
    const oldX=out[k]*1024,oldY=out[k+1]*1536;
    const kind=l.deformType;
    let x,y=srcY,f,recede=0;
    if(kind==='back_hair'){
      const drape=ramp(srcY,445,990);
      const root=ramp(srcY,304,562);
      x=514+(srcX-514)*(.37+.138*root+.235*drape)-dir*(68+27*root+60*drape);
      y+=128*(1-ramp(srcY,248,680));
      f=ramp(p.t,.015,.71);
      // Keep the uninterrupted base of the rear curtain under the nape.
      // Its tiny original ponytail has a separate, source-UV occluder.
      const tie=ramp(p.t,.106,.291)*(1-ramp(p.t,.55,.86));
      x=mix(oldX,x,f);
      y=mix(oldY,y,f);
      const stem=dir*(x-514);
      x-=dir*tie*(Math.max(0,stem)*.53*(1-ramp(srcY,473,726))
        +16*ramp(-stem,32,157)*ramp(srcY,422,567)*(1-ramp(srcY,550,858)));
      // Bring the short tuft on the frontal sheet behind the incoming
      // braid before its replacement emerges from the same point.
      if(dir<0&&l.id==='back_right'&&srcX>641){
        const fold=ramp(p.t,.092,.236)*(1-ramp(p.t,.27,.41));
        x-=(srcX-641)*.58*fold*(1-ramp(srcY,530,685));
      }
      // A narrow part of the rear hair is visible below the jaw in the
      // supplied side view. It remains behind the neck and both shoulders.
      const nape=ramp(srcY,306,481)*(1-ramp(srcY,617,826));
      x+=dir*nape*ramp(dir*(srcX-514),13,142)*ramp(p.t,.35,.92)*106;
      f=1;
    }else if(kind==='front_hair'){
      const d=ramp(srcY,432,965);
      const sideCenter=dir*(srcX-514);
      // Recede the far lock behind the cheek. The frontal fringe runs
      // around the skull on an arc rather than collapsing into the eye.
      const front=(dir<0?118:127)+(sideCenter-dir*25)*(sideCenter>dir*25?.214:.863);
      const contour=mix(sideCenter,front,ramp(srcY,255,386));
      const width=near?.84:.66-.23*ramp(p.t,.21,.51);
      x=514+dir*(l.side?(near?14:146)+(sideCenter+(near?122:-122))*width+d*(near?62:33):contour);
      if(!l.side)y-=.735*Math.max(0,srcY-349)*ramp(sideCenter,42,86);
      f=ramp(p.t,0,l.side?(near?.705:.65):.735);
      if(l.side&&!near){
        // The root rolls behind the far cheek first. Let the end
        // trail behind the shoulder before the layer leaves the draw.
        const drop=ramp(srcY,391,871);
        const tuck=ramp(p.t,.21+drop*.076,.478+drop*.053);
        recede=dir*((6+7*drop)*tuck+39*ramp(p.t,.468,.699));
      }
    }else if(kind==='head_base'){
      const s=dir*(srcX-514);
      // Trace the same nose, cheek and chin at the three-quarter handoff
      // as on the registered profile. The receding ear folds under the
      // temple, while the near jaw keeps its full length.
      const chin=ramp(srcY,495,595);
      const tip=ramp(srcY,450,486)*(1-ramp(srcY,486,528));
      const ridge=123+19*tip-17*ramp(srcY,487,536)-15*ramp(srcY,531,593);
      const edge=srcY>444?Math.max(0,119-.35*(srcY-444)):119;
      const far=Math.min(edge,s)+Math.max(0,s-edge)*.11;
      const slope=.107+.069*ramp(srcY,504,548)-.04*tip;
      const plane=1.48+.142*tip+.09*(1-ramp(srcY,482,534));
      const outer=far*(slope-tip*.048*ramp(p.t,.43,.51));
      const forehead=16*ramp(s,56,108)*ramp(srcY,245,313)*(1-ramp(srcY,334,419));
      x=514+dir*(ridge+forehead+(s>0?outer:s*plane));
      y+=chin*p.open*12;
      f=ramp(p.t,.017,.568);
    }else if(kind.startsWith('eye_')||kind==='eyebrows'){
      const s=l.side==='L'?-1:1;
      const brow=kind==='eyebrows',pupil=kind==='eye_iris';
      const d=srcX-(514+62*s);
      if(near){
        // The outer canthus narrows, the near iris stays vertical.
        // The same positive span acts on both open and closed lids.
        const corner=ramp(-d*dir,-8,34);
        x=514+dir*(brow?100:pupil?101:94)+d*(pupil?.527:brow?.86:.795);
        y=437+(srcY-446)*(brow?.94:.971-.318*corner)+d*dir*.075;
        f=p.features;
      }else{
        // The iris stays under its two corners as the far eye disappears
        // behind the bridge. Preserve the painted lash through a blink.
        const close=ramp(p.t,.439,.544);
        x=514+dir*(123+36*ramp(p.t,.428,.594)-(pupil?close*10:0))+d*.365;
        y=439+(srcY-446)*.748;
        f=ramp(p.t,.066,.552);
      }
    }else if(kind.startsWith('mouth_')){
      const d=srcX-516;
      // Only the near commissure is seen in a profile smile. Compress
      // the far half along the lip instead of leaving two separate dots.
      const closed=kind==='mouth_closed';
      const width=closed?(dir*d>0?.112:1.03):.382;
      x=514+dir*((closed?130:125+2*p.open)-9*p.settle)+d*width;
      y=534+(srcY-541)*(closed&&dir*d>0?.06:.71)+dir*d*.072+p.open*2;
      f=ramp(p.t,-.025,.795);
    }else return;
    const dx=x-514,dy=y-454;
    const spunX=514+dx*p.pitchCos+dy*p.pitchSin;
    const spunY=454+dy*p.pitchCos-dx*p.pitchSin;
    out[k]=(mix(oldX,spunX,f)-recede*p.pitchCos)/1024;
    out[k+1]=(mix(oldY,spunY,f)+recede*p.pitchSin)/1536;
    if(kind==='head_base'&&p.match&&srcY>312&&l.mesh){
      // Per-direction rest coordinates never depend on input gestures.
      const key=dir<0?'leftBridge':'rightBridge';
      const sheet=l.mesh[key]||=new Float32Array(l.mesh.baseUV.length/2);
      const a=sheet[k/2]||=transfer(srcX,srcY,dir);
      const height=srcY-1.62*ramp(srcY,516,593);
      const b=(height-200)/.758+44;
      const point=p.anchor||=[0,0];
      cheekPoint(p,a,b,point,0);
      const x=point[0]-514,y=point[1]-454;
      const w=p.match*ramp(srcY,312,401);
      out[k]=mix(out[k],(514+x*p.pitchCos+y*p.pitchSin)/1024,w);
      out[k+1]=mix(out[k+1],(454+y*p.pitchCos-x*p.pitchSin)/1536,w);
    }
  }
  function deform(v,l,st){
    const p=st.sidePose;
    if(!p){l.opacity=0;return;}
    const name=l.profile,lock=name==='lock',tail=name==='tail',skin=name==='cheek';
    l.flipProfile=p.dir>0;l.side=p.near;
    l.turnKey=p.t;
    l.opacity=skin?p.skin:p[name];
    if(l.opacity<.005){l.opacity=0;return;}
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
      const lateral=(323-x)*.758;
      let px=514+lateral*p.dir,py=200+(y-44)*.758;
      if(!skin&&!tail){
        // Wrap the temple, ear and braid around the same skull. Hold
        // the back of the crown in place as the fringe moves forward.
        const arc=lateral<0?Math.max(0,1+lateral/184):Math.max(0,1-lateral/184);
        const strand=lock?ramp(y,382,710):0;
        const depth=mix(arc,1.33,strand)*ramp(y,60,316);
        const reach=lock?87+37*strand:87;
        px-=p.dir*(reach*depth+4)*p.orbit;
        if(lock){
          // Seat the incoming lock over the same ear as the original.
          // Let its tip follow independently below shoulder height.
          px-=p.dir*32*(1-ramp(p.t,.19,.357))*(1-ramp(y,404,904));
        }else{
          px-=p.dir*lateral*.125*(1-ramp(y,90,263))*p.orbit;
          // At an oblique angle the fringe still overlaps the forehead.
          // Hold its base on the skull until the far temple rotates away.
          const fringe=ramp(lateral,84,151)*ramp(y,111,224)*(1-ramp(y,341,455));
          px-=p.dir*fringe*(p.dir>0?15:8)*ramp(p.t,.26,.444)*(1-ramp(p.t,.69,.92));
          const tuck=ramp(x,362,552)*ramp(y,50,201);
          px+=p.dir*tuck*(p.dir>0?26:49)*(1-ramp(p.t,.212,.401));
          py+=5*p.orbit*(1-ramp(y,80,197));
        }
      }
      if(skin){
        cheekPoint(p,x,y,pos,k);
        px=pos[k];py=pos[k+1];
      }else if(lock){
        const tip=ramp(y,435,1125);
        const hand=mix(drag,trail,tip*.6);
        const wave=clamp(swing?.x||0,-.036,.036)*715+Math.sin(st.time*1.86+tip*1.76)*3.2;
        px+=tip*(clamp(hand,-.14,.14)*992+wave*gravity);
        py+=tip*(clamp(guide?.pullY||0,-.08,.04)*548-(guide?.shoulderLift||0)*13);
      }else if(tail){
        const free=ramp(Math.hypot(x-546,y-271),29,235);
        px+=p.dir*(free*(1-ramp(p.t,.158,.68))*53+64*(1-ramp(p.t,.186,.402)));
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
  const api={descriptors,pose,coverage,project,point,marker,deform,bind,shader,visible,sample};
  if(typeof module==='object')module.exports=api;else root.DailyProfile=api;
})(globalThis);
