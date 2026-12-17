/* Normal RG, relief/depth B, roughness A and the original premultiplied
 * albedo. Texture unit 6 is shared by all stage meshes, including the face.
 * Eye and mouth cels have the same exposure as the surrounding skin. */
((root)=>{
  'use strict';
  const modes=['original','dusk','candle','moon','normal','depth','material','albedo'];
  const tags={face:1,hair:2,skin:3,silk:4,wool:5,gem:6,plate:7,brocade:8,cloth:9,profile:10};
  const uniforms=['relief','surfaceRect','material','mode','illumination','spot','floorLight','clothArc','ink','feature','eyes','mimic','profileExtent',
    'lipAxis','lipEdge','roomLight',...root.DailyShoulder.uniforms];
  const chunk=String.raw`
  uniform sampler2D u_relief;
  uniform vec4 u_surfaceRect;
  #if defined(HAIR_MESH)
    const int u_material=2;
  #elif defined(FACE_MESH)
    #define u_material (u_profileViews.x==0.?1:10)
  #else
    uniform int u_material;
  #endif
  uniform int u_mode;
  uniform vec4 u_illumination; // time, head yaw, pitch, relative key strength
  uniform vec4 u_spot; // model xy, local light strength, right-hand window
  uniform vec3 u_floorLight;
  uniform vec4 u_roomLight; // indirect colour, window direction
  #ifdef SKULL_MESH
    const vec4 u_clothArc=vec4(0.);
  #else
    uniform vec4 u_clothArc; // chest, hip, trailing hem, surface group
  #endif
  uniform float u_ink;
  ${root.DailyPortrait.chunk}
  ${root.DailyShoulder.chunk}

  // Keep the traced lower contour one physical pen width through rotation.
  // Signed vertical distance and the screen gradient also handle foreshortening.
  vec3 jawInk(vec3 color,vec2 uv,float channel){
    float gap=channel*48.0-16.0;
    // Compute derivatives before clipping to the jaw band. On the contour
    // the adjacent fragment can fall outside the face or inside the ear.
    vec2 gradient=vec2(dFdx(gap),dFdy(gap));
    float px=max(.12,length(gradient));
    vec2 dx=dFdx(uv),dy=dFdy(uv);
    vec2 inward=(dx*gradient.x+dy*gradient.y)/px;
    bool profile=u_material==10;
    vec2 size=u_surfaceRect.zw*vec2(textureSize(u_relief,0));
    float area=abs(dx.x*dy.y-dy.x*dx.y)*size.x*size.y;
    if(profile){
      // On the side plate use the projected area per pixel for line
      // scale. Derivatives of a quantised distance can jump one step
      // between adjacent pixel pairs on an otherwise smooth jaw.
      px=max(.12,sqrt(area));
    }else{
      // The frontal field measures vertical distance to a graph y(x).
      // Its screen slope cannot be smaller than the height normal to x.
      // Enforce this bound when two adjacent distances quantise together.
      px=max(px,area/max(.001,length(vec2(dx.x,dy.x))*size.x));
    }
    if(u_ink<=0.0 || gap>12. || (!profile&&(uv.y<.705 || abs(uv.x-.5)>.36)))return color;
    // Convert the measured coverage to screen pixels, including steep
    // receding jaw angles. The stretched near cheek keeps a finer edge.
    float d=gap/px;
    float ramp=smoothstep(.747,.808,uv.y)*(1.0-smoothstep(.289,.359,abs(uv.x-.5)));
    float width=u_ink*(.90+.16*u_illumination.y*(uv.x-.5));
    if(profile){
      ramp=smoothstep(.417,.52,uv.y)*(1.-smoothstep(.562,.742,uv.x));
      width=u_ink*(1.04+.13*smoothstep(.83,.97,uv.y));
    }
    float feather=profile?.78:.74;
    float line=1.0-smoothstep(width-feather,width+feather,d);
    // Follow the actual inward surface normal. A fixed offset from the
    // centre sampled the neighbouring ink again on a steep turning jaw.
    vec2 inner=uv+normalize(inward+vec2(0.,-1.e-7))*.017;
    vec4 base=profileInk(inner);
    vec4 local=profileInk(uv);
    vec3 shade=clamp(color/max(vec3(.055),local.rgb/max(.02,local.a)),.72,1.);
    float coverage=(1.0-smoothstep(3.0,5.8,gap))*smoothstep(.68,.97,base.a);
    vec3 pigment=mix(color,base.rgb/max(.05,base.a)*shade,coverage);
    // A steeply rotated grid can put a partially transparent outer texel
    // just outside the distance field. Do not repaint it in skin colour.
    float edge=1.-smoothstep(.31,.94,local.a);
    line=max(line,edge*.88);
    // Replacing the full inner stroke with a bright skin sample produces
    // a white seam on the shadowed cheek. Retain a thin wash of its ink.
    float original=1.-smoothstep(.19,.72,local.g/max(.03,local.a));
    line=max(line,original*(profile?.115:.29)*coverage);
    return mix(color,mix(pigment,vec3(.218,.107,.078),line),ramp);
  }
  vec3 shadeSurface(vec3 albedo,vec4 packedData,vec2 uv){
    float time=u_illumination.x;
    vec2 slope=packedData.rg*2.0-1.0;
    #ifndef BODY_MESH
    if(u_material==1 && u_turnMask.x!=0.){
      // The silhouette already carries the nose. Remove the frontal
      // highlight together with its brush mark and ambient shadow.
      slope*=1.-bridgeToProfile()*falloff(uv,vec2(.5,.704),vec2(.154,.112));
    }
    bool face=u_material==1||u_material==10;
    bool hair=u_material==2;
    #else
    const bool face=false,hair=false;
    #endif
    float depth=packedData.b;
    bool skin=face||u_material==3;
    bool metal=u_material==6||u_material==7;
    float rough=face?.74:clamp(packedData.a,.16,.96);
    float metalness=u_material==6?.56:u_material==7?.32:0.;
    vec3 N=vec3(slope,sqrt(max(.04,1.-dot(slope,slope))));
    vec2 gradX=dFdx(uv),gradY=-dFdy(uv);
    // Convert the tangent frame to screen coordinates, including mirrored
    // sleeves. A texture flip must not flip the direction of incident light.
    vec2 tx=vec2(gradX.x,gradY.x),ty=vec2(gradX.y,gradY.y);
    vec2 bitangent=ty*inversesqrt(max(dot(ty,ty),1e-15));
    // Rows shear around the nose and lips when registering the two cheeks.
    // Keep the skin tangent perpendicular to the row normal. Directly
    // lighting that shear painted a horizontal stripe through the cheek.
    vec2 tangent=face?vec2(-bitangent.y,bitangent.x)*sign(u_textureRect.z):
      tx*inversesqrt(max(dot(tx,tx),1e-15));
    N.xy=tangent*N.x+bitangent*N.y;
    if(face||hair||u_material==6){
      float wrap=u_material==10?.22:face?.49:hair?.26:.23;
      N.xy+=vec2(u_illumination.y,-u_illumination.z)*wrap;
    }
    // Transport the fine knit normals with the curved torso. At the
    // waistband use the same pelvis and trailing angle as the pleats.
    float occlusion=1.;
    if(u_clothArc.w>0.){
      bool train=u_clothArc.w==4.;
      bool skirt=u_clothArc.w==3.||train;
      float waist=skirt?1.:smoothstep(774.,1138.,v_uv.y*1536.);
      float drop=skirt?smoothstep(.09,.93,uv.y):0.;
      float yaw=mix(u_clothArc.x,u_clothArc.y,waist)+drop*u_clothArc.z;
      if(train)yaw*=-1.;
      float side=clamp(skirt?(uv.x-.5)*2.:(v_uv.x-.502)*5.7,-1.,1.);
      float nearSide=max(0.,-yaw*side);
      N.x+=yaw*(.46-.21*side*side)+side*nearSide*.29;
      N.y+=.076*yaw*side*(1.-waist)-.09*drop*abs(yaw);
      if(u_clothArc.w==2.){
        float hollow=1.-smoothstep(724.,985.,v_uv.y*1536.);
        occlusion-=.055+.12*hollow+.085*max(0.,yaw*side);
        // Roll the visible knit over the back as it leaves the armhole.
        // Preserve the normal map's small stitches across that large arc.
        float shoulder=nearSide*smoothstep(.27,.72,nearSide)*hollow;
        float back=smoothstep(.27,.76,nearSide)*smoothstep(.157,.249,abs(v_uv.x-.502));
        N.x+=side*(.22+.32*shoulder+.59*back);
        N.y-=.093*shoulder;
        N.z-=.17*back;
        occlusion+=.10*shoulder-.094*back;
      }
    }
    N=normalize(N);
    if(u_mode==4)return N*.5+.5;
    if(u_mode==5)return vec3(depth);
    if(u_mode==6)return vec3(metalness,rough,1.0-rough);
    if(u_mode==7)return albedo;

    // A large soft sky, a low candle, and a cool night with a carried warm key.
    float u=(v_model.x-512.)/625., v=(v_model.y-715.)/1060.;
    vec3 key,fill,rim,L;
    float flux,wrap;
    if(u_mode==1){
      L=normalize(vec3(-.84,-.44,.60));
      key=vec3(1.20,.63,.34);fill=vec3(.50,.49,.68);
      rim=vec3(.83,.46,.36);flux=.72;wrap=.29;
      if(u_spot.w>.5){
        L=normalize(vec3(.88,-.41,.65));
        key=vec3(1.16,.91,.67);fill=vec3(.56,.57,.62);
        rim=vec3(.98,.78,.49);flux=.68+.15*clamp(u,-1.,1.);wrap=.37;
      }
    }else if(u_mode==2){
      vec3 delta=vec3(-.53-u,.19-v,.60-.18*depth);
      L=normalize(delta);
      key=vec3(1.15,.64,.30);fill=vec3(.28,.201,.24);
      rim=vec3(.56,.32,.18);
      flux=(.91+.025*sin(time*3.4)+.013*sin(time*6.8))/(.83+.61*dot(delta,delta));
      wrap=.43;
    }else{
      vec3 delta=vec3(.70-u,-.24-v,.49-.11*depth);
      L=normalize(delta);
      key=vec3(1.04,.73,.42);fill=vec3(.26,.37,.66);
      rim=vec3(.40,.70,1.10);flux=.88/(.75+.91*dot(delta,delta));wrap=.33;
    }
    if(u_spot.z>0.){
      vec2 d=(u_spot.xy-vec2(u,v))*vec2(1.,1.696);
      float level=u_spot.z/(1.+4.2*dot(d,d));
      vec3 local=normalize(vec3(d,.49-.10*depth));
      // Keep the window or moon fill between the source and the shadow.
      // The painted ink receives very little bounce.
      L=normalize(mix(L,local,level*.78));
      key=mix(key,vec3(1.21,.96,.71),level*.70);
      flux+=.39*level;
      fill+=vec3(.067,.046,.026)*level;
    }
    float ao=mix(.81,1.02,smoothstep(.10,.94,depth));
    float nl=max(.001,dot(N,L)),nv=max(.02,N.z);
    float diffuse=clamp((dot(N,L)+wrap)/(1.+wrap),0.,1.);
    vec3 H=normalize(L+vec3(0,0,1));
    float nh=max(.0,dot(N,H)),vh=clamp(H.z,0.,1.);
    // Cook-Torrance, GGX distribution, Schlick-Smith visibility.
    float a=max(.085,rough*rough),a2=a*a;
    float denom=nh*nh*(a2-1.)+1.;
    float dist=a2/(3.141593*denom*denom);
    float k=(rough+1.)*(rough+1.)*.125;
    float visibility=.25/((nl*(1.-k)+k)*(nv*(1.-k)+k));
    vec3 f0=mix(vec3(.036),albedo*albedo,metalness);
    vec3 F=f0+(1.-f0)*pow(1.-vh,5.);
    float sheen=hair?.47:u_material==4?.63:metal?.81:skin?.11:.23;
    float edge=pow(1.-nv,2.)*(hair?.75:.43);
    float gleam=1.;
    if(u_material==6){
      float facet=sin(uv.x*72.+uv.y*38.+N.x*7.+u_illumination.y*6.);
      gleam+=2.3*pow(max(0.,facet),8.);
    }
    vec3 spec=key*flux*sheen*gleam*min(vec3(.82),dist*F*visibility*nl);
    vec3 rgb=albedo*albedo*(fill*ao+key*(flux*diffuse))*occlusion + rim*edge*albedo+spec;
    rgb=sqrt(max(vec3(.0),rgb));
    // Preserve fine dark ink and the chroma of the original painting.
    float line=smoothstep(.02,.35,max(albedo.r,max(albedo.g,albedo.b)));
    vec3 result=mix(albedo*.86,rgb,line);
    // Keep the low-frequency room response when the camera moves in.
    // Sunlit edges pick up the window hue. Painting and alpha stay
    // independent, including the stray hairs around the silhouette.
    float height=smoothstep(520.,2550.,v_model.y);
    result*=vec3(1.)+(u_roomLight.rgb*.67+u_floorLight*.61*height)*line;
    if(u_roomLight.w!=0.){
      float center=514.+u_illumination.y*23.;
      float screen=(v_model.x-center)/165.;
      float towards=clamp(screen*u_roomLight.w,-1.,1.);
      float upper=1.-smoothstep(830.,1590.,v_model.y);
      float band=smoothstep(.19,.99,towards);
      float soft=smoothstep(-.96,.56,towards);
      float glancing=hair?.29:skin?.194:u_material==5?.148:.067;
      vec3 sky=u_mode==3?vec3(.59,.78,1.):u_mode==2?vec3(1.,.53,.27):vec3(1.,.83,.57);
      float lit=clamp(.63*N.z+.26*dot(N,L)+.31,0.,1.);
      float weave=smoothstep(.16,.88,albedo.g);
      result+=line*upper*(sky*glancing*band*lit*(.48+.52*weave)-
        vec3(.074,.085,.075)*(1.-soft)*(hair?1.56:.88));
    }
    return mix(albedo,clamp(result,0.,1.),u_illumination.w);
  }
  vec3 finishSurface(vec3 tint,float alpha){
    #ifdef BODY_MESH
    const bool face=false;
    #else
    bool face=u_material==1||u_material==10;
    #endif
    if((u_mode==0 && !face && u_feature==0 && u_joinKind==0 && u_sleeveFold.x==0.)||u_material<0)return tint;
    vec2 uv=(v_uv-u_textureRect.xy)/u_textureRect.zw;
    vec4 material=vec4(.5,.5,.66,.73);
    if(u_material>0&&(u_mode>0||face))material=textureLod(u_relief,u_surfaceRect.xy+uv*u_surfaceRect.zw,0.);
    vec3 paint=tint/max(.0039,alpha);
    #ifndef SKULL_MESH
      if(u_joinKind!=0)paint=skinJoin(paint,uv,material);
      if((u_joinKind==1||u_joinKind==3)&&u_mode>0&&u_mode<4)
        paint=clavicle(paint,material);
      if(u_sleeveFold.x>0.)paint=sleeveShade(paint,uv,material);
    #endif
    #ifndef BODY_MESH
    // The original face and fringe use antialiased green-key edges.
    // Neutralise only leftover olive matte, keeping their coverage.
    if(u_mode<4&&(u_material==1||u_material==2)&&paint.g+.016>=paint.r&&paint.g>paint.b+.027)
      paint.g=min(paint.g,.56*paint.r+.44*paint.b);
    if(face&&u_mode!=7)paint=jawInk(paint,uv,material.a);
    if(u_feature!=0)paint=clamp(portraitPaint(paint,uv,alpha),0.,1.);
    #endif
    if(u_mode>0)paint=shadeSurface(paint,material,uv);
    return paint*alpha;
  }
  `;
  function upload(gl,img){
    if(img.width!==2048||img.height!==2048)throw Error('绘制材质图的尺寸不匹配');
    const tex=gl.createTexture();
    gl.activeTexture(gl.TEXTURE6);gl.bindTexture(gl.TEXTURE_2D,tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,gl.BROWSER_DEFAULT_WEBGL);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
    for(const a of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,a,gl.LINEAR);
    gl.activeTexture(gl.TEXTURE0);
    return tex;
  }
  function frame(viewer,st){
    const gl=viewer.gl,u=viewer.uniforms,p=viewer.stage?.performance;
    const mode=p?Math.max(0,modes.indexOf(p.light)):0;
    gl.uniform1i(u.relief,6);gl.uniform1i(u.mode,mode);
    gl.uniform1i(u.skinMate,7);
    const gain=p?.autoLight?root.DailyScenes.options[p.scene].strength:1;
    const exposure=(p?.lux??1)*gain,windowRight=mode===1&&p?.autoLight&&p.scene==='classroom';
    const spot=p?.spot,weight=mode>0&&mode<4&&!viewer.stage?.quiet?spot?.weight||0:0;
    const axis=windowRight?.88:mode===3?.76:mode===2?-.53:mode===1?-.84:-.34;
    const incidence=axis+((Math.tanh((spot?.x||0)*2.8))-axis)*weight*.78;
    const room=root.DailyGround?.room(p?.scene,p?.autoLight,viewer.bgMode,mode);
    // The observatory's sky light enters on the left. The warmer, moving
    // handheld key on the right remains independent of that fixed window.
    if(room)gl.uniform4f(u.roomLight,room[0],room[1],room[2],p.scene==='observatory'?-.88:axis);
    else gl.uniform4f(u.roomLight,0,0,0,0);
    const floor=room&&root.DailyGround.illumination(viewer.cameraMode,p.scene);
    if(floor)gl.uniform3fv(u.floorLight,floor);
    else gl.uniform3f(u.floorLight,0,0,0);
    gl.uniform4f(u.spot,spot?.x||0,spot?.y||0,weight,windowRight?1:0);
    gl.uniform4f(u.illumination,st.time||0,st.faceX||0,st.faceY||0,exposure);
    viewer.keyShadow=mode>0&&mode<4?-incidence*.0036*exposure:0;
    root.DailyPortrait.frame(viewer,st,mode,exposure,incidence);
    gl.uniform1f(u.ink,p&&p.ink!==false?Math.min(2.6,
      (1.03+.58*Math.min(viewer.cam.zoom,1.42))*(viewer.canvas.width/viewer.canvas.clientWidth||1)):0);
    viewer.lightMode=mode;
  }
  function surface(viewer,layer){
    const gl=viewer.gl,u=viewer.uniforms;
    let choice=-1;
    if(viewer.stage?.daily&&!layer.procedural){
      const data=!viewer.fitted?.originals.has(layer)&&root.DailyRelief[layer.src];
      choice=data?tags[data.kind]:0;
      if(choice>0&&(viewer.lightMode||choice===tags.face||choice===tags.profile))gl.uniform4fv(u.surfaceRect,layer.reliefRect||data.rect);
    }
    gl.uniform1i(u.material,choice);
    const cloth=viewer.lightMode&&viewer.stage?.tailoring;
    const group=!cloth?0:layer.part==='celeste_panels'?2:
      layer.sewn||layer.material==='torso'||layer.material==='shoulder'?1:
      layer.part==='celeste_skirt'||layer.id==='skirt_both'?3:layer.slot==='tail'?4:0;
    if(group)gl.uniform4f(u.clothArc,cloth.chest,cloth.hip,cloth.twist,group);
    else if(viewer.clothBound)gl.uniform4f(u.clothArc,0,0,0,0);
    viewer.clothBound=group;
    gl.uniform1i(u.feature,viewer.usePortrait?root.DailyPortrait.kind(layer):0);
    root.DailyShoulder.bind(viewer,layer);
  }
  root.DailyLight={chunk,uniforms,upload,frame,surface,modes};
})(globalThis);
