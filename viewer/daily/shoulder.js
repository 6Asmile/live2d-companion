/* Join the existing skin cels in the moving shoulder frame. The silhouette
 * and all pick meshes remain the original registered parts. No frame buffer
 * copies, extra meshes, image generation or per-pixel CPU work. */
((root)=>{
  'use strict';
  const uniforms=['skinMate','joinKind','armL','armR','armScale'];
  const visible=(s,id)=>!s.hiddenParts?.has(id);
  function exposed(s){
    return s.baseOnly||['bare','celeste','knight'].includes(s.gear.sleeves);
  }
  function scale(a,s){
    return 1-.10*a.sign*(s.stance?.sine||0);
  }
  // The acromion slopes away from the neck at rest. The deltoid rounds
  // as the humerus rises. No displacement reaches the elbow or wrist.
  function capScale(cosine){
    return 1-.17*Math.max(0,cosine)**2;
  }
  // Inverse of the exact two axes used for base_upper in Stage.deform.
  // The first is mirrored for the character's right arm, the second
  // foreshortens in the camera plane as the elbow approaches the viewer.
  function socket(a,s,enabled=true){
    const [x,y,c,,sn]=a.cap;
    return {x,y,c,sn,width:enabled?a.sign*scale(a,s):0,length:a.uScale};
  }
  function active(s,id){
    const part=s.byId['base_upper_'+id];
    return part.visible!==false&&visible(s,part.id)&&s.drawList.includes(part);
  }
  function bind(v,l){
    const {gl,uniforms:u,stage:s}=v;
    let kind=0,tex;
    if(s?.daily&&v.lightMode<4){
      const core=l.part==='base_core';
      const elbow=l.part==='base_lower'&&['bare','short'].includes(s.gear.sleeves)&&!s.baseOnly;
      if(elbow||((core||l.part==='collar_bridge')&&exposed(s))){
        const a=socket(s.arms.L,s,active(s,'L')),b=socket(s.arms.R,s,active(s,'R'));
        if(a.width||b.width){
          gl.uniform4f(u.armL,a.x,a.y,a.c,a.sn);
          gl.uniform4f(u.armR,b.x,b.y,b.c,b.sn);
          gl.uniform4f(u.armScale,a.width,a.length,b.width,b.length);
          tex=s.byId.base_upper_L.texture;
          kind=elbow?(l.side==='L'?4:5):core?3:1;
        }
      }else if(l.deformType==='neck'){
        const yoke=s.drawList.find(part=>part.part==='base_core'||part.part==='collar_bridge');
        if(yoke?.visible){tex=yoke.texture;kind=2;}
      }
    }
    if(tex){
      gl.activeTexture(gl.TEXTURE7);gl.bindTexture(gl.TEXTURE_2D,tex);
      gl.activeTexture(gl.TEXTURE0);
    }
    gl.uniform1i(u.joinKind,kind);
  }
  const chunk=String.raw`
  uniform sampler2D u_skinMate;
  uniform int u_joinKind;
  uniform vec4 u_armL,u_armR,u_armScale;

  vec3 skinJoin(vec3 color,vec2 uv,inout vec4 relief){
    vec2 board=v_uv*vec2(1024.,1536.);
    if(u_joinKind==2){
      // The original neck has a pale lower crescent intended to sit inside
      // a high collar. Roll its shadow into the actual collar pigment when
      // the open neckline exposes it. Keep the outer neck contour intact.
      if(board.y<599.)return color;
      vec2 st=(board-vec2(207.,577.))/vec2(608.,877.);
      vec4 yoke=textureLod(u_skinMate,st,0.);
      vec3 target=yoke.rgb/max(.01,yoke.a);
      float blend=smoothstep(606.,658.,board.y)*smoothstep(.63,.98,yoke.a);
      float skin=smoothstep(.545,.81,target.r);
      vec4 upper=textureLod(u_tex,vec2(clamp(uv.x,.23,.77),.54),0.);
      vec3 shadow=upper.rgb/max(.01,upper.a);
      float light=smoothstep(.765,.94,color.r);
      vec3 local=mix(color,shadow,light*smoothstep(611.,625.,board.y)*skin);
      relief.rg=mix(relief.rg,vec2(.50),blend*.84);
      return mix(local,target,blend*skin);
    }
    bool elbow=u_joinKind>=4;
    float side=elbow?(u_joinKind==4?-1.:1.):board.x-514.;
    if(elbow?uv.y>.204:(abs(side)<85.||board.y>801.))return color;
    vec4 frame=side<0.?u_armL:u_armR;
    vec2 scale=side<0.?u_armScale.xy:u_armScale.zw;
    if(abs(scale.x)<.01)return color;
    vec2 d=v_model-frame.xy;
    float along=dot(d,vec2(-frame.w,frame.z))/scale.y;
    if(along<0.)along/=1.-.17*pow(max(0.,frame.z),2.);
    float across=dot(d,frame.zw)/(scale.x*(1.-.14*smoothstep(118.,278.,along)));
    vec2 arm=(vec2(across,along)+vec2(82.,81.))/vec2(164.,501.);
    if(arm.x<=0.||arm.x>=1.||arm.y<=0.||arm.y>=(elbow?1.:.52))return color;
    vec4 raw=textureLod(u_skinMate,arm,0.);
    vec3 skin=raw.rgb/max(.01,raw.a);
    if(elbow){
      // The two bone drawings overlap across the elbow crease. Attenuate
      // the flat cut only where underlying upper-arm skin is present.
      float mask=smoothstep(.6,.97,raw.a)*smoothstep(.59,.84,skin.r);
      float blend=mask*(1.-smoothstep(.075,.187,uv.y));
      relief.rg=mix(relief.rg,vec2(.5),blend*.72);
      return mix(color,skin,blend*.93);
    }
    // Keep ink on the external outline. Inside the union remove the
    // circular cut edge and crossfade over the deltoid instead.
    float coverage=smoothstep(.40,.99,raw.a)*smoothstep(.50,.78,skin.r);
    float outline=1.-smoothstep(.56,.84,color.r);
    float shoulder=smoothstep(97.,167.,abs(side));
    float join=coverage*max(outline,shoulder);
    if(u_joinKind==3)join*=smoothstep(.45,.74,color.r)*(1.-smoothstep(661.,715.,board.y));
    relief.rg=mix(relief.rg,vec2(.5),join*.85);
    return mix(color,skin,join);
  }
  `;
  const api={uniforms,chunk,exposed,scale,capScale,socket,bind};
  if(typeof module==='object')module.exports=api;else root.DailyShoulder=api;
})(globalThis);
