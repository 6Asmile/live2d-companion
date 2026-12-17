/* Join the existing skin cels in the moving shoulder frame. The silhouette
 * and all pick meshes remain the original registered parts. No frame buffer
 * copies, extra meshes, image generation or per-pixel CPU work. */
((root)=>{
  'use strict';
  const uniforms=['skinMate','joinKind','armL','armR','armScale','elbowSeat','sleeveFold','shoulderLift','foreAxis','upperAxis'];
  const fade=x=>{x=Math.min(1,Math.max(0,x));return x*x*(3-2*x);};
  // Work in each sleeve's own bone axes. sin(beta-alpha) is continuous
  // across the +/-pi seam and picks the inside of both elbow panels.
  function sleeveFrame(l,a,cloth){
    const fore=l.slot==='fore';
    if((!fore&&l.slot!=='cap')||!l.part||l.part.startsWith('base_')||l.part==='sailor_bridge')return null;
    const knit=l.part.startsWith('celeste_');
    const flex=fade(((a.bend||0)-.12)/1.72);
    const direction=Math.sin(a.beta-a.alpha);
    const angle=fore?a.beta:a.alpha;
    const elbow=fore?0:a.length[0];
    const frame=l.foldFrame||={};
    frame.knit=knit;frame.flex=flex;frame.inside=direction;frame.fore=fore;
    frame.elbow=elbow;frame.weight=cloth*(knit?1:.5);
    frame.projected=fore?a.fScale:a.uScale;
    frame.shortening=fade((.88-frame.projected)/.46);
    frame.sign=a.sign;
    frame.gravity=-Math.sin(angle)*frame.weight;
    frame.strength=flex*(knit?1:.39);
    return frame;
  }
  function sleevePoint(f,x,y,out){
    const distance=f.fore?y:f.elbow-y;
    const patch=1-fade((distance-12)/185);
    const inside=fade(.5+x*f.inside/145);
    const center=fade((distance-12)/100)*fade((274-distance)/116);
    // Compress the inner material where the two knitted pieces overlap.
    // The outer edge remains round. Folds stop before the ribbed cuff.
    const pinch=f.strength*patch;
    // Narrow the crowded middle of the knit when the arm comes towards
    // the camera. Leave the rounded end cap and the cuff at full size.
    const taper=f.knit?(.064+.051*f.flex+.118*f.shortening*center)
      *fade((distance+55)/105)*fade((271-distance)/82):0;
    const crease=Math.sin(distance/17+x*f.inside*.012)*center*f.weight*f.strength*(1-.44*f.shortening);
    out[0]=x*(1-pinch*(.155+.178*inside)-taper)+center*f.gravity*(f.knit?7:3)
      +crease*1.96*f.inside;
    out[1]=y+(f.fore?1:-1)*(pinch*inside*distance*.13+crease*(1.4+2.9*inside));
    if(!f.knit||distance>135)return;
    // The round end of a sleeve is a volume, not a continuation of the
    // shortened bone. Register the two cut edges on one elbow. The
    // lower knitted pieces are offset in opposite directions on the atlas.
    const seated=f.flex*fade((135-distance)/133);
    const origin=f.fore?(f.sign>0?25:-27):(f.sign>0?11:-14);
    const span=f.fore?55:52;
    const radius=f.fore?57:66;
    const round=fade((-distance+5)/span);
    const local=x-origin*(1-.25*round);
    const outer=f.fore?.79-.177*round:.753-.09*round;
    out[0]+=(local*outer-out[0])*seated;
    if(distance<0){
      const fullness=1+(f.fore?.043:.104)*Math.sin(Math.PI*Math.min(1,-distance/span));
      const scale=fullness*radius/(span*Math.max(.37,f.projected));
      out[1]+=(f.fore?-1:1)*(-distance)*(scale-1)*seated;
    }
  }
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
  // Only the round end beyond the elbow resists foreshortening. The
  // visible forearm must sample that same local frame when it folds over.
  function elbowScale(a,s){
    if(!exposed(s)&&s.gear.sleeves!=='short')return 1;
    return 1+fade((a.bend-.18)/1.45)*(.91/Math.max(.43,a.uScale)-1);
  }
  // The overlap above the forearm origin is 38 art units. Do not squash
  // it to a sliver when looking along the arm, or move the wrist to
  // compensate. The cap still fits inside the rounded end of the humerus.
  function forearmSeat(a,s){
    if(!s.baseOnly&&!['bare','short'].includes(s.gear.sleeves))return 1;
    const seat=.73/Math.max(.31,a.fScale);
    return 1+Math.max(0,seat-1)*fade((a.bend-.22)/1.06);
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
    const folds=s?.daily&&v.lightMode<4&&l.foldFrame;
    if(folds){
      const scale=l.meta.bindScale?.[1]||1;
      const sign=folds.fore?1:-1;
      gl.uniform4f(u.sleeveFold,folds.strength,folds.inside*(l.mirror||1),
        l.meta.h*scale*sign,(-l.meta.origin[1]*scale-folds.elbow)*sign);
    }else gl.uniform4f(u.sleeveFold,0,0,0,0);
    if(s?.daily&&v.lightMode<4){
      const core=l.part==='base_core';
      const elbow=l.part==='base_lower'&&(s.baseOnly||['bare','short'].includes(s.gear.sleeves));
      if(elbow||((core||l.part==='collar_bridge')&&exposed(s))){
        const a=socket(s.arms.L,s,active(s,'L')),b=socket(s.arms.R,s,active(s,'R'));
        if(a.width||b.width){
          gl.uniform4f(u.armL,a.x,a.y,a.c,a.sn);
          gl.uniform4f(u.armR,b.x,b.y,b.c,b.sn);
          gl.uniform4f(u.armScale,a.width,a.length,b.width,b.length);
          if(!elbow)gl.uniform2f(u.shoulderLift,(s.arms.L.control?.lift||0)/44,(s.arms.R.control?.lift||0)/44);
          if(elbow){
            const joint=s.arms[l.side];
            gl.uniform3f(u.elbowSeat,joint.length[0],elbowScale(joint,s),fade((joint.bend-.29)/1.25));
          }
          tex=s.byId.base_upper_L.texture;
          kind=elbow?(l.side==='L'?4:5):core?3:1;
        }
      }else if(l.part==='celeste_panels'&&s.stance?.deep){
        const side=s.stance.chest>0?'L':'R';
        if(l.id==='celeste_panel_'+side&&visible(s,'celeste_upper_'+side)&&visible(s,'celeste_lower_'+side)){
          const {S,E,W}=s.arms[side];
          gl.uniform4f(u.upperAxis,S[0],S[1],E[0]-S[0],E[1]-S[1]);
          gl.uniform4f(u.foreAxis,E[0],E[1],W[0]-E[0],W[1]-E[1]);
          gl.uniform3f(u.elbowSeat,s.stance.deep,fade((E[2]-S[2])/284),fade((W[2]-E[2])/281));
          kind=7;
        }
      }else if(l.slot==='cap'&&l.side&&s.arms[l.side]){
        // The lower arm casts a soft contact shadow on the upper sleeve
        // when it passes in front. Use the live projected bones so a
        // mirrored outfit and its bare arm have the same depth order.
        const a=s.arms[l.side];
        const shadow=fade((a.bend-.65)/1.16)*fade((.36-Math.cos(a.beta-a.alpha))/.91)
          *fade((a.W[2]-a.E[2]+29)/112);
        const garment=s.gear.sleeves;
        const skin=l.part==='base_upper';
        const knit=garment==='celeste';
        const lower=skin?'base_lower':garment+'_lower';
        if(shadow>0&&visible(s,lower+'_'+l.side)&&s.byId[lower+'_'+l.side]?.visible){
          gl.uniform4f(u.foreAxis,a.E[0],a.E[1],a.W[0]-a.E[0],a.W[1]-a.E[1]);
          gl.uniform3f(u.elbowSeat,skin?42:knit?77:61,skin?22:32,shadow*(skin?.12:.21));
          kind=6;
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
  uniform vec3 u_elbowSeat;
  uniform vec4 u_foreAxis,u_upperAxis;
  uniform vec4 u_sleeveFold;
  uniform vec2 u_shoulderLift;

  // Relief in the original collar coordinates. The three shallow curves
  // share the sewn mesh with the straps, so the clavicle ends travel with
  // the humerus while the notch stays attached to the sternum.
  vec3 clavicle(vec3 pigment,inout vec4 relief){
    vec2 pt=v_uv*vec2(1024.,1536.)-vec2(514.,705.);
    if(pt.y< -78.||pt.y>83.||abs(pt.x)>191.)return pigment;
    float x=abs(pt.x),side=sign(pt.x),lift=pt.x<0.?u_shoulderLift.x:u_shoulderLift.y;
    float skin=smoothstep(.69,.91,pigment.r)*smoothstep(.023,.105,pigment.g-pigment.b);
    float t=smoothstep(0.,134.,x);
    float crest=pt.y+35.*t-3.4+side*1.8+lift*t*3.8;
    float span=smoothstep(4.,34.,x)*(1.-smoothstep(103.,154.,x));
    float highlight=falloff(vec2(x,crest),vec2(76.,-3.),vec2(48.,4.1));
    float valley=span*exp(-pow(abs((crest-4.)/8.9),2.));
    float hollow=falloff(vec2(x,crest),vec2(73.,-17.),vec2(42.,15.));
    float notch=falloff(pt,vec2(0.,-2.),vec2(16.,11.));
    float tip=falloff(vec2(x,pt.y),vec2(151.,-30.),vec2(29.,18.));
    float spot=falloff(vec2(x,pt.y),vec2(148.,-32.),vec2(14.,5.));
    float neck=falloff(vec2(x,pt.y),vec2(14.,-62.),vec2(62.,29.));
    float key=clamp(.56+.43*side*u_roomLight.w-.39*side*u_clothArc.x,.16,1.);
    float anatomy=skin*(1.-smoothstep(51.,82.,abs(pt.y)));
    // Soften the flat baked crease before modelling its rounded surface.
    vec3 tint=mix(pigment,vec3(.994,.867,.752),.51*span*(1.-smoothstep(11.,28.,abs(crest))));
    tint-=vec3(.085,.158,.140)*(.43*valley+.45*hollow+.49*notch+.55*neck);
    tint+=vec3(.115,.132,.112)*key*(.61*tip+.81*spot+highlight*(.84+.28*lift));
    relief.g+=anatomy*(valley*.115-highlight*.096+notch*.044-hollow*.058);
    relief.r+=anatomy*side*(tip*.129-hollow*.032);
    return mix(pigment,tint,anatomy);
  }

  vec3 sleeveShade(vec3 pigment,vec2 uv,inout vec4 relief){
    float y=uv.y*u_sleeveFold.z+u_sleeveFold.w;
    float side=(uv.x-.5)*u_sleeveFold.y;
    float compression=u_sleeveFold.x*smoothstep(-.28,.34,side)
      *smoothstep(-53.,14.,y)*(1.-smoothstep(66.,172.,y));
    // Creases track the elbow in the two local UV frames. The cuff and
    // shoulder do not inherit any of this knit's ambient occlusion.
    float ridge=sin(y/17.+side*2.4);
    relief.g=clamp(relief.g+compression*ridge*.075,0.,1.);
    return pigment*(1.-compression*(.106+.066*ridge));
  }

  float panelShade(vec4 axis,float depth){
    vec2 p=v_model-axis.xy;
    float t=clamp(dot(p,axis.zw)/max(1.,dot(axis.zw,axis.zw)),0.,1.);
    float d=length(p-t*axis.zw);
    return (1.-smoothstep(53.,128.+24.*depth,d))*(1.-.74*depth*t);
  }
  vec3 skinJoin(vec3 color,vec2 uv,inout vec4 relief){
    if(u_joinKind==7){
      float shade=max(panelShade(u_upperAxis,u_elbowSeat.y),panelShade(u_foreAxis,u_elbowSeat.z));
      return color*(1.-shade*u_elbowSeat.x*vec3(.192,.227,.245));
    }
    if(u_joinKind==6){
      vec2 p=v_model-u_foreAxis.xy;
      vec2 axis=u_foreAxis.zw;
      float t=clamp(dot(p,axis)/max(1.,dot(axis,axis)),0.,1.);
      float radius=u_elbowSeat.x*(.86+.19*smoothstep(0.,.40,t)-.44*smoothstep(.54,.97,t));
      float d=length(p-t*axis)-radius;
      float occlusion=u_elbowSeat.z*smoothstep(.01,.20,t)*(1.-smoothstep(-14.,u_elbowSeat.y,d));
      return color*(1.-occlusion*vec3(.80,1.,1.06));
    }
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
    // Sample the same forearm row over the whole draw before clipping
    // to the moving seam. Do not nest a second texture read inside the
    // divergent coverage branches at the edge of a folded elbow.
    vec4 fore=elbow?textureLod(u_tex,vec2(uv.x,.288),0.):vec4(0.);
    float side=elbow?(u_joinKind==4?-1.:1.):board.x-514.;
    if(elbow?uv.y>.266:(abs(side)<85.||board.y>801.))return color;
    vec4 frame=side<0.?u_armL:u_armR;
    vec2 scale=side<0.?u_armScale.xy:u_armScale.zw;
    if(abs(scale.x)<.01)return color;
    vec2 d=v_model-frame.xy;
    float along=dot(d,vec2(-frame.w,frame.z))/max(.01,scale.y);
    float capCos=max(0.,frame.z);
    if(along<0.)along/=1.-.17*capCos*capCos;
    if(elbow&&along>u_elbowSeat.x)
      along=u_elbowSeat.x+(along-u_elbowSeat.x)/u_elbowSeat.y;
    float across=dot(d,frame.zw)/(scale.x*(1.-.14*smoothstep(118.,278.,along)));
    vec2 arm=(vec2(across,along)+vec2(82.,81.))/vec2(164.,501.);
    if(arm.x<=0.||arm.x>=1.||arm.y<=0.||arm.y>=(elbow?1.:.52))return color;
    vec4 raw=textureLod(u_skinMate,arm,0.);
    vec3 skin=raw.rgb/max(.01,raw.a);
    if(elbow){
      // The two bone drawings overlap across the elbow crease. Attenuate
      // the flat cut only where underlying upper-arm skin is present.
      float mask=smoothstep(.37,.96,raw.a)*smoothstep(.55,.81,skin.r);
      float bent=u_elbowSeat.z;
      // Carry the bend over a curved join. The painted highlight in
      // each cut is useful at rest but would split the flexed elbow in
      // two. Sample the smooth part just below it in the same local UV.
      float x=(uv.x-.5)*3.1;
      float row=uv.y-.044*bent*x*x;
      float blend=mask*(1.-smoothstep(.075,.187+.063*bent,row));
      float centre=bent*smoothstep(.56,.82,color.r)*smoothstep(.64,.94,fore.a);
      float smoothBand=mask*centre*smoothstep(.04,.115,uv.y)*(1.-smoothstep(.173,.263,uv.y));
      vec3 roundTone=fore.rgb/max(.01,fore.a);
      float form=1.-smoothstep(.34,.98,abs(x));
      vec3 joined=mix(color,skin,blend*.95);
      joined=mix(joined,roundTone,smoothBand*(.72+.15*form));
      // The narrow painted crease belongs to the moving forearm. Retain
      // it once, with a broader, warm half-tone around the elbow itself.
      // Use model distance for the joint so the highlight stays round
      // even when its sleeve or the arm drawing is foreshortened.
      float crease=falloff(uv,vec2(.495,.174),vec2(.156,.026));
      joined=mix(joined,color,crease*smoothBand*.53);
      vec2 radial=(d-vec2(-frame.w,frame.z)*scale.y*u_elbowSeat.x)/44.;
      float cap=bent*mask*smoothstep(.63,.91,joined.r)*(1.-smoothstep(.13,.26,uv.y));
      float warm=cap*(1.-smoothstep(.06,1.18,dot(radial,radial)));
      joined-=warm*vec3(.016,.071,.059);
      float spot=falloff(radial,vec2(.38*u_roomLight.w,-.32),vec2(.33,.22));
      joined+=warm*spot*vec3(.056,.071,.058);
      relief.rg=mix(relief.rg,vec2(.5),.76*max(blend,smoothBand));
      return joined;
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
  const api={uniforms,chunk,exposed,scale,capScale,elbowScale,forearmSeat,socket,sleeveFrame,sleevePoint,bind};
  if(typeof module==='object')module.exports=api;else root.DailyShoulder=api;
})(globalThis);
