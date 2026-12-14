/* Normal RG, relief/depth B, roughness A and the original premultiplied
 * albedo. Texture unit 6 is shared by all stage meshes, including the face.
 * Eye and mouth cels have the same exposure as the surrounding skin. */
((root)=>{
  'use strict';
  const modes=['original','dusk','candle','moon','normal','depth','material','albedo'];
  const tags={face:1,hair:2,skin:3,silk:4,wool:5,gem:6,plate:7,brocade:8,cloth:9};
  const uniforms=['relief','surfaceRect','material','mode','illumination','ink','feature','eyes','mimic',
    ...root.DailyShoulder.uniforms];
  const chunk=String.raw`
  uniform sampler2D u_relief;
  uniform vec4 u_surfaceRect;
  uniform int u_material;
  uniform int u_mode;
  uniform vec4 u_illumination; // time, head yaw, pitch, relative key strength
  uniform float u_ink;
  ${root.DailyPortrait.chunk}
  ${root.DailyShoulder.chunk}

  // Keep the traced lower contour one physical pen width through rotation.
  // Signed vertical distance and the screen gradient also handle foreshortening.
  vec3 jawInk(vec3 color,vec2 uv,float channel){
    if(channel<.01||u_ink<=0.0 || uv.y<.695 || abs(uv.x-.5)>.38)return color;
    float gap=channel*48.0-16.0;
    float px=length(vec2(dFdx(gap),dFdy(gap)));
    // Convert the measured coverage to screen pixels, including steep
    // receding jaw angles. The stretched near cheek keeps a finer edge.
    float d=gap/max(.12,px);
    float ramp=smoothstep(.699,.79,uv.y)*(1.0-smoothstep(.297,.381,abs(uv.x-.5)));
    float width=u_ink*(1.0-.15*u_illumination.y*(.5-uv.x)*2.);
    float line=1.0-smoothstep(width-.55,width+.55,d);
    vec2 inner=uv+vec2((.5-uv.x)*.042,-.018);
    vec4 base=textureLod(u_tex,inner,0.);
    vec3 local=textureLod(u_tex,uv,0.).rgb;
    vec3 shade=clamp(color/max(vec3(.022),local/max(.02,textureLod(u_tex,uv,0.).a)),.54,1.);
    vec3 pigment=mix(color,base.rgb/max(.05,base.a)*shade,1.0-smoothstep(2.5,5.,gap));
    return mix(color,mix(pigment,vec3(.181,.090,.062),line*.98),ramp);
  }
  vec3 shadeSurface(vec3 albedo,vec4 packedData,vec2 uv){
    float time=u_illumination.x;
    vec2 slope=packedData.rg*2.0-1.0;
    float depth=packedData.b;
    bool face=u_material==1;
    bool skin=face||u_material==3;
    bool hair=u_material==2;
    bool metal=u_material==6||u_material==7;
    float rough=face?.74:clamp(packedData.a,.16,.96);
    float metalness=u_material==6?.56:u_material==7?.32:0.;
    vec3 N=vec3(slope,sqrt(max(.04,1.-dot(slope,slope))));
    vec2 gradX=dFdx(uv),gradY=-dFdy(uv);
    // Convert the tangent frame to screen coordinates, including mirrored
    // sleeves. A texture flip must not flip the direction of incident light.
    vec2 tx=vec2(gradX.x,gradY.x),ty=vec2(gradX.y,gradY.y);
    N.xy=tx*inversesqrt(max(dot(tx,tx),1e-15))*N.x+
         ty*inversesqrt(max(dot(ty,ty),1e-15))*N.y;
    if(face||hair||u_material==6){
      float wrap=face?.49:hair?.26:.23;
      N.xy+=vec2(u_illumination.y,-u_illumination.z)*wrap;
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
    vec3 rgb=albedo*albedo*(fill*ao+key*(flux*diffuse)) + rim*edge*albedo+spec;
    rgb=sqrt(max(vec3(.0),rgb));
    // Preserve fine dark ink and the chroma of the original painting.
    float line=smoothstep(.02,.35,max(albedo.r,max(albedo.g,albedo.b)));
    vec3 result=mix(albedo*.86,rgb,line);
    return mix(albedo,clamp(result,0.,1.),u_illumination.w);
  }
  vec3 finishSurface(vec3 tint,float alpha){
    if((u_mode==0 && u_material!=1 && u_feature==0 && u_joinKind==0)||u_material<0)return tint;
    vec2 uv=(v_uv-u_textureRect.xy)/u_textureRect.zw;
    vec4 material=vec4(.5,.5,.66,.73);
    if(u_material>0&&(u_mode>0||u_material==1))material=textureLod(u_relief,u_surfaceRect.xy+uv*u_surfaceRect.zw,0.);
    vec3 paint=tint/max(.0039,alpha);
    if(u_joinKind!=0)paint=skinJoin(paint,uv,material);
    // The original face and fringe use antialiased green-key edges.
    // Neutralise only leftover olive matte, keeping their coverage.
    if(u_mode<4&&(u_material==1||u_material==2)&&paint.g+.016>=paint.r&&paint.g>paint.b+.027)
      paint.g=min(paint.g,.56*paint.r+.44*paint.b);
    if(u_material==1&&u_mode!=7)paint=jawInk(paint,uv,material.a);
    if(u_feature!=0)paint=clamp(portraitPaint(paint,uv,alpha),0.,1.);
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
    gl.uniform4f(u.illumination,st.time||0,st.faceX||0,st.faceY||0,(p?.lux??1)*gain);
    root.DailyPortrait.frame(viewer,st,mode,(p?.lux??1)*gain);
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
      if(choice>0&&(viewer.lightMode||choice===1))gl.uniform4fv(u.surfaceRect,layer.reliefRect||data.rect);
    }
    gl.uniform1i(u.material,choice);
    gl.uniform1i(u.feature,viewer.usePortrait?root.DailyPortrait.kind(layer):0);
    root.DailyShoulder.bind(viewer,layer);
  }
  root.DailyLight={chunk,uniforms,upload,frame,surface,modes};
})(globalThis);
