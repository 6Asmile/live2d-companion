/* Four Flow views registered on the user's turnaround sheet. The portrait
 * remains a live set of independently projected layers. The near eyelid,
 * iris, brow and mouth are always the original high-resolution Flow cels.
 * Coordinates are in the 1024-wide rig unless tagged as sheet pixels. */
((root)=>{
  'use strict';
  const {clamp,fade,mix}=typeof module==='object'?require('./motion.js'):root.DailyMotion;
  const ramp=(x,a,b)=>fade((x-a)/(b-a));
  // Both the painted spot and its relief must have left the face before
  // the outline acquires a tip. Units are degrees past the 27° front rig.
  const noseStart=(45-27)/63,noseEnd=(50-27)/63;
  const noseBlend=yaw=>ramp((Math.abs(yaw)-27)/63,noseStart,noseEnd);
  // Directional occlusion of the two hairlines, in the plane through
  // the ear. Use the same cut for ink, projected shadows and picking.
  const sweepStart=.084,sweepEnd=.698;
  function sweep(t,dir,x,y,theta){
    if(t<=sweepStart||t>=sweepEnd)return null;
    const a=dir*Math.cos(theta),b=dir*Math.sin(theta);
    // The far eye turns behind the nose, inside the silhouette.
    const bridge=160-32*ramp(t,.306,.455)-8*ramp(t,.455,.585);
    // y in the same moving, pitched frame as d. A nod or a step must
    // not run the exchange of the bangs a second time.
    const nx=-Math.sin(theta),ny=Math.cos(theta);
    return {a,b,c:-a*x-b*y,nx,ny,offset:454-nx*x-ny*y,t,dir,bridge};
  }
  const farEye=(turn,l)=>turn&&turn.t>.306&&l.side===(turn.dir>0?'R':'L')
    &&(l.deformType?.startsWith('eye_')||l.deformType==='eyebrows');
  const chart=l=>l.profile==='cap'?1:l.id==='front_hair'?-1:0;
  // Correspondences on the registered Flow sheets, in unscaled crop
  // coordinates. Each landmark is [midpoint x, y, 90 minus 55 dx, dy,
  // radius]. Move the ear fold and individual bangs *before* exchanging
  // pigments. The lock and the cheek already use common outlines.
  const guides={
    cap:[
      [[186,180,-20,0,96],[159,286,-20,-5,83],[111,296,4,-3,47],
       [217,287,-21,2,76],[248,305,-16,9,56],[272,355,-8,0,70],
       [240,447,-5,3,48],[341,316,4,1,63],[382,332,-4,-4,40],
       [407,363,-12,2,46],[379,380,-8,4,46],[358,438,3,1,57],
       [467,279,-6,-6,54],[518,320,6,-8,53]],
      [[151,219,20,1,84],[128,273,17,7,54],[173,300,13,-6,60],
       [203,281,3,2,50],[241,310,-8,6,60],[259,388,-4,2,59],
       [239,433,-14,4,41],[339,280,4,-1,66],[383,334,-7,3,52],
       [412,371,-5,5,52],[377,385,-1,6,46],[354,436,4,3,42],
       [447,269,-6,-4,60],[524,274,12,-3,52]]
    ],
    tail:[
      [[585,168,13,20,64],[584,222,11,5,63],[658,277,13,9,86],
       [605,342,12,3,79],[681,392,8,1,62],[572,441,7,-3,64]],
      [[572,165,-6,-25,62],[571,217,7,-5,63],[638,282,7,-1,90],
       [603,361,7,4,95],[681,392,9,2,58],[571,476,-4,8,68]]
    ]
  };
  // The pick strip already contains the four alpha planes. Fold mirrored
  // tiles into a single conservative draw mask without reading a full atlas.
  // Travel is a weighted average of the guide deltas. Their maximum plus
  // a filtering gutter bounds every sample, including the shadow mip.
  function atlasCells(l,map){
    if(!l.viewAtlas||!map||map.w%2||map.h%2)return null;
    const {cols,rows}=l,w=map.w/2,h=map.h/2;
    const [left,top,right,bottom]=l.boundsOnSheet;
    let dx=0,dy=0;
    for(const side of guides[l.profile]||[])for(const point of side){
      dx=Math.max(dx,Math.abs(point[2]));dy=Math.max(dy,Math.abs(point[3]));
    }
    const rx=4+Math.ceil(dx*w/(right-left)),ry=4+Math.ceil(dy*h/(bottom-top));
    const cells=new Uint8Array(cols*rows);
    for(let y=0;y<h;y++){
      let lo=w,hi=-1;
      const a=y*map.w,b=a+h*map.w;
      for(let x=0;x<w;x++){
        const mirror=map.w-1-x;
        if(map.alpha[a+x]||map.alpha[a+mirror]||map.alpha[b+x]||map.alpha[b+mirror]){
          lo=Math.min(lo,x);hi=x;
        }
      }
      if(hi<0)continue;
      const x0=Math.max(0,Math.floor((lo-rx)*cols/w)),x1=Math.min(cols,Math.ceil((hi+rx+1)*cols/w));
      const y0=Math.max(0,Math.floor((y-ry)*rows/h)),y1=Math.min(rows,Math.ceil((y+ry+1)*rows/h));
      for(let r=y0;r<y1;r++)cells.fill(1,r*cols+x0,r*cols+x1);
    }
    return cells;
  }
  function register(gl,l,mesh){
    const points=l.viewAtlas&&guides[l.profile];
    if(!points)return;
    const [left,top,right,bottom]=l.boundsOnSheet;
    const w=right-left,h=bottom-top;
    const flow=mesh.viewFlow=new Float32Array(4*mesh.vertCount);
    for(let k=0;k<mesh.vertCount;k++)for(let side=0;side<2;side++){
      const u=mesh.baseUV[k*2],x=left+w*(side?1-u:u),y=top+h*mesh.baseUV[k*2+1];
      let sx=0,sy=0,total=.18;
      for(const [cx,cy,dx,dy,r] of points[side]){
        const d=((x-cx)**2+(y-cy)**2)/(r*r);
        if(d>=1)continue;
        const weight=(1-d)**2/(.15+d);
        sx+=dx*weight;sy+=dy*weight;total+=weight;
      }
      const i=4*k+2*side;
      const edge=Math.min(x-left,right-x,y-top,bottom-y);
      const gain=ramp(edge,0,40)/total;
      flow[i]=sx*gain/w;flow[i+1]=sy*gain/h;
    }
    // The spare pose channels used by shoes hold left and right UV travel
    // here. Bind once on the profile VAO; no extra sampler or frame upload.
    gl.bindVertexArray(mesh.vao);
    mesh.flowBuf=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,mesh.flowBuf);
    gl.bufferData(gl.ARRAY_BUFFER,flow,gl.STATIC_DRAW);
    for(let side=0;side<2;side++){
      gl.enableVertexAttribArray(2+side);
      gl.vertexAttribPointer(2+side,2,gl.FLOAT,false,16,side*8);
    }
    gl.bindVertexArray(null);
  }
  // Reuse the rasterizer's diagonal and weights, including mirrored UVs.
  function travelAt(l,u,v){
    const {viewFlow:q,cols,rows}=l.mesh;
    const x=clamp(l.flipProfile?1-u:u)*cols,y=clamp(v)*rows;
    const i=Math.min(cols-1,x|0),j=Math.min(rows-1,y|0),a=x-i,b=y-j;
    const stride=(cols+1)*4,k=j*stride+i*4+(l.flipProfile?2:0);
    const read=n=>a+b<=1?q[n]*(1-a-b)+q[n+4]*a+q[n+stride]*b:
      q[n+stride+4]*(a+b-1)+q[n+4]*(1-b)+q[n+stride]*(1-a);
    return [read(k),read(k+1)];
  }
  // Each atlas contains two independent directions across and two
  // angles down. Keep the shader and the contact picker in lockstep.
  function sample(lookup,l,u,v){
    const [dx,dy]=l.mesh?.viewFlow?travelAt(l,u,v):[0,0];
    const t=ramp(l.turnKey,28/63,1);
    const f=ramp(l.turnKey+.13*(v-.46)+.11*(u-.5),.616,.764);
    const read=row=>lookup(l.alphaMap,(u+Number(!!l.flipProfile)+dx*(row-t))*.5,
      (v+row+dy*(row-t))*.5,0);
    return f===1?read(1):f?mix(read(0),read(1),f):read(0);
  }
  const strand=(t,l,dir)=>t&&l.deformType==='front_hair'&&!l.profile&&l.side===(dir>0?'L':'R')
    ?ramp(t,.186,.248):0;
  // The short flyaway is painted into back_right. On the near side the
  // registered tuft seats on its triangles before the painted one retires.
  const retireTie=t=>ramp(t,.174,.222);
  // The four cropped necks end at different heights. Release the short
  // temple above the earring, and the longer strokes into the rear hair.
  // Use mirrored source coordinates, just like sampleProfile.
  function nape(u,v){
    const seam=ramp(u,.564,.834);
    return 1-ramp(v,.613+.093*seam,.708+.149*seam);
  }
  function visible(turn,l,x,y,u,v,amount=turn?.t||0){
    if(farEye(turn,l))return ramp(turn.bridge-(turn.a*x+turn.b*y+turn.c),-.6,.86);
    if(amount&&l.id==='back_right'&&Number.isFinite(u))
      return 1-retireTie(amount)*ramp(u*1024,669,677)*(1-ramp(v*1536,532,555));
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
    const join=l.profile==='cap'&&Number.isFinite(v)?nape(l.flipProfile?1-u:u,v):1;
    if(!turn||!sign)return join;
    // Reveal the upper braid before the lock by the ear. Keep the
    // overlap narrow and opaque even while looking up or down.
    const d=turn.a*x+turn.b*y+turn.c;
    const h=turn.nx*x+turn.ny*y+turn.offset;
    const bang=ramp(d,-46,13)*(1-ramp(d,90,156));
    const alongHair=d+.29*clamp(h-350,-164,141)*(1-ramp(d,-66,62))-.23*bang*clamp(h-293,-83,91);
    const edge=.18+.224*ramp(alongHair,-187,178);
    // Broaden the pigment hand-off only inside the solid top of the
    // crown. The thin, separated tips keep their own sharper outline.
    const blend=.012*(1-ramp(h,291,353));
    // In the narrow 45–52° exchange the original fade traverses a
    // parting in a single frame. Spread the two OUTER edges along the
    // fringe, keeping the inner overlap and fine tips opaque.
    const comb=bang*(.009*ramp(h,242,297)+.014*ramp(h,265,296)*(1-ramp(h,380,422)));
    return sign>0?join*ramp(turn.t,edge-.014-blend-comb,edge+.001-blend):1-ramp(turn.t,edge-.004-blend,edge+.012+blend+comb);
  }
  const shader=`
  uniform vec4 u_profileSweep;
  uniform vec3 u_hairRow;
  uniform vec4 u_turnMask;
  uniform vec3 u_eyePlane;
  uniform vec2 u_profileViews;
  vec4 viewUV(vec2 uv){
    vec2 delta=u_profileViews.x<0.?v_poseUV.xy:v_poseUV.zw;
    vec2 p=uv+vec2(max(0.,u_profileViews.x),0.)-delta*smoothstep(28./63.,1.,u_profileViews.y);
    return vec4(p,p+delta+vec2(0.,1.))*.5;
  }
  float viewBlend(vec2 uv){
    return smoothstep(.616,.764,u_profileViews.y+.13*(uv.y-.46)+.11*(uv.x-.5));
  }
  vec4 sampleProfile(vec2 uv,float bias){
    if(u_profileViews.x==0.)return texture(u_tex,uv,bias);
    vec4 p=viewUV(uv);
    // Limit the second atlas fetch to the angles that can actually blend.
    // Use uniform bounds so implicit mip derivatives remain well-defined.
    if(u_profileViews.y<=.49)return texture(u_tex,p.xy,bias);
    if(u_profileViews.y>=.89)return texture(u_tex,p.zw,bias);
    float f=viewBlend(uv);
    vec4 a=texture(u_tex,p.xy,bias);
    vec4 b=texture(u_tex,p.zw,bias);
    return mix(a,b,f);
  }
  vec4 profileInk(vec2 uv){
    if(u_profileViews.x==0.)return textureLod(u_tex,uv,0.);
    vec4 p=viewUV(uv);
    if(u_profileViews.y<=.49)return textureLod(u_tex,p.xy,0.);
    if(u_profileViews.y>=.89)return textureLod(u_tex,p.zw,0.);
    return mix(textureLod(u_tex,p.xy,0.),textureLod(u_tex,p.zw,0.),viewBlend(uv));
  }
  float bridgeToProfile(){
    return smoothstep(${noseStart},${noseEnd},abs(u_turnMask.x));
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
    vec2 bridge=(uv-vec2(.487,.712))/vec2(.038,.052);
    float mark=plane*(1.-smoothstep(.46,1.08,dot(bridge,bridge)));
    if(mark>0.){
      // Sample clean skin towards the visible cheek, outside the original
      // brush stroke even on the receding side of the registered grid.
      vec2 clean=vec2(.487-.066*sign(u_turnMask.x)+.15*(uv.x-.487),uv.y);
      paint=mix(paint,textureLod(u_tex,clean,0.),mark);
    }
    return paint*(1.-hide);
  }
  float napeCoverage(vec2 uv){
    float seam=smoothstep(.564,.834,uv.x);
    return 1.-smoothstep(.613+.093*seam,.708+.149*seam,uv.y);
  }
  float hairExposure(vec2 pt){
    float d=dot(pt,u_profileSweep.xy)+u_profileSweep.z;
    float h=dot(pt,u_hairRow.xy)+u_hairRow.z;
    float bang=smoothstep(-46.,13.,d)*(1.-smoothstep(90.,156.,d));
    float alongHair=d+.29*clamp(h-350.,-164.,141.)*(1.-smoothstep(-66.,62.,d))-.23*bang*clamp(h-293.,-83.,91.);
    float edge=.18+.224*smoothstep(-187.,178.,alongHair);
    float t=abs(u_profileSweep.w);
    float blend=.012*(1.-smoothstep(291.,353.,h));
    float comb=bang*(.009*smoothstep(242.,297.,h)
      +.014*smoothstep(265.,296.,h)*(1.-smoothstep(380.,422.,h)));
    return u_profileSweep.w>0. ? smoothstep(edge-.014-blend-comb,edge+.001-blend,t)
                                : 1.-smoothstep(edge-.004-blend,edge+.012+blend+comb,t);
  }`;
  function bind(v,l){
    if(l.deformType==='mouth_open'&&v.profilePose?.mouth.reach&&v.usePortrait){
      const p=v.profilePose,edge=v.lipEdge||=new Float32Array(17);
      traceLips(p,edge);
      point(p,514,508,p.anchor,0);
      v.gl.uniform4f(v.uniforms.lipAxis,p.anchor[0],p.anchor[1],p.dir*p.cos,p.dir*p.sin);
      v.gl.uniform1fv(v.uniforms.lipEdge,edge);
    }
    const turn=v.profileSweep,sign=turn&&chart(l);
    if(l.viewAtlas)v.gl.uniform2f(v.uniforms.profileViews,l.flipProfile?1:-1,l.turnKey);
    else if(v.viewsBound)v.gl.uniform2f(v.uniforms.profileViews,0,0);
    v.viewsBound=!!l.viewAtlas;
    const clip=farEye(turn,l);
    if(clip)v.gl.uniform3f(v.uniforms.eyePlane,-turn.a,-turn.b,turn.bridge-turn.c);
    else if(v.eyePlaneBound)v.gl.uniform3f(v.uniforms.eyePlane,0,0,0);
    v.eyePlaneBound=!!clip;
    const skin=turn&&l.id==='head_base'?turn.t*turn.dir:0;
    const tie=l.id==='back_right'?retireTie(v.profileAmount):0;
    const lock=turn?strand(turn.t,l,turn.dir):0;
    const join=l.overBodice?1:l.profile==='cap'?-1:0,mask=skin||tie||lock||join;
    if(mask||v.boundTurnMask)v.gl.uniform4f(v.uniforms.turnMask,skin,tie,lock,join);
    v.boundTurnMask=!!mask;
    if(sign){
      v.gl.uniform4f(v.uniforms.profileSweep,turn.a,turn.b,turn.c,turn.t*sign);
      v.gl.uniform3f(v.uniforms.hairRow,turn.nx,turn.ny,turn.offset);
    }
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
    const oblique=1-ramp(t,.421,.948);
    const shape=clamp(st.speechShape||0,-1,1);
    const lips=clamp(st.lipOpen??st.jawOpen??0);
    const mouth=mouthPlane(dir,t,oblique,lips,shape,st.smile||0);
    return {t,dir,near:dir>0?'L':'R',skin:ramp(t,.356,.464),hair:ramp(t,.18,.348),
      match:ramp(t,.238,.422),oblique,mouth,
      sweep:sweep(t,dir,neckX+154*Math.sin(angle),neckY-154*Math.cos(angle),theta),
      cap:ramp(t,sweepStart,.155),lock:ramp(t,.147,.246),
      tail:dir<0?ramp(t,.116,.174):ramp(t,.124,.17),
      unfold:dir<0?ramp(t,.176,.417):ramp(t,.107,.368),
      knot:dir<0?ramp(t,.006,.226)*(1-ramp(t,.282,.538)):0,
      shoulder:ramp(t,.246,.464)*(1-ramp(t,.476,.679))*(s.gear?.sleeves==='celeste'?62:41),
      settle:1-ramp(t,.456,.94),orbit:1-ramp(t,0,.97),
      // Blend weights are per pose, not per hair, nose or eyelid vertex.
      back:ramp(t,.015,.71),
      rollBack:s.quiet||s.viewer?.rigOptions?.cloth===false?0:s.stance?.followHair||0,
      shoulderLift:clamp((s.arms?.[dir>0?'L':'R']?.control?.lift||0)/44),
      blade:(s.stance?.deep||0)*ramp(t,.259,.74),
      tie:ramp(t,.106,.291)*(1-ramp(t,.55,.86)),
      fringe:ramp(t,0,.735),
      sideNear:ramp(t,0,.705),sideFar:ramp(t,0,.65),farWidth:.66-.23*ramp(t,.21,.51),
      partIn:1-ramp(t,.384,.618),partOut:ramp(t,.029,.28),
      tipMatch:ramp(t,.035,.244)*(1-ramp(t,.393,.606)),
      crownRoll:ramp(t,.084,.579),temple:ramp(t,.031,.33),
      skinTurn:ramp(t,.017,.568),tipTurn:ramp(t,.43,.51),slice:{},
      backLayer:null,crown:null,anchor:[0,0],envelope:null,rowY:NaN,rowOffset:0,
      features:ramp(t,-.05,.983),up:ramp(faceY,.18,.89),roll:angle,pitch,cos:Math.cos(theta),sin:Math.sin(theta),
      pitchCos:Math.cos(pitch),pitchSin:Math.sin(pitch),
      neckX,neckY,cs:Math.cos(angle),sn:Math.sin(angle),open:st.jawOpen||0,
      smile:st.smile||0};
  }
  function coverage(p,l){
    const {t}=p;
    switch(l.deformType){
      // The opaque cheek takes over at .464. Retire the entire frontal
      // pass once it can no longer contribute, including its neck shadow.
      case 'head_base':return 1-ramp(t,.448,.474);
      case 'front_hair':
        if(!l.side)return 1-ramp(t,.412,.444);
        return l.side!==p.near?1-ramp(t,.635,.744):1-ramp(t,.236,.327);
      case 'blush':return 1-p.skin;
    }
    // The final few pixels turn behind the bridge before the pupil
    // becomes a vertical line. Keep the complete eye at the 55° stop.
    if(l.side&&l.side!==p.near&&(l.deformType.startsWith('eye_')||l.deformType==='eyebrows'))
      return 1-ramp(t,30/63,32.1/63);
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
  function bridgeAt(y){
    return 22-19*ramp(y,311,360)+20*ramp(y,361,422)+ramp(y,421,493)
      -7*ramp(y,354,397)*(1-ramp(y,401,422));
  }
  // Measure the lip seam on both registered outlines. At a side view the
  // far commissure disappears beyond the silhouette, while the near corner
  // stays on the cheek. Use the same rest scan for speaking and resting.
  function mouthPlane(dir,t,oblique,open,shape,smile){
    const reach=ramp(t,.505,.913);
    const round=Math.max(0,-shape),wide=Math.max(0,shape);
    const rows=root.ProfileViews?.edges,bridge=root.ProfileArt?.bridge;
    let seam=mix(143,128,oblique);
    if(reach&&rows&&bridge){
      const i=dir>0?1:0;
      const f=clamp((534-bridge.start)/bridge.step,0,rows[0].length-1);
      const j=Math.floor(f),next=Math.min(j+1,rows[0].length-1);
      const at=row=>mix(row[j],row[next],f-j);
      seam=mix(at(rows[i+2]),at(rows[i]),oblique);
    }
    const pout=round*open*3.6;
    return {reach,open,round,wide,seam,pout,smile,
      // The cheek retracts under open lips. Let the lower vermilion
      // rise into view as the chin descends on rounded vowels.
      gap:open*(8.8-1.3*round),height:7+open*(10.3-2.1*wide)};
  }
  function rimShift(m,y){
    const d=(y-484)/m.height;
    if(!m.reach||Math.abs(d)>3.4)return 0;
    const mid=1-ramp(Math.abs(d),.04,1.1);
    const upper=1-ramp(Math.abs(d+.89),0,.93);
    const lower=1-ramp(Math.abs(d-.94),0,1.04);
    return m.reach*((m.pout+1.64*m.open)*upper+(m.pout*.61+2.75*m.open)*lower-
      m.gap*mid);
  }
  // Match the two skin meshes to the actual nose, lips and chin of
  // the chosen side. Only the far half of each row needs correction.
  function envelope(p){
    const {start,step,rows}=root.ProfileArt.bridge;
    const edges=root.ProfileViews?.edges;
    if(!edges)return null;
    if(!p.envelope){
      const index=p.dir>0?1:0;
      const mid=edges[index],end=edges[index+2];
      p.envelope=Float32Array.from(rows,([,,x],i)=>{
        const h=start+i*step;
        const sheetY=(h-1.62*ramp(h,516,593)-200)/.758+44;
        const rest=(323-x)*.758-p.settle*mix(21,bridgeAt(sheetY),1-ramp(x,139,236));
        return ramp(h,312,393)*(mix(end[i],mid[i],p.oblique)-rest);
      });
    }
    return p.envelope;
  }
  // Bind each frontal skin vertex to a horizontal scan of the side key.
  // Only the short interval with two skin materials needs this mapping.
  // Store the correspondence in rest space, independent of head motion.
  function transfer(x,y,dir,tip){
    const {start,step,rows}=root.ProfileArt.bridge;
    const f=clamp((y-start)/step,0,rows.length-1),i=Math.floor(f);
    const top=rows[i],next=rows[Math.min(i+1,rows.length-1)];
    const a=dir>0?0:1,b=1-a;
    // The frontal nose mark centres around (510,497). Keep that
    // particular patch moving toward the profile tip at height 488,
    // without moving the edge or pulling either eye with it.
    const bias=3*tip*dir;
    const near=mix(top[a],next[a],f-i)-bias,far=mix(top[b],next[b],f-i)+bias;
    const h=clamp(f-7*tip/step,0,rows.length-1),j=Math.floor(h);
    const last=rows[j],lower=rows[Math.min(j+1,rows.length-1)];
    const nose=mix(last[2],lower[2],h-j),ear=mix(last[3],lower[3],h-j);
    const u=(x-513)*dir+bias,center=.91+.046*tip-.352*ramp(y,516,594);
    const v=u>0?center+clamp(u/far)*(1-center):center*(1-clamp(-u/near));
    // Retain a positive tangent on the unused, transparent grid as well.
    return mix(ear,nose,v)-.64*(Math.min(0,u+near)+Math.max(0,u-far));
  }
  const noseWeight=y=>ramp(y,453,489)*(1-ramp(y,498,528));
  // Build both sides before the first turn. The first contact on the
  // cheek must never get baked into the rest coordinates of a side.
  function prepareFace(mesh){
    const uv=mesh.baseUV;
    const left=mesh.leftBridge=new Float32Array(uv.length/2);
    const right=mesh.rightBridge=new Float32Array(uv.length/2);
    for(let k=0;k<uv.length;k+=2){
      const x=uv[k]*1024,y=uv[k+1]*1536;
      if(y<=312)continue;
      const tip=noseWeight(y);
      left[k/2]=transfer(x,y,-1,tip);
      right[k/2]=transfer(x,y,1,tip);
    }
  }
  // Keep one envelope sample per mesh row. The entire cheek, from
  // the nose to the ear, uses the same height in the reference art.
  function cheekEnvelope(p,y){
    if(y===p.rowY)return p.rowOffset;
    const list=envelope(p);
    if(!list)return 0;
    const {start,step}=root.ProfileArt.bridge;
    const h=200+(y-44)*.758;
    const f=clamp((h+1.62*ramp(h,516,593)-start)/step,0,list.length-1);
    const i=Math.floor(f);
    p.rowY=y;
    return p.rowOffset=mix(list[i],list[Math.min(i+1,list.length-1)],f-i);
  }
  function cheekPoint(p,x,y,out,k){
    const row=p.slice;
    if(row.cheekY!==y){
      row.cheekY=y;
      row.hinge=ramp(y,437,557);
      row.lip=ramp(y,440,477)*(1-ramp(y,492,538))*(.97*p.smile+1.27*p.open)+rimShift(p.mouth,y);
      row.height=200+(y-44)*.758+p.settle*1.2*ramp(y,495,561);
      row.bridge=bridgeAt(y);
    }
    const hinge=row.hinge*(1-.89*ramp(x,184,370));
    const cheek=x<312?(1-ramp(x,184,312))*cheekEnvelope(p,y):0;
    const offset=(323-x)*.758-p.settle*mix(21,row.bridge,1-ramp(x,139,236))+cheek-hinge*p.open*3.6+
      row.lip*(1-ramp(x,170,249));
    out[k]=514+p.dir*offset;
    out[k+1]=row.height+hinge*p.open*14;
  }
  // Trace the registered silhouette in the moving jaw frame. Account for
  // vertical jaw travel before interpolating the horizontal distance. This
  // very small uniform is only updated for a visible, speaking side view.
  function traceLips(p,edge){
    const {start,step,rows}=root.ProfileArt.bridge;
    let index=0,prevX=0,prevY=0;
    for(let j=Math.floor((490-start)/step);j<rows.length&&index<edge.length;j++){
      const h=start+j*step;
      const y=(h-1.62*ramp(h,516,593)-200)/.758+44;
      cheekPoint(p,rows[j][2],y,p.anchor,0);
      const x=p.dir*(p.anchor[0]-514),height=p.anchor[1];
      while(index<edge.length&&508+4*index<=height){
        edge[index]=mix(prevX,x,clamp((508+4*index-prevY)/Math.max(.01,height-prevY)));
        index++;
      }
      prevX=x;prevY=height;
    }
    edge.fill(prevX,index);
  }
  // Match the two crown silhouettes in the local frame of the skull.
  // At the frontal edge their greatest separation is high above the
  // part (about 50 / 37 units on the two turns). At the temple it is
  // lower, and that seam goes behind the ear considerably earlier.
  function crownShift(p,s,y,incoming){
    if(y>397)return 0;
    if(s< -46){
      const q=ramp(-s,46,115)*ramp(y,246,299)*(1-ramp(y,309,365));
      const t=incoming?1-p.temple:-p.temple;
      return -t*q*(p.dir<0?18:6);
    }
    const reach=ramp(s,-46,81);
    const t=incoming?1-p.crownRoll:-p.crownRoll;
    const y0=y-241,h=y0/(y0<0?32:56);
    return t*reach*(p.dir<0?50:37)*(1-ramp(y,307,397))/(1+h*h);
  }
  // The part travels toward the far temple while the tips are already
  // above the near eyebrow. Apply both shifts in the skull's pitch frame.
  function partShift(p,x,y,incoming){
    // Release the old part once it is behind the incoming braid. The
    // receding fringe is already narrow when it reaches the silhouette.
    const w=incoming?p.partIn:p.partOut;
    if(y>494)return 0;
    const s=p.dir*(x-514);
    const crown=crownShift(p,s,y,incoming);
    if(!w||y<167)return p.dir*crown;
    const field=ramp(s,-140,-10)*(1-ramp(s,93,190));
    const root=ramp(y,167,259)*(1-ramp(y,308,403));
    const tips=ramp(y,319,393)*(1-ramp(y,425,494));
    const shift=p.dir<0?(incoming?-28:32):(incoming?-20:25);
    const curl=(incoming?-9:13)*p.tipMatch;
    let dx=crown+field*(w*shift*root+curl*tips)*(incoming?1:1-.43*p.up);
    // The two oblique drawings have different partings. Register the
    // part and the forked tips without moving the outer crown.
    const d=s+dx;
    const split=ramp(d,-49,p.dir>0?69:24)*(1-ramp(d,98,171))*ramp(y,238,306)*(1-ramp(y,314,409));
    const fork=p.dir>0
      ?12*ramp(d,-112,-8)*(1-ramp(d,26,113))-4*ramp(d,100,160)
      :-8*ramp(d,46,101)*(1-ramp(d,138,198));
    // The outer fork on the left sheet bends in the other direction.
    // Share the correction over the whole lock, away from the ear.
    const arc=p.dir<0?ramp(d,-29,18)*(1-ramp(d,37,81))*
      ramp(y,285,355)*(1-ramp(y,355,420)):0;
    dx+=(incoming?-1.12:.81)*w*(13*split+tips*fork-7.8*arc);
    return p.dir*dx;
  }
  // The two ends over the near eye differ in height. Match them after
  // horizontal projection; the rest of the crown keeps its outline.
  function tipHeight(p,x,y,incoming){
    if(y<321||y>474||p.dir<0)return 0;
    const weight=ramp(x,428,493)*(1-ramp(x,534,572))*ramp(y,321,397)*(1-ramp(y,424,474));
    return weight*(incoming?8*p.partIn:-6*p.partOut)*(1-.76*p.up);
  }
  // The frontal skin grid is row-major. All points across a scanline
  // share the ridge, jaw and bridge height. A cheek press can change
  // individual heights, so use the actual y rather than a row index.
  function faceRow(p,y){
    const q=p.slice;
    if(q.y!==y){
      q.y=y;
      q.chin=ramp(y,495,595);
      const tip=ramp(y,450,486)*(1-ramp(y,486,528));
      q.ridge=123+19*tip-17*ramp(y,487,536)-15*ramp(y,531,593);
      q.edge=y>444?Math.max(0,119-.35*(y-444)):119;
      q.slope=.107+.069*ramp(y,504,548)-.04*tip-tip*.048*p.tipTurn;
      q.plane=1.48+.142*tip+.09*(1-ramp(y,482,534));
      q.brow=ramp(y,245,313)*(1-ramp(y,334,419));
      q.sheet=(y-7*noseWeight(y)-1.62*ramp(y,516,593)-200)/.758+44;
      q.blend=p.match*ramp(y,312,401);
    }
    return q;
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
      f=p.back;
      // Keep the uninterrupted base of the rear curtain under the nape.
      // Its tiny original ponytail has a separate, source-UV occluder.
      const tie=p.tie;
      x=mix(oldX,x,f);
      y=mix(oldY,y,f);
      const stem=dir*(x-514);
      x-=dir*tie*(Math.max(0,stem)*.53*(1-ramp(srcY,473,726))
        +16*ramp(-stem,32,157)*ramp(srcY,422,567)*(1-ramp(srcY,550,858)));
      if(p.knot&&l.id==='back_right'){
        // The knot rolls around the ear while the long hair continues
        // down the back. Keep the painted braid under the visible part.
        const q=p.knot*ramp(srcX,540,674)*(1-ramp(srcY,492,671));
        x-=34*q;
        y-=q*(23+16*ramp(srcY,305,399));
      }
      // A narrow part of the rear hair is visible below the jaw in the
      // supplied side view. It remains behind the neck and both shoulders.
      const nape=ramp(srcY,306,481)*(1-ramp(srcY,617,826));
      x+=dir*nape*ramp(dir*(srcX-514),13,142)*ramp(p.t,.35,.92)*106;
      // Drape over the near scapula, then hang freely below it. The upper
      // root, far nape, braid and independent chain displacement stay fixed.
      if(p.blade){
        const lay=ramp(srcY,506,760)*(1-ramp(srcY,807,1284));
        const outward=ramp(dir*(514-srcX),0,214);
        const shoulder=p.blade*lay;
        // The near arm lifts the curtain over the sleeve. Its roots
        // stay registered to the ear while the free ends trail the turn.
        x-=dir*shoulder*(19+33*outward+p.shoulderLift*(8+14*outward));
        y-=shoulder*p.shoulderLift*(9+14*outward);
      }
      if(p.rollBack){
        const lag=ramp(srcY,490,1120)*p.back*p.rollBack;
        x+=lag*(31+16*ramp(dir*(514-srcX),-112,178));
        y-=lag*dir*6;
      }
      f=1;
    }else if(kind==='front_hair'){
      const d=ramp(srcY,432,965);
      const sideCenter=dir*(srcX-514);
      // Recede the far lock behind the cheek. The frontal fringe runs
      // around the skull on an arc rather than collapsing into the eye.
      const front=(dir<0?118:127)+(sideCenter-dir*25)*(sideCenter>dir*25?.214:.863);
      const contour=mix(sideCenter,front,ramp(srcY,255,386));
      const width=near?.84:p.farWidth;
      x=514+dir*(l.side?(near?14:146)+(sideCenter+(near?122:-122))*width+d*(near?62:33):contour);
      // Looking up already foreshortens the outer fringe. Reserve vertical
      // room for it before rolling over the brow, especially on the right.
      if(!l.side)y-=(.735-.41*p.up)*Math.max(0,srcY-349)*ramp(sideCenter,42,86);
      f=l.side?(near?p.sideNear:p.sideFar):p.fringe;
      if(l.side&&!near){
        // The root rolls behind the far cheek first. Let the end
        // trail behind the shoulder before the layer leaves the draw.
        const drop=ramp(srcY,391,871);
        const tuck=ramp(p.t,.21+drop*.076,.478+drop*.053);
        const behind=ramp(p.t,.366+.052*drop,.683+.07*drop);
        recede=dir*((6+7*drop)*tuck+(119+14*drop)*behind-p.shoulder*ramp(srcY,501,794));
      }
    }else if(kind==='head_base'){
      const s=dir*(srcX-514);
      // Trace the same nose, cheek and chin at the three-quarter handoff
      // as on the registered profile. The receding ear folds under the
      // temple, while the near jaw keeps its full length.
      const q=faceRow(p,srcY);
      const far=Math.min(q.edge,s)+Math.max(0,s-q.edge)*.11;
      x=514+dir*(q.ridge+16*ramp(s,56,108)*q.brow+(s>0?far*q.slope:s*q.plane));
      // Keep the upper corner of the frontal skin sheet under the rounded
      // oblique hairline. Do not alter the eyebrow or eye registration.
      x-=dir*17*(1-ramp(srcY,276,344));
      y+=q.chin*p.open*12;
      f=p.skinTurn;
    }else if(kind.startsWith('eye_')||kind==='eyebrows'){
      const s=l.side==='L'?-1:1;
      const brow=kind==='eyebrows',pupil=kind==='eye_iris';
      const d=srcX-(514+62*s);
      if(near){
        // The outer canthus narrows, the near iris stays vertical.
        // The same positive span acts on both open and closed lids.
        const corner=ramp(-d*dir,-8,34);
        const orbit=ramp(p.t,.40,.94);
        // Keep a sliver of sclera at the nose. Preserve the gaze input,
        // only shortening its projection at the edge of the eyeball.
        const orbitShift=10*ramp(p.t,.32,.545)*(1-ramp(p.t,.56,.89));
        x=514+dir*(orbitShift+(brow?100:pupil?101-4.8*orbit:94))+d*(pupil?.527+.041*orbit:brow?.86:.795);
        y=437+(srcY-446)*(brow?.94:.971-.318*corner)+d*dir*.075;
        f=p.features;
      }else{
        // The iris stays under its two corners as the far eye disappears
        // behind the bridge. Preserve the painted lash through a blink.
        const close=ramp(p.t,.429,.592);
        x=514+dir*(123+32*ramp(p.t,.421,.636)-(pupil?close*7:0))+d*.365;
        const rim=ramp(p.t,.437,.522);
        const corner=ramp(-d*dir,6,33)*ramp(p.t,.36,.47);
        const scale=brow?.748:.748-.362*rim-(.26-.155*rim)*corner;
        y=439+(srcY-446)*scale;
        f=ramp(p.t,.066,.552);
      }
    }else if(kind.startsWith('mouth_')){
      const d=dir*(srcX-516),m=p.mouth,closed=kind==='mouth_closed';
      const depth=(closed?130:125+2*p.open)-9*p.settle;
      const near=closed?(d>0?.112:1.03):.382;
      // Slide the far half of the mouth through the cheek stencil. A
      // circular O projects forward. A wide E retreats towards the ear.
      const rise=srcY-541;
      const corner=clamp(-d/25);
      const seam=m.seam+.97*p.smile+m.pout*.65;
      const spread=closed?1.09:.67+.042*m.wide-.022*m.round;
      const cavity=closed?7.1:-8.1+4.7*m.round-1.07*m.wide;
      const reach=seam+cavity+d*spread-(closed?0:.315*rise);
      const low=clamp((rise+8)/19);
      const lipY=534+rise*(closed?.68:.822)+p.open*(2+3.3*low)
        -corner*(1.8+2.8*m.smile)*(1-.72*m.round);
      x=514+dir*mix(depth+d*near,reach,m.reach);
      y=mix(534+rise*(closed&&d>0?.06:.71)+d*.072+p.open*2,lipY,m.reach);
      f=ramp(p.t,-.025,.795);
    }else return;
    const dx=x-514,dy=y-454;
    const spunX=514+dx*p.pitchCos+dy*p.pitchSin;
    const spunY=454+dy*p.pitchCos-dx*p.pitchSin;
    out[k]=(mix(oldX,spunX,f)-recede*p.pitchCos)/1024;
    out[k+1]=(mix(oldY,spunY,f)+recede*p.pitchSin)/1536;
    if(kind==='front_hair'&&!l.side&&p.t<.495){
      const u=out[k]*1024-514,v=out[k+1]*1536-454;
      const localX=514+u*p.pitchCos-v*p.pitchSin,localY=454+u*p.pitchSin+v*p.pitchCos;
      const shift=partShift(p,localX,localY,false);
      const rise=tipHeight(p,localX+shift,localY,false);
      out[k]+=(shift*p.pitchCos+rise*p.pitchSin)/1024;
      out[k+1]+=(rise*p.pitchCos-shift*p.pitchSin)/1536;
    }
    if(kind==='head_base'&&p.match&&srcY>312&&l.mesh){
      if(!l.mesh.leftBridge)prepareFace(l.mesh);
      const a=(dir<0?l.mesh.leftBridge:l.mesh.rightBridge)[k/2];
      const point=p.anchor;
      cheekPoint(p,a,p.slice.sheet,point,0);
      const x=point[0]-514,y=point[1]-454;
      const w=p.slice.blend;
      out[k]=mix(out[k],(514+x*p.pitchCos+y*p.pitchSin)/1024,w);
      out[k+1]=mix(out[k+1],(454+y*p.pitchCos-x*p.pitchSin)/1536,w);
    }
  }
  // Match the knot (544,230), lifted curl (579,154) and three tips of
  // P55-L to the corresponding ink in the frontal back hair. Sample the
  // actual projected triangles, including pitch and any residual sway.
  function tiedPoint(back,x,y,pos,k,weight,pin){
    const curl=1-ramp(y,158,236),end=ramp(y,387,488);
    const tx=674+(x-544)*(.494+.19*curl)-3*end;
    const ty=355+(y-230)*.67+6*ramp(x,574,656)-9*end;
    root.DailyPerformance.follow(back,tx,ty,pin);
    pos[k]=mix(pin[0],pos[k],weight);
    pos[k+1]=mix(pin[1],pos[k+1],weight);
  }
  // The temple and the hand use the identical ear-to-shoulder projection.
  // Evaluate it before the dynamic pull so hair never feeds back into IK.
  function lockX(p,x,y){
    const lateral=(323-x)*.758;
    const arc=Math.max(0,1-Math.abs(lateral)/184),strand=ramp(y,382,710);
    const depth=mix(arc,1.33,strand)*ramp(y,60,316);
    const turn=((87+37*strand)*depth+4)*p.orbit;
    return 514+p.dir*(lateral-turn-32*(1-ramp(p.t,.19,.357))*(1-ramp(y,404,904)));
  }
  function templePoint(p,side,brush,out){
    const slide=brush??0,near=p.near===side;
    let x,y;
    if(near&&brush!==null){
      const sheetY=316+202*slide;
      x=lockX(p,314-14*slide,sheetY);
      y=200+(sheetY-44)*.758;
    }else{
      // Project the far temple behind the silhouette. The wrist remains
      // on its own side of the head instead of crossing the eyes.
      const depth=near?49-76*p.orbit:28+107*p.orbit;
      x=514+p.dir*(depth+slide*4);
      y=brush===null?384:404+158*slide;
    }
    point(p,x,y,out,0);
    return out;
  }
  // Read the existing guide in arc order. Position and slope agree at the
  // two interior knots, including the hand-off from the frontal strands.
  function relayAt(wave,t){
    if(!wave||t<=0)return 0;
    const f=clamp(t)*3,i=Math.min(2,Math.floor(f)),u=f-i;
    const a=wave[Math.max(0,i-1)],b=wave[i],c=wave[i+1],d=wave[Math.min(3,i+2)];
    const q=b+.5*u*((c-a)+u*((2*a-5*b+4*c-d)+u*(3*(b-c)+d-a)));
    return clamp((q-wave[0]*.78)*t,-.048,.048);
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
    // Cap and nape are UV cuts of the same grid, at different depths.
    // The pose is local to this render. Keep each pass's own pick buffer.
    if(name==='cap'&&p.crown){
      pos.set(p.crown.mesh.deformedPos);
      (l.bounds||=new Float32Array(4)).set(p.crown.bounds);
      v.gl.bindBuffer(v.gl.ARRAY_BUFFER,posBuf);v.gl.bufferSubData(v.gl.ARRAY_BUFFER,0,pos);
      return;
    }
    const guide=v.hairRig?.chains['front_side_'+p.near];
    const drag=guide?.pullX||0;
    const swing=guide?.links.at(-1),trail=guide?.trail||0;
    const gravity=st.pHair||0;
    const brush=guide?.sweep||0,nodes=guide?.wave;
    const sway=clamp(swing?.x||0,-.036,.036)*715;
    let curl=0,drop=0;
    const back=tail&&p.dir<0&&p.unfold<1&&p.backLayer;
    const pin=back?(l.pin||=[0,0]):null;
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
        if(lock){
          px=lockX(p,x,y);
        }else{
          const arc=Math.max(0,1-Math.abs(lateral)/184);
          px-=p.dir*(87*arc*ramp(y,60,316)+4)*p.orbit;
          px-=p.dir*lateral*.125*(1-ramp(y,90,263))*p.orbit;
          // At an oblique angle the fringe still overlaps the forehead.
          // Hold its base on the skull until the far temple rotates away.
          const fringe=ramp(lateral,84,151)*ramp(y,111,224)*(1-ramp(y,341,455));
          px-=p.dir*fringe*(p.dir>0?15:8)*ramp(p.t,.26,.444)*(1-ramp(p.t,.69,.92));
          const tuck=ramp(x,362,552)*ramp(y,50,201);
          px+=p.dir*tuck*(p.dir>0?26:49)*(1-ramp(p.t,.212,.401));
          py+=5*p.orbit*(1-ramp(y,80,197));
          px+=partShift(p,px,py,true);
          py+=tipHeight(p,px,py,true);
        }
      }
      if(skin){
        cheekPoint(p,x,y,pos,k);
        px=pos[k];py=pos[k+1];
      }else if(lock){
        if(k%(2*(l.mesh.cols+1))===0){
          const tip=ramp(y,424,1125),arc=clamp((y-364)/771);
          const hand=mix(drag,trail,tip*.66);
          const wave=sway+Math.sin(st.time*1.86+tip*1.76)*3.2;
          const trailX=relayAt(nodes,arc)*gravity*1060;
          const tuck=brush*ramp(y,312,594)*(420+245*tip);
          const shoulder=(guide?.shoulderLift||0)*ramp(y,458,649);
          const freeLength=tip*(clamp(hand,-.15,.15)*982+wave*gravity)+trailX;
          curl=freeLength+tuck-p.dir*shoulder*(1-tip)*12;
          // A sideways arc shortens its vertical projection. Never stretch
          // the strand tangentially across the wrist as the grip returns.
          drop=tip*clamp(guide?.pullY||0,-.08,.04)*548-shoulder*12-
            freeLength*freeLength/1170-Math.abs(tuck)*.22;
        }
        px+=curl;py+=drop;
      }else if(tail){
        const free=ramp(Math.hypot(x-546,y-271),29,235);
        // On the opposite turn the knot first travels behind the skull.
        // Unroll it from the braid, not through a transparent silhouette.
        const extra=p.dir<0?23:53;
        const root=p.dir*57*(1-ramp(p.t,.148,.419));
        px+=root+p.dir*free*(1-ramp(p.t,.14,.68))*extra;
        px+=free*gravity*(clamp(swing?.y||0,-.036,.036)*271+Math.sin(st.time*2.57)*3.6+
          relayAt(guide?.wave,free)*224);
        py+=free*gravity*(clamp(swing?.x||0,-.036,.036)*383+Math.sin(st.time*3.13)*2.1);
        if(p.dir>0&&p.unfold<1){
          // Scale the whole bent lock about the knot. Shrinking only
          // the rest length can reverse the tangent of a curled tip.
          const folded=1-p.unfold;
          px+=folded*(33+.50*(514+(323-546)*.758+root-px));
          py+=folded*.42*(200+(268-44)*.758-py);
        }
      }
      point(p,px,py,pos,k);
      if(pin)tiedPoint(back,x,y,pos,k,p.unfold,pin);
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
    if(name==='cap')p.crown=l;
    if(skin)v.stage?.pressure?.apply(l);
    v.gl.bindBuffer(v.gl.ARRAY_BUFFER,posBuf);v.gl.bufferSubData(v.gl.ARRAY_BUFFER,0,pos);
  }
  const api={descriptors,pose,coverage,prepareFace,project,point,marker,deform,bind,register,atlasCells,shader,visible,sample,noseBlend,rimShift,templePoint,relayAt};
  if(typeof module==='object')module.exports=api;else root.DailyProfile=api;
})(globalThis);
