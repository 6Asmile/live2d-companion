(() => {
  'use strict';

  // =========================================================
  // 1. 工具数学函数
  // =========================================================
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smoothstep = (e0, e1, x) => {
    const t = clamp((x - e0) / (e1 - e0 || 1e-6), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const gauss2D = (dx, dy, rx, ry) => {
    const nx = dx / (rx || 1e-6);
    const ny = dy / (ry || 1e-6);
    return Math.exp(-0.5 * (nx * nx + ny * ny));
  };
  const softLimit = (val, limit) => Math.tanh(val / (limit || 1e-5)) * limit;

  class Spring1D {
    constructor(stiffness = 120, damping = 10, maxVal = 1.5) {
      this.x = 0;
      this.v = 0;
      this.stiffness = stiffness;
      this.damping = damping;
      this.maxVal = maxVal;
    }
    step(target, impulse, dt) {
      const a = (target - this.x) * this.stiffness - this.v * this.damping + impulse;
      this.v += a * dt;
      this.x += this.v * dt;
      this.x = clamp(this.x, -this.maxVal, this.maxVal);
      return this.x;
    }
    reset() {
      this.x = 0;
      this.v = 0;
    }
  }

  // =========================================================
  // 2. WebGL2 渲染管线
  // =========================================================
  const VERT_SRC = `#version 300 es
  precision highp float;
  layout(location = 0) in vec2 a_pos;
  layout(location = 1) in vec2 a_uv;
  layout(location = 2) in vec2 a_turnUV;
  layout(location = 3) in vec2 a_flexUV;
  out vec2 v_model;
  out vec4 v_poseUV;
  uniform vec2 u_resolution;
  uniform vec2 u_cast;
  uniform vec2 u_camOffset;
  uniform float u_camZoom;
  uniform vec2 u_charAspect;
  uniform int u_feature;
  uniform float u_profileExtent;
  uniform vec4 u_lipAxis;
  uniform float u_lipEdge[17];
  out float v_lipGap;
  out vec2 v_uv;
  void main() {
    vec2 centered = (a_pos + u_cast - vec2(0.5, 0.5)) * vec2(u_charAspect.x, -1.0);
    vec2 world = centered * u_camZoom + u_camOffset;
    float screenAspect = u_resolution.x / max(u_resolution.y, 1.0);
    vec2 ndc = vec2(world.x / screenAspect, world.y) * 2.0;
    gl_Position = vec4(ndc, 0.0, 1.0);
    v_model = a_pos * vec2(1024.0,1536.0);
    v_lipGap=8.;
    if(u_feature==6&&u_profileExtent>.56){
      vec2 d=v_model-u_lipAxis.xy;
      float i=clamp(dot(d,vec2(-u_lipAxis.w,u_lipAxis.z))*sign(u_lipAxis.z)*.25,0.,16.);
      int k=min(int(i),15);
      v_lipGap=mix(u_lipEdge[k],u_lipEdge[k+1],i-float(k))-dot(d,u_lipAxis.zw);
    }
    v_uv = a_uv;
    v_poseUV = vec4(a_turnUV, a_flexUV);
  }`;

  const FRAG_SRC = `#version 300 es
  precision highp float;
  precision highp int;
  in vec2 v_uv;
  uniform sampler2D u_tex;
  uniform sampler2D u_turnTex;
  uniform sampler2D u_flexTex;
  uniform vec3 u_poseMix;
  uniform vec3 u_thread;
  uniform sampler2D u_edgeA;
  uniform sampler2D u_edgeB;
  uniform sampler2D u_edgeC;
  in vec2 v_model;
  in vec4 v_poseUV;
  uniform vec4 u_pressure;
  uniform float u_skinContact;
  uniform float u_sheen;
  uniform float u_opacity;
  uniform float u_maskThreshold;
  uniform float u_shadow;
  uniform vec4 u_clipUV;
  uniform vec4 u_textureRect;
  uniform vec4 u_faceFrame;
  uniform vec2 u_faceLight;
  uniform vec4 u_depthCut;
  // Posed hands and shoes need the full program. Static UV surfaces share
  // one set of paint rules with the atlas branches removed at link time.
  #if defined(SKULL_MESH) || defined(BODY_MESH)
    #define u_poseMix vec3(0.)
    #define u_thread vec3(0.)
    #define u_maskThreshold 0.
  #endif
  #ifdef SKULL_MESH
    #define u_sheen 0.
  #endif
  ${window.DailyProfile.shader}
  ${window.DailyLight.chunk}
  out vec4 outColor;
  void main() {
    if (u_poseMix.x + u_poseMix.y == 0.0 &&
        (v_uv.x < u_clipUV.x || v_uv.x > u_clipUV.z || v_uv.y < u_clipUV.y || v_uv.y > u_clipUV.w)) {
      discard;
    }
    // Filter and composite associated alpha. Bilinear and mip samples should
    // never pull the hidden RGB of neighbouring transparent texels on screen.
    vec2 texUV=(v_uv-u_textureRect.xy)/u_textureRect.zw;
    #ifdef BODY_MESH
    vec4 tex=texture(u_tex,texUV,u_shadow>0.?1.5:0.);
    if(u_turnMask.w>0.)tex*=smoothstep(.18,.268,v_uv.y);
    #else
    vec4 tex = sampleProfile(texUV, u_shadow > 0.0 ? 1.5 : 0.0);
    if(u_profileSweep.w!=0.)tex*=hairExposure(v_model);
    if(u_turnMask.x!=0.)tex=frontSkin(tex,texUV);
    if(u_turnMask.y!=0.)tex*=1.-u_turnMask.y*smoothstep(669.,677.,v_uv.x*1024.)
                           *(1.-smoothstep(532.,555.,v_uv.y*1536.));
    if(u_turnMask.z!=0.)tex*=1.-u_turnMask.z*(1.-smoothstep(464.,551.,v_uv.y*1536.));
    if(u_turnMask.w>0.)tex*=smoothstep(.18,.268,v_uv.y);
    if(u_turnMask.w<0.)tex*=napeCoverage(texUV);
    #endif
    if(u_maskThreshold>0.0){
      // Filter the small painted eye masks in source space, before
      // stencil writes. Average premultiplied colour and alpha together.
      vec2 q=.71/vec2(textureSize(u_tex,0));
      tex=.40*tex+.15*(texture(u_tex,texUV+q)+texture(u_tex,texUV-q)
          +texture(u_tex,texUV+vec2(q.x,-q.y))+texture(u_tex,texUV+vec2(-q.x,q.y)));
    }
    if (u_thread.r>0.0) tex.rgb*=mix(vec3(1.0),u_thread,texture(u_edgeA,v_uv).g);
    if (u_poseMix.x + u_poseMix.y > 0.0) {
      vec4 alt = texture(u_turnTex,v_poseUV.xy);
      if (u_thread.r>0.0) alt.rgb*=mix(vec3(1.0),u_thread,texture(u_edgeB,v_poseUV.xy).g);
      if (u_poseMix.z>0.5) {
        // Interpolate the signed contour instead of drawing two translucent
        // sets of fingers. Preserve the original artwork at the two endpoints.
        float t=u_poseMix.x;
        float a=texture(u_edgeA,v_uv).r-.5;
        float b=texture(u_edgeB,v_poseUV.xy).r-.5;
        float edge=mix(a,b,t);
        float width=clamp(fwidth(edge)*.61,.035,.123);
        float cover=smoothstep(-width,width,edge);
        float paint=t*t/(t*t+(1.0-t)*(1.0-t));
        vec4 ink=mix(tex,alt,paint);
        vec3 rgb=ink.rgb/max(.001,ink.a);
        // Colour follows the dominant painting. Coverage follows the same
        // linear interpolation as the signed contour and the pointer mask.
        float support=smoothstep(.021,.15,mix(tex.a,alt.a,t));
        float alpha=mix(tex.a,cover*support,smoothstep(.006,.125,t));
        tex=vec4(rgb*alpha,alpha);
      } else {
        // Keep one solid sole through yaw and flexion. In particular a
        // profile heel cannot fade over the underside of a frontal toe.
        vec3 pose=vec3(1.0-u_poseMix.x-u_poseMix.y,u_poseMix.xy);
        vec3 weights=pow(max(pose,vec3(0.0)),vec3(1.7));
        weights/=weights.x+weights.y+weights.z;
        vec4 ink=tex*weights.x+alt*weights.y+texture(u_flexTex,v_poseUV.zw)*weights.z;
        vec3 field=vec3(texture(u_edgeA,v_uv).r,texture(u_edgeB,v_poseUV.xy).r,
                        texture(u_edgeC,v_poseUV.zw).r);
        float edge=dot(pose,field)-.5;
        float width=clamp(fwidth(edge)*.59,.03,.132);
        float cover=smoothstep(-width,width,edge)*smoothstep(.028,.169,ink.a);
        // Keep the soft cuff joining the sock to the shin.
        float cuff=u_poseMix.z<-2.5?smoothstep(.19,.36,mix(v_uv.y,v_poseUV.y,pose.y)):1.0;
        float alpha=mix(ink.a,cover,cuff*smoothstep(.008,.158,1.0-pose.x));
        vec3 dye=ink.rgb/max(.001,ink.a);
        if(u_poseMix.z<-.5 && u_poseMix.z>-2.5) {
          // A frontal seam covers the quarter until the outside of the
          // shoe turns into view. Advance the newly exposed side first,
          // keeping the tongue and the laces in the frontal chart longer.
          bool sideFirst=u_poseMix.z<-1.5;
          vec4 front=sideFirst?alt:tex,side=sideFirst?tex:alt;
          vec2 f=sideFirst?v_poseUV.xy:v_uv;
          vec2 q=sideFirst?v_uv:v_poseUV.xy;
          float turn=sideFirst?pose.x:pose.y;
          float quarter=1.0-smoothstep(-.17,.06,q.x-.37-.47*q.y);
          float sole=smoothstep(.53,.86,f.y);
          float center=.49+.08*f.x-.274*quarter-.125*sole;
          float p=smoothstep(max(.003,center-.251),center+.251,turn);
          vec4 color=mix(front,side,p);
          dye=mix(dye,color.rgb/max(.001,color.a),smoothstep(.055,.42,color.a));
        }
        tex=vec4(dye*alpha,alpha);
      }
    }
    // Move an opaque edge around the receding shoulder. Cross-fading
    // the whole sleeve here would let the skirt show through the knit.
    if(u_depthCut.z!=0.){
      float h=clamp((v_model.y-u_depthCut.y)/650.,-.21,1.4);
      float d=u_depthCut.z*(v_model.x-u_depthCut.x)-u_depthCut.w-h*(75.-38.*h);
      // Wisps slip behind the shoulder tip first. A vertical sleeve
      // cut would remove most of a narrow lock in a single frame.
      bool temple=abs(u_depthCut.z)>2.,lock=abs(u_depthCut.z)>1.;
      if(temple)d=sign(u_depthCut.z)*(v_model.x-u_depthCut.x)+.23*(v_model.y-u_depthCut.y)-u_depthCut.w;
      else if(lock)d=.5*u_depthCut.z*(v_model.x-u_depthCut.x)+.64*(u_depthCut.y-v_model.y)-u_depthCut.w;
      float pixel=temple?11.:lock?17.:clamp(fwidth(d),1.,4.);
      tex*=smoothstep(-pixel,pixel,d);
    }
    #if !defined(SKULL_MESH) && !defined(BODY_MESH)
      if(u_eyePlane.x!=0.)tex*=smoothstep(-.6,.86,dot(u_eyePlane,vec3(v_model,1.)));
      if(u_feature==6&&u_profileExtent>.56)tex=lipOcclusion(tex);
    #endif
    float a = tex.a * u_opacity;
    // Low-alpha mip fringes can round to zero in the resolved framebuffer.
    // Do not allow those samples to punch holes in the iris stencil.
    if (a < 0.004 || tex.a < u_maskThreshold) discard;
    if (u_shadow > 0.0) {
      float coverage = tex.a * u_shadow;
      // Absorb incident light at the receiver. The blend below preserves
      // receiver alpha even on partially covered silhouette samples.
      outColor = vec4(vec3(.47,.71,.78)*coverage,0.0);
    } else {
      #if !defined(HAIR_MESH) && !defined(BODY_MESH)
      if (u_faceLight.x != 0.0 || u_faceLight.y > 0.0) {
        // Sample the original face UV so the terminator follows the moving
        // cheek and jaw. Never tint the eyes, mouth, hair or transparency.
        vec2 q = (v_uv-u_faceFrame.xy)/u_faceFrame.zw;
        float side = -q.x*sign(u_faceLight.x);
        float turn = abs(u_faceLight.x), up = u_faceLight.y;
        float ax = abs(q.x);
        float jaw = q.y + .52*(sqrt(ax*ax+.012)-.084) + .56*ax*ax*ax;
        float plane = side + .23*smoothstep(.24,.89,q.y);
        float cheek = turn * (.69*smoothstep(.13,.81,plane)
                      + .31*smoothstep(.39,.77,plane));
        float under = smoothstep(.905-.056*up,1.04-.05*up,jaw+.072*side*turn)
                    * smoothstep(.29,.68,q.y);
        float shade = max(cheek,under*(.42*turn+.54*up));
        vec2 nose = (q-vec2(-.018-.031*u_faceLight.x,.386))/vec2(.063,.048);
        shade += .31 * turn * (1.0-smoothstep(.15,1.52,dot(nose,nose))) * (1.-bridgeToProfile());
        shade*=1.-smoothstep(.356,.49,abs(u_turnMask.x));
        tex.rgb *= vec3(1.0)-shade*vec3(.085,.203,.251);
      }
      #endif
      if (abs(u_sheen) > .001) {
        // Follow the painted silk folds. Slightly adjust their local contrast
        // as they tilt in the key light. No periodic stripe or alpha change.
        vec2 side = vec2(.009, .0015);
        vec4 left = texture(u_tex,v_uv-side,1.65);
        vec4 right = texture(u_tex,v_uv+side,1.65);
        float facing = dot(right.rgb-left.rgb,vec3(.24,.66,.10));
        float body = smoothstep(.11,.63,v_uv.y)*smoothstep(.91,.996,min(left.a,right.a));
        float shine = clamp(facing,-.206,.206)*u_sheen*body;
        tex.rgb = clamp(tex.rgb+shine*tex.a*vec3(.34,.32,.27),vec3(0.),vec3(tex.a));
      }
      if (u_pressure.z > 0.0) {
        // Local change in surface normal under the pointer. Preserve alpha.
        vec2 p=(v_model-u_pressure.xy)/u_pressure.z;
        float falloff=exp(-1.82*dot(p,p));
        float relief=(dot(p,vec2(.115,.152))-.022)*falloff*u_pressure.w;
        // Retain the warmth of the lit skin. A grey shadow on a pale
        // cheek looks like a dark mark, especially with a close camera.
        vec3 response=mix(vec3(1.0),vec3(.18,.84,1.03),u_skinContact);
        vec3 bloom=vec3(.018,-.008,-.003)*u_skinContact*falloff*max(u_pressure.w,0.0);
        tex.rgb=clamp(tex.rgb*(1.0+relief*response)+bloom*tex.a,vec3(0.0),vec3(tex.a));
      }
      outColor = vec4(finishSurface(tex.rgb,tex.a) * u_opacity, a);
    }
  }`;

  const WIRE_FRAG_SRC = `#version 300 es
  precision highp float;
  uniform vec4 u_wireColor;
  out vec4 outColor;
  void main() {
    outColor = vec4(u_wireColor.rgb * u_wireColor.a, u_wireColor.a);
  }`;

  function compileShader(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    return sh;
  }

  // Queue all links together and share the vertex shader. Do not stall on
  // link status or uniform reflection before the artwork starts decoding.
  function queuePaint(gl){
    const vs=compileShader(gl,gl.VERTEX_SHADER,VERT_SRC);
    function link(src){
      const program=gl.createProgram(),fs=compileShader(gl,gl.FRAGMENT_SHADER,src);
      gl.attachShader(program,vs);gl.attachShader(program,fs);
      gl.linkProgram(program);
      gl.deleteShader(fs); // retained until its attached program is deleted
      return program;
    }
    const programs={main:link(FRAG_SRC),wire:link(WIRE_FRAG_SRC)};
    if(window.DailyWardrobe){
      const variant=flags=>link(FRAG_SRC.replace('#version 300 es','#version 300 es\n#define '+flags));
      programs.hair=variant('SKULL_MESH\n#define HAIR_MESH');
      programs.face=variant('SKULL_MESH\n#define FACE_MESH');
      programs.body=variant('BODY_MESH');
    }
    gl.deleteShader(vs);
    return programs;
  }
  function linked(gl,program){
    if(gl.getProgramParameter(program,gl.LINK_STATUS))return program;
    const errors=gl.getAttachedShaders(program).map(s=>gl.getShaderInfoLog(s)).filter(Boolean);
    throw new Error(errors.join('\n')||gl.getProgramInfoLog(program)||'着色器初始化失败');
  }
  function materialPass(gl,program){
    const u={};
    for(const name of ['resolution','camOffset','camZoom','charAspect','opacity','clipUV','profileSweep','hairRow','profileViews','turnMask','eyePlane','depthCut',
        'maskThreshold','textureRect','tex','cast','shadow','faceFrame','faceLight','pressure','skinContact','sheen','turnTex','flexTex','poseMix','thread','edgeA','edgeB','edgeC',...DailyLight.uniforms]){
      u[name]=gl.getUniformLocation(program,'u_'+name);
    }
    gl.useProgram(program);
    for(const [unit,key] of ['tex','turnTex','flexTex','edgeA','edgeB','edgeC'].entries())
      gl.uniform1i(u[key],unit);
    return {program,u};
  }

  function bindPaint(viewer){
    const {gl,paintQueue:q}=viewer;
    if(!q)return;
    viewer.wireProg=linked(gl,q.wire);
    viewer.standardPass=materialPass(gl,linked(gl,q.main));
    if(q.hair){
      try{
        for(const program of [q.hair,q.face,q.body])linked(gl,program);
        viewer.hairPass=materialPass(gl,q.hair);
        viewer.facePass=materialPass(gl,q.face);
        viewer.bodyPass=materialPass(gl,q.body);
      }catch(error){
        for(const program of [q.hair,q.face,q.body])gl.deleteProgram(program);
        viewer.hairPass=viewer.facePass=viewer.bodyPass=null;
        console.warn('已切回通用绘制程序',error);
      }
    }
    gl.useProgram(q.main);
    viewer.texProg=q.main;
    viewer.uniforms=viewer.standardPass.u;
    viewer.paintQueue=null;
  }

  // Only omit completely transparent *draw* cells. Preserve the rectangular
  // vertex array for picking, constraints, wireframe and fold checks. Use
  // source resolution and leave a gutter for bilinear + mipmap filtering.
  const cellMasks=new WeakMap();
  function samplingContext(width,height){
    // Picking and culling are CPU reads only. Never attach a composited
    // canvas to the frame or change the source's downsampling algorithm.
    const options={willReadFrequently:true};
    if(typeof OffscreenCanvas==='function'){
      const ctx=new OffscreenCanvas(width,height).getContext('2d',options);
      if(ctx)return ctx;
    }
    const cv=document.createElement('canvas');
    cv.width=width;cv.height=height;
    return cv.getContext('2d',options);
  }
  function visibleCells(img, cols, rows) {
    // Several sleeve, sock and jacket passes share one decoded source.
    // A replacement PNG is a different image and gets its own mask.
    const saved=cellMasks.get(img);
    if(saved&&saved.cols===cols&&saved.rows===rows)return saved.mask;
    const w=img.width,h=img.height;
    const ctx=samplingContext(w,h);
    ctx.drawImage(img,0,0);
    const pixels=ctx.getImageData(0,0,w,h).data;
    const mask=new Uint8Array(cols*rows);
    for(let r=0;r<rows;r++){
      const y0=Math.max(0,Math.floor(r*h/rows)-10);
      const y1=Math.min(h,Math.ceil((r+1)*h/rows)+10);
      for(let c=0;c<cols;c++){
        const x0=Math.max(0,Math.floor(c*w/cols)-10);
        const x1=Math.min(w,Math.ceil((c+1)*w/cols)+10);
        scan: for(let y=y0;y<y1;y++){
          for(let k=4*(y*w+x0)+3;k<4*(y*w+x1);k+=4){
            if(pixels[k]){mask[r*cols+c]=1;break scan;}
          }
        }
      }
    }
    cellMasks.set(img,{cols,rows,mask});
    return mask;
  }

  function buildMesh(gl, cols, rows, bbox, croppedImage, clip, presetMask) {
    const mask=presetMask||(croppedImage && cols*rows>=400 ? visibleCells(croppedImage,cols,rows) : null);
    const [u0, v0, u1, v1] = bbox || [0, 0, 1, 1];
    const vertCount = (cols + 1) * (rows + 1);
    const baseUV = new Float32Array(vertCount * 2);
    const deformedPos = new Float32Array(vertCount * 2);

    let ptr = 0;
    for (let r = 0; r <= rows; r++) {
      const v = lerp(v0, v1, r / rows);
      for (let c = 0; c <= cols; c++) {
        const u = lerp(u0, u1, c / cols);
        baseUV[ptr] = u;
        baseUV[ptr + 1] = v;
        deformedPos[ptr] = u;
        deformedPos[ptr + 1] = v;
        ptr += 2;
      }
    }

    const triIndices = new Uint32Array(cols * rows * 6);
    const wireIndices = new Uint32Array(cols * rows * 6);
    let ti = 0;
    let wi = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i0 = r * (cols + 1) + c;
        const i1 = i0 + 1;
        const i2 = i0 + (cols + 1);
        const i3 = i2 + 1;
        // Only immutable cuts on the crown/nape and cardigan share
        // this optimization. Retain cells crossing either edge for the
        // fragment shader. The complete lattice remains available to IK.
        const outside=clip&&(baseUV[2*i0]>clip[2]||baseUV[2*i0+1]>clip[3]||
          baseUV[2*i3]<clip[0]||baseUV[2*i3+1]<clip[1]);
        if(!outside&&(!mask||mask[r*cols+c])){
          triIndices[ti++] = i0; triIndices[ti++] = i2; triIndices[ti++] = i1;
          triIndices[ti++] = i1; triIndices[ti++] = i2; triIndices[ti++] = i3;
        }

        wireIndices[wi++] = i0; wireIndices[wi++] = i1;
        wireIndices[wi++] = i0; wireIndices[wi++] = i2;
        wireIndices[wi++] = i1; wireIndices[wi++] = i2;
      }
    }

    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);

    const posBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, deformedPos, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    const uvBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
    gl.bufferData(gl.ARRAY_BUFFER, baseUV, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);

    const triEbo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, triEbo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, triIndices, gl.STATIC_DRAW);

    const wireEbo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, wireEbo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, wireIndices, gl.STATIC_DRAW);

    gl.bindVertexArray(null);

    return {
      cols, rows, vertCount,
      baseUV, deformedPos,
      vao, posBuf, uvBuf, triEbo, wireEbo,
      triCount: ti,
      wireCount: wireIndices.length,
    };
  }

  function createTextureFromImage(gl, img) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return tex;
  }

  // 构建轻量 Alpha 命中图（用于精准区分空白区域拖拽 vs 人物不同部位拖拽）
  function buildAlphaMap(img, aspect, w=160) {
    const h = Math.round(w / aspect);
    const ctx=samplingContext(w,h);
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    const alpha = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      alpha[i] = data[i * 4 + 3];
    }
    return { w, h, alpha };
  }

  function sampleAlphaMap(map, u, v, radius = 1) {
    if (!map || u < 0 || u > 1 || v < 0 || v > 1) return 0;
    const cx = Math.floor(u * (map.w - 1));
    const cy = Math.floor(v * (map.h - 1));
    let maxA = 0;
    for (let dy = -radius; dy <= radius; dy++) {
      const y = cy + dy;
      if (y < 0 || y >= map.h) continue;
      for (let dx = -radius; dx <= radius; dx++) {
        const x = cx + dx;
        if (x < 0 || x >= map.w) continue;
        const a = map.alpha[y * map.w + x];
        if (a > maxA) maxA = a;
      }
    }
    return maxA;
  }

  function createBlushCanvas(charCfg) {
    const w = 512;
    const h = Math.round(512 / charCfg.aspect);
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d');
    const cheeks = [charCfg.landmarks.cheekL, charCfg.landmarks.cheekR];
    for (const ck of cheeks) {
      const cx = ck.x * w;
      const cy = ck.y * h;
      const rx = ck.rx * w;
      const ry = ck.ry * h;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1, ry / rx);
      const grad = ctx.createRadialGradient(0, 0, rx * 0.05, 0, 0, rx);
      grad.addColorStop(0.0, 'rgba(255, 118, 152, 0.78)');
      grad.addColorStop(0.55, 'rgba(255, 138, 168, 0.36)');
      grad.addColorStop(1.0, 'rgba(255, 138, 168, 0.0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 102, 142, 0.42)';
      ctx.lineWidth = 1.4;
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath();
        ctx.moveTo(i * rx * 0.22 - rx * 0.08, ry * 0.12);
        ctx.lineTo(i * rx * 0.22 + rx * 0.12, -ry * 0.16);
        ctx.stroke();
      }
      ctx.restore();
    }
    return cv;
  }

  // A wardrobe includes many small transparent cels. Limit simultaneous PNG
  // requests on localhost, including overlapping character switches.
  const textureQueue = [];
  let inFlight = 0;
  function drainTextures() {
    while (inFlight < 4 && textureQueue.length) {
      const {src,resolve,reject,live,atlas} = textureQueue.shift();
      if (!live()) { resolve(null); continue; }
      ++inFlight;
      // Free the download slot on load. The browser can decode this PNG
      // while fetching the next one. The caller still awaits both.
      requestImage(src,atlas).finally(()=>{--inFlight;drainTextures();})
        .then(img=>img.decode?img.decode().then(()=>img):img).then(resolve,reject);
    }
  }
  function loadImage(src, live=()=>true, atlas='') {
    const request=mode=>new Promise((resolve,reject) => {
      textureQueue.push({src,live,resolve,reject,atlas:mode});
      drainTextures();
    });
    return request(atlas).catch(async()=>{
      if(!live())return null;
      // Keep the original image path for unsupported bitmap options,
      // failed decodes and transient local network errors.
      await new Promise(done=>setTimeout(done,120));
      return request('');
    });
  }
  async function requestImage(src,atlas) {
    // Only the four profile sheets and the packed normal map can bypass
    // HTMLImageElement. Downscaled picking masks on the rest (including
    // the signed hand and shoe outlines) must use the original sampler.
    if(atlas&&window.createImageBitmap){
      const res=await fetch(src);
      if(!res.ok)throw Error('Failed to load '+src);
      // WebGL ignores unpack flags for ImageBitmap. Roughness is data,
      // not opacity, so multiplying the normal by alpha would corrupt it.
      return createImageBitmap(await res.blob(),atlas==='data'?
        {premultiplyAlpha:'none',colorSpaceConversion:'none'}:{premultiplyAlpha:'premultiply'});
    }
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Failed to load ' + src));
      img.src = src;
    });
  }

  // Queue the four portrait atlases first. Their uploads can overlap the
  // wardrobe downloads, and a first turn never has to read a full sheet.
  function preloadProfiles(gl,profiles,sources,live,prepared){
    const {picker,tiles}=window.ProfileViews;
    const picks=picker?loadImage('assets/asuna/daily/profile/'+picker.file,live).then(img=>{
      if(!live()||img.width!==picker.width||img.height!==picker.height)return null;
      return buildAlphaMap(img,img.width/img.height,img.width);
    }).catch(()=>null):null;
    for(const layer of profiles){
      const key=layer.pigment;
      if(sources.has(key))continue;
      sources.set(key,Promise.all([loadImage(key,live,'color'),picks]).then(([img,map])=>{
        try{
          if(!live())return null;
          const {y,rows}=tiles[layer.profile];
          // Match the offline strip's even row count. An odd fallback
          // height would sample across the seam between 55 and 90 degrees.
          const w=picker?.width||320;
          const alphaMap=map&&y>=0&&rows>0&&y+rows<=map.h?
            {w:map.w,h:rows,alpha:map.alpha.subarray(y*map.w,(y+rows)*map.w)}:
            buildAlphaMap(img,rows?w/rows:img.width/img.height,w);
          // Only the shared texture, dimensions and pick strip survive
          // the upload. No deferred sleeve or hair mesh reads these pixels.
          const size={width:img.width,height:img.height};
          prepared.set(size,{alphaMap,texture:createTextureFromImage(gl,img)});
          return size;
        }finally{img?.close?.();}
      }));
    }
  }

  // The wardrobe shares images across left and right meshes. Keep original
  // decoded sources available, but avoid allocating a texture, pick mask,
  // signed contour and vertex buffers for every outfit at the loading screen.
  function layerResource(gl,descriptor,img,aspect,materials,defer,existing) {
    const layer=existing||{...descriptor,visible:descriptor.visible!==false,opacity:1};
    layer.texels=img.width*img.height;
    function prepare(){
      if(!materials.has(img))materials.set(img,{
        alphaMap:layer.procedural?null:buildAlphaMap(img,layer.cropped?img.width/img.height:aspect,layer.viewAtlas?320:160),
        texture:createTextureFromImage(gl,img)
      });
      const {texture,alphaMap}=materials.get(img);
      // Retain the union of both UV directions and both profile stops.
      const mesh=buildMesh(gl,layer.cols,layer.rows,layer.bbox,
        layer.cropped&&!layer.profile&&!layer.procedural&&!window.DailyForms?.active(layer)?img:null,
        layer.profile==='cap'||layer.part==='celeste_panels'?layer.clipUV:null,
        layer.viewAtlas?DailyProfile.atlasCells(layer,alphaMap):null);
      if(layer.viewAtlas)DailyProfile.register(gl,layer,mesh);
      window.DailyForms?.register(gl,layer,mesh,alphaMap);
      for(const [key,value] of Object.entries({mesh,alphaMap,texture}))
        Object.defineProperty(layer,key,{value,enumerable:true,writable:true,configurable:true});
      layer.prepare=null;
    }
    if(defer){
      layer.prepare=prepare;
      // Inspectors can also ask for a piece before its first visible frame.
      for(const key of ['mesh','alphaMap','texture']){
        Object.defineProperty(layer,key,{enumerable:true,configurable:true,
          get(){prepare();return layer[key];}});
      }
    }else prepare();
    return layer;
  }

  // =========================================================
  // 3. 预设表情与互动部位标签
  // =========================================================
  const EXPRESSIONS = {
    normal:    { eyeL: 1.00, eyeR: 1.00, brow:  0.00, mouth: 0.00, blush: 0.15, faceX:  0, faceY:  0, faceZ:  0 },
    tsun:      { eyeL: 0.72, eyeR: 0.72, brow: -0.85, mouth: 0.00, blush: 0.52, faceX: -9, faceY: -4, faceZ:  5 },
    shy:       { eyeL: 0.86, eyeR: 0.86, brow:  0.42, mouth: 0.12, blush: 0.92, faceX:  6, faceY: -7, faceZ: -7 },
    wink:      { eyeL: 1.00, eyeR: 0.04, brow:  0.22, mouth: 0.45, blush: 0.35, faceX:  7, faceY:  3, faceZ: -8 },
    surprised: { eyeL: 1.00, eyeR: 1.00, brow:  0.95, mouth: 0.82, blush: 0.24, faceX:  0, faceY:  8, faceZ:  2 },
    sleepy:    { eyeL: 0.00, eyeR: 0.00, brow:  0.18, mouth: 0.05, blush: 0.25, faceX: -2, faceY: -10, faceZ: 8 },
    joy:       { eyeL: 0.74, eyeR: 0.78, brow:  0.22, mouth: 0.56, blush: 0.55, faceX:  3, faceY:  4, faceZ: -4 },
    curious:   { eyeL: 1.00, eyeR: 0.89, brow:  0.16, mouth: 0.16, blush: 0.17, faceX: -6, faceY:  1, faceZ:  8 },
    concerned: { eyeL: 0.87, eyeR: 0.91, brow:  0.03, mouth: 0.00, blush: 0.18, faceX:  3, faceY: -3, faceZ: -4 },
    confident: { eyeL: 0.91, eyeR: 0.81, brow: -0.27, mouth: 0.00, blush: 0.25, faceX:  7, faceY:  6, faceZ: -2 },
    hesitant:  { eyeL: 0.89, eyeR: 0.78, brow: -0.19, mouth: 0.09, blush: 0.32, faceX: -8, faceY: -1, faceZ: -6 },
    sad:       { eyeL: 0.61, eyeR: 0.63, brow: -0.11, mouth: 0.00, blush: 0.31, faceX: -2, faceY: -9, faceZ:  4 },
    relieved:  { eyeL: 0.00, eyeR: 0.00, brow:  0.04, mouth: 0.00, blush: 0.39, faceX:  1, faceY:  2, faceZ: -3 },
    expectant: { eyeL: 1.00, eyeR: 1.00, brow:  0.45, mouth: 0.23, blush: 0.43, faceX: -2, faceY:  5, faceZ:  3 },
  };

  const PART_LABELS = {
    head:      '摸头 / 前发互动',
    chest:     '胸口弹性互动',
    sleeve_L:  '左广袖拉扯互动',
    sleeve_R:  '右广袖拉扯互动',
    skirt:     '长裙摆拉扯互动',
    hair_back: '后发长发拉扯互动',
    wings:     '龙翼互动',
    tail:      '龙尾互动',
    torso:     '躯干 / 礼服互动',
  };

  // =========================================================
  // 4. 主引擎类
  // =========================================================
  class Live2DViewer {
    constructor() {
      this.canvas = document.getElementById('gl-canvas');
      this.badgeEl = document.getElementById('interact-badge');
      this.gl = this.canvas.getContext('webgl2', {
        alpha: true,
        // Silhouettes come from premultiplied coverage textures, not the
        // edges of the grid. Keep multisampling available for wire inspection.
        antialias: new URLSearchParams(location.search).get('msaa')==='1',
        stencil: true,
        premultipliedAlpha: true,
      });
      if (!this.gl) return;

      this.stencilBits=this.gl.getParameter(this.gl.STENCIL_BITS);
      this.hasStencil=this.stencilBits>=3;
      this.rigOptions={keys:true,parallax:true,shadows:true,gaze:true,hair:true,body:true,cloth:true,touch:true,speech:true,contactShadows:true,inspect:false};
      this.paintQueue=queuePaint(this.gl);

      this.toggles = {
        dragFollow: true,
        autoBlink: true,
        breathing: true,
        physics: true,
        showMesh: false,
      };
      this.bgMode = 0;
      const viewQuery=new URLSearchParams(location.search);
      this.cameraMode = ['feet','hands','bust','full','fabric','portrait'].includes(viewQuery.get('view')) ? viewQuery.get('view') :
        viewQuery.has('classic') ? 'bust' : 'full';

      // 相机与角色整体位移（左键拖空白区域移动 charPos，右键拖平移 cam）
      this.cam = { x: -0.02, y: -0.44, zoom: 1.72 };
      this.camTarget = { x: -0.02, y: -0.44, zoom: 1.72 };
      this.charPos = { x: 0, y: 0 };
      this.charPosTarget = { x: 0, y: 0 };

      // 独立衣服脱离 / 拖回恢复穿戴状态
      this.clothState = {
        detached: false,
        offsetX: 0,
        offsetY: 0,
        targetX: 0,
        targetY: 0,
        attachBlend: 1.0, // 1 = 穿在身上跟随身体骨架, 0 = 已脱离身体自由移动
        dragStartOffX: 0,
        dragStartOffY: 0,
      };

      this.params = {
        faceX: 0, faceY: 0, faceZ: 0,
        eyeL: 1, eyeR: 1,
        gazeX: 0, gazeY: 0,
        brow: 0, mouth: 0, blush: 0.15,
        bodyX: 0, bodyZ: 0,
        breath: 0.45,
        physMaster: 1.0,
        physHair: 1.0,
        physCloth: 1.0,
        physChest: 1.0,
        wind: 0.22,
      };
      this.exprTarget = { ...EXPRESSIONS.normal };
      this.activeExpr = 'normal';
      this.manualOverride = new Set();
      this.presence = new AvatarBehavior.Presence();
      this.contact=this.lastContact=null;
      this.hoverAge=Infinity;
      this.bodyMotion=new AvatarMotion.BodyMotion();
      this.expressionResponse=new AvatarInput.ExpressionResponse();
      this.articulation=new AvatarSpeech.Articulation();

      // 鼠标交互状态
      this.pointer = {
        leftDown: false,
        rightDown: false,
        moved: false,
        dragMode: null, // 'move_char' | 'interact_part'
        hitPart: null,
        grabU: 0.5,
        grabV: 0.5,
        pullTargetX: 0,
        pullTargetY: 0,
        downX: 0, downY: 0,
        lastX: 0, lastY: 0,
        nx: 0, ny: 0,
        active: false,
      };

      // 部位互动附加情绪反馈（会自动衰减回 0）
      this.react = {
        blushBoost: 0,
        squint: 0,
        surprise: 0,
        faceX: 0,
        faceY: 0,
        faceZ: 0,
        bodyZ: 0,
        activePart: null,
        grabU: 0.5,
        grabV: 0.5,
      };
      this.badgeTimer = 0;

      this.motion = { name: null, t: 0, duration: 0 };
      this.blink = { timer: 2.2, phase: 0, active: false, value: 1.0 };

      this.springs = {
        hairFrontX: new Spring1D(165, 11.5, 2.5),
        hairFrontY: new Spring1D(180, 12.0, 2.5),
        hairAhoge:  new Spring1D(130, 8.2, 3.0),
        hairBackLX: new Spring1D(78, 7.2, 3.0),
        hairBackRX: new Spring1D(74, 7.0, 3.0),
        sideL: new Spring1D(103,13,1.2),
        sideR: new Spring1D(96,12.5,1.2),
        hairBackY:  new Spring1D(92, 8.5, 2.5),
        chestY:     new Spring1D(195, 8.5, 2.8),
        chestX:     new Spring1D(145, 8.2, 2.8),
        chestRPhase:new Spring1D(175, 8.0, 2.8),
        sleeveLX:   new Spring1D(72, 6.8, 3.0),
        sleeveRX:   new Spring1D(66, 6.4, 3.0),
        skirtX:     new Spring1D(58, 6.5, 3.0),
        wingFlap:   new Spring1D(85, 8.0, 2.5),
        tailSway:   new Spring1D(46, 5.8, 3.0),
        bounceY:    new Spring1D(210, 11.0, 2.5),
        // 局部拉扯弹性弹簧（松手后真实回弹！）
        pullX:      new Spring1D(150, 9.2, 0.25),
        pullY:      new Spring1D(150, 9.2, 0.25),
      };

      this.prevState = {
        faceX: 0, faceY: 0, faceZ: 0,
        bodyX: 0, bodyZ: 0, bounceY: 0, breathVal: 0,
        charX: 0, charY: 0,
      };
      this.time = 0;
      this.fpsAccum = 0;
      this.fpsFrames = 0;
      this.lastFrameTime = performance.now();

      this.currentChar = null;
      this.layers = [];
      this.voice = null;
      this.voiceEnvelope = null;
      this.conversation = null;
      this.conversationGesture = null;

      this.vowel=document.getElementById('vowel');
      this.vowel.addEventListener('change',()=>{
        window.dispatchEvent(new CustomEvent('avatar-manual-control',{detail:{scope:'parameter',key:'mouth'}}));
        this.manualOverride.add('mouth');
        this.params.mouth=Math.max(.72,this.params.mouth);
      });
      this.initUI();
      this.bindEvents();
      this.canvas.addEventListener('webglcontextlost',event=>{
        // Keep the UI, dialogue, pose and layer identities. The browser
        // can restore this canvas only if the loss event is cancelled.
        event.preventDefault();
        this.graphicsPaused=true;
        this.loadTicket=(this.loadTicket||0)+1;
        if(this.contact||this.pointer.pointerId!=null)this.cancelInteraction();
        this.showBadge('画面恢复中…');
      });
      this.canvas.addEventListener('webglcontextrestored',()=>{
        this.paintQueue=queuePaint(this.gl);
        this.relief=null;
        this.sizeSurface();
        const requested=this.pendingCharacter;
        const id=requested||this.currentChar?.id;
        if(id)this.loadCharacter(id,!requested).catch(error=>{
          this.showBadge('画面恢复失败，请重新选择角色');
          console.error(error);
        });
      });
      this.resize();
      window.addEventListener('resize', () => this.resize());

      this.buildCharacterSwitcher();
      if (window.CHARACTERS && window.CHARACTERS.length > 0) {
        this.loadCharacter(window.CHARACTERS[0].id);
      }

      requestAnimationFrame((t) => this.loop(t));
    }

    showBadge(text, holdSec = 0.8) {
      if (!this.badgeEl) return;
      this.badgeEl.textContent = text;
      this.badgeEl.classList.add('show');
      this.badgeTimer = holdSec;
    }

    buildCharacterSwitcher() {
      const box = document.getElementById('char-switcher');
      box.innerHTML = '';
      (window.CHARACTERS || []).forEach((ch, idx) => {
        const btn = document.createElement('button');
        btn.className = 'pill-btn' + (idx === 0 ? ' active' : '');
        btn.textContent = ch.name;
        btn.dataset.charId = ch.id;
        btn.addEventListener('click', () => {
          box.querySelectorAll('.pill-btn').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          this.loadCharacter(ch.id);
        });
        box.appendChild(btn);
      });
    }

    // Swap a full set together between frames. Imported silhouettes get
    // their own picking data and mesh masks. The original GPU resources
    // stay resident until the character unloads, including shared textures.
    restoreGarments(){
      const set=this.fitted;
      if(!set)return;
      const gl=this.gl;
      for(const [layer,original] of set.originals){
        gl.deleteVertexArray(layer.mesh.vao);
        for(const key of ['posBuf','uvBuf','triEbo','wireEbo'])gl.deleteBuffer(layer.mesh[key]);
        Object.assign(layer,original);
      }
      for(const texture of set.textures)gl.deleteTexture(texture);
      this.fitted=null;
    }

    replaceGarments(images){
      const stage=this.stage,gl=this.gl;
      if(!stage?.daily||gl.isContextLost())throw Error('请先切回日常版角色');
      const all=[...this.layers,...stage.extras];
      const entries=new Map(),textures=new Set();
      try{
        for(const [key,img] of images){
          const rule=window.DailyPatterns[key];
          const targets=all.filter(l=>rule&&l.src===rule.src);
          if(!targets.length||img.width!==rule.width||img.height!==rule.height)
            throw Error(key+' 与当前版型不符');
          const alphaMap=buildAlphaMap(img,targets[0].cropped?img.width/img.height:this.currentChar.aspect);
          if(!alphaMap.alpha.some(a=>a>94)||!alphaMap.alpha.some(a=>a<24))
            throw Error(key+' 需要透明背景与清晰的衣片轮廓');
          const texture=createTextureFromImage(gl,img);textures.add(texture);
          for(const l of targets){
            const mesh=buildMesh(gl,l.cols,l.rows,l.bbox,
              l.cropped&&!l.procedural&&!window.DailyForms?.active(l)?img:null,
              l.part==='celeste_panels'?l.clipUV:null);
            entries.set(l,{mesh,alphaMap,texture,texels:img.width*img.height});
            try{window.DailyForms?.register(gl,l,mesh,alphaMap);}
            finally{if(alphaMap.contourField)textures.add(alphaMap.contourField);}
          }
          if(!texture||gl.getError()!==gl.NO_ERROR)throw Error('显存不足，试试减少衣片数量');
        }
      }catch(error){
        for(const tex of textures)gl.deleteTexture(tex);
        for(const {mesh} of entries.values()){
          gl.deleteVertexArray(mesh.vao);
          for(const key of ['posBuf','uvBuf','triEbo','wireEbo'])gl.deleteBuffer(mesh[key]);
        }
        throw error;
      }
      this.restoreGarments();
      const originals=new Map();
      for(const [layer,props] of entries){
        layer.prepare?.();
        const {texture,alphaMap,mesh,texels}=layer;
        originals.set(layer,{texture,alphaMap,mesh,texels});
        Object.assign(layer,props);
      }
      // Locally imported PNGs can outlive their temporary blob URLs.
      this.fitted={originals,textures,images:new Map(images)};
    }

    async loadCharacter(charId,restore=false) {
      const cfg = window.CHARACTERS.find((c) => c.id === charId);
      if (!cfg) return;
      if(!restore)this.pendingCharacter=charId;
      if(this.gl.isContextLost())return;
      const ticket=this.loadTicket=(this.loadTicket||0)+1;
      const overlay = document.getElementById('loading-overlay');
      const loadText = document.getElementById('loading-text');
      if(!restore){
        window.dispatchEvent(new Event('avatar-manual-control'));
        overlay.classList.remove('hidden');
        this.performancePlayer?.stop(true);
        this.cancelInteraction();
        this.vowel.value='a';
        document.getElementById('vowel-row').hidden=cfg.rigVersion!==2;
        this.manualOverride.clear();
        Object.assign(this.params, EXPRESSIONS.normal, {bodyX:0,bodyZ:0,gazeX:0,gazeY:0});
        for(const k of Object.keys(this.prevState)) this.prevState[k]=0;
        this.voice?.pause();
        this.voice=null;
        this.voiceEnvelope=null;
        loadText.textContent = '正在加载 '+cfg.name+' 分层贴图与网格...';
      }
      // No meshes or stage state are published until the entire load wins.
      const useStage=window.AsunaStageRig?.preset(cfg);
      const originals=cfg.rigVersion===2 && !this.hasStencil ? HeadRig.mergedEyes(cfg) : cfg.layers;
      const layers=useStage?DailyPortrait.register(AsunaStageRig.layers(originals)):originals;
      const defs=useStage?layers.concat(AsunaStageRig.descriptors(layers),DailyProfile.descriptors()):layers;
      // Several meshes sample the same artwork (hair guides, left/right
      // boots and knees). Decode, upload and release each image only once.
      const gl=this.gl,sourceMap=new Map(),prepared=new Map();
      let abandoned=false;
      const live=()=>!abandoned&&ticket===this.loadTicket&&!gl.isContextLost();
      if(useStage&&window.ProfileViews)
        preloadProfiles(gl,defs.filter(l=>l.viewAtlas),sourceMap,live,prepared);
      const sources=defs.map(l=>{
        const key=l.procedural||l.pigment||l.src;
        if(!sourceMap.has(key))sourceMap.set(key,l.procedural==='blush'?createBlushCanvas(cfg):
          l.procedural==='floor'?AsunaStageRig.shade():loadImage(key,live));
        return sourceMap.get(key);
      });
      const envelope=cfg.voice&&!restore?fetch(cfg.voice.envelope).then(r=>{
        if(!r.ok)throw new Error('语音分析文件载入失败');
        return r.json();
      }):null;
      let images,voiceData,relief;
      try {
        const material=useStage&&!this.relief?
          loadImage('assets/asuna/daily/relief.png',live,'data').then(img=>{
            if(live())relief=img;
            else img?.close?.();
          }):null;
        [images,voiceData]=await Promise.all([Promise.all(sources),envelope,material]);
        if(live()){
          bindPaint(this);
          if(relief)this.relief=DailyLight.upload(gl,relief);
        }
      } catch(error) {
        abandoned=true;
        if(ticket===this.loadTicket){
          this.pendingCharacter=null;
          overlay.classList.add('hidden');
          this.showBadge('加载失败 · '+error.message,4);
        }
        return;
      } finally {
        relief?.close?.();
        // Reject late decodes too, including after a failed voice/cloth load.
        if(!images||!live()){
          for(const m of prepared.values())gl.deleteTexture(m.texture);
        }
      }
      if(!live())return;
      if(restore){
        // Reinstall the buffers and lazy getters on the same objects.
        // Draw passes, picked layers and the drawer retain these references.
        const previous=this.layers.concat(this.stage?.extras||[]);
        const custom=this.fitted?.images;
        this.fitted=null;
        const materials=new WeakMap(prepared);
        defs.forEach((d,i)=>layerResource(gl,d,images[i],cfg.aspect,materials,
          !!previous[i].prepare,previous[i]));
        const face=useStage&&this.layers.find(l=>l.id==='head_base');
        if(face)DailyProfile.prepareFace(face.mesh);
        if(custom)this.replaceGarments(custom);
        this.lastFrameTime=performance.now();
        this.graphicsPaused=false;
        this.showBadge('画面已恢复',1.2);
        return;
      }
      this.pendingCharacter=null;
      if(this.graphicsPaused){
        // A reset interrupted a model change. All old GPU handles are
        // already invalid, so there is nothing left to delete.
        this.fitted=null;
        this.layers=[];
        this.stage=null;
        this.graphicsPaused=false;
      }else this.restoreGarments();
      const released=new Set();
      for(const l of [...this.layers,...(this.stage?.extras||[])]){
        if(l.prepare)continue;
        if(!released.has(l.texture)){gl.deleteTexture(l.texture);released.add(l.texture);
          if(l.alphaMap?.contourField)gl.deleteTexture(l.alphaMap.contourField);}
        gl.deleteVertexArray(l.mesh.vao);
        if(l.mesh.flowBuf)gl.deleteBuffer(l.mesh.flowBuf);
        for(const name of ['posBuf','uvBuf','triEbo','wireEbo'])gl.deleteBuffer(l.mesh[name]);
      }
      this.currentChar=cfg;
      this.hairRig=cfg.headRig&&cfg.garmentRig?new HairRig(cfg):null;
      this.garmentRig=cfg.garmentRig?new GarmentRig(cfg):null;
      this.voice=cfg.voice?new Audio(cfg.voice.src):null;
      this.voiceEnvelope=voiceData;
      this.voicePhrases=cfg.speechRig?AvatarSpeech.phrases(voiceData):[];
      this.templeSamples=cfg.headRig && cfg.garmentRig && cfg.headRig.temples!==false
        ? HeadRig.templeMaterial(layers,images) : 0;
      this.articulation.reset();
      document.querySelector('[data-motion="talk"]').textContent=cfg.voice?'语音示范':'口型演示';
      // Unused entries must not keep already-uploaded image objects alive.
      const materials=new WeakMap(prepared);
      const loaded=defs.map((l,i)=>layerResource(gl,l,images[i],cfg.aspect,materials,
        useStage&&i>=layers.length&&!l.profile&&l.part!=='base_upper'));
      this.layers=loaded.slice(0,layers.length);
      if(useStage){
        const face=this.layers.find(l=>l.id==='head_base');
        if(face)DailyProfile.prepareFace(face.mesh);
      }
      this.stage=useStage?new AsunaStageRig(this,loaded.slice(layers.length)):null;
      document.body.classList.toggle('stage-enabled',Boolean(this.stage));
      document.body.dataset.gesture='';
      this.resize();
      Object.assign(this.params,{physChest:1,physCloth:1,physHair:1,wind:.22},cfg.defaults || {});
      if(this.stage)this.setHairProfile(this.hairProfile||new URLSearchParams(location.search).get('hair')||'soft');
      ['physChest','physCloth','physHair','wind'].forEach(k=>this.syncSliderUI(k,this.params[k]));
      document.getElementById('param-physChest').disabled=Boolean(cfg.rigidArmor);
      const hint=document.querySelector('.hint-box');
      if (!this.defaultHint) this.defaultHint=hint.innerHTML;
      hint.innerHTML=cfg.interactionHint || this.defaultHint;

      this.charPos.x = 0; this.charPos.y = 0;
      this.charPosTarget.x = 0; this.charPosTarget.y = 0;
      this.resetClothAttach(true);
      this.applyCameraMode(this.stage?this.cameraMode:'bust', true);
      window.dispatchEvent(new Event('avatar-loaded'));
      if(this.stage?.daily)DailyForms.prepareShoes(this.stage);
      this.buildLayerListUI();

      Object.values(this.springs).forEach((s) => s.reset());
      overlay.classList.add('hidden');
    }

    setHairProfile(name) {
      if(!this.stage||!this.hairRig)return;
      this.hairProfile=name==='classic'?'classic':'soft';
      document.getElementById('hair-feel').value=this.hairProfile;
      this.params.physHair=this.hairProfile==='soft'?.96:.55;
      this.hairRig.profile(this.hairProfile);
      this.hairRig.reset();
      this.syncSliderUI('physHair',this.params.physHair);
      for(const name of ['follow','rebound']){
        const input=document.getElementById('hair-'+name);
        if(input){input.value=1;input.nextElementSibling.textContent='1.00';}
      }
    }

    frameStageGesture(name) {
      if(!this.stage?.daily)return true;
      const feet=DailyMotion.catalog[name]?.group==='feet',mode=this.cameraMode;
      const target=feet&&!['feet','full'].includes(mode)||!feet&&mode==='feet'?'full':
        !feet&&mode==='portrait'?'bust':mode;
      if(target!==mode){
        if(this.stage.settings?.viewLocked)return false;
        this.applyCameraMode(target);
      }
      return true;
    }

    applyCameraMode(mode, instant = false) {
      this.cameraMode = mode;
      this.autoHand = mode==='hands';
      this.autoPortrait=mode==='portrait';
      this.autoFit=mode==='full';
      this.autoBust=mode==='bust';
      if(this.stage)this.stage.framed=this.stage.action;
      if(document.body.dataset.camera!==mode){
        document.body.dataset.camera=mode;
        this.sizeSurface();
      }
      const btn = document.getElementById('btn-camera-mode');
      const presets = this.currentChar ? this.currentChar.camera : {
        bust: { x: -0.02, y: -0.44, zoom: 1.72 },
        full: { x: 0, y: 0.0, zoom: 0.94 },
      };
      const target = this.stage ? this.stage.camera(mode) : mode === 'bust' ? presets.bust : presets.full;
      this.camTarget.x = target.x;
      this.camTarget.y = target.y;
      this.camTarget.zoom = target.zoom;
      this.charPosTarget.x = 0;
      this.charPosTarget.y = 0;
      if (instant) {
        this.cam.x = target.x;
        this.cam.y = target.y;
        this.cam.zoom = target.zoom;
        this.charPos.x = 0;
        this.charPos.y = 0;
      }
      btn.textContent = '视角：'+({bust:'半身',portrait:'特写',stage:'舞台',hands:'手部',feet:'脚步',fabric:'衣装',full:'全身'})[mode];
      document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.view===mode));
    }

    resetClothAttach(instant = false) {
      this.clothState.detached = false;
      this.clothState.targetX = 0;
      this.clothState.targetY = 0;
      if (instant) {
        this.clothState.offsetX = 0;
        this.clothState.offsetY = 0;
        this.clothState.attachBlend = 1.0;
      }
    }

    buildLayerListUI() {
      const list = document.getElementById('layer-list');
      list.innerHTML = '';
      if(this.stage?.daily)DailyLayers.controls(this,list);
      [...this.layers].reverse().forEach((layer) => {
        if (layer.hiddenInUI||this.stage?.daily&&layer.deformType==='body_base') return;
        const row = document.createElement('label');
        row.className = 'layer-item';

        const left = document.createElement('div');
        left.className = 'layer-left';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = layer.visible;
        cb.addEventListener('change', () => {
          layer.visible = cb.checked;
          // 同步联动附属图层（例如衣服内衬跟随衣服主层开关）
          this.layers.forEach((other) => {
            if (other.linkedTo === layer.id) other.visible = cb.checked;
          });
        });
        const nameSpan = document.createElement('span');
        nameSpan.textContent = layer.name;
        left.appendChild(cb);
        left.appendChild(nameSpan);

        const tag = document.createElement('span');
        tag.className = 'layer-mesh-tag';
        tag.textContent = `${layer.cols}×${layer.rows}`;

        row.appendChild(left);
        row.appendChild(tag);
        list.appendChild(row);
      });
    }

    initUI() {
      document.querySelectorAll('.slider-row').forEach(row=>{
        const input=row.querySelector('input'),label=row.querySelector('label');
        if(input&&label)label.htmlFor=input.id;
      });
      window.addEventListener('inspect-parameters',()=>{
        Object.keys(this.params).forEach(key => this.syncSliderUI(key,this.params[key]));
      });
      document.querySelectorAll('[data-toggle]').forEach((btn) => {
        const key = btn.dataset.toggle;
        btn.setAttribute('aria-pressed',String(Boolean(this.toggles[key])));
        btn.addEventListener('click', () => {
          this.toggles[key] = !this.toggles[key];
          btn.classList.toggle('active', this.toggles[key]);
          btn.setAttribute('aria-pressed',String(this.toggles[key]));
        });
      });

      const bgNames = ['背景：暗色', '背景：浅色', '背景：绿幕'];
      const bgClasses = ['', 'bg-light', 'bg-chroma'];
      const appEl = document.getElementById('app');
      document.getElementById('btn-bg').addEventListener('click', (e) => {
        this.bgMode = (this.bgMode + 1) % 3;
        appEl.classList.remove('bg-light', 'bg-chroma');
        if (bgClasses[this.bgMode]) appEl.classList.add(bgClasses[this.bgMode]);
        e.currentTarget.textContent = bgNames[this.bgMode];
        window.DailyPanel?.backdrop();
      });

      document.getElementById('btn-camera-mode').addEventListener('click', () => {
        this.applyCameraMode(this.cameraMode === 'bust' ? 'full' : 'bust');
      });

      document.getElementById('btn-reset-view').addEventListener('click', () => {
        this.resetClothAttach(false);
        this.applyCameraMode(this.cameraMode);
      });

      document.querySelectorAll('#expression-list .preset-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.selectExpression(btn.dataset.expr);
        });
      });

      document.querySelectorAll('#motion-list .preset-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.triggerMotion(btn.dataset.motion, btn);
        });
      });

      Object.keys(this.params).forEach((key) => {
        const el = document.getElementById('param-' + key);
        if (!el) return;
        el.addEventListener('input', () => {
          window.dispatchEvent(new CustomEvent('avatar-manual-control',{detail:{scope:'parameter',key}}));
          this.params[key] = parseFloat(el.value);
          this.manualOverride.add(key);
          this.updateSliderLabel(key, this.params[key]);
        });
      });

      document.getElementById('btn-reset-params').addEventListener('click', () => {
        window.dispatchEvent(new Event('avatar-manual-control'));
        this.cancelInteraction();
        this.resetClothAttach(false);
        this.manualOverride.clear();
        this.vowel.value='a';
        this.activeExpr = 'normal';
        this.exprTarget = { ...EXPRESSIONS.normal };
        this.markExpression('normal');
        Object.assign(this.params, {
          faceX: 0, faceY: 0, faceZ: 0,
          eyeL: 1, eyeR: 1, gazeX: 0, gazeY: 0,
          brow: 0, mouth: 0, blush: 0.15,
          bodyX: 0, bodyZ: 0, breath: 0.45,
          physMaster: 1.0, physHair: 1.0, physCloth: 1.0, physChest: 1.0, wind: 0.22,
        });
        Object.assign(this.params,this.currentChar?.defaults || {});
        if(this.stage)this.setHairProfile(this.hairProfile);
        this.motion.name=null;
        if(this.voice){this.voice.pause();this.voice.currentTime=0;}
        document.querySelectorAll('#motion-list .preset-btn').forEach(b=>b.classList.remove('active'));
        Object.keys(this.params).forEach((k) => this.syncSliderUI(k, this.params[k]));
      });
    }

    markExpression(key) {
      document.querySelectorAll('#expression-list .preset-btn').forEach(b=>{
        const selected=b.dataset.expr===key;
        b.classList.toggle('active',selected);
        b.setAttribute('aria-pressed',String(selected));
      });
    }

    // A directed expression temporarily owns the face, never the audio or
    // the conversational phase. Continue receiving poses for a smooth release.
    showStageExpression(name,hold=false) {
      if(!this.stage?.daily||!Object.hasOwn(EXPRESSIONS,name))return false;
      const prior=this.stageExpression?.prior||this.activeExpr;
      this.stageExpression={name,hold,prior};
      for(const k of Object.keys(EXPRESSIONS[name]))if(k!=='mouth')this.manualOverride.delete(k);
      this.applyStageExpression(name);
      return true;
    }

    applyStageExpression(name) {
      this.activeExpr=name;
      this.exprTarget={...EXPRESSIONS[name]};
      this.presence.transition({state:this.conversation?.state||'idle',pose:DailyActing.detail[name]});
      this.markExpression(name);
    }

    releaseStageExpression() {
      if(!this.stageExpression)return;
      const {prior}=this.stageExpression;
      this.stageExpression=null;
      if(!this.conversation&&Object.hasOwn(EXPRESSIONS,prior))this.applyStageExpression(prior);
      else this.applyConversationFace(this.conversationFace);
    }

    selectExpression(key) {
      if (!Object.hasOwn(EXPRESSIONS,key))return;
      // A face selected during a call keeps its own brow and eyelid
      // targets across speech transitions. Lip sync stays on the audio clock.
      const from=this.stage?.daily?{...this.presence.details}:null;
      window.dispatchEvent(new CustomEvent('avatar-manual-control',{detail:{scope:'expression'}}));
      const pin=this.stage?.daily&&key!=='normal'&&document.getElementById('call')?.classList.contains('on');
      this.stageExpression=pin?{name:key,hold:true,prior:'normal',source:'manual'}:null;
      this.activeExpr=key;
      this.exprTarget={...EXPRESSIONS[key]};
      this.manualOverride.clear();
      const pose=this.stage?.daily?DailyActing.detail[key]:null;
      if(from)Object.assign(this.presence.details,from);
      this.presence.transition({state:this.conversation?.state||'idle',pose});
      this.markExpression(key);
    }

    triggerMotion(name, btnEl = null) {
      this.performancePlayer?.stop();
      this.stage?.stopGesture();
      window.dispatchEvent(name==='stop'?new Event('avatar-manual-control'):
        new CustomEvent('avatar-manual-control',{detail:{scope:'gesture'}}));
      for (const key of ['faceX','faceY','faceZ','bodyX','bodyZ']) this.manualOverride.delete(key);
      if (this.voice) {this.voice.pause();this.voice.currentTime=0;}
      if (name==='stop') {
        this.motion.name=null;
        if(this.voice){this.voice.pause();this.voice.currentTime=0;}
        this.activeExpr='normal';this.exprTarget={...EXPRESSIONS.normal};
        this.manualOverride.delete('mouth');this.params.mouth=0;
        this.articulation.reset();
        this.markExpression('normal');
        document.querySelectorAll('#motion-list .preset-btn').forEach(b=>b.classList.remove('active'));
        this.showBadge('动作已停止，回到待机',1.2);return;
      }
      const durations = { nod: 1.4, tilt: 2.0, talk: 3.4, breeze: 3.8, bounce: 1.1 };
      Object.assign(durations,this.currentChar?.motionDurations || {});
      if (name==='talk' && this.voice) {
        this.articulation.reset();
        this.manualOverride.delete('mouth');
        this.params.mouth=0;
        durations.talk=this.voiceEnvelope.duration;
      }
      this.motion = { name, t: 0, duration: durations[name] || 1.6 };
      if(name==='talk' && this.voice) {
        const voice=this.voice, request=this.motion;
        voice.play().catch(error=>{
          // A delayed rejection from play #1 must not stop a newer request.
          if(voice!==this.voice || request!==this.motion || request.name!=='talk')return;
          request.name=null;
          this.articulation.reset();
          document.querySelectorAll('#motion-list .preset-btn').forEach(b=>b.classList.remove('active'));
          this.showBadge('语音播放失败，已回到待机。'+error.message,3);
        });
      }
      if (name === 'bounce') {
        this.springs.bounceY.v -= 7.2;
        this.springs.chestY.v += 10.5;
        this.springs.chestRPhase.v += 9.2;
        this.springs.chestX.v += (Math.random() - 0.5) * 4.5;
        this.springs.hairFrontY.v += 6.5;
        this.springs.hairBackY.v += 7.0;
        this.springs.hairAhoge.v += 11.0;
        this.springs.sleeveLX.v -= 4.2;
        this.springs.sleeveRX.v += 4.6;
        this.springs.skirtX.v += (Math.random() - 0.5) * 5.0;
      }
      document.querySelectorAll('#motion-list .preset-btn').forEach((b) => {
        b.classList.toggle('active', b === btnEl || b.dataset.motion === name);
      });
    }

    applyConversationFace(value) {
      this.presence.transition(value||{state:'idle'});
      this.activeExpr=value?'conversation':'normal';
      this.exprTarget={...EXPRESSIONS.normal};
      if(value?.pose)for(const key of Object.keys(this.exprTarget)){
        const n=value.pose[key];if(Number.isFinite(n))this.exprTarget[key]=clamp(n,key.startsWith('face')?-8:key==='brow'?-1:0,key.startsWith('face')?8:1);
      }
      this.markExpression(!value||value.state==='idle'&&value.emotion==='neutral'?'normal':null);
    }

    setConversation(value) {
      this.conversationFace=value;
      if(this.conversationGesture?.source!=='command'){
        if(!value)this.conversationGesture=null;
        else if(this.conversationGesture&&value.state!=='speaking')this.conversationGesture.fade=.16;
      }
      this.motion.name=null;
      if(this.voice){this.voice.pause();this.voice.currentTime=0;}
      if (value) this.manualOverride.clear();
      const keep=this.conversation?.state==='speaking'&&value?.state==='speaking';
      this.conversation=value?{...(keep?this.conversation:{mouth:0,shape:0}),
        state:value.state,emotion:value.emotion}:null;
      if(value?.state!=='speaking')this.articulation.reset();
      if(this.stageExpression)this.applyStageExpression(this.stageExpression.name);
      else this.applyConversationFace(value);
      document.querySelectorAll('#motion-list .preset-btn').forEach(b=>b.classList.remove('active'));
    }

    refocus() {
      this.presence.refocused = true;
    }

    setConversationMouth(value,shape=0,prosody=null) {
      if(!this.conversation)return;
      this.conversation.mouth=clamp(value,0,1);
      this.conversation.shape=clamp(shape,-1,1);
      this.conversation.prosody=prosody;
    }

    playConversationGesture(name,intensity=.5,duration=1.4,delay=0,clock=null,command=null) {
      if(!command&&(this.conversationGesture?.source==='command'||this.stage?.action?.source==='command'))return false;
      const source=command?'command':'conversation';
      const headBeat=['nod','tilt'].includes(name);
      const side=command?.side||this.stage?.settings?.side||'R';
      if(this.pointer.headDrag||this.contact&&(headBeat?['cheek','head','crown'].includes(this.contact.part):
         !this.stage?.canShareContact?.(name,side,this.contact)))return false;
      const speechDelay=clamp(delay,0,.7);
      if(this.stage?.gesture(name,side,source,speechDelay)){
        Object.assign(this.stage.action,{speechClock:clock,speechDelay,hold:!!command?.hold});
        return true;
      }
      if(!['nod','tilt'].includes(name))return false;
      this.conversationGesture={name,t:-speechDelay,source,hold:!!command?.hold,
        clock,speechDelay,duration:clamp(duration,.66,1.4),intensity:clamp(intensity,.15,.85)};
      return true;
    }

    // 屏幕坐标 -> 角色归一化坐标 (u, v) ∈ [0,1]x[0,1]
    screenToCharUV(clientX, clientY) {
      if (!this.currentChar) return { u: -1, v: -1 };
      const rect = this.canvas.getBoundingClientRect();
      const ndcX = ((clientX - rect.left) / Math.max(rect.width, 1)) * 2.0 - 1.0;
      const ndcY = 1.0 - ((clientY - rect.top) / Math.max(rect.height, 1)) * 2.0;
      // The raster surface rounds CSS layout and device scale to integers.
      // Invert the same aspect ratio used by the vertex shader.
      const screenAspect = this.canvas.width / Math.max(this.canvas.height, 1);
      const worldX = ndcX * 0.5 * screenAspect;
      const worldY = ndcY * 0.5;
      const offX = this.cam.x + this.charPos.x + (this.stage?.shift[0]||0)*this.cam.zoom/1536;
      const offY = this.cam.y + this.charPos.y - (this.stage?.shift[1]||0)*this.cam.zoom/1536;
      const u = (worldX - offX) / (this.cam.zoom * this.currentChar.aspect) + 0.5;
      const v = 0.5 - (worldY - offY) / this.cam.zoom;
      return { u, v };
    }

    // 精准判定鼠标命中的是空白背景、已脱离的衣服，还是人物的具体部位
    // A point stays attached to the winning triangle until release. Cosmetic
    // eye, mouth and blush passes delegate to the underlying visible face.
    pickContact(u,v) {
      const cfg=this.currentChar;
      if(!cfg?.headRig)return null;
      const pin={};
      const painted=this.stage?.paintPasses||this.stage?.drawList||this.layers;
      for(let i=painted.length-1;i>=0;--i){
        const pass=painted[i];
        if(pass.originalLayer&&DailyWardrobe.covered(pass,u*1024,v*1536))continue;
        const l=pass.originalLayer||pass,b=l.bounds;
        if(l.slot==='jewel'||!l.visible || l.opacity<.05 || !l.alphaMap || l.procedural)continue;
        if(!l.slot&&!['body_base','neck','head_base','front_hair','back_hair'].includes(l.deformType))continue;
        if(b&&(u<b[0]||v<b[1]||u>b[2]||v>b[3]))continue;
        const point=HeadRig.pick(l.mesh,u,v,pin);
        if(!point)continue;
        const [x,y]=point,c=l.clipUV;
        if(c&&(x<c[0]||y<c[1]||x>c[2]||y>c[3]))continue;
        const [u0,v0,u1,v1]=l.cropped?l.bbox:[0,0,1,1];
        const ink=l.mesh.jointXY&&window.DailyForms
          ?255*window.DailyForms.coverage(l,x,y,pin)
          :l.viewAtlas?DailyProfile.sample(sampleAlphaMap,l,l.flipProfile?1-x:x,y)
          :sampleAlphaMap(l.alphaMap,l.flipProfile?1-x:(x-u0)/(u1-u0),(y-v0)/(v1-v0),0);
        // Interpolated edges have wider low-opacity fringes than flat
        // sprites. Keep them available to the background drag instead.
        const threshold=l.mesh.jointXY?(l.slot==='hand'?70:112):26;
        if(ink*l.opacity*DailyProfile.visible(this.profileSweep,l,u*1024,v*1536,x,y,this.profileAmount)<=threshold)continue;
        const hit=AvatarInput.region(cfg,l,x,y);
        if(hit)return {...hit,layerId:l.id,u:x,v:y,grabU:u,grabV:v,pin};
      }
      return null;
    }

    detectHitPart(u, v) {
      if(this.currentChar?.headRig){
        const hit=this.pickContact(u,v);
        return hit?AvatarInput.coarse(hit.part):null;
      }
      if (!this.currentChar) return null;
      const lm = this.currentChar.landmarks;

      // 0. 若衣服当前已与身体分离，优先检测鼠标是否点中了漂浮在外的衣服层（带位移偏移！）
      if (this.clothState.detached) {
        const cu = u - this.clothState.offsetX;
        const cv = v - this.clothState.offsetY;
        if (cu >= 0 && cu <= 1 && cv >= 0 && cv <= 1) {
          const frontCloth = this.layers.find((l) => l.id === 'clothes_front' && l.visible && l.alphaMap);
          const backCloth = this.layers.find((l) => l.id === 'clothes_back' && l.visible && l.alphaMap);
          if ((frontCloth && sampleAlphaMap(frontCloth.alphaMap, cu, cv, 3) > 22) ||
              (backCloth && sampleAlphaMap(backCloth.alphaMap, cu, cv, 3) > 22)) {
            return 'detached_cloth';
          }
        }
      }

      if (!this.currentChar.headRig && (u < 0 || u > 1 || v < 0 || v > 1)) return null;
      const hitLayers = new Set();
      for (const l of this.layers) {
        if (!l.visible || !l.alphaMap) continue;
        // 已脱离时跳过衣服层在原位的碰撞，让底下的身体部位可直接被点到！
        if (this.clothState.detached && l.deformType === 'clothes_drape') continue;
        const su=u,sv=v;
        const [u0,v0,u1,v1]=l.cropped?l.bbox:[0,0,1,1];
        if (sampleAlphaMap(l.alphaMap,(su-u0)/(u1-u0),(sv-v0)/(v1-v0),l.cropped?0:2)>26) {
          hitLayers.add(l.id);
          hitLayers.add(l.deformType);
        }
      }
      if (hitLayers.size === 0) return null;

      // 1. 头部优先
      if (hitLayers.has('front_hair') || hitLayers.has('head_base') ||
          hitLayers.has('eye_open_L') || hitLayers.has('eye_open_R')) {
        return 'head';
      }

      // 2. 胸口热区优先（含外衣覆盖胸口的角色如女仆装，让轻拖/点胸口始终能触发胸口物理互动！）
      if (!this.currentChar.rigidArmor && (hitLayers.has('body_base') || hitLayers.has('body_clothes') ||
          (this.currentChar.chestOnClothes && !this.clothState.detached && hitLayers.has('clothes_front')))) {
        const dL = Math.hypot((u - lm.chestL.x) / (lm.chestL.rx * 1.15), (v - lm.chestL.y) / (lm.chestL.ry * 1.15));
        const dR = Math.hypot((u - lm.chestR.x) / (lm.chestR.rx * 1.15), (v - lm.chestR.y) / (lm.chestR.ry * 1.15));
        if (dL < 1.0 || dR < 1.0) return 'chest';
      }

      // 3. 独立飘逸衣服层（未脱离时命中衣服袖子/裙摆则只拉扯衣服，拉超阈值可整件脱离！）
      if (!this.clothState.detached && hitLayers.has('clothes_front')) {
        const slL = lm.sleeveL;
        if (u >= slL.x0 && u <= slL.x1 && v >= slL.y0 && v <= slL.y1) return 'sleeve_L';
        const slR = lm.sleeveR;
        if (u >= slR.x0 && u <= slR.x1 && v >= slR.y0 && v <= slR.y1) return 'sleeve_R';
        if (v >= lm.skirt.waistY - 0.02) return 'skirt';
        return u < 0.45 ? 'sleeve_L' : 'sleeve_R';
      }

      // 4. 纯身体层（躯干 / 裸露手臂与双腿）
      if (hitLayers.has('body_base') || hitLayers.has('body_clothes')) {
        return 'torso';
      }

      if (hitLayers.has('back_hair')) return 'hair_back';
      if (hitLayers.has('wings_tail')) {
        return v < 0.54 ? 'wings' : 'tail';
      }
      return 'torso';
    }

    triggerPartTap(part, u, v) {
      this.react.activePart = part;
      this.react.grabU = u;
      this.react.grabV = v;
      if (part === 'chest') {
        this.springs.chestY.v += 13.5;
        this.springs.chestRPhase.v += 11.8;
        this.springs.chestX.v += (u < this.currentChar.landmarks.chestCenter.x ? 5.5 : -5.5);
        this.react.blushBoost = Math.min(this.react.blushBoost + 0.65, 0.9);
        this.react.surprise = 0.7;
        this.react.bodyZ += (u < 0.46 ? 5.0 : -5.0);
        this.showBadge('轻点胸口 · 害羞弹跳反馈', 1.2);
      } else if (part === 'head') {
        this.springs.hairAhoge.v += 14.0;
        this.springs.hairFrontY.v += 7.5;
        this.react.blushBoost = Math.min(this.react.blushBoost + 0.4, 0.8);
        this.react.squint = 0.85;
        this.triggerMotion('nod');
        this.showBadge('摸头互动 · 开心点头', 1.2);
      } else if (part === 'sleeve_L') {
        this.springs.sleeveLX.v -= 8.5;
        this.springs.pullX.v -= 0.42;
        this.showBadge('轻拂左袖 · 织物飘动', 1.1);
      } else if (part === 'sleeve_R') {
        this.springs.sleeveRX.v += 8.5;
        this.springs.pullX.v += 0.42;
        this.showBadge('轻拂右袖 · 织物飘动', 1.1);
      } else if (part === 'skirt') {
        this.springs.skirtX.v += (u < 0.5 ? -7.5 : 7.5);
        this.springs.pullY.v -= 0.35;
        this.react.blushBoost = Math.min(this.react.blushBoost + 0.35, 0.7);
        this.showBadge('轻提裙摆 · 裙幅涟漪', 1.1);
      } else if (part === 'hair_back') {
        this.springs.hairBackLX.v -= 7.5;
        this.springs.hairBackRX.v += 7.5;
        this.showBadge('轻拨长发 · 秀发摇曳', 1.1);
      } else if (part === 'wings' || part === 'tail') {
        this.springs.wingFlap.v += 10.0;
        this.springs.tailSway.v += 8.5;
        this.react.surprise = 0.55;
        this.showBadge(part === 'wings' ? '轻触龙翼 · 展翼反应' : '轻触龙尾 · 摇尾反应', 1.1);
      } else {
        this.triggerMotion('bounce');
      }
    }

    updateSliderLabel(key, val) {
      const span = document.getElementById('val-' + key);
      if (!span) return;
      const isDeg = key.startsWith('face') || key.startsWith('body');
      const text = val.toFixed(isDeg ? 1 : 2);
      if (span.textContent !== text) span.textContent = text;
      return text;
    }

    syncSliderUI(key, val) {
      const el = document.getElementById('param-' + key);
      const text = this.updateSliderLabel(key, val);
      if (el && document.activeElement !== el && el.valueAsNumber !== Number(text)) {
        el.value = text;
      }
    }

    cancelInteraction(cancelled = true) {
      const p = this.pointer;
      const id = p.pointerId;
      p.pointerId = null;
      p.headDrag = null;
      p.leftDown = p.rightDown = false;
      p.dragMode = p.hitPart = null;
      p.pullTargetX = p.pullTargetY = 0;
      if (cancelled) {
        this.stage?.release(this.contact,true);
        this.contact=this.lastContact=null;
        this.bodyMotion.reset();
        this.expressionResponse.reset();
        p.releasePoint=null;
        this.hairRig?.reset();
        this.garmentRig?.reset();
        this.hoverAge=Infinity;
        p.active = false;
        Object.assign(this.react, {activePart:null, squint:0, blushBoost:0, surprise:0,
          faceX:0, faceY:0, faceZ:0, bodyZ:0});
        this.springs.pullX.reset();
        this.springs.pullY.reset();
      }
      if (id != null && this.canvas.hasPointerCapture(id)) this.canvas.releasePointerCapture(id);
    }

    bindEvents() {
      const cv = this.canvas;
      const cancel = e => {
        if (e.pointerId === this.pointer.pointerId) this.cancelInteraction();
      };
      cv.addEventListener('pointercancel', cancel);
      cv.addEventListener('lostpointercapture', cancel);
      window.addEventListener('blur', () => this.cancelInteraction());
      document.addEventListener('visibilitychange',()=>{
        if(document.hidden)this.cancelInteraction();
      });
      cv.addEventListener('contextmenu', (e) => e.preventDefault());

      cv.addEventListener('pointerdown', (e) => {
        if (this.pointer.pointerId != null || ![0,2].includes(e.button)) return;
        cv.setPointerCapture(e.pointerId);
        this.pointer.pointerId = e.pointerId;
        this.pointer.releasePoint = null;
        this.pointer.downX = e.clientX;
        this.pointer.downY = e.clientY;
        this.pointer.lastX = e.clientX;
        this.pointer.lastY = e.clientY;
        this.pointer.moved = false;
        this.updatePointerNorm(e);

        if (e.button === 0) {
          this.pointer.leftDown = true;
          const { u, v } = this.screenToCharUV(e.clientX, e.clientY);
          if(this.currentChar?.headRig){
            const hit=this.pickContact(u,v),p=this.pointer;
            p.hitPart=hit?AvatarInput.coarse(hit.part):null;
            p.dragMode=hit?'interact_part':'move_char';
            p.grabU=u;p.grabV=v;
            this.lastContact=null;
            if(!hit)this.contact=null;
            if(hit){
              const h=cv.getBoundingClientRect().height*this.cam.zoom;
              this.contact=new AvatarInput.Contact(hit,e,h,this.currentChar.aspect,this.params,this.contact);
              this.stage?.press(this.contact);
            }
            return;
          }
          const part = this.detectHitPart(u, v);
          if (part === 'detached_cloth') {
            this.pointer.dragMode = 'drag_detached_cloth';
            this.pointer.hitPart = 'detached_cloth';
            this.pointer.grabU = u;
            this.pointer.grabV = v;
            this.clothState.dragStartOffX = this.clothState.targetX;
            this.clothState.dragStartOffY = this.clothState.targetY;
            this.showBadge('移动已分离的衣服 · 拖回身体可恢复穿戴', 2.0);
          } else if (part) {
            this.pointer.dragMode = 'interact_part';
            this.pointer.hitPart = part;
            this.pointer.grabU = u;
            this.pointer.grabV = v;
            this.pointer.pullTargetX = 0;
            this.pointer.pullTargetY = 0;
            this.react.activePart = part;
            this.react.grabU = u;
            this.react.grabV = v;
            if (part === 'head') {
              this.conversationGesture = null;
              const height = cv.getBoundingClientRect().height * this.cam.zoom;
              this.pointer.headDrag = new AvatarBehavior.HeadDrag(
                this.params, height, this.currentChar.aspect, e.timeStamp);
              // Direct manipulation takes ownership of the two rotation axes.
              this.manualOverride.delete('faceX');
              this.manualOverride.delete('faceY');
            }
            this.showBadge(`互动中：${PART_LABELS[part] || part}`, 2.0);
          } else {
            this.pointer.dragMode = 'move_char';
            this.pointer.hitPart = null;
            this.showBadge('拖拽空白处 · 移动整个人物', 2.0);
          }
        }
        if (e.button === 2) {
          this.pointer.rightDown = true;
        }
      });

      cv.addEventListener('pointermove', (e) => {
        if (this.pointer.pointerId != null && this.pointer.pointerId !== e.pointerId) return;
        const dx = e.clientX - this.pointer.lastX;
        const dy = e.clientY - this.pointer.lastY;
        this.pointer.lastX = e.clientX;
        this.pointer.lastY = e.clientY;
        if (!this.currentChar?.headRig && Math.hypot(e.clientX - this.pointer.downX, e.clientY - this.pointer.downY) > 5) {
          this.pointer.moved = true;
        }
        this.updatePointerNorm(e);

        // 动态切换鼠标手势（悬停角色部位 vs 空白区）
        if (!this.pointer.leftDown && !this.pointer.rightDown) {
          const { u, v } = this.screenToCharUV(e.clientX, e.clientY);
          const hoverPart = this.detectHitPart(u, v);
          cv.style.cursor = hoverPart ? 'pointer' : 'grab';
        }

        if (this.pointer.rightDown) {
          const scale = 1.0 / Math.max(this.canvas.clientHeight, 1);
          // Pan directly under the right button. Apply the same displacement
          // to both ends of an active zoom so the next wheel tick cannot
          // cancel a pan that was still waiting for camera interpolation.
          this.autoPortrait=this.autoHand=this.autoFit=this.autoBust=false;
          this.cam.x+=dx*scale;
          this.cam.y-=dy*scale;
          this.camTarget.x+=dx*scale;
          this.camTarget.y-=dy*scale;
        } else if (this.pointer.leftDown) {
          if(this.currentChar?.headRig && this.pointer.dragMode==='interact_part'){
            const c=this.contact,p=this.pointer;
            if(!c||!c.move(e.clientX,e.clientY,e.timeStamp))return;
            p.moved=true;
            if(AvatarInput.head(c.part)){
              if(!p.headDrag){
                this.bodyMotion.coast=null;
                p.headDrag=new AvatarBehavior.HeadDrag(c.start,c.height,this.currentChar.aspect,c.downTime);
              }
              c.claimAxes(this.manualOverride);
              p.headDrag.move(e.clientX-c.downX,e.clientY-c.downY,e.timeStamp);
            }else if(!c.onPanel&&['armor','waist','belt'].includes(c.part)){
              this.react.bodyZ=clamp(c.dx*52,-12,12);
              this.react.faceX=clamp(c.dx*40,-14,14);
              this.react.faceY=clamp(-c.dy*40,-12,12);
            }
            return;
          }
          if (this.pointer.dragMode === 'move_char') {
            if(this.currentChar?.headRig&&!this.pointer.moved){
              if(Math.hypot(e.clientX-this.pointer.downX,e.clientY-this.pointer.downY)<=(e.pointerType==='touch'?10:6))return;
              this.pointer.moved=true;
            }
            // ★ 左键拖拽空白区域：让整个人物丝滑跟随移动（屏幕像素 -> 世界坐标 1:1 跟手） ★
            const scale = 1.0 / Math.max(this.canvas.clientHeight, 1);
            this.charPosTarget.x = clamp(this.charPosTarget.x + dx * scale * 1.0, -1.2, 1.2);
            this.charPosTarget.y = clamp(this.charPosTarget.y - dy * scale * 1.0, -1.2, 1.2);
            this.showBadge('拖拽空白处 · 整个人物跟随移动', 0.9);
          } else if (this.pointer.dragMode === 'drag_detached_cloth') {
            // ★ 拖拽已经脱离身体的独立衣服：自由移动，拖回身体区域自动吸附恢复穿戴！ ★
            const cur = this.screenToCharUV(e.clientX, e.clientY);
            const nextX = clamp(this.clothState.dragStartOffX + (cur.u - this.pointer.grabU), -1.8, 1.8);
            const nextY = clamp(this.clothState.dragStartOffY + (cur.v - this.pointer.grabV), -1.4, 1.4);
            this.clothState.targetX = nextX;
            this.clothState.targetY = nextY;
            const homeDist = Math.hypot(nextX * (this.currentChar ? this.currentChar.aspect : 0.56), nextY);
            if (homeDist < 0.085) {
              // 已经拽回身体正上方：立刻磁性吸附恢复穿戴！
              this.resetClothAttach(false);
              this.pointer.dragMode = null;
              this.pointer.leftDown = false;
              this.springs.skirtX.v += (dx / Math.max(this.canvas.clientHeight, 1)) * 12.0;
              this.springs.sleeveRX.v += 5.0;
              this.springs.sleeveLX.v -= 5.0;
              this.showBadge('已恢复穿戴！', 1.4);
            } else if (homeDist < 0.17) {
              this.showBadge('靠近身体 · 松手即可恢复穿戴', 0.9);
            } else {
              this.showBadge('移动已分离的衣服 · 拖回身体可恢复穿戴', 0.9);
            }
          } else if (this.pointer.dragMode === 'interact_part') {
            // ★ 左键拖拽人物身上部位：计算该部位相对拉扯向量并触发弹性与神态反馈 ★
            const cur = this.screenToCharUV(e.clientX, e.clientY);
            const rawDX = cur.u - this.pointer.grabU;
            const rawDY = cur.v - this.pointer.grabV;
            const part = this.pointer.hitPart;
            this.showBadge(`互动中：${PART_LABELS[part] || part}`, 0.9);

            if (part === 'chest') {
              this.pointer.pullTargetX = softLimit(rawDX * 0.75, 0.036);
              this.pointer.pullTargetY = softLimit(rawDY * 0.75, 0.032);
              this.springs.chestX.v += (dx / Math.max(this.canvas.clientHeight, 1)) * 18.0;
              this.springs.chestY.v += (dy / Math.max(this.canvas.clientHeight, 1)) * 22.0;
              this.springs.chestRPhase.v += (dy / Math.max(this.canvas.clientHeight, 1)) * 19.0;
              this.react.blushBoost = clamp(this.react.blushBoost + 0.035, 0, 0.92);
              this.react.surprise = clamp(this.react.surprise + 0.04, 0, 0.75);
              this.react.faceY = clamp(-rawDY * 80 - 6, -16, 12);
              this.react.bodyZ = clamp(-rawDX * 70, -9, 9);
            } else if (part === 'head') {
              const p = this.pointer;
              if (p.headDrag.move(e.clientX - p.downX, e.clientY - p.downY, e.timeStamp)) {
                this.react.squint = .20;
                this.react.blushBoost = .18;
                this.springs.hairFrontX.v += p.headDrag.direction * 3;
              }
              if (e.timeStamp - p.headDrag.lastFeedback < 400) {
                p.pullTargetX = softLimit((e.clientX - p.downX) / p.headDrag.width, .023);
                p.pullTargetY = softLimit((e.clientY - p.downY) / p.headDrag.height, .016);
              }
            } else if (part === 'sleeve_L' || part === 'sleeve_R' || part === 'skirt') {
              // ★ 衣服轻拉弹性回弹；拖拽超过阈值自动与身体分离！ ★
              const aspect = this.currentChar ? this.currentChar.aspect : 0.5625;
              const pullDist = Math.hypot(rawDX * aspect, rawDY);
              const DETACH_THRESHOLD = 0.145; // 拉开约 15% 角色身高距离触发脱离

              if (this.currentChar.detachableClothes!==false && pullDist >= DETACH_THRESHOLD) {
                this.clothState.detached = true;
                this.clothState.targetX = rawDX;
                this.clothState.targetY = rawDY;
                this.clothState.dragStartOffX = 0;
                this.clothState.dragStartOffY = 0;
                this.pointer.dragMode = 'drag_detached_cloth';
                this.pointer.hitPart = 'detached_cloth';
                this.pointer.pullTargetX = 0;
                this.pointer.pullTargetY = 0;
                this.react.blushBoost = clamp(this.react.blushBoost + 0.55, 0, 0.92);
                this.react.surprise = 0.65;
                this.showBadge('衣服已与身体分离 · 拖回身体可恢复穿戴', 2.0);
              } else {
                const maxX = part === 'skirt' ? 0.145 : 0.135;
                this.pointer.pullTargetX = softLimit(rawDX * 1.05, maxX);
                this.pointer.pullTargetY = softLimit(rawDY * 0.95, 0.105);
                if (part === 'sleeve_L') this.springs.sleeveLX.v += (dx / Math.max(this.canvas.clientHeight, 1)) * 22.0;
                if (part === 'sleeve_R') this.springs.sleeveRX.v += (dx / Math.max(this.canvas.clientHeight, 1)) * 22.0;
                if (part === 'skirt') this.springs.skirtX.v += (dx / Math.max(this.canvas.clientHeight, 1)) * 20.0;
                const pct = Math.min(99, Math.round((pullDist / DETACH_THRESHOLD) * 100));
                this.showBadge(`${PART_LABELS[part]} · 继续拉动脱离 (${pct}%)`, 0.9);
              }
            } else if (part === 'hair_back') {
              this.pointer.pullTargetX = softLimit(rawDX * 0.95, 0.100);
              this.pointer.pullTargetY = softLimit(rawDY * 0.80, 0.070);
              const hSpring = this.pointer.grabU < 0.5 ? this.springs.hairBackLX : this.springs.hairBackRX;
              hSpring.v += (dx / Math.max(this.canvas.clientHeight, 1)) * 20.0;
              this.react.faceZ = clamp(rawDX * 50, -12, 12);
            } else if (part === 'wings' || part === 'tail') {
              this.pointer.pullTargetX = softLimit(rawDX * 0.90, 0.095);
              this.pointer.pullTargetY = softLimit(rawDY * 0.85, 0.075);
              this.springs.wingFlap.v += (dy / Math.max(this.canvas.clientHeight, 1)) * -16.0;
              this.springs.tailSway.v += (dx / Math.max(this.canvas.clientHeight, 1)) * 18.0;
              this.react.surprise = clamp(this.react.surprise + 0.025, 0, 0.6);
              this.react.faceX = clamp((part === 'wings' ? rawDX : -rawDX) * 50, -14, 14);
            } else {
              // 躯干扭转和头部跟随共用身体枢轴。
              this.pointer.pullTargetX = 0;
              this.pointer.pullTargetY = 0;
              this.react.bodyZ = clamp(rawDX * 52, -12, 12);
              this.react.faceX = clamp(rawDX * 40, -14, 14);
              this.react.faceY = clamp(-rawDY * 40, -12, 12);
              this.springs.bounceY.v += (dy / Math.max(this.canvas.clientHeight, 1)) * 8.0;
            }
          }
        }
      });

      cv.addEventListener('pointerup', (e) => {
        if (e.pointerId !== this.pointer.pointerId) return;
        if (e.button === 0 && this.pointer.leftDown) {
          if(this.currentChar?.headRig) {
            const c=this.contact;
            if(c&&this.pointer.dragMode==='interact_part'){
              if(!this.pointer.moved && Math.hypot(e.clientX-c.downX,e.clientY-c.downY)>c.deadZone){
                this.cancelInteraction();
                return;
              }
              this.lastContact=c.finish(e.timeStamp);
              this.stage?.release(c,false);
              if(this.pointer.headDrag)this.bodyMotion.startRelease(c);
            }
          } else if (this.pointer.dragMode === 'drag_detached_cloth') {
            const aspect = this.currentChar ? this.currentChar.aspect : 0.5625;
            const homeDist = Math.hypot(this.clothState.targetX * aspect, this.clothState.targetY);
            if (homeDist < 0.17) {
              this.resetClothAttach(false);
              this.springs.skirtX.v += 5.0;
              this.showBadge('已恢复穿戴！', 1.4);
            }
          } else if (!this.pointer.moved) {
            const { u, v } = this.screenToCharUV(e.clientX, e.clientY);
            const part = this.detectHitPart(u, v);
            if (part && part !== 'detached_cloth') {
              this.triggerPartTap(part, u, v);
            } else if (!part) {
              this.triggerMotion('bounce');
            }
          } else if (this.pointer.dragMode === 'interact_part') {
            this.springs.pullX.v -= this.pointer.pullTargetX * 8.0;
            this.springs.pullY.v -= this.pointer.pullTargetY * 8.0;
            if (this.pointer.hitPart === 'chest') {
              this.springs.chestY.v -= this.pointer.pullTargetY * 220;
              this.springs.chestRPhase.v -= this.pointer.pullTargetY * 190;
            }
          }
        }
        const rect = cv.getBoundingClientRect();
        this.pointer.active = e.pointerType !== 'touch' && e.clientX >= rect.left &&
          e.clientX < rect.right && e.clientY >= rect.top && e.clientY < rect.bottom;
        if(this.currentChar?.headRig){
          // A parked mouse is not a new target after letting go of the
          // head. Wait for an intentional hover before reacquiring it.
          this.hoverAge=Infinity;
          this.pointer.releasePoint={x:e.clientX,y:e.clientY};
        }
        this.cancelInteraction(false);
      });

      cv.addEventListener('pointerleave', () => {
        this.pointer.active = false;
      });

      cv.addEventListener('wheel', (e) => {
        e.preventDefault();
        if(!e.deltaY)return;
        const rect=cv.getBoundingClientRect();
        if(rect.height<=0)return;
        const x=(e.clientX-rect.left-rect.width/2)/rect.height;
        const y=.5-(e.clientY-rect.top)/rect.height;
        const factor = e.deltaY < 0 ? 1.09 : 1 / 1.09;
        this.autoPortrait=this.autoHand=this.autoFit=this.autoBust=false;
        AvatarMotion.zoomAt(this.camTarget,this.cam,this.charPos,x,y,factor,this.stage?this.stage.camera('stage').zoom*.55:.55);
      }, { passive: false });
    }

    updatePointerNorm(e) {
      const released=this.pointer.releasePoint;
      if(!released||Math.hypot(e.clientX-released.x,e.clientY-released.y)>4){
        this.hoverAge=0;
        this.pointer.releasePoint=null;
      }
      const rect = this.canvas.getBoundingClientRect();
      this.pointer.nx = this.relativeX(e.clientX-rect.left);
      this.pointer.ny = clamp(((e.clientY - rect.top) / rect.height - 0.5) * 2.0, -1, 1);
      this.pointer.active = true;
    }

    relativeX(x) {
      return clamp((x-this.frameCenter)*2/Math.max(1,this.frameWidth),-1,1);
    }
    sizeSurface() {
      this.chatBelow = window.innerWidth <= 680 && this.canvas.clientHeight < window.innerHeight*.9;
      // Keep one projection for rendering, picking, annotations and zoom.
      // Changing the physical crop must not kick the camera sideways while
      // it is still interpolating between the two lens settings.
      const rect=this.canvas.getBoundingClientRect();
      const frame=this.stage?.daily&&this.cameraMode==='portrait'?
        this.canvas.parentElement.getBoundingClientRect():rect;
      this.frameWidth=frame.width;
      this.frameCenter=frame.left-rect.left+frame.width/2;
      const shift=(this.frameCenter-rect.width/2)/Math.max(1,rect.height);
      this.cam.x+=shift-(this.frameShift||0);
      this.frameShift=shift;
      const dpr = this.lightSurface ? Math.min(window.devicePixelRatio||1,1)*.82 : Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.floor(this.canvas.clientWidth * dpr);
      const h = Math.floor(this.canvas.clientHeight * dpr);
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
      }
      this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    }
    resize() {
      this.sizeSurface();
      if(this.stage)this.applyCameraMode(this.cameraMode,true);
    }

    // =========================================================
    // 5. 每帧参数、动作、眨眼与弹簧物理求解
    // =========================================================
    updateSimulation(dt) {
      this.performancePlayer?.tick(dt);
      this.stage?.advance(dt);
      this.hoverAge+=dt;
      if(this.contact&&!this.contact.update(dt))this.contact=null;
      this.time += dt;

      if (this.badgeTimer > 0) {
        this.badgeTimer -= dt;
        if (this.badgeTimer <= 0 && this.badgeEl) {
          this.badgeEl.classList.remove('show');
        }
      }

      // 相机与角色位移平滑跟随
      const camLerp = 1 - Math.exp(-12 * dt);
      this.cam.x = lerp(this.cam.x, this.camTarget.x, camLerp);
      this.cam.y = lerp(this.cam.y, this.camTarget.y, camLerp);
      this.cam.zoom = lerp(this.cam.zoom, this.camTarget.zoom, camLerp);

      const moveLerp = 1 - Math.exp(-16 * dt);
      this.charPos.x = lerp(this.charPos.x, this.charPosTarget.x, moveLerp);
      this.charPos.y = lerp(this.charPos.y, this.charPosTarget.y, moveLerp);

      // 衣服脱离位移平滑插值（自由拖动顺滑跟手，拖回身体磁性吸附丝滑贴合）
      const clothLerp = 1 - Math.exp(-15 * dt);
      this.clothState.offsetX = lerp(this.clothState.offsetX, this.clothState.targetX, clothLerp);
      this.clothState.offsetY = lerp(this.clothState.offsetY, this.clothState.targetY, clothLerp);
      const targetBlend = this.clothState.detached ? 0.0 : 1.0;
      this.clothState.attachBlend = lerp(this.clothState.attachBlend, targetBlend, 1 - Math.exp(-10 * dt));

      // 互动情绪自然衰减
      const decay = Math.exp(-3.2 * dt);
      const headDrag = this.pointer.headDrag;
      if (headDrag) {
        this.pointer.pullTargetX *= decay;
        this.pointer.pullTargetY *= decay;
      }
      if (headDrag || !(this.pointer.leftDown && this.pointer.dragMode === 'interact_part')) {
        this.react.blushBoost *= decay;
        this.react.squint *= decay;
        this.react.surprise *= decay;
        this.react.faceX *= decay;
        this.react.faceY *= decay;
        this.react.faceZ *= decay;
        this.react.bodyZ *= decay;
      }

      // 表情目标平滑插值
      const exprLerp = 1 - Math.exp(-7.5 * dt);
      for (const k of ['eyeL', 'eyeR', 'brow', 'mouth', 'blush']) {
        if (!this.manualOverride.has(k)) {
          this.params[k] = lerp(this.params[k], this.exprTarget[k], exprLerp);
        }
      }

      // 悬停视线/头部跟随（空白拖拽移动角色时不抢角，交互拉扯时优先部位反馈）
      let targetFaceX = (this.exprTarget.faceX || 0) + this.react.faceX;
      let targetFaceY = (this.exprTarget.faceY || 0) + this.react.faceY;
      let targetFaceZ = (this.exprTarget.faceZ || 0) + this.react.faceZ;
      let targetBodyX = 0;
      let targetBodyZ = this.react.bodyZ;
      let targetGazeX = 0;
      let targetGazeY = 0;

      const dynamic=Boolean(this.currentChar?.headRig && this.rigOptions.body);
      const hover=this.toggles.dragFollow && this.pointer.active && !this.pointer.leftDown && !this.pointer.rightDown ?
        (dynamic?1-AvatarMotion.ramp(this.hoverAge,.78,1.46):1):0;
      if (hover) {
        const {nx,ny}=this.pointer;
        const look=dynamic?AvatarMotion.sightLine(this.pointer,
          this.canvas.width/Math.max(1,this.canvas.height),this.cam,this.charPos,this.currentChar):null;
        const x=(look?.headX??nx)*hover,y=(look?.headY??ny)*hover;
        targetFaceX += x*14;
        targetFaceY -= y*10;
        targetFaceZ -= x*1.3;
        targetBodyX += x*4.5;
        targetBodyZ -= x*1.8;
        targetGazeX += (look?.eyeX??nx)*.78*hover;
        targetGazeY -= (look?.eyeY??ny)*.65*hover;
      }

      // 轻柔待机微动
      const director=this.stage?.performance;
      const live=director?.direct(this.stage,dt);
      const idleGain=(this.currentChar?.idleMotionScale ?? 1) * (this.stage?.quiet?.14:.65)*(director?.tone??1);
      targetFaceX += (Math.sin(this.time * 0.85) * 1.8 + Math.sin(this.time * 0.43) * 1.1)*idleGain;
      targetFaceZ += Math.sin(this.time * 0.62) * 1.3*idleGain;
      targetBodyX += Math.sin(this.time * 0.55) * 1.1*idleGain;

      // 角色整身拖拽移动时的惯性前倾/滞后（让移动整个人物时头发衣服胸口一起灵动摇摆！）
      const support=dynamic?this.bodyMotion.idle(dt,idleGain*5,this.presence.phase):0;
      targetBodyX+=support*1.95;
      targetBodyZ+=support*1.22;
      targetFaceZ-=support*.83;
      if(dynamic&&this.toggles.breathing)targetBodyZ+=idleGain*AvatarMotion.breath(this.time-.28);
      const safeDt = Math.min(dt, .05);
      const moveVX = (this.charPos.x - this.prevState.charX) / Math.max(safeDt, 1e-4);
      const moveVY = (this.charPos.y - this.prevState.charY) / Math.max(safeDt, 1e-4);
      targetBodyZ += clamp(moveVX * 5.5, -10, 10);
      targetFaceZ += clamp(moveVX * 4.0, -8, 8);

      // 动作预设
      let motionMouth = 0, motionBrow = 0;
      let motionWindBoost = 0;
      if (this.motion.name) {
        const demo=this.motion.name==='talk' && this.voice;
        this.motion.t=demo ? this.voice.currentTime : this.motion.t+dt;
        const p = this.motion.t / this.motion.duration;
        const env = dynamic && this.motion.name!=='talk'
          ? AvatarMotion.accent(p) : Math.sin(clamp(p, 0, 1) * Math.PI);
        if (this.motion.name === 'nod') {
          if(this.currentChar?.singleNod){
            targetFaceY-=14*env;
            targetBodyZ+=.75*env;
            targetGazeY-=.18*env;
          }
          else {targetFaceY -= Math.sin(p * Math.PI * 4) * 13 * env;targetBodyZ += Math.sin(p * Math.PI * 2) * 2.5 * env;}
        } else if (this.motion.name === 'tilt') {
          targetFaceZ += 17 * env;
          targetFaceX += 8 * env;
          targetBodyZ += 5 * env;
          targetGazeX -= 0.35 * env;
        } else if (demo && dynamic && this.rigOptions.speech && this.voicePhrases?.length) {
          const beat=AvatarMotion.performanceAt(this.voicePhrases,this.motion.t);
          targetFaceY+=beat.pitch;
          targetFaceZ+=beat.roll;
          targetBodyX+=beat.sway;
          targetGazeX+=beat.eye*(1-hover);
          if(!this.manualOverride.has('brow'))motionBrow=beat.brow;
        } else if (this.motion.name === 'talk') {
          const syll = Math.abs(Math.sin(this.motion.t * 9.5)) * 0.55
                     + Math.abs(Math.sin(this.motion.t * 15.2 + 0.7)) * 0.45;
          if (!this.voice) motionMouth = clamp(syll * env * 1.15, 0, 1);
          targetFaceY += Math.sin(this.motion.t * 4.5) * 4.5 * env;
          targetFaceZ += Math.sin(this.motion.t * 2.7) * 5.0 * env;
          targetBodyX += Math.sin(this.motion.t * 2.1) * 3.0 * env;
        } else if (this.motion.name === 'breeze') {
          motionWindBoost = 1.05 * Math.max(0,env);
          targetFaceZ -= 5 * env;
        } else if (this.motion.name === 'bounce') {
          targetFaceY += Math.sin(p * Math.PI * 2) * 6 * env;
        }

        if (this.motion.t >= this.motion.duration || demo?.ended) {
          this.motion.name = null;
          document.querySelectorAll('#motion-list .preset-btn').forEach((b) => b.classList.remove('active'));
        }
      }

      const followLerp = AvatarBehavior.smooth(dt, .108);
      const gazeLerp = AvatarBehavior.smooth(dt, .053);
      const bodyLerp = AvatarBehavior.smooth(dt, .215);
      const focus = this.presence;
      focus.step(dt, this.conversation?.mouth || 0, this.chatBelow, idleGain);
      if (!this.pointer.leftDown && !this.motion.name) {
        targetGazeX += focus.gazeX*(1-hover);
        targetGazeY += focus.gazeY*(1-hover);
        if(dynamic && focus.phase==='idle'){
          targetFaceX+=focus.gazeX*(1-hover)*4;
          targetFaceY+=focus.gazeY*(1-hover)*3;
        }
        if (focus.phase === 'thinking' || focus.phase === 'listening') {
          targetFaceX += focus.gazeX * 6*(1-hover);
          targetFaceY += focus.gazeY * 3*(1-hover);
        }
      }
      const interest=this.roomInterest;
      if(interest&&!this.pointer.leftDown&&!this.contact&&!this.stage?.quiet){
        const age=(performance.now()-interest.start)/1000;
        if(age>=2.6)this.roomInterest=null;
        else{
          const envelope=clamp((2.6-age)/.7,0,1),head=clamp((age-.10)/.42,0,1)*envelope;
          targetGazeX=lerp(targetGazeX,interest.x*.87,envelope);
          targetGazeY=lerp(targetGazeY,interest.y*.66,envelope);
          targetFaceX+=interest.x*17*head;targetFaceY+=interest.y*9*head;
          targetBodyX+=interest.x*6*head*head;
        }
      }
      if (focus.phase === 'listening'&&dynamic&&!this.contact&&!this.stage?.quiet){
        const attentive=this.conversation?.emotion==='caring';
        targetFaceZ+=attentive?2.3:.5;
        targetFaceY-=attentive?1.6:.45;
        targetBodyZ+=attentive?.85:.24;
      }
      if (focus.phase === 'speaking') {
        // Let the existing audio envelope subtly accent a phrase. Muted
        // replies keep the emotional expression and a closed mouth.
        targetFaceY -= focus.energy * 1.25;
        targetBodyZ += focus.energy * .42;
        const pulse=this.conversation?.prosody;
        if(pulse&&!this.pointer.headDrag&&!this.conversationGesture){
          // Narrow the accents when a pose or the user leads. The envelope
          // gives the torso a slower follow-through than the eyes.
          const gain=this.stage?.quiet?.16:this.stage?.action?.32:1;
          const beat=pulse.beat*gain,phrase=pulse.envelope*gain;
          const curious=this.conversation.emotion==='curious';
          const gentle=['caring','sad'].includes(this.conversation.emotion);
          targetFaceY+=beat*(curious?1.4:gentle?-1.25:-2.45);
          targetFaceZ+=beat*(curious?-1.38:gentle?.75:-.51);
          const inflection=(pulse.pitch||0)*gain;
          targetFaceY+=inflection*1.7;
          targetBodyZ+=inflection*.85+beat*(gentle?-.45:.8);
          targetBodyX+=phrase*(gentle?-1.15:1.3);
          targetGazeY+=.042*beat*(curious?1:-1);
        }
      }
      if(this.conversationGesture) {
        const g=this.conversationGesture;
        if(g.clock&&!g.clock.ended)g.t+=clamp(g.clock.time-g.speechDelay-g.t,0,1.55*dt);
        else g.t+=dt;
        if(g.hold)g.t=Math.min(g.t,g.duration*.5);
        if(g.fade!=null)g.fade=Math.max(0,g.fade-dt);
        const env=AvatarMotion.accent(Math.min(1,g.t/g.duration))*(g.fade==null?1:g.fade/.16);
        if(g.name==='nod')targetFaceY-=(5+g.intensity*4)*env;
        if(g.name==='tilt'){targetFaceZ+=(3+g.intensity*3)*env;targetFaceX+=1.5*env;}
        if(g.t>=g.duration || g.fade===0)this.conversationGesture=null;
      }
      const feedback=this.expressionResponse.step(this.rigOptions.touch?this.contact:null,dt);
      if (headDrag) {
        targetFaceX = headDrag.x;
        targetFaceY = headDrag.y;
        targetFaceZ = headDrag.z;
        if(dynamic){
          targetBodyX=.18*headDrag.x+.094*this.params.faceX;
          targetBodyZ=.094*this.params.faceX+clamp(this.bodyMotion.vx*.009,-.86,.86);
        }else{
          targetBodyX=headDrag.x*.16;targetBodyZ=0;
        }
        // Eyes acquire the target first; reduce the residual as the head turns.
        targetGazeX = targetFaceX * .032 - this.params.faceX * .021;
        targetGazeY = targetFaceY * .034 - this.params.faceY * .022;
      }
      const poseFocus=this.stage?.look();
      if(poseFocus&&!headDrag){
        const w=poseFocus.w;
        targetFaceX=lerp(targetFaceX,poseFocus.x,w);targetFaceY=lerp(targetFaceY,poseFocus.y,w);
        targetFaceZ=lerp(targetFaceZ,poseFocus.z,w);targetBodyX=lerp(targetBodyX,poseFocus.bx,w);
        targetBodyZ=lerp(targetBodyZ,poseFocus.bz,w);
        targetGazeX=lerp(targetGazeX,poseFocus.gx,w);targetGazeY=lerp(targetGazeY,poseFocus.gy,w);
      }
      if(this.contact && this.rigOptions.touch){
        const stroke=this.contact.phase==='stroke';
        if(stroke){
          targetFaceX=headDrag.start.faceX*.4+headDrag.x*.16;
          targetFaceY=headDrag.start.faceY*.4+headDrag.y*.16;
          targetFaceZ*=.2;
          targetBodyX*=.2;targetBodyZ*=.2;
        }
        targetFaceX+=feedback.x;targetFaceY+=feedback.y;targetFaceZ+=feedback.z;
        targetBodyZ+=feedback.lean;
        const follow=stroke||!headDrag?this.contact.weight:0;
        targetGazeX=targetGazeX*(1-follow)+feedback.gx;
        targetGazeY=targetGazeY*(1-follow)+feedback.gy;
      }
      const stance=this.stage?.stance;
      if(stance){
        const blocked=headDrag||this.manualOverride.has('faceX');
        const yieldToStep=Math.min(1,Math.abs(this.stage.locomotion.turn)*2);
        const gesture=this.stage.action;
        const greet=gesture&&(gesture.name==='salute'||gesture.name==='braid');
        const steering=Number.isFinite(this.contact?.startYaw)&&this.contact.phase!=='release';
        const a=stance.direct(dt,blocked?0:1-yieldToStep,greet,headDrag||steering?this.contact:null,
          live?.facing,live?.pace);
        if(a.gripped){
          const turn=clamp(a.yaw/27,-1,1);
          targetFaceX=turn*24.5;
          targetBodyX=turn*6.25;
        }else if(!blocked){
          const w=Math.abs(a.head);
          targetFaceX=targetFaceX*(1-.65*w)+24.5*a.head;
          targetBodyX=targetBodyX*(1-.62*w)+6.25*a.head;
          targetGazeX+=a.gaze*(1-.74*hover);
          targetFaceZ-=a.head*1.25;
        }
      }
      if(live&&!this.pointer.leftDown){
        targetFaceX+=live.x;targetFaceY+=live.y;targetFaceZ+=live.z;
        targetBodyX+=live.bx;targetBodyZ+=live.bz;
        targetGazeX+=live.gx;targetGazeY+=live.gy;
      }
      if(!dynamic)this.bodyMotion.coast=null;
      this.bodyMotion.head(this.params,this.manualOverride,
        clamp(targetFaceX,-30,30),clamp(targetFaceY,-30,30),dt);
      if (!this.manualOverride.has('faceZ')) this.params.faceZ = lerp(this.params.faceZ, clamp(targetFaceZ, -25, 25), followLerp);
      if (!this.manualOverride.has('bodyX')) this.params.bodyX = lerp(this.params.bodyX, clamp(targetBodyX, -15, 15), bodyLerp);
      if (!this.manualOverride.has('bodyZ')) this.params.bodyZ = lerp(this.params.bodyZ, clamp(targetBodyZ, -15, 15), bodyLerp);
      if (!this.manualOverride.has('gazeX')) this.params.gazeX = lerp(this.params.gazeX, clamp(targetGazeX, -1, 1), gazeLerp);
      if (!this.manualOverride.has('gazeY')) this.params.gazeY = lerp(this.params.gazeY, clamp(targetGazeY, -1, 1), gazeLerp);

      this.bodyMotion.lower(this.params,dt,!dynamic ||
        this.manualOverride.has('bodyX') || this.manualOverride.has('bodyZ'));
      // 自动眨眼
      let blinkMul = 1.0, blinkR = 1.0;
      const liveLids=this.stage?.daily && director?.detail;
      if (this.toggles.autoBlink && this.activeExpr !== 'sleepy') {
        if (!this.blink.active) {
          // A turn may bring a due blink forward. Do not force one over
          // every single three-quarter view, or repeat it on reversal.
          if(liveLids&&stance?.turnBlink&&!this.stage.quiet&&!headDrag&&this.blink.timer<.86)this.blink.timer=0;
          this.blink.timer -= dt;
          if (this.blink.timer <= 0) {
            this.blink.active = true;
            this.blink.phase = 0;
            this.blink.lead=this.params.gazeX>0?'R':'L';
            this.blink.slow=(director?.profile==='calm'||focus.phase==='listening') ? .85 : .12;
          }
        } else {
          this.blink.phase += dt;
          const closeT = 0.078, holdT = 0.033, openT = 0.123;
          if(liveLids && this.blink.phase < .258+.083*this.blink.slow){
            blinkMul=DailyPortrait.blink(this.blink.phase,'L',this.blink.lead,this.blink.slow);
            blinkR=DailyPortrait.blink(this.blink.phase,'R',this.blink.lead,this.blink.slow);
          }else if (this.blink.phase < closeT) {
            blinkMul = 1 - smoothstep(0,closeT,this.blink.phase);
          } else if (this.blink.phase < closeT + holdT) {
            blinkMul = 0.0;
          } else if (this.blink.phase < closeT + holdT + openT) {
            blinkMul = smoothstep(0,openT,this.blink.phase-closeT-holdT);
          } else {
            this.blink.active = false;
            this.blink.timer = Math.random() < 0.18 ? 0.25 : 2.3 + Math.random() * 3.1;
            blinkMul = 1.0;
          }
        }
      }

      const breathPhase = this.toggles.breathing
        ? (dynamic ? AvatarMotion.breath(this.time) : Math.sin(this.time * 1.95)) : 0;
      const breathVal = breathPhase * this.params.breath*(director?.tone??1)
        +(this.toggles.breathing?live?.breath||0:0);

      // 物理弹簧子步解算
      const subSteps = Math.max(1,Math.ceil(safeDt*120));
      const sdt = safeDt / subSteps;

      const dFaceX = (this.params.faceX - this.prevState.faceX) / Math.max(safeDt, 1e-4);
      const dFaceY = (this.params.faceY - this.prevState.faceY) / Math.max(safeDt, 1e-4);
      const dFaceZ = (this.params.faceZ - this.prevState.faceZ) / Math.max(safeDt, 1e-4);
      const dBodyX = (this.params.bodyX - this.prevState.bodyX) / Math.max(safeDt, 1e-4);
      const dBodyZ = (this.params.bodyZ - this.prevState.bodyZ) / Math.max(safeDt, 1e-4);
      const dBreath = (breathVal - this.prevState.breathVal) / Math.max(safeDt, 1e-4);

      const freshAir=this.stage?.daily&&!this.stage.quiet&&this.roomBreeze?
        .67+.15*Math.sin(this.time*1.1)+.09*Math.cos(this.time*2.35):0;
      this.windowWind=lerp(this.windowWind||0,freshAir,-Math.expm1(-dt*(freshAir?3.6:2.4)));
      const effWind = clamp(this.params.wind + motionWindBoost + this.windowWind, 0, 2.2);
      const windGust = effWind * (0.65 + 0.35 * Math.sin(this.time * 2.1) + 0.18 * Math.sin(this.time * 4.7));
      const pMaster = this.toggles.physics ? this.params.physMaster : 0;

      // 角色整身移动惯性力（拖动空白区时衣服/头发/胸口真实拖尾摆动！）
      const dragInertX = clamp(-moveVX * 2.8, -5.0, 5.0);
      const dragInertY = clamp(moveVY * 2.8, -5.0, 5.0);

      for (let s = 0; s < subSteps; s++) {
        this.springs.bounceY.step(0, 0, sdt);
        // The split rig consumes the final pose in its own material solvers.
        // Retain the older scalar springs for the other character bindings.
        if(this.hairRig && this.garmentRig)continue;
        const bounceVel = this.springs.bounceY.v;

        // 局部拉扯弹簧
        this.springs.pullX.step(this.pointer.pullTargetX, 0, sdt);
        this.springs.pullY.step(this.pointer.pullTargetY, 0, sdt);

        const hairGravityX = -this.params.faceZ * 0.025 + windGust * 0.45;
        this.springs.hairFrontX.step(hairGravityX, -dFaceX * 0.08 - dFaceZ * 0.06 + dragInertX * 1.4, sdt);
        this.springs.hairFrontY.step(0, -dFaceY * 0.06 - bounceVel * 0.28 + dragInertY * 1.2, sdt);
        this.springs.hairAhoge.step(hairGravityX * 1.4, -dFaceX * 0.14 - dFaceY * 0.1 - bounceVel * 0.45 + dragInertX * 2.2, sdt);

        const backWindL = windGust * (0.72 + 0.28 * Math.sin(this.time * 3.1));
        const backWindR = windGust * (0.78 + 0.22 * Math.cos(this.time * 2.7 + 0.8));
        this.springs.hairBackLX.step(backWindL - this.params.bodyZ * 0.03, -dBodyX * 0.14 - dFaceX * 0.06 + dragInertX * 2.1, sdt);
        this.springs.hairBackRX.step(backWindR - this.params.bodyZ * 0.03, -dBodyX * 0.14 - dFaceX * 0.06 + dragInertX * 2.1, sdt);
        const swing=clamp(-dFaceX*.12-dFaceZ*.15+dragInertX*2,-35,35);
        this.springs.sideL.step(hairGravityX*.64,swing,sdt);
        this.springs.sideR.step(hairGravityX*.68,swing,sdt);
        this.springs.hairBackY.step(0, -bounceVel * 0.36 - dBreath * 0.25 + dragInertY * 1.6, sdt);

        // 胸口物理
        const chestTargetY = -breathVal * 0.28;
        const chestImpulseY = -bounceVel * 0.65 - dBreath * 1.15 - Math.abs(dBodyX) * 0.04 + dragInertY * 2.4;
        const chestImpulseX = -dBodyX * 0.22 - dBodyZ * 0.15 + dragInertX * 1.8;
        this.springs.chestY.step(chestTargetY, chestImpulseY, sdt);
        this.springs.chestX.step(-this.params.bodyZ * 0.022, chestImpulseX, sdt);
        this.springs.chestRPhase.step(chestTargetY * 1.05, chestImpulseY * 0.92 + chestImpulseX * 0.25, sdt);

        // 衣服双袖与裙摆物理
        const sleeveWindL = windGust * (0.65 + 0.35 * Math.sin(this.time * 2.8 + 0.4));
        const sleeveWindR = windGust * (0.75 + 0.25 * Math.sin(this.time * 2.4 + 1.5));
        this.springs.sleeveLX.step(sleeveWindL - this.params.bodyZ * 0.035, -dBodyX * 0.18 - bounceVel * 0.18 + dragInertX * 2.5, sdt);
        this.springs.sleeveRX.step(sleeveWindR - this.params.bodyZ * 0.04, -dBodyX * 0.20 + bounceVel * 0.22 + dragInertX * 2.6, sdt);
        this.springs.skirtX.step(windGust * 0.85 - this.params.bodyZ * 0.045, -dBodyX * 0.22 + dragInertX * 2.8, sdt);

        this.springs.wingFlap.step(breathVal * 0.55, -bounceVel * 0.35 + dragInertY * 1.4, sdt);
        this.springs.tailSway.step(Math.sin(this.time * 1.35) * 0.42 + windGust * 0.25, -dBodyX * 0.15 + dragInertX * 2.0, sdt);
      }

      this.prevState.faceX = this.params.faceX;
      this.prevState.faceY = this.params.faceY;
      this.prevState.faceZ = this.params.faceZ;
      this.prevState.bodyX = this.params.bodyX;
      this.prevState.bodyZ = this.params.bodyZ;
      this.prevState.breathVal = breathVal;
      this.prevState.charX = this.charPos.x;
      this.prevState.charY = this.charPos.y;

      if (window.DailyDrawer?.inspecting()) {
        for (const k of ['faceX', 'faceY', 'faceZ', 'eyeL', 'eyeR', 'gazeX', 'gazeY', 'brow', 'mouth', 'blush', 'bodyX', 'bodyZ']) {
          this.syncSliderUI(k, this.params[k]);
        }
      }

      const eyeSquint = 1.0 - this.react.squint * 0.72;
      const lidFollow=dynamic?1-.135*Math.max(0,-this.params.gazeY):1;
      const voicePlaying=this.voice && !this.voice.paused && !this.voice.ended;
      const audioFrame=voicePlaying?this.voiceEnvelope.frames[Math.floor(this.voice.currentTime*this.voiceEnvelope.rate)]:null;
      if(this.voice && this.motion.name==='talk')motionMouth=audioFrame?.[0] || 0;
      const narration=this.performancePlayer?.narration;
      const player=this.playerPose?.marked&&!this.manualOverride.has('mouth')&&this.conversation?.state!=='speaking'?this.playerPose:null;
      const mouth=clamp(narration ? narration.open : voicePlaying ? (audioFrame?.[0]||0) :
        this.conversation?.state==='speaking'&&!this.manualOverride.has('mouth') ? this.conversation.mouth :
        player?player.open:Math.max(this.params.mouth,motionMouth,this.react.surprise*.45),0,1);
      const speechRig=this.currentChar?.speechRig;
      const speaking=Boolean(speechRig && this.rigOptions.speech && !this.manualOverride.has('mouth') &&
        (narration || player || voicePlaying || this.conversation?.state==='speaking'));
      const lips=this.articulation;
      if(speaking){
        const shape=narration?narration.shape:voicePlaying?AvatarSpeech.cueAt(speechRig.cues,this.voice.currentTime):player?player.shape:this.conversation.shape;
        lips.update(dt,mouth,shape);
      }else if(lips.jaw||lips.aperture||lips.shape)lips.reset();
      const st={
        time: this.time,
        faceX: this.params.faceX / 30,
        faceY: this.params.faceY / 30,
        faceZ: (this.params.faceZ * Math.PI) / 180,
        bodyX: this.params.bodyX / 15,
        bodyZ: (this.params.bodyZ * Math.PI) / 180,
        waistX:this.bodyMotion.waistX/15,
        waistZ:this.bodyMotion.waistZ*Math.PI/180,
        charX:this.charPos.x,charY:this.charPos.y,
        eyeL: clamp(this.params.eyeL * (this.manualOverride.has("eyeL") ? 1 : blinkMul*eyeSquint*lidFollow*(1-feedback.left)), 0, 1),
        eyeR: clamp(this.params.eyeR * (this.manualOverride.has("eyeR") ? 1 : (liveLids?blinkR:blinkMul)*eyeSquint*lidFollow*(1-feedback.right)), 0, 1),
        gazeX: this.params.gazeX,
        gazeY: this.params.gazeY,
        ...focus.details,
        smile:clamp((focus.details.smile||0)+feedback.smile,-1,1),
        browLiftL:clamp((focus.details.browLiftL||0)+feedback.browL,-1,1),
        browLiftR:clamp((focus.details.browLiftR||0)+feedback.browR,-1,1),
        brow: clamp(this.params.brow + motionBrow + this.react.surprise * 0.65, -1, 1),
        mouth,voiced:speaking,lipOpen:speaking?lips.aperture:mouth,
        speechShape:speaking?lips.shape:this.manualOverride.has('mouth')?
          (this.vowel.value==='o'?-1:this.vowel.value==='e'?1:0):0,
        lips:speaking?AvatarSpeech.lips(speechRig,lips.shape,lips.aperture):null,
        jawOpen: speaking ? lips.jaw : (liveLids && this.rigOptions.speech ? .63*smoothstep(.11,.9,mouth) : 0),
        blush: clamp(this.params.blush + this.react.blushBoost + feedback.blush, 0, 1),
        breath: breathVal,breathAnchor:dynamic?breathVal:0,
        wind: effWind,
        pHair: pMaster * this.params.physHair,
        pCloth: pMaster * this.params.physCloth,
        pChest: this.currentChar?.rigidArmor ? 0 : pMaster * this.params.physChest,
        pMaster,contact:this.rigOptions.touch?this.contact:null,
        cheekPads:this.rigOptions.touch && this.expressionResponse.active ? this.expressionResponse.cheeks : null,
        bounceY: this.springs.bounceY.x * 0.018,
        pullPart: this.react.activePart,
        pullU: this.react.grabU,
        pullV: this.react.grabV,
        pullX: this.springs.pullX.x,
        pullY: this.springs.pullY.x,
        s: this.springs,
      };
      this.stage?.step(dt,st);
      if(this.stage?.daily&&director?.detail)DailyPortrait.lids(st,this.manualOverride);
      if(this.currentChar?.headRig)st.head=HeadRig.pose(this.currentChar,st,this.rigOptions);
      this.hairRig?.step(dt,st);
      this.garmentRig?.step(dt,st);
      return st;
    }

    // =========================================================
    // 6. 头部曲面、局部表情及部件变形
    // =========================================================
    // The split armour shares a rigid frame. Compute the rotation once and
    // skip the legacy chest and free-cloth kernels for these five meshes.
    deformGarment(layer, st, sewn) {
      const {aspect,landmarks:{bodyPivot:p}}=this.currentChar;
      const {baseUV:uv,deformedPos:out,posBuf}=layer.mesh;
      // All sewn panels use the same body UV grid. Only positions
      // travel together. Keep separate VAOs, masks, bounds and hit targets.
      if(sewn && layer.bbox===sewn.bbox && layer.cols===sewn.cols && layer.rows===sewn.rows){
        out.set(sewn.mesh.deformedPos);
        (layer.bounds ||= new Float32Array(4)).set(sewn.bounds);
        layer.opacity=1;
        layer.pressure=null;
        this.gl.bindBuffer(this.gl.ARRAY_BUFFER,posBuf);
        this.gl.bufferSubData(this.gl.ARRAY_BUFFER,0,out);
        return;
      }
      const cos=Math.cos(st.bodyZ*.45),sin=Math.sin(st.bodyZ*.45);
      const ox=p.x+st.bodyX*.028,oy=p.y+st.bounceY-st.breath*.01;
      const flex=this.rigOptions.cloth && this.garmentRig;
      let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
      layer.opacity=1;
      for(let k=0;k<uv.length;k+=2){
        const u=uv[k],v=uv[k+1],x=(u-p.x)*aspect,y=v-p.y;
        out[k]=ox+(x*cos-y*sin)/aspect;
        out[k+1]=oy+x*sin+y*cos;
        if(flex)flex.deform(layer,st,k/2,u,v,out,k);
        if(this.stage&&layer.side)this.stage.upper(layer,u,v,out,k);
        else if(layer.material==='torso'){
          this.stage?.tailoring?.vertex(layer,u,v,out,k);
          this.stage?.stance?.cloth(u,v,out,k);
        }
        minX=Math.min(minX,out[k]);maxX=Math.max(maxX,out[k]);
        minY=Math.min(minY,out[k+1]);maxY=Math.max(maxY,out[k+1]);
      }
      // The near side panel can now extend behind the shoulder. Its pick
      // bounds must contain the extended mesh as well as the front seam.
      if(layer.sewn){
        const extra=this.stage?.tailoring?.wrap(layer.mesh,layer.part==='celeste_panels')||0;
        minX-=extra;maxX+=extra;
      }
      const bounds=layer.bounds ||= new Float32Array(4);
      bounds[0]=minX;bounds[1]=minY;bounds[2]=maxX;bounds[3]=maxY;
      this.stage?.pressure?.apply(layer);
      this.gl.bindBuffer(this.gl.ARRAY_BUFFER,posBuf);
      this.gl.bufferSubData(this.gl.ARRAY_BUFFER,0,out);
    }

    // Project the dense skin and hair grids directly. Eyelids, speech,
    // accessories and the older unsplit characters keep their own paths.
    // A turn changes the projection, never the topology of these grids.
    deformSkull(layer,st,cosH,sinH,headFollowX,headFollowY){
      const {aspect,landmarks:lm}=this.currentChar;
      const {x:cx,y:cy}=lm.headPivot;
      const {baseUV:uv,deformedPos:out,posBuf}=layer.mesh;
      const skin=layer.deformType==='head_base',pads=skin&&st.cheekPads;
      const profile=st.sidePose,stance=this.stage?.stance;
      const hair=!skin&&this.rigOptions.hair,side=hair&&layer.side;
      const collar=side&&this.stage?.gear?.top==='celeste'&&!this.stage.baseOnly;
      const shoulder=(side==='L'?-.043:.043)*(profile?1-smoothstep(.22,.45,profile.t):1);
      const seat=profile?1-smoothstep(.08,.35,profile.t):1;
      let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
      for(let k=0;k<uv.length;k+=2){
        const u=uv[k],v=uv[k+1];
        let x=u,y=v;
        if(pads&&y>lm.faceCenter.y&&y<lm.chinTip.y){
          const pad=pads[x<lm.faceCenter.x?0:1];
          if(pad.amount){
            const weight=gauss2D(x-pad.u,y-pad.v,.044,.026)*pad.amount
              *smoothstep(.018,.056,Math.abs(x-lm.faceCenter.x))
              *smoothstep(lm.faceCenter.y,lm.cheekL.y,y)*(1-smoothstep(lm.mouth.y,lm.chinTip.y,y));
            x+=pad.sign*.0058*weight;
            y-=.0024*weight;
          }
        }
        HeadRig.project(layer.binding,st.head,k/2,x,y,out,k);
        if(profile)DailyProfile.project(profile,layer,x,y,out,k);
        const dx=(out[k]-cx)*aspect,dy=out[k+1]-cy;
        x=out[k]=cx+(dx*cosH-dy*sinH)/aspect+headFollowX;
        y=out[k+1]=cy+dx*sinH+dy*cosH+headFollowY;
        if(hair){
          this.hairRig.deform(layer,st,k/2,u,v,out,k);
          if(collar){
            const spread=smoothstep(.309,.44,v)*(1-.77*smoothstep(.51,.665,v));
            out[k]+=shoulder*spread;
          }
          if(side&&stance&&v>.32){
            // Seat the tips over the shoulder without applying neck
            // translation to the roots a second time.
            const t=smoothstep(.32,.52,v);
            stance.at(u*1024,v*1536);
            out[k]+=t*(stance.dx/1024-stance.neckX)*.75*seat;
            out[k+1]+=t*(stance.dy/1536-stance.neckY)*.70;
          }
          x=out[k];y=out[k+1];
        }
        minX=Math.min(minX,x);maxX=Math.max(maxX,x);
        minY=Math.min(minY,y);maxY=Math.max(maxY,y);
      }
      if(profile&&layer.id==='back_right')profile.backLayer=layer;
      const bounds=layer.bounds ||= new Float32Array(4);
      bounds[0]=minX;bounds[1]=minY;bounds[2]=maxX;bounds[3]=maxY;
      this.stage?.pressure?.apply(layer);
      this.gl.bindBuffer(this.gl.ARRAY_BUFFER,posBuf);
      this.gl.bufferSubData(this.gl.ARRAY_BUFFER,0,out);
    }

    deformLayer(layer, st) {
      if(layer.profile)return DailyProfile.deform(this,layer,st);
      if(layer.slot)return this.stage.deform(this.gl,layer,st);
      if(this.garmentRig && layer.deformType==='body_base' && this.currentChar.rigidArmor){
        return this.deformGarment(layer,st);
      }
      const cfg = this.currentChar;
      const lm = cfg.landmarks;
      const aspect = cfg.aspect;
      const mesh = layer.mesh;
      const uv = mesh.baseUV;
      const out = mesh.deformedPos;
      const n = mesh.vertCount;

      const bodyPivotX = lm.bodyPivot.x;
      const bodyPivotY = lm.bodyPivot.y;
      const bodyShiftX = st.bodyX * 0.020;
      const bodyShiftY = st.bounceY - st.breath * 0.0045;
      const cosB = Math.cos(st.bodyZ * 0.42);
      const sinB = Math.sin(st.bodyZ * 0.42);

      const headPivotX = lm.headPivot.x;
      const headPivotY = lm.headPivot.y;
      const faceCX = lm.faceCenter.x;
      const faceCY = lm.faceCenter.y;
      const faceRx = lm.faceRx || 0.074;
      const faceRy = lm.faceRy || 0.048;

      // 旧绑定的投影系数。新版的局部深度和关键形由 HeadRig 计算。
      const yaw = st.faceX * (cfg.headYawGain ?? 0.34);
      const pitch = st.faceY * (cfg.headPitchGain ?? 0.24);
      const cosYaw = Math.cos(yaw);
      const sinYaw = Math.sin(yaw);
      const cosPitch = Math.cos(pitch);
      const sinPitch = Math.sin(pitch);
      const cosH = Math.cos(st.faceZ * 0.82 + st.bodyZ * 0.35);
      const sinH = Math.sin(st.faceZ * 0.82 + st.bodyZ * 0.35);

      // 计算身体变形后的颈部坐标，用作所有头部图层的旋转中心。
      const neckStandW = cfg.rigidArmor ? 1 : smoothstep(0.96, 0.28, headPivotY);
      const neckTorsoW = cfg.rigidArmor ? 1 : smoothstep(0.60, 0.20, headPivotY);
      const neckAngle = st.bodyZ * 0.45 * neckStandW;
      const dxN = (headPivotX - bodyPivotX) * aspect;
      const dyN = headPivotY - bodyPivotY;
      const rotNeckX = bodyPivotX + (dxN * Math.cos(neckAngle) - dyN * Math.sin(neckAngle)) / aspect;
      const rotNeckY = bodyPivotY + (dxN * Math.sin(neckAngle) + dyN * Math.cos(neckAngle));
      const deformedNeckX = rotNeckX + bodyShiftX * neckStandW + st.bodyX * 0.008 * neckTorsoW;
      const deformedNeckY = rotNeckY + bodyShiftY * neckStandW - st.breath * 0.0055 * neckTorsoW;

      const stance=this.stage?.stance;
      const headFollowX = (deformedNeckX - headPivotX) + st.faceX * 0.007+(stance?.neckX||0);
      const headFollowY = (deformedNeckY - headPivotY)+(stance?.neckY||0)
        - (st.head?.keys ? Math.min(0, st.faceY) : st.faceY) * 0.004;
      const surfaceZ = layer.surfaceZ !== undefined ? layer.surfaceZ : 0.0;

      const type = layer.deformType;
      if(st.head && type!=='body_base' && !layer.binding) {
        layer.binding=HeadRig.bind(cfg,layer);
      }

      layer.opacity = 1.0;
      const side=layer.side;
      const eye=side==='L'?lm.eyeL:lm.eyeR;
      const open=side==='L'?st.eyeL:st.eyeR;
      const softLids=this.stage?.daily&&this.stage.performance?.detail;
      if (type==='eye_closed') {
        // Keep one dark lid contour during closure. Fading the iris, white
        // and lash together left a translucent second eye under the line.
        layer.opacity=1-(softLids?smoothstep(.14,.225,open):smoothstep(.07,.185,open));
      } else if (type==='eye_lash') {
        layer.opacity=softLids?smoothstep(.132,.215,open):smoothstep(.065,.145,open);
      } else if (type==='eye_sclera'||type==='eye_iris') {
        layer.opacity=softLids?smoothstep(.175,.235,open):smoothstep(.075,.108,open);
      } else if (type === 'eye_open_L') {
        layer.opacity = smoothstep(0.05, 0.28, st.eyeL);
      } else if (type === 'eye_open_R') {
        layer.opacity = smoothstep(0.05, 0.28, st.eyeR);
      } else if (type === 'eye_closed_L') {
        layer.opacity = 1.0 - smoothstep(0.08, 0.36, st.eyeL);
      } else if (type === 'eye_closed_R') {
        layer.opacity = 1.0 - smoothstep(0.08, 0.36, st.eyeR);
      } else if (type === 'mouth_closed') {
        layer.opacity = 1 - (st.lips?smoothstep(.07,.16,st.lipOpen):smoothstep(.10,.42,st.mouth));
      } else if (type === 'mouth_open') {
        const selected=this.manualOverride.has('mouth')?this.vowel.value:st.lips?.selected||'a';
        layer.opacity=cfg.rigVersion===2 && layer.id!=='mouth_'+selected ? 0 :
          st.lips ? smoothstep(.075,.16,st.lipOpen) : smoothstep(.08,.38,st.mouth);
      } else if (type === 'blush') {
        layer.opacity = clamp(st.blush, 0, 1);
      }

      const profile=st.sidePose;
      if(profile)layer.opacity*=DailyProfile.coverage(profile,layer);
      // Once the profile owns the anchors, only a live grab may still
      // sample a fully hidden frontal layer. Its wisps inherit its opacity.
      if(profile?.hair===1&&layer.opacity===0&&(layer.id==='head_base'||type==='front_hair')&&
          !st.contact&&!this.stage.pressure?.active)return;
      if(layer.opacity<.005&&!['head_base','front_hair'].includes(type))return;
      if(st.head&&(type==='head_base'||this.hairRig?.chains[layer.id]))
        return this.deformSkull(layer,st,cosH,sinH,headFollowX,headFollowY);
      const rotPoint = (x, y, px, py, c, s) => {
        const dx = (x - px) * aspect;
        const dy = y - py;
        const rx = dx * c - dy * s;
        const ry = dx * s + dy * c;
        return [px + rx / aspect, py + ry];
      };

      // Project the top of the neck with the skull, then taper to the
      // torso transform above the rigid collar. No hard lateral cutoff.
      let neckDX=0,neckDY=0;
      if(type==='neck'){
        const u=lm.neckTop.x,v=lm.neckTop.y;
        if(!layer.topBinding)layer.topBinding=HeadRig.bind(cfg,{deformType:'neck',
          mesh:{vertCount:1,baseUV:[u,v]}});
        HeadRig.project(layer.topBinding,st.head,0,u,v,out,0);
        const [tx,ty]=rotPoint(out[0],out[1],headPivotX,headPivotY,cosH,sinH);
        const [bx,by]=rotPoint(u,v,bodyPivotX,bodyPivotY,Math.cos(neckAngle),Math.sin(neckAngle));
        neckDX=(tx+headFollowX-(stance?.neckX||0)-bx-bodyShiftX-st.bodyX*.008)*.36;
        neckDY=clamp(ty+headFollowY-(stance?.neckY||0)-by-bodyShiftY+st.breath*.0055,-.045,.016)
               -.014*st.head.strength;
      }
      const material=type==='body_base' && this.garmentRig && this.rigOptions.cloth;
      let minU=Infinity,minV=Infinity,maxU=-Infinity,maxV=-Infinity;
      const hasPull = Math.abs(st.pullX) + Math.abs(st.pullY) > 0.0003;

      for (let i = 0; i < n; i++) {
        const idx = i * 2;
        let x = uv[idx];
        let y = uv[idx + 1];

        if (type === 'wings_tail') {
          const weightBody = smoothstep(0.98, 0.25, y);
          [x, y] = rotPoint(x, y, bodyPivotX, bodyPivotY, cosB, sinB);
          x += bodyShiftX * weightBody;
          y += bodyShiftY * weightBody;

          const wingArea = smoothstep(0.56, 0.32, y);
          const distFromSpine = Math.abs(x - 0.50);
          const wingMask = wingArea * smoothstep(0.14, 0.42, distFromSpine);
          const wingSign = x < 0.50 ? -1 : 1;
          const flap = (st.breath * 0.55 + st.s.wingFlap.x * 0.65 * st.pMaster);
          x += wingSign * wingMask * flap * 0.022;
          y -= wingMask * flap * 0.018;

          const tailMask = smoothstep(0.48, 0.88, y);
          const tailPhase = st.time * 1.9 - y * 5.2;
          const tailWave = (Math.sin(tailPhase) * 0.015 + st.s.tailSway.x * 0.026) * st.pMaster;
          x += tailMask * tailWave;
          y += tailMask * Math.cos(tailPhase) * 0.005 * st.pMaster;

          // 局部拉扯：龙翼或龙尾
          if (hasPull && (st.pullPart === 'wings' || st.pullPart === 'tail')) {
            const w = gauss2D(x - st.pullU, y - st.pullV, 0.22, 0.16);
            x += st.pullX * w;
            y += st.pullY * w;
          }

          x -= st.faceX * 0.008;
          y -= st.faceY * 0.005;

        } else if (type === 'back_hair') {
          const rootY = lm.hairRootY;
          const tip = Math.pow(smoothstep(rootY,rootY+.36,y),1.35);
          if(st.head){
            HeadRig.project(layer.binding,st.head,i,uv[idx],uv[idx+1],out,idx);
            if(profile)DailyProfile.project(profile,layer,uv[idx],uv[idx+1],out,idx);
            const dx=(out[idx]-headPivotX)*aspect,dy=out[idx+1]-headPivotY;
            x=headPivotX+(dx*cosH-dy*sinH)/aspect+headFollowX;
            y=headPivotY+(dx*sinH+dy*cosH)+headFollowY;
          }else{
            [x,y]=rotPoint(x,y,headPivotX,headPivotY,cosH,sinH);
            x += headFollowX - st.faceX * 0.016 * (1 - tip * 0.3);
            y += headFollowY - st.faceY * 0.008;
          }

          {
            const isLeft = x < faceCX;
            const springX = isLeft ? st.s.hairBackLX.x : st.s.hairBackRX.x;
            const wave1 = Math.sin(st.time * (3.4 + st.wind * 2.2) - y * 15.0 + (isLeft ? 0 : 1.1));
            const wave2 = Math.sin(st.time * (5.6 + st.wind * 3.0) - y * 24.0 + x * 6.0);
            const windAmp = (0.004 + st.wind * 0.024) * st.pHair;
            const swayX = springX * 0.036 * st.pHair + (wave1 * 0.72 + wave2 * 0.28) * windAmp;
            const swayY = st.s.hairBackY.x * 0.012 * st.pHair + Math.abs(swayX) * 0.22;

            // Damp the center strip. Fade lateral travel at the two source seams.
            const weight=st.head?(.18+.82*smoothstep(.042,.13,Math.abs(uv[idx]-faceCX))):1;
            x += swayX * tip * weight;
            y += swayY * tip * weight;

            // 局部拉扯：后发长发
            if (hasPull && st.pullPart === 'hair_back') {
              const w = gauss2D(x - st.pullU, y - st.pullV, 0.18, 0.14) * smoothstep(rootY, rootY + 0.12, y);
              x += st.pullX * w;
              y += st.pullY * w;
            }
          }

        } else if (type === 'neck') {
          [x,y]=rotPoint(x,y,bodyPivotX,bodyPivotY,Math.cos(neckAngle),Math.sin(neckAngle));
          const follow=clamp((lm.collarSideY-uv[idx+1])/(lm.collarSideY-lm.neckTop.y),0,1);
          x+=bodyShiftX+st.bodyX*.008+follow*neckDX;
          y+=bodyShiftY-st.breath*.0055+follow*neckDY;
          if(stance){
            stance.at(uv[idx]*1024,uv[idx+1]*1536);
            x+=lerp(stance.dx/1024,stance.neckX,follow);
            y+=lerp(stance.dy/1536,stance.neckY,follow);
          }
        } else if (type === 'body_base') {
          // ★ 纯身体底图层：躯干・四肢・胸口物理（拉扯衣服层时本层完全不受衣服拉扯影响！）★
          const standWeight = cfg.rigidArmor ? 1 : smoothstep(0.96, 0.28, y);
          const torsoWeight = cfg.rigidArmor ? 1 : smoothstep(0.60, 0.20, y);
          [x, y] = rotPoint(x, y, bodyPivotX, bodyPivotY,
            Math.cos(st.bodyZ * 0.45 * standWeight),
            Math.sin(st.bodyZ * 0.45 * standWeight));
          x += bodyShiftX * standWeight;
          y += bodyShiftY * standWeight;
          x += st.bodyX * 0.008 * torsoWeight;

          // 呼吸
          const ribMask = gauss2D(x - lm.chestCenter.x, y - lm.chestCenter.y, 0.14, 0.08);
          y -= st.breath * 0.0055 * torsoWeight;
          if (!cfg.rigidArmor) x += (x - lm.chestCenter.x) * st.breath * 0.028 * ribMask;

          if (cfg.rigidArmor && cfg.rigVersion!==2 && uv[idx+1] < lm.collarRimY && Math.abs(uv[idx]-lm.neckCenterX) < lm.neckHalfW*1.5) {
            const weight=1-smoothstep(lm.chinTip.y-.006,lm.collarRimY,uv[idx+1]);
            const nrx=(uv[idx]-faceCX)/faceRx,nry=(uv[idx+1]-faceCY)/faceRy;
            const depth=Math.exp(-.55*(nrx*nrx+nry*nry))*.34;
            let hx=faceCX+(nrx*cosYaw+depth*sinYaw)*faceRx;
            let hy=faceCY+(nry*cosPitch-depth*sinPitch)*faceRy;
            [hx,hy]=rotPoint(hx,hy,headPivotX,headPivotY,cosH,sinH);
            x=lerp(x,hx+headFollowX,weight);y=lerp(y,hy+headFollowY,weight);
          }

          // 胸口物理 + 胸口部位互动拉扯
          const cL = lm.chestL;
          const cR = lm.chestR;
          const wL = gauss2D(x - cL.x, y - cL.y, cL.rx, cL.ry);
          const wR = gauss2D(x - cR.x, y - cR.y, cR.rx, cR.ry);
          const wChest = clamp(wL + wR, 0, 1.0);
          if (wChest > 0.002 && (st.pChest > 0 || st.pullPart === 'chest')) {
            const pC = st.pChest;
            const dyL = st.s.chestY.x * 0.017 * pC;
            const dyR = st.s.chestRPhase.x * 0.017 * pC;
            const dxC = st.s.chestX.x * 0.015 * pC;
            let localDy = (wL * dyL + wR * dyR) / (wL + wR + 1e-5);
            let localDx = dxC;
            if (hasPull && st.pullPart === 'chest') {
              localDx += st.pullX * 0.85;
              localDy += st.pullY * 0.85;
            }
            x += localDx * wChest;
            y += localDy * wChest;
            const squash = clamp(localDy * 2.8, -0.09, 0.09);
            x += (x - lm.chestCenter.x) * squash * wChest;
          }

          // 躯干拖拽现已通过统一骨架扭转带动全身+颈头同步连动，无需局部扯离脖子！

        } else if (type === 'clothes_drape') {
          // ★ 独立飘逸衣服层（穿在身上时跟随身体骨架，拉出阈值脱离后可自由拖拽，拖回身体恢复穿戴！）★
          const ab = this.clothState.attachBlend;
          const standWeight = smoothstep(0.96, 0.28, y) * ab;
          const torsoWeight = smoothstep(0.60, 0.20, y) * ab;
          if (ab > 0.001) {
            [x, y] = rotPoint(x, y, bodyPivotX, bodyPivotY,
              Math.cos(st.bodyZ * 0.45 * standWeight),
              Math.sin(st.bodyZ * 0.45 * standWeight));
            x += bodyShiftX * standWeight;
            y += bodyShiftY * standWeight - st.breath * 0.005 * torsoWeight;
            x += st.bodyX * 0.008 * torsoWeight;

            // 若外衣包含胸口抹胸/女仆上衣，穿在身上时同步享受胸口软体弹性物理！
            if (cfg.chestOnClothes) {
              const cL = lm.chestL;
              const cR = lm.chestR;
              const wL = gauss2D(x - cL.x, y - cL.y, cL.rx, cL.ry);
              const wR = gauss2D(x - cR.x, y - cR.y, cR.rx, cR.ry);
              const wChest = clamp(wL + wR, 0, 1.0) * ab;
              if (wChest > 0.002 && (st.pChest > 0 || st.pullPart === 'chest')) {
                const pC = st.pChest;
                const dyL = st.s.chestY.x * 0.017 * pC;
                const dyR = st.s.chestRPhase.x * 0.017 * pC;
                const dxC = st.s.chestX.x * 0.015 * pC;
                let localDy = (wL * dyL + wR * dyR) / (wL + wR + 1e-5);
                let localDx = dxC;
                if (hasPull && st.pullPart === 'chest') {
                  localDx += st.pullX * 0.85;
                  localDy += st.pullY * 0.85;
                }
                x += localDx * wChest;
                y += localDy * wChest;
                const squash = clamp(localDy * 2.8, -0.09, 0.09);
                x += (x - lm.chestCenter.x) * squash * wChest;
              }
            }
          }

          if (st.pCloth > 0) {
            const pCl = st.pCloth;
            const windFactor = 0.004 + st.wind * 0.025;

            const slL = lm.sleeveL;
            if (x > slL.x0 && x < slL.x1 && y > slL.y0 && y < slL.y1) {
              const wX = smoothstep(slL.x0, slL.x0 + 0.04, x) * smoothstep(slL.x1, slL.x1 - 0.04, x);
              const wY = smoothstep(slL.y0, slL.y1, y);
              const w = wX * Math.pow(wY, 1.25);
              const wave = Math.sin(st.time * (3.2 + st.wind * 2.0) - y * 14.0 + x * 5.0);
              x += w * (st.s.sleeveLX.x * 0.036 + wave * windFactor) * pCl;
              y += w * Math.cos(st.time * 3.0 - y * 12.0) * windFactor * 0.28 * pCl;
            }

            const slR = lm.sleeveR;
            if (x > slR.x0 && x < slR.x1 && y > slR.y0 && y < slR.y1) {
              const wX = smoothstep(slR.x0, slR.x0 + 0.04, x) * smoothstep(slR.x1, slR.x1 - 0.04, x);
              const wY = smoothstep(slR.y0, slR.y1, y);
              const w = wX * Math.pow(wY, 1.3);
              const wave = Math.sin(st.time * (2.9 + st.wind * 2.1) - y * 12.5 + 1.2);
              const wave2 = Math.sin(st.time * (5.1 + st.wind * 2.8) - y * 20.0);
              x += w * (st.s.sleeveRX.x * 0.042 + (wave * 0.75 + wave2 * 0.25) * windFactor * 1.3) * pCl;
              y += w * Math.abs(st.s.sleeveRX.x) * 0.009 * pCl;
            }

            const sk = lm.skirt;
            if (y > sk.waistY) {
              const down = smoothstep(sk.waistY, sk.hemY, y);
              const hemEase = Math.pow(down, 1.35);
              const skWave1 = Math.sin(st.time * (2.6 + st.wind * 1.9) - y * 9.5 + x * 4.5);
              const skWave2 = Math.sin(st.time * (4.4 + st.wind * 2.5) - y * 16.0 - x * 3.0);
              const dxSk = (st.s.skirtX.x * 0.032 + (skWave1 * 0.7 + skWave2 * 0.3) * windFactor * 1.2) * pCl;
              x += dxSk * hemEase;
              y += Math.sin(st.time * 2.6 - y * 10.0) * windFactor * 0.20 * hemEase * pCl;
            }
          }

          // 未脱离时的局部拉扯变形
          if (!this.clothState.detached && hasPull) {
            if (st.pullPart === 'sleeve_L') {
              const sl = lm.sleeveL;
              const anchorW = smoothstep(sl.y0, sl.y0 + 0.06, y);
              const w = gauss2D(x - st.pullU, y - st.pullV, 0.16, 0.15) * anchorW;
              x += st.pullX * 1.15 * w;
              y += st.pullY * 1.05 * w;
            } else if (st.pullPart === 'sleeve_R') {
              const sl = lm.sleeveR;
              const anchorW = smoothstep(sl.y0, sl.y0 + 0.06, y);
              const w = gauss2D(x - st.pullU, y - st.pullV, 0.18, 0.17) * anchorW;
              x += st.pullX * 1.15 * w;
              y += st.pullY * 1.05 * w;
            } else if (st.pullPart === 'skirt') {
              const anchorW = smoothstep(lm.skirt.waistY - 0.02, lm.skirt.waistY + 0.07, y);
              const w = gauss2D(x - st.pullU, y - st.pullV, 0.22, 0.18) * anchorW;
              x += st.pullX * 1.15 * w;
              y += st.pullY * 1.05 * w;
            }
          }

          // 叠加衣服整体脱离偏移量（未脱离时平滑归零，脱离后自由移动！）
          x += this.clothState.offsetX;
          y += this.clothState.offsetY;

        } else if (type === 'body_clothes') {
          const standWeight = smoothstep(0.96, 0.28, y);
          const torsoWeight = smoothstep(0.60, 0.20, y);
          [x, y] = rotPoint(x, y, bodyPivotX, bodyPivotY,
            Math.cos(st.bodyZ * 0.45 * standWeight),
            Math.sin(st.bodyZ * 0.45 * standWeight));
          x += bodyShiftX * standWeight;
          y += bodyShiftY * standWeight;
          x += st.bodyX * 0.008 * torsoWeight;

          // 呼吸
          const ribMask = gauss2D(x - lm.chestCenter.x, y - lm.chestCenter.y, 0.14, 0.08);
          y -= st.breath * 0.0055 * torsoWeight;
          x += (x - lm.chestCenter.x) * st.breath * 0.028 * ribMask;

          // ★ 胸口物理 + 胸口部位互动拉扯 ★
          const cL = lm.chestL;
          const cR = lm.chestR;
          const wL = gauss2D(x - cL.x, y - cL.y, cL.rx, cL.ry);
          const wR = gauss2D(x - cR.x, y - cR.y, cR.rx, cR.ry);
          const wChest = clamp(wL + wR, 0, 1.0);
          if (wChest > 0.002 && (st.pChest > 0 || st.pullPart === 'chest')) {
            const pC = st.pChest;
            const dyL = st.s.chestY.x * 0.017 * pC;
            const dyR = st.s.chestRPhase.x * 0.017 * pC;
            const dxC = st.s.chestX.x * 0.015 * pC;
            let localDy = (wL * dyL + wR * dyR) / (wL + wR + 1e-5);
            let localDx = dxC;
            if (hasPull && st.pullPart === 'chest') {
              localDx += st.pullX * 0.85;
              localDy += st.pullY * 0.85;
            }
            x += localDx * wChest;
            y += localDy * wChest;
            const squash = clamp(localDy * 2.8, -0.09, 0.09);
            x += (x - lm.chestCenter.x) * squash * wChest;
          }

          // ★ 衣服物理：广袖与裙摆 ★
          if (st.pCloth > 0) {
            const pCl = st.pCloth;
            const windFactor = 0.0035 + st.wind * 0.022;

            const slL = lm.sleeveL;
            if (x > slL.x0 && x < slL.x1 && y > slL.y0 && y < slL.y1) {
              const wX = smoothstep(slL.x0, slL.x0 + 0.05, x) * smoothstep(slL.x1, slL.x1 - 0.05, x);
              const wY = smoothstep(slL.y0, slL.y1, y);
              const w = wX * Math.pow(wY, 1.3);
              const wave = Math.sin(st.time * (3.2 + st.wind * 2.0) - y * 14.0 + x * 5.0);
              x += w * (st.s.sleeveLX.x * 0.032 + wave * windFactor) * pCl;
              y += w * Math.cos(st.time * 3.0 - y * 12.0) * windFactor * 0.25 * pCl;
            }

            const slR = lm.sleeveR;
            if (x > slR.x0 && x < slR.x1 && y > slR.y0 && y < slR.y1) {
              const wX = smoothstep(slR.x0, slR.x0 + 0.05, x) * smoothstep(slR.x1, slR.x1 - 0.04, x);
              const wY = smoothstep(slR.y0, slR.y1, y);
              const w = wX * Math.pow(wY, 1.35);
              const wave = Math.sin(st.time * (2.9 + st.wind * 2.1) - y * 12.5 + 1.2);
              const wave2 = Math.sin(st.time * (5.1 + st.wind * 2.8) - y * 20.0);
              x += w * (st.s.sleeveRX.x * 0.038 + (wave * 0.75 + wave2 * 0.25) * windFactor * 1.25) * pCl;
              y += w * Math.abs(st.s.sleeveRX.x) * 0.008 * pCl;
            }

            const sk = lm.skirt;
            if (y > sk.waistY) {
              const down = smoothstep(sk.waistY, sk.hemY, y);
              const hemEase = Math.pow(down, 1.45);
              const legDist = Math.abs(x - sk.legX);
              const flareGain = 0.32 + 0.95 * smoothstep(0.04, 0.24, legDist);
              const skWave1 = Math.sin(st.time * (2.6 + st.wind * 1.9) - y * 9.5 + x * 4.5);
              const skWave2 = Math.sin(st.time * (4.4 + st.wind * 2.5) - y * 16.0 - x * 3.0);
              const dxSk = (st.s.skirtX.x * 0.028 + (skWave1 * 0.7 + skWave2 * 0.3) * windFactor * 1.15) * pCl;
              x += dxSk * hemEase * flareGain;
              y += Math.sin(st.time * 2.6 - y * 10.0) * windFactor * 0.18 * hemEase * flareGain * pCl;
            }
          }

          // ★ 衣服局部拖拽拉扯反应（左袖 / 右袖 / 裙摆 / 躯干）★
          if (hasPull) {
            if (st.pullPart === 'sleeve_L') {
              const sl = lm.sleeveL;
              const anchorW = smoothstep(sl.y0, sl.y0 + 0.09, y);
              const w = gauss2D(x - st.pullU, y - st.pullV, 0.14, 0.12) * anchorW;
              x += st.pullX * w;
              y += st.pullY * w;
            } else if (st.pullPart === 'sleeve_R') {
              const sl = lm.sleeveR;
              const anchorW = smoothstep(sl.y0, sl.y0 + 0.09, y);
              const w = gauss2D(x - st.pullU, y - st.pullV, 0.16, 0.15) * anchorW;
              x += st.pullX * w;
              y += st.pullY * w;
            } else if (st.pullPart === 'skirt') {
              const anchorW = smoothstep(lm.skirt.waistY, lm.skirt.waistY + 0.10, y);
              const w = gauss2D(x - st.pullU, y - st.pullV, 0.20, 0.16) * anchorW;
              x += st.pullX * w;
              y += st.pullY * w;
            } else if (st.pullPart === 'torso') {
              const w = gauss2D(x - st.pullU, y - st.pullV, 0.15, 0.12) * smoothstep(0.95, 0.25, y);
              x += st.pullX * 0.55 * w;
              y += st.pullY * 0.55 * w;
            }
          }

        } else {
          // ===================================================
          // 头部及五官、前发图层
          // ===================================================

          // 1) 在投影之前处理眼睑、注视、眉形和口型。
          if(softLids&&(type==='eye_sclera'||type==='eye_lash'||type==='eye_closed')){
            y=DailyPortrait.lidY(type,eye,x,y,open,st.smile,st.gazeY);
          }else if(type==='eye_sclera'||type==='eye_lash'){
            const arch=clamp((x-eye.x)/eye.rx,-1,1);
            const lidY=eye.y+eye.ry*(.49-.26*arch*arch);
            const aperture=type==='eye_lash' ? .18+.82*open : open*smoothstep(.055,.16,open);
            y=lerp(lidY,y,aperture);
            if(type==='eye_lash')y+=eye.ry*.18*(1-open);
          }else if(type==='eye_iris'){
            const far=(side==='L'?-1:1)*st.faceX;
            const travel=softLids?1-.28*smoothstep(.16,.95,far):1;
            x+=st.gazeX*eye.rx*.245*travel;
            y-=st.gazeY*eye.ry*.19;
          }else if (type === 'eye_open_L' || type === 'eye_open_R') {
            const eye = type === 'eye_open_L' ? lm.eyeL : lm.eyeR;
            const openVal = type === 'eye_open_L' ? st.eyeL : st.eyeR;
            const dy = y - eye.y;
            const scaleY = lerp(0.14, 1.0, openVal);
            y = eye.y + eye.ry * 0.22 + (dy - eye.ry * 0.22) * scaleY;
            // 温和的瞳孔视线偏移（严格收敛在眼眶内部，不扯坏外眼角）
            const irisW = gauss2D(x - eye.x, y - eye.y, eye.rx * 0.65, eye.ry * 0.70);
            x += st.gazeX * eye.rx * 0.24 * irisW;
            y -= st.gazeY * eye.ry * 0.22 * irisW;
          } else if (type === 'eye_closed_L' || type === 'eye_closed_R') {
            const openVal = type === 'eye_closed_L' ? st.eyeL : st.eyeR;
            y += (1 - openVal) * 0.0020;
          } else if (type === 'eyebrows') {
            const isLeft = side ? side==='L' : x < faceCX;
            const browCenter = isLeft ? lm.browL : lm.browR;
            const dx = x - browCenter.x;
            y -= st.brow * 0.0052;
            const tilt = (isLeft ? 1 : -1) * st.brow * -0.15;
            y += dx * tilt;
            if(side){
              const d=dx/eye.rx;
              y-=eye.ry*(.45*(st['browLift'+side]||0)
                 +.34*d*(isLeft?1:-1)*(st['browTilt'+side]||0)
                 +.32*(1-d*d)*(st['browArch'+side]||0));
            }
          } else if (type === 'mouth_closed' && st.smile) {
            if(softLids){
              DailyPortrait.articulate(out,idx,lm.mouth,x,y,st);
              x=out[idx];y=out[idx+1];
            }else y-=st.smile*.006*((x-lm.mouth.x)/.027)**2;
          } else if (type === 'mouth_open') {
            const m = lm.mouth;
            const lips=st.lips;
            if(lips){
              const frame=cfg.speechRig[lips.selected];
              const t=(x-frame[0])/frame[2];
              const arch=Math.min(1,t*t);
              const q=(y-frame[1]+arch*frame[4])/frame[3];
              x=lips.x+t*lips.rx*lips.width;
              // Upper lip stays pinned relative to the nose. Lower lip,
              // tongue and chin open below it using the recorded envelope.
              const pivot=(1-lips.height)*lips.ry*.23;
              y=m.y+((lips.y-m.y)+q*lips.ry-arch*lips.bend)*lips.height
                +st.jawOpen*.00125-pivot*st.lipOpen+.00093*st.jawOpen*smoothstep(-.5,.89,q);
            }else{
              const openS = lerp(0.28, 1.12, st.mouth);
              y = m.y + (y - m.y) * openS;
              if(softLids)y+=st.jawOpen*.0018*smoothstep(-.009,.008,y-m.y);
              x = m.x + (x - m.x) * lerp(0.88, 1.04, st.mouth);
            }
            if(softLids){
              DailyPortrait.articulate(out,idx,m,x,y,st);
              x=out[idx];y=out[idx+1];
            }else if(st.smile)y-=st.smile*.004*((x-m.x)/.027)**2;
          } else if (type === 'front_hair') {
            // 发根锁定在头骨上，发梢随物理弹簧运动。
            const pH = st.pHair;
            if (pH > 0) {
              // 顶部呆毛：仅尖端微弹（根部 y >= ahogeMaxY 锁死为 0）
              if (!layer.noAhoge && y < lm.ahogeMaxY) {
                const ahW = Math.pow(smoothstep(lm.ahogeMaxY, lm.ahogeMinY, y), 1.4);
                x += clamp(st.s.hairAhoge.x * 0.008 * pH, -0.009, 0.009) * ahW;
                y += clamp(Math.abs(st.s.hairAhoge.x) * 0.0025 * pH, 0, 0.004) * ahW;
              }
              // 发根下方的羽化区域过渡到自由摆动的发梢。
              const lockY = (layer.rootY ?? lm.bangsRootY) + 0.048;
              const tipW = Math.pow(smoothstep(lockY, lockY + 0.075, y), 1.6);
              const windFlutter = Math.sin(st.time * (4.2 + st.wind * 2.6) - y * 26.0 + x * 14.0)
                                * (0.0009 + st.wind * 0.0042) * pH;
              const lateral=layer.side&&st.head;
              const spring=lateral?st.s['side'+layer.side]:st.s.hairFrontX;
              const bangDX = clamp(spring.x*(lateral ? .025 : .0055)*pH+windFlutter,-.012,.012);
              const bangDY = clamp(st.s.hairFrontY.x * 0.0025 * pH, -0.0035, 0.0035);

              // 可选：发饰流苏末端轻摆（仅配置了 tassel 的角色启用）
              let tasselDX = 0;
              let tasselTip = 0;
              if (lm.tassel) {
                tasselTip = smoothstep(0.132, 0.188, y) * gauss2D(x - lm.tassel.x, y - 0.165, 0.032, 0.035);
                tasselDX = clamp((st.s.hairFrontX.x * 0.009 + windFlutter * 1.4) * pH, -0.011, 0.011);
              }

              x += bangDX * tipW + tasselDX * tasselTip;
              y += bangDY * tipW;
            }
            // 触摸只驱动发梢。
            if (hasPull && st.pullPart === 'head') {
              const tipMask = smoothstep(lm.bangsRootY + 0.042, lm.bangsRootY + 0.11, y);
              const w = gauss2D(x - st.pullU, y - st.pullV, 0.11, 0.09) * tipMask;
              x += clamp(st.pullX * 0.28, -0.007, 0.007) * w;
              y += clamp(st.pullY * 0.22, -0.005, 0.005) * w;
            }
          }

          const touch=st.contact;
          if(st.head && touch && !this.hairRig && layer.id===touch.layerId && type==='front_hair'){
            const weight=touch.weight*gauss2D(x-touch.u,y-touch.v,.07,.075);
            x+=clamp(touch.dx,-.035,.035)*weight;
            y+=(.003+clamp(touch.dy,-.016,.016))*weight;
          }
          if (st.head) {
            HeadRig.project(layer.binding,st.head,i,x,y,out,idx);
            if(profile)DailyProfile.project(profile,layer,x,y,out,idx);
            x=out[idx];y=out[idx+1];
          } else {
            const rx = (x - faceCX) / faceRx, ry = (y - faceCY) / faceRy;
            const dome = Math.exp(-0.55 * (rx*rx+ry*ry));
            const zLocal = dome * 0.34 + surfaceZ * Math.max(dome, 0.25);
            x = faceCX + (rx*cosYaw+zLocal*sinYaw)*faceRx;
            y = faceCY + (ry*cosPitch-zLocal*sinPitch)*faceRy;
          }

          // 3) 头部 Z 倾斜（绕颈部-下巴枢轴）+ 跟随身体重心与呼吸
          const hx=(x-headPivotX)*aspect,hy=y-headPivotY;
          x=headPivotX+(hx*cosH-hy*sinH)/aspect+headFollowX;
          y=headPivotY+(hx*sinH+hy*cosH)+headFollowY;
        }

        out[idx] = x;
        out[idx + 1] = y;
        if(material){
          this.garmentRig.deform(layer,st,i,uv[idx],uv[idx+1],out,idx);
          x=out[idx];y=out[idx+1];
        }
        minU=Math.min(minU,x);maxU=Math.max(maxU,x);
        minV=Math.min(minV,y);maxV=Math.max(maxV,y);
      }
      const bounds=layer.bounds ||= new Float32Array(4);
      bounds[0]=minU;bounds[1]=minV;bounds[2]=maxU;bounds[3]=maxV;

      this.stage?.pressure?.apply(layer);
      this.gl.bindBuffer(this.gl.ARRAY_BUFFER, mesh.posBuf);
      this.gl.bufferSubData(this.gl.ARRAY_BUFFER, 0, out);
    }

    // =========================================================
    // 7. 渲染循环
    // =========================================================
    usePass(pass){
      this.gl.useProgram(pass.program);
      this.uniforms=pass.u;
      // Mask values belong to a program. After a switch explicitly reset
      // any inactive binding on the next surface in this pass.
      this.viewsBound=this.eyePlaneBound=this.sweepBound=this.boundTurnMask=this.clothBound=true;
    }

    bindSurface(layer){
      let pass=this.standardPass;
      if(this.fastPortrait&&!layer.mix&&!layer.procedural){
        const type=layer.deformType;
        if(type==='front_hair'||type==='back_hair')pass=this.hairPass;
        else if(type==='head_base')pass=this.facePass;
        else if(type==='neck'||type==='body_base'||(type==='stage'&&layer.slot!=='wisp'&&!layer.thread))
          pass=this.bodyPass;
      }
      if(this.uniforms!==pass.u)this.usePass(pass);
      const gl=this.gl, u=this.uniforms;
      DailyLight.surface(this,layer);
      DailyProfile.bind(this,layer);
      gl.uniform1f(u.maskThreshold,layer.deformType==='eye_sclera' ? .15 : 0);
      const r=layer.cropped?layer.bbox:null;
      if(layer.flipProfile)gl.uniform4f(u.textureRect,1,0,-1,1);
      else if(r)gl.uniform4f(u.textureRect,r[0],r[1],r[2]-r[0],r[3]-r[1]);
      else gl.uniform4f(u.textureRect,0,0,1,1);
      gl.uniform1f(u.opacity,layer.opacity);
      gl.uniform1f(u.sheen,this.rigOptions.shadows?(layer.sheen||0):0);
      if(layer.pressure){
        gl.uniform4fv(u.pressure,layer.pressure);
        const skin=layer.deformType==='head_base'||layer.part?.startsWith('base_');
        gl.uniform1f(u.skinContact,skin?1:0);
      }
      else gl.uniform4f(u.pressure,0,0,0,0);
      const clip=layer.clipUV;
      if(clip)gl.uniform4f(u.clipUV,clip[0],clip[1],clip[2],clip[3]);
      else gl.uniform4f(u.clipUV,0,0,1,1);
      gl.bindTexture(gl.TEXTURE_2D,layer.texture);
      gl.bindVertexArray(layer.mesh.vao);
      if(pass===this.standardPass)window.DailyForms?.bind(gl,u,layer);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,layer.mesh.triEbo);
    }

    castShadow(layer,gate,dx,dy,strength){
      const gl=this.gl, u=this.uniforms;
      gl.enable(gl.STENCIL_TEST);
      gl.stencilMask(0);
      gl.stencilFunc(gl.NOTEQUAL,0,gate);
      gl.uniform2f(u.cast,dx,dy);
      gl.uniform1f(u.shadow,strength*(layer.profile||layer.deformType==='head_base'||layer.deformType==='front_hair'?layer.opacity:1));
      gl.blendFuncSeparate(gl.ZERO,gl.ONE_MINUS_SRC_COLOR,gl.ZERO,gl.ONE);
      gl.drawElements(gl.TRIANGLES,layer.mesh.triCount,gl.UNSIGNED_INT,0);
      gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform2f(u.cast,0,0);
      gl.uniform1f(u.shadow,0);
    }

    stencil(layer,faceBit,bodyBit,hairBit,temple=false){
      // A fingertip moving behind the temple has a second paint pass.
      // Restrict it to actual occluders. Painting the same translucent
      // sleeve edge twice against the room would leave a dark rim.
      const gl=this.gl;
      if(hairBit&&temple){
        gl.enable(gl.STENCIL_TEST);
        gl.stencilMask(0);
        gl.stencilFunc(gl.NOTEQUAL,0,faceBit|hairBit);
        gl.stencilOp(gl.KEEP,gl.KEEP,gl.KEEP);
      }else if(hairBit&&(layer.deformType==='front_hair'||layer.slot==='wisp')){
        gl.enable(gl.STENCIL_TEST);
        gl.stencilMask(hairBit);
        gl.stencilFunc(gl.ALWAYS,hairBit,0);
        gl.stencilOp(gl.KEEP,gl.KEEP,gl.REPLACE);
      }else HeadRig.stencil(gl,layer,faceBit,bodyBit);
    }

    render(st) {
      const gl = this.gl;
      if(this.graphicsPaused||gl.isContextLost())return;
      gl.clearColor(0, 0, 0, 0);
      gl.stencilMask(0xff);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
      if (!this.currentChar || this.layers.length === 0) return;

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      const res = [this.canvas.width, this.canvas.height];
      const charAspect = [this.currentChar.aspect, 1.0];
      const offX = this.cam.x + this.charPos.x + (this.stage?.shift[0]||0)*this.cam.zoom/1536;
      const offY = this.cam.y + this.charPos.y - (this.stage?.shift[1]||0)*this.cam.zoom/1536;

      gl.activeTexture(gl.TEXTURE0);
      const masks = this.hasStencil && this.currentChar.rigVersion===2;
      const bodyBit=masks && this.stencilBits>=5 && this.currentChar.garmentRig &&
        this.rigOptions.shadows && this.rigOptions.contactShadows ? 16 : 0;
      const face=masks && this.layers.find(l=>l.visible && l.id==='head_base');
      const faceBit=face?1:0;
      this.fastPortrait=!!(this.hairPass&&this.stage?.daily&&this.stage.performance?.detail!==false);
      const passes=this.fastPortrait?[this.facePass,this.hairPass,this.bodyPass,this.standardPass]:[this.standardPass];
      for(const pass of passes){
        this.usePass(pass);
        const u=pass.u;
        gl.uniform2fv(u.resolution,res);
        gl.uniform2f(u.camOffset,offX,offY);
        gl.uniform1f(u.camZoom,this.cam.zoom);
        gl.uniform2fv(u.charAspect,charAspect);
        if(this.currentChar.headRig){
          const {faceCenter,faceRx}=this.currentChar.landmarks;
          gl.uniform4f(u.faceFrame,faceCenter.x,faceCenter.y,faceRx,faceRx*this.currentChar.aspect);
        }
        DailyLight.frame(this,st);
      }
      this.fastPortrait&&=this.usePortrait;

      if (this.currentChar.headRig) {
        st.head ||= HeadRig.pose(this.currentChar,st,this.rigOptions);
        if(!this.rigOptions.hair)st.pHair=0;
        if(!this.rigOptions.gaze)st.gazeX=st.gazeY=0;
      }
      st.sidePose=st.profile&&this.stage?.daily?DailyProfile.pose(this.stage,st):null;
      this.profilePose=st.sidePose;
      this.profileSweep=st.sidePose?.sweep;
      this.profileAmount=st.sidePose?.t||0;
      const order=this.stage?this.stage.order(this.layers):this.layers;
      const drawList=this.stage?.paintPasses&&order===this.stage.drawList?this.stage.paintPasses:order;
      // All sides of a morph are needed before deforming the dominant mesh.
      // Finish allocation before binding any texture units for the draw.
      if(this.stage?.daily)DailyForms.prepareStep(this.stage);
      if(this.stage)for(const layer of drawList){
        if(layer.originalLayer)continue;
        layer.prepare?.();
        layer.mix?.b?.prepare?.();
        layer.mix?.c?.prepare?.();
      }
      // Deform in model space for hit testing even when an attachment is
      // offscreen. Skip its upload and draw if it lies beyond the frustum.
      if(this.stage){
        const a=res[0]/res[1]*.5,iz=1/this.cam.zoom;
        const clip=this.stage.clip||=new Float32Array(4);
        clip[0]=.5+(-a-offX)*iz/charAspect[0]-.005;
        clip[2]=.5+( a-offX)*iz/charAspect[0]+.005;
        clip[1]=.5+(-.5+offY)*iz-.005;
        clip[3]=.5+(.5+offY)*iz+.005;
      }
      // Shadow casters and the parents of loose strands are projected
      // ahead of their paint pass. A new frame always starts empty.
      const prepared=new Set();
      let sewn=null;
      let hairBit=0;
      for (const layer of drawList) {
        if(layer===this.stage?.templeBarrier&&this.stencilBits>=6)hairBit=32;
        if (!layer.visible) continue;
        if(layer.originalLayer){
          const l=layer.originalLayer;
          if(l.outside||l.opacity<.005)continue;
          this.bindSurface(l);
          gl.uniform4fv(this.uniforms.depthCut,layer.depthCut);
          if(masks)this.stencil(l,faceBit,bodyBit,hairBit,Math.abs(layer.depthCut[2])>2);
          gl.drawElements(gl.TRIANGLES,l.mesh.triCount,gl.UNSIGNED_INT,0);
          gl.uniform4f(this.uniforms.depthCut,0,0,0,0);
          continue;
        }
        if(layer.slot==='wisp'&&!prepared.has(layer.parentId)){
          this.deformLayer(this.layers.find(l=>l.id===layer.parentId),st);
          prepared.add(layer.parentId);
        }
        if(layer.sewn && !this.stage.pressure?.active){
          this.deformGarment(layer,st,sewn);
          sewn=layer;
        }else if(!prepared.has(layer.id))this.deformLayer(layer,st);
        if(st.contact?.layerId===layer.id&&!st.contact.local)st.contact.attach(layer.mesh);
        if(layer.opacity<.005||layer.outside)continue;
        this.bindSurface(layer);
        if(faceBit && this.rigOptions.shadows && (layer.id==='front_hair'||layer.id==='profile_cap')){
          const lit=this.usePortrait?this.keyShadow:0;
          this.castShadow(layer,faceBit,lit-.003*st.faceX,this.usePortrait?.0044:.0037,this.usePortrait?.19:.15);
        }
        if(bodyBit){
          // Cast onto already-painted receivers only. Unpainted background
          // stays transparent and the silhouette of a moving lock is reused.
          const lock=layer.deformType==='front_hair' && layer.side&&(!layer.profile||layer.profile==='lock');
          const plate=layer.material==='shoulder';
          const lash=layer.deformType==='eye_lash';
          if(lock || plate || lash){
            const gate=lash?(layer.side==='L'?2:4):plate?bodyBit:bodyBit|8|faceBit;
            const lift=lock?Math.min(1,Math.abs(this.hairRig?.chains[layer.id]?.pullX||0)*45):0;
            const dx=lash ? .0005 : plate ? .0017+this.keyShadow*.8 : .0026+.0018*st.faceX+this.keyShadow;
            const dy=lash ? .0021 : plate ? .0025 : .0041+.0026*lift;
            const strength=lash ? .115*layer.opacity : plate ? .18 : .18-.045*lift;
            this.castShadow(layer,gate,dx,dy,strength);
          }
        }
        if(masks)this.stencil(layer,faceBit,bodyBit,hairBit);
        const litFace=layer.id==='head_base' && st.head && this.rigOptions.shadows;
        if(litFace)gl.uniform2f(this.uniforms.faceLight,st.faceX,Math.max(0,st.faceY));
        gl.drawElements(gl.TRIANGLES, layer.mesh.triCount, gl.UNSIGNED_INT, 0);
        if(litFace)gl.uniform2f(this.uniforms.faceLight,0,0);
        // Shade the neck *before* the collar is composited. A binary stencil
        // cut at the partially covered collar edge used to leave a dotted rim.
        // Reuse this projected mesh for the regular face draw, in layer order.
        if(layer.deformType==='neck' && face && st.head && this.stencilBits>=4 && this.rigOptions.shadows){
          this.deformLayer(face,st);
          prepared.add(face.id);
          this.bindSurface(face);
          if(face.opacity>.005)this.castShadow(face,8,-.005*st.faceX+this.keyShadow,.006+.005*st.head.strength,.21+.09*st.head.strength);
          if(st.sidePose?.skin>0){
            const cheek=this.stage.byId.profile_cheek;
            this.deformLayer(cheek,st);
            prepared.add(cheek.id);
            this.bindSurface(cheek);
            this.castShadow(cheek,8,-.004*st.faceX+this.keyShadow,.010,.26);
          }
        }
      }

      if(this.uniforms!==this.standardPass.u)this.usePass(this.standardPass);
      gl.disable(gl.STENCIL_TEST);
      gl.stencilMask(0xff);
      if (this.toggles.showMesh) {
        gl.useProgram(this.wireProg);
        gl.uniform2fv(gl.getUniformLocation(this.wireProg, 'u_resolution'), res);
        gl.uniform2f(gl.getUniformLocation(this.wireProg, 'u_camOffset'), offX, offY);
        gl.uniform1f(gl.getUniformLocation(this.wireProg, 'u_camZoom'), this.cam.zoom);
        gl.uniform2fv(gl.getUniformLocation(this.wireProg, 'u_charAspect'), charAspect);
        const locWireColor = gl.getUniformLocation(this.wireProg, 'u_wireColor');

        for (let i = 0; i < drawList.length; i++) {
          const layer = drawList[i];
          if (!layer.visible || layer.outside || layer.opacity < 0.05 || layer.procedural) continue;
          const isPink = i % 2 === 0;
          gl.uniform4f(locWireColor, isPink ? 0.96 : 0.45, isPink ? 0.42 : 0.88, isPink ? 0.65 : 1.0, 0.36);
          gl.bindVertexArray(layer.mesh.vao);
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, layer.mesh.wireEbo);
          gl.drawElements(gl.LINES, layer.mesh.wireCount, gl.UNSIGNED_INT, 0);
        }
      }

      gl.bindVertexArray(null);
      if(this.stage?.daily)window.DailyGround?.frame(this,st);
      if(this.rigOptions.inspect||this.inspector||this.stage?.showJoints)inspectRig(this,st);
    }

    loop(now) {
      if(this.graphicsPaused||this.gl.isContextLost()){
        requestAnimationFrame(t=>this.loop(t));
        return;
      }
      const rawDt=Math.max(0,(now-this.lastFrameTime)/1000);
      const dt=Math.min(rawDt,.05);
      if(rawDt>.24){
        this.bodyMotion.vx=this.bodyMotion.vy=0;
        this.bodyMotion.coast=null;
        // A slow first frame or switching tabs should discharge springs
        // without losing a reaction that the user just started.
        this.stage?.performance?.settle();
        this.hairRig?.reset();
        this.garmentRig?.reset();
        Object.values(this.springs).forEach(s=>s.reset());
        Object.assign(this.prevState,{faceX:this.params.faceX,faceY:this.params.faceY,
          faceZ:this.params.faceZ,bodyX:this.params.bodyX,bodyZ:this.params.bodyZ,
          charX:this.charPos.x,charY:this.charPos.y});
      }
      this.lastFrameTime = now;

      this.fpsAccum += rawDt;
      this.fpsFrames++;
      if (this.fpsAccum >= 0.4) {
        const fps = Math.round(this.fpsFrames / this.fpsAccum);
        document.getElementById('fps-display').textContent = `${fps} FPS`;
        this.fpsAccum = 0;
        this.fpsFrames = 0;
      }

      // Keep body, wrist and foot targets on the same integration clock
      // across a missed frame. Present just once. A tab resume still uses
      // the bounded dt above and cannot fast-forward an entire gesture.
      const steps=this.stage?.daily?Math.max(1,Math.ceil(dt/.020)):1;
      this.tickSpeech?.();
      let st;
      for(let i=0;i<steps;i++)st=this.updateSimulation(dt/steps);
      this.render(st);
      this.onRoomFrame?.();
      if(this.stage?.performance){
        DailyPanel.finished();
        if(this.stage.performance.labels)DailyPanel.trace(this,st);
      }
      const stance=this.stage?.stance;
      this.canvas.dataset.pose=JSON.stringify({
        faceX:this.params.faceX,faceY:this.params.faceY,faceZ:this.params.faceZ,
        bodyX:this.params.bodyX,bodyZ:this.params.bodyZ,facing:stance?.aim,
        torsoYaw:(stance?.chest||0)*180/Math.PI,hipYaw:(stance?.hip||0)*180/Math.PI,
        mouth:st.mouth,eyeL:st.eyeL,eyeR:st.eyeR,brow:st.brow,blush:st.blush,
        motion:this.stage?.action?.name||this.motion.name||this.conversationGesture?.name||null,
        character:this.currentChar?.id,conversation:this.conversation?.state||null,
        emotion:this.conversation?.emotion||null,audioTime:this.voice?.currentTime||0,
        audioPlaying:Boolean(this.voice&&!this.voice.paused&&!this.voice.ended)
      });

      requestAnimationFrame((t) => this.loop(t));
    }
  }

  function startViewer(){
    const viewer=new Live2DViewer();
    if(!viewer.gl){
      // A failed GPU process can make WebGL temporarily unavailable.
      // Do not publish an incomplete viewer to the drawer and chat.
      const overlay=document.getElementById('loading-overlay');
      const text=document.getElementById('loading-text');
      const spinner=overlay.querySelector('.spinner');
      spinner.hidden=true;
      text.textContent='暂时无法启动 WebGL 2。请检查浏览器的图形加速设置，或重启浏览器后再试。';
      const retry=document.createElement('button');
      retry.type='button';retry.className='pill-btn';retry.textContent='重试加载角色';
      retry.onclick=()=>{
        retry.remove();spinner.hidden=false;
        startViewer();
      };
      overlay.append(retry);
      return;
    }
    window.__viewer=window.avatar=viewer;
    window.dispatchEvent(new Event('avatar-ready'));
  }
  window.addEventListener('DOMContentLoaded',startViewer,{once:true});
})();
