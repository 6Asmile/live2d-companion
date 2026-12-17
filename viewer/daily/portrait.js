/* Local materials for the supplied Asuna head. All optical motion samples
 * the existing registered artwork. Coverage, stencil and hit UVs stay fixed.
 * The normal/depth/material/albedo inspector always sees the source surface. */
((root)=>{
  'use strict';
  const types={head_base:1,eye_iris:2,eye_sclera:3,front_hair:4,mouth_closed:5,mouth_open:6};
  function register(layers,source=root.PortraitArt,maps=root.DailyRelief){
    // The original art occupies the same padded 1024 × 1536 working
    // frame as import_asuna.py. Keep source resolution and remap the
    // already-baked normal / jaw-distance atlas into each exact crop.
    const {canvasW:w,canvasH:h,crops}=source;
    const height=Math.round(1024*h/w),top=Math.floor((1536-height)/2);
    const project=y=>(top+y*height/h)/1536;
    return layers.map(layer=>{
      const crop=crops[layer.id];
      if(!crop)return layer;
      const [file,x,y,r,b]=crop;
      const bbox=[x/w,project(y),r/w,project(b)];
      const l={...layer,bbox,pigment:'assets/asuna/daily/portrait/'+file};
      if(l.id==='head_base')l.rows=96;
      const rect=maps?.[l.src]?.rect;
      if(rect){
        const [x0,y0,x1,y1]=layer.bbox;
        const sx=rect[2]/(x1-x0),sy=rect[3]/(y1-y0);
        l.reliefRect=[rect[0]+(bbox[0]-x0)*sx,rect[1]+(bbox[1]-y0)*sy,
          (bbox[2]-bbox[0])*sx,(bbox[3]-bbox[1])*sy];
      }
      return l;
    });
  }
  function kind(l){
    if(l.profile)return l.profile==='cheek'?7:8;
    const t=types[l.deformType]||0;
    return (t===2||t===3)&&l.side==='L'?-t:t;
  }
  // Model the pupil, not the complete eye. Smoothly expand the painted
  // pupil inside the limbal ring in dim scenes and during a curious look.
  const pupilTarget=emotion=>emotion==='curious'?.055:emotion==='surprised'?-.065:0;
  function pupil(st,mode,exposure,emotion){
    const dim=mode===2?.106:mode===3?.084:mode===1?-.032:0;
    const attention=st.pupilBias??pupilTarget(emotion);
    const pulse=.009*Math.sin((st.time||0)*1.81)+.005*Math.sin((st.time||0)*3.5);
    return Math.max(.90,Math.min(1.17,1+dim*exposure+attention+pulse+.025*(st.smile||0)));
  }
  function lids(st,manual){
    const smile=Math.max(0,st.smile||0);
    for(const id of ['eyeL','eyeR']){
      if(manual.has(id))continue;
      const far=Math.max(0,(id==='eyeR'?1:-1)*st.faceX);
      // The far aperture narrows with yaw. Preserve an already closed lid
      // and the exact limits chosen by the user in the parameter panel.
      const k=st[id];
      st[id]=k*(1-k*(.095*far*far+.064*smile));
    }
  }
  const clamp=(t,low=0,high=1)=>Math.min(high,Math.max(low,t));
  // Time is measured from the first lid movement. The short offset is
  // shared by closing and reopening, with an overlap at full occlusion.
  function blink(time,side,lead,slow=0){
    const t=time-(side===lead?0:.008);
    const closed=.080+slow*.016,hold=.036+slow*.024,reopen=.134+slow*.043;
    const ease=x=>{x=clamp(x);return x*x*(3-2*x);};
    return t<closed?1-ease(t/closed):ease((t-closed-hold)/reopen);
  }
  // Source-space contact line measured on the pair of closed lash cels.
  // Keeping it common to both layers lets a smile raise the lower lid
  // even in the middle of a blink without compressing the iris.
  function lidY(type,eye,x,y,open,smile=0,look=0){
    const d=clamp((x-eye.x)/eye.rx,-1,1),arch=1-d*d;
    const lift=clamp(smile)*(.12+.29*arch);
    const rest=eye.y+eye.ry*(.225+.267*arch-lift);
    if(type==='eye_closed')return y-eye.ry*lift;
    const t=clamp((open-.105)/.895);
    const top=eye.y-eye.ry*(.26+.53*arch);
    const follow=clamp(look,-1,1)*.085;
    if(type==='eye_lash'){
      // The lash retains thickness and rolls with the lid. Downward
      // glances lower the lid without moving either corner as much.
      return rest+(top-rest)*t+(y-top)*(.66+.34*t)
        -eye.ry*arch*t*(follow+.044*clamp(smile));
    }
    const lower=clamp((y-top)/(eye.ry*1.48));
    return rest+(y-rest)*t-eye.ry*arch*t*(follow*(1-.72*lower)+lift*(.12+.58*lower));
  }
  // Re-use the registered vowel artwork. A rounded vowel keeps the
  // commissures in, while the lower lip carries more of a wide vowel.
  function articulate(out,k,m,x,y,st){
    const span=(x-m.x)/.027;
    const corner=clamp(span*span,0,1.36);
    const open=clamp(st.lipOpen||0),shape=clamp(st.speechShape||0,-1,1);
    const low=clamp((y-m.y)/.017+.52);
    const round=clamp(-shape),wide=clamp(shape);
    const smile=clamp(st.smile||0,-1,1);
    const pull=(.042*smile+.034*wide-.061*round)*open;
    const soft=clamp(1-.43*corner);
    out[k]=x+(x-m.x)*(pull+.031*Math.abs(smile));
    out[k+1]=y+soft*open*(.00128*low*low-.00037*(1-low))
      -corner*(.0057-.0015*open+.0023*clamp(-smile)*(1-open))*smile*(1-.54*round*open)
      -.00074*span*((st.browLiftL||0)-(st.browLiftR||0))*Math.abs(smile);
  }
  const chunk=String.raw`
  uniform int u_feature;
  uniform vec4 u_eyes;   // gaze xy, open left, open right
  uniform vec4 u_mimic;  // pupil, smile, cheek warmth, face incidence
  uniform float u_profileExtent;
  in float v_lipGap;

  vec4 lipOcclusion(vec4 cell){
    float gap=v_lipGap;
    float profile=smoothstep(.56,.80,u_profileExtent);
    float edge=1.-smoothstep(1.5,6.8,gap);
    // The cut lip must hide the ends of the tongue and enamel. Leave a
    // warm antialiased rim inside the silhouette even on a dark backdrop.
    cell.rgb=mix(cell.rgb,cell.a*vec3(.32,.102,.116),profile*edge*.93);
    return cell*mix(1.,smoothstep(.25,2.2,gap),profile);
  }

  float falloff(vec2 uv,vec2 center,vec2 radius){
    vec2 q=(uv-center)/radius;
    return exp(-dot(q,q));
  }
  vec3 irisPaint(vec3 paint,vec2 uv,float aperture){
    // The two extracted iris cels have different padding and pupil centres.
    float s=u_feature<0?-1.:1.;
    vec2 c=vec2(.506-.022*s,.516);
    vec2 q=(uv-vec2(.50,.508))/vec2(.370,.408);
    float r=length(q);
    float open=smoothstep(.16,.86,aperture);
    vec2 axis=u_eyes.xy*vec2(1.,-1.)+u_illumination.yz*vec2(.77,-.66);
    // The candle sits lower than the window and the lantern is on
    // camera right. Keep the small reflection on the cornea while turning.
    float power=clamp(u_illumination.w,0.,1.);
    axis-=vec2(u_mimic.w+.34,power*(u_mode==2?.51:u_mode==1?-.24:0.))*.52;
    vec2 shift=-axis*vec2(.036,.032);
    vec2 g=vec2(.285-.009*s,.341);
    vec2 local=uv-(uv-c)*(u_mimic.x-1.)*(1.-smoothstep(.30,.72,r));
    // Separate depth for the dark centre and corneal reflection. The
    // original iris contains both pigments. Sample each only once.
    float pupilMask=1.-smoothstep(.18,.54,length((uv-c)*vec2(1.7,1.08)));
    local+=(u_eyes.xy*vec2(.019,-.011)+vec2(.014*u_illumination.y,0.))*pupilMask;
    // Move the original window reflection with the corneal normal instead
    // of painting a duplicate point over the highlight already in the cel.
    local=mix(local,uv-shift,1.-smoothstep(.13,.227,length(uv-g)));
    // A full-body shot may only have a dozen pixels per eye. Use the
    // footprint before the local shift to keep the reflection stable.
    vec4 texel=textureGrad(u_tex,local,dFdx(uv),dFdy(uv));
    vec3 base=texel.rgb/max(.01,texel.a);
    paint=mix(paint,base,smoothstep(.89,1.,texel.a)*(1.-smoothstep(.80,.99,r)));
    float fromLid=uv.y-.105+u_eyes.y*.084-(1.-aperture)*.47;
    float shade=(1.-smoothstep(.035,.434,fromLid))*.34;
    float dark=1.-smoothstep(.76,.98,paint.g);
    paint*=1.-dark*(shade+smoothstep(.79,1.,r)*.17);
    // The lower arc catches the light transmitted through the iris. Its
    // colour comes from this character's brown cel, even under moonlight.
    float ring=falloff(vec2(r,q.y),vec2(.67,.61),vec2(.165,.58));
    float caustic=ring*max(.0,.84+.27*q.x*axis.x)*dark*open;
    paint+=vec3(.236,.172,.059)*caustic;
    float wet=falloff(q,vec2(.47,.50)-axis*.105,vec2(.114,.100));
    float glint=falloff(q,vec2(.29,.62)-axis*.064,vec2(.044,.045));
    vec3 key=mix(vec3(1.,.94,.79),vec3(.83,.94,1.),.12+(u_mode==3?.84*power:0.));
    paint=mix(paint,key,min(.97,(.79*wet+.84*glint)*open));
    float catchlight=smoothstep(.72,.96,paint.g)*open;
    return mix(paint,vec3(1.,.985,.973),catchlight*.46);
  }
  vec3 scleraPaint(vec3 paint,vec2 uv,float alpha,float aperture){
    // The lower rim is a thin penumbra inside the actual eye mask.
    float edge=1.-smoothstep(.32,.99,alpha);
    float upper=1.-smoothstep(.13,.51,uv.y-.074*pow(2.*abs(uv.x-.5),2.));
    float corner=smoothstep(.24,.46,abs(uv.x-.5));
    float lower=smoothstep(.46,.77,uv.y)*smoothstep(.16,.72,aperture);
    vec3 tint=paint*(1.-upper*vec3(.19,.165,.103)-corner*vec3(.035,.086,.095));
    float unlit=u_mode==3&&u_feature<0?.096:u_mode==2&&u_feature>0?.06:0.;
    float outer=smoothstep(.0,.42,abs(uv.x-.5));
    float lowerLash=lower*(edge*(.49+.39*outer)+.07*outer);
    // The globe turns away under the inner corner on the near side.
    float side=smoothstep(.35,.92,u_profileExtent);
    float nose=(u_feature<0?uv.x:1.-uv.x);
    tint*=1.-vec3(.11,.15,.14)*side*smoothstep(.52,.91,nose);
    return mix(tint*(1.-unlit*u_illumination.w),vec3(.42,.213,.174),lowerLash);
  }
  vec3 complexion(vec3 paint){
    // Face landmarks are measured in the same UV frame as HeadRig. This
    // keeps colour and original skin grain attached during a turn or tap.
    vec2 p=(v_uv-u_faceFrame.xy)/u_faceFrame.zw;
    float turn=u_illumination.y;
    vec2 both=vec2(abs(p.x),p.y);
    float open=p.x<0.?u_eyes.z:u_eyes.w;
    float cheek=falloff(both,vec2(.488,.334),vec2(.222,.111));
    float lift=max(0.,u_mimic.y);
    float orbit=falloff(both,vec2(.43,.184-.04*lift),vec2(.237,.065));
    // Fold follows the top of the eye socket and softens as it closes.
    float socket=(both.x-.42)/.259;
    float arc=socket*socket;
    float foldY=-.236+.109*arc+.199*(1.-open)-.021*u_eyes.y;
    float fold=falloff(vec2(socket,p.y),vec2(0.,foldY),vec2(.70,.015));
    float pad=falloff(vec2(socket,p.y),vec2(0.,foldY),vec2(.85,.075));
    float temple=smoothstep(.508,.9,both.x)*smoothstep(-.60,.15,p.y);
    float warmth=clamp(u_mimic.z+.40*max(0.,u_mimic.y),0.,1.);
    float shade=falloff(both,vec2(.41,-.15),vec2(.275,.122));
    float skin=smoothstep(.41,.83,paint.r);
    vec3 tint=paint;
    tint*=1.-vec3(.034,.112,.113)*(cheek*(.46+.62*warmth)+.63*orbit+.69*shade);
    tint*=1.-vec3(.113,.205,.197)*(fold*(.14+.64*open)+.17*pad);
    tint*=1.-vec3(.048,.106,.092)*temple;
    float key=u_mimic.w;
    float rim=falloff(both,vec2(.66,.31),vec2(.087,.265))*(.61+.36*key*sign(p.x));
    float shine=falloff(both,vec2(.55,.266),vec2(.082,.024));
    // Controlled nose-plane separation and soft reflected light at the lip.
    float frontal=1.-bridgeToProfile();
    float ridge=frontal*falloff(p,vec2(-.012+.027*key,.302),vec2(.029,.061));
    float alar=frontal*falloff(p,vec2(-.011-.042*turn,.402),vec2(.067,.026));
    float lip=falloff(p,vec2(.009,.724),vec2(.087,.023));
    float chin=falloff(p,vec2(.006,.83),vec2(.15,.073));
    tint+=vec3(.044,.048,.035)*rim+vec3(.050,.066,.052)*shine;
    tint+=vec3(.080,.089,.078)*ridge+vec3(.052,.065,.050)*chin;
    tint-=vec3(.050,.10,.094)*(alar+.60*lip);
    return mix(paint,tint,skin);
  }
  vec3 portraitPaint(vec3 paint,vec2 uv,float alpha){
    int kind=abs(u_feature);
    #ifndef HAIR_MESH
    if(kind==1)return complexion(paint);
    #endif
    #ifndef SKULL_MESH
    if(kind==2)return irisPaint(paint,uv,u_feature<0?u_eyes.z:u_eyes.w);
    if(kind==3)return scleraPaint(paint,uv,alpha,u_feature<0?u_eyes.z:u_eyes.w);
    #endif
    #ifndef FACE_MESH
    if(kind==4||kind==8){
      if(kind==8)paint*=vec3(1.,.977,.962);
      float fibres=smoothstep(.52,.83,paint.g)*smoothstep(.58,.91,paint.r);
      float band=kind==4?falloff(uv,vec2(.42-.135*u_illumination.y,.31+.07*u_illumination.z),vec2(.49,.174)):0.;
      if(u_profileSweep.w!=0.){
        // The two registered crops have different UV origins. During the
        // turn, carry one arc of light across both in the skull's frame.
        float across=dot(v_model,u_profileSweep.xy)+u_profileSweep.z;
        float t=abs(u_profileSweep.w);
        float blend=smoothstep(.09,.21,t)*(1.-smoothstep(.42,.65,t));
        float height=290.+.00156*across*across+12.*u_illumination.z;
        float row=dot(v_model,u_hairRow.xy)+u_hairRow.z;
        float shine=falloff(vec2(across,row),vec2(34.*u_mimic.w,height),vec2(164.,37.));
        float gold=smoothstep(.41,.63,paint.g)*smoothstep(.57,.82,paint.r);
        paint+=blend*(vec3(.076,.098,.080)*shine*gold-vec3(.041,.077,.058)*fibres);
        if(u_profileSweep.w<0.){
          // Match the rich frontal ink to the finer side-view lines as
          // each fork turns away. Keep the silhouette at full contrast.
          float ink=(1.-smoothstep(.42,.72,paint.r))*smoothstep(.16,.32,t);
          float part=falloff(vec2(across,row),vec2(61.,317.),vec2(92.,80.));
          paint+=vec3(.26,.138,.088)*ink*part;
        }
        band*=1.-blend;
      }
      return paint+vec3(.061,.084,.074)*band*fibres;
    }
    #endif
    #ifndef SKULL_MESH
    if(kind==5)return mix(paint,vec3(.45,.155,.127),.39);
    if(kind==6)return paint*vec3(1.03,.974,.95);
    #endif
    #ifndef HAIR_MESH
    if(kind==7){
      float flush=falloff(uv,vec2(.47,.623),vec2(.22,.116));
      // Keep the near fold above its eye rather than on the far temple.
      float orbit=smoothstep(.32,.545,u_profileExtent)*(1.-smoothstep(.56,.89,u_profileExtent));
      float templeShift=.26*(1.-smoothstep(.372,.95,u_profileExtent))-.044*orbit;
      float lid=falloff(uv,vec2(.35+templeShift,.399),vec2(.31,.12));
      float open=u_illumination.y<0.?u_eyes.w:u_eyes.z;
      float outer=(uv.x-.32-templeShift)/.173;
      float line=.405+.041*outer*outer+.067*(1.-open);
      float crease=falloff(uv,vec2(.303+templeShift,line),vec2(.121,.007))*open
        *smoothstep(.47,.74,u_profileExtent);
      float temple=smoothstep(.43,.75,uv.x)*(1.-smoothstep(.62,.928,uv.y));
      // Model the nose at the protruding edge, separate from the brush
      // mark on the frontal registration. Follow the eye socket into it.
      float nose=falloff(uv,vec2(.087,.686),vec2(.066,.032));
      float ridge=falloff(uv,vec2(.094,.614),vec2(.032,.061));
      float plane=falloff(uv,vec2(.146,.672),vec2(.062,.057));
      float root=falloff(uv,vec2(.133,.519),vec2(.058,.086));
      float glint=falloff(uv,vec2(.388,.574),vec2(.099,.019));
      return paint*(1.-vec3(.022,.137,.15)*flush*(.69+u_mimic.z)
                     -vec3(.025,.067,.071)*lid-vec3(.149,.258,.26)*crease
                     -vec3(.046,.082,.106)*temple-vec3(.046,.098,.093)*nose
                     -vec3(.043,.096,.090)*(plane+.66*root)*orbit)
             +vec3(.047,.054,.040)*(ridge*(1.+.55*orbit)+.62*glint);
    }
    #endif
    return paint;
  }
  `;
  function frame(v,st,mode,exposure,incidence){
    const {gl,uniforms:u}=v;
    v.usePortrait=!!(v.stage?.daily&&v.stage.performance?.detail!==false&&mode<4);
    if(!v.usePortrait)return;
    gl.uniform1f(u.profileExtent,Math.abs(st.profile||0));
    gl.uniform4f(u.eyes,v.rigOptions.gaze?st.gazeX:0,v.rigOptions.gaze?st.gazeY:0,st.eyeL,st.eyeR);
    gl.uniform4f(u.mimic,pupil(st,mode,exposure,v.conversation?.emotion??v.activeExpr),st.smile||0,st.blush||0,
      -.34+(incidence+.34)*Math.min(exposure,1));
  }
  const api={kind,chunk,pupil,pupilTarget,frame,register,lids,lidY,blink,articulate};
  if(typeof module==='object')module.exports=api;else root.DailyPortrait=api;
})(globalThis);
