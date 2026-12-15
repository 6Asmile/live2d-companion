// Local surface coordinates are measured in horizontal head radii, including Y.
// Keep the original UV so a neutral pose is an identity transform.
(() => {
  'use strict';
  const sat = t => Math.min(1,Math.max(0,t));
  const ease = (a,b,t) => { const s=sat((t-a)/(b-a)); return s*s*(3-2*s); };
  const bell = (x,y) => Math.exp(-.5*(x*x+y*y));
  const defaults = {cheek:1,chin:1,eye:1};

  function bind(cfg,layer) {
    const {landmarks:m,aspect}=cfg, r=m.faceRx, h=r*aspect;
    const {baseUV:uv,vertCount:n}=layer.mesh, type=layer.deformType;
    const front=type==='front_hair', side=front&&layer.id!=='front_hair';
    const back=type==='back_hair';
    const isEye=type.startsWith('eye_')||type==='eyebrows';
    const lip=type.startsWith('mouth_');
    // Use a shared centre for the three vowel drawings and the closed lip.
    // A per-vertex lift would pry the two lips apart on upward glances.
    const lipHeight=lip?(m.mouth.y-m.faceCenter.y)/h:0;
    const surface=new Float32Array(n*6);
    // Static weights in rest UV. Only short per-vertex blends are needed
    // while dragging, including for the temporary neck attachment sample.
    const seat=new Float32Array(n);
    const locks=front?{temple:new Float32Array(n),sweep:new Float32Array(n)}:null;
    const skin=front||back||isEye||lip?null:{
      jawBand:new Float32Array(n),jawArc:new Float32Array(n),ear:new Float32Array(n),edge:new Float32Array(n),
      nose:new Float32Array(n),tip:new Float32Array(n),mandible:new Float32Array(n)
    };
    const nose=m.noseTip||{x:m.faceCenter.x,y:m.faceCenter.y+.36*h};
    for(let i=0;i<n;i++){
      const u=uv[2*i],v=uv[2*i+1],j=6*i;
      const x=(u-m.faceCenter.x)/r, y=(v-m.faceCenter.y)/h, ax=Math.abs(x);
      const a=layer.side || (x<0?'L':'R');
      let z,curve=0,foreshorten=1,sideWeight=0;
      const mask=front||back ? ease(-1.45,-.34,y)*(1-ease(.3,1.8,y)) : 1;
      seat[i]=mask*(.33+.155*ease(.31,1.02,lip?lipHeight:y));
      if(front){
        locks.temple[i]=ease(-.3,.34,y)*(1-ease(.55,1.82,y));
        locks.sweep[i]=ease(.22,.62,ax)*(1-ease(.66,1.48,ax))
                       *ease(-.61,.22,y)*(1-ease(.51,2.15,y));
      }
      if(front||back){
        // Crown, bangs, side locks and the occipital curtain share a root.
        const crown=ease(-.42,-1.59,y);
        const end=side?ease(.45,3.3,y):back?ease(-.6,1.4,y):0;
        z=back ? -.18*(1-end) : side ? (.32-.21*ease(.53,1.05,ax))*(1-end)
          : .87-.74*ease(.05,1.22,ax);
        const seam=side?ease(.42,2.4,y):1;
        if(side) z=z*seam+(1-seam)*(.87-.74*ease(.05,1.22,ax));
        z=z*(1-crown)+.045*crown;
        if(back) z+=(.87-.74*ease(.05,1.22,ax)+.18)*(1-crown)*ease(-.35,-1.3,y);
        foreshorten=(1-crown)*(1-end)*(back ? .05 : .36-.22*(side?seam:0));
        sideWeight=(back?0:Math.max(side?seam:0,ease(.56,1.04,ax)))*(1-end)*(1-crown);
      }else if(isEye){
        // Affine tangent through both corners. The far eye is foreshortened
        // around its own center; do not stretch one side of the iris.
        const inner=m['eyeInner'+a],outer=m['eyeOuter'+a];
        const mid=inner&&outer?(inner.x+outer.x)/2:m['eye'+a].x;
        const cx=(mid-m.faceCenter.x)/r;
        const dx=(u-mid)/r;
        z=.745-.46*cx*cx-.048+(type==='eyebrows' ? .014 : 0);
        curve=-Math.sign(cx)*dx;
        foreshorten=1;
      }else if(lip){
        const dx=(u-m.mouth.x)/r;
        z=.748-.54*dx*dx;
      }else{
        // Smooth ellipsoid approximation with broad falloff at the silhouette.
        const d=.68*x*x+.27*y*y;
        const skull=.78*(d<.65 ? Math.sqrt(1-d) : Math.sqrt(.35)-.66*(d-.65));
        const ridge=bell((u-nose.x)/(.16*r),(v-nose.y+.15*h)/(.29*h));
        const tip=bell((u-nose.x)/(.16*r),(v-nose.y)/(.13*h));
        const sockets=bell((ax-.42)/.24,y/.16);
        const cheek=bell((ax-.5)/.31,(y-.39)/.29);
        const jaw=ease(.5,1.02,y);
        z=skull+.096*ridge+.088*tip-.038*sockets+.025*cheek-.13*jaw;
        // Separate cheek, ear and mandibular turn keys fade out at neutral.
        curve=(1-jaw)*ease(.38,.98,ax);
        foreshorten=1-.85*curve;
        sideWeight=jaw;
        // The side of the jaw starts *above* the bottom of the ear.
        // A common continuous profile avoids a second corner where the
        // cheek bulge, ear and chin used to pull in different directions.
        // Keep the nose and the cheek pads on the original skull surface.
        skin.jawBand[i]=ease(.22,.78,y)*(1-ease(.75,1.02,ax))*(1-tip);
        skin.jawArc[i]=.532-.44*ax*ax-.074*ax**4;
        skin.edge[i]=ease(.16,.69,ax)*(1-ease(.46,1.02,y));
        skin.ear[i]=Math.max(0,ax-.65)*(1-ease(.41,1.08,y));
        skin.nose[i]=bell((u-nose.x)/(.21*r),(v-nose.y)/(.22*h));
        skin.tip[i]=ease(.83,1.05,y);
        // Rotate the mandible about the ear. The nose and cheekbones stay
        // attached to the skull, and the neck keeps its own attachment.
        if(type==='head_base')skin.mandible[i]=ease(.47,.97,y)*(1-ease(.24,.80,ax));
      }
      surface[j]=x;surface[j+1]=y;surface[j+2]=z;
      surface[j+3]=curve;surface[j+4]=foreshorten;surface[j+5]=sideWeight;
    }
    return {surface,r,h,centerY:m.faceCenter.y,isEye,front,back,lip,side,seat,locks,skin};
  }

  function pose(cfg,st,options={}) {
    const yaw=st.faceX*cfg.headYawGain, pitch=st.faceY*cfg.headPitchGain;
    const dir=st.faceX<0?'left':'right';
    // Pitch about the base of the skull. At positive pitch the lower jaw
    // rolls towards the viewer, while the eyes climb relative to the ears.
    const sy=Math.sin(pitch),up=Math.max(0,sy);
    const jaw=options.speech===false ? 0 : (st.jawOpen||0)*(cfg.speechRig?.jaw||0);
    return {jaw,sx:Math.sin(yaw),cx:Math.cos(yaw),sy,cy:Math.cos(pitch),up,
      keys:options.keys!==false,parallax:options.parallax!==false,
      key:cfg.headRig?.[dir]||defaults, strength:Math.abs(st.faceX),dir:Math.sign(st.faceX)};
  }

  function project(binding,p,i,u,v,out,k) {
    const {surface:w,r,h,isEye,front,back,lip,locks,skin}=binding, j=i*6;
    const x=w[j], y=w[j+1], z=w[j+2], curve=w[j+3], foreshorten=w[j+4], region=w[j+5];
    if(!p.parallax && (front||back)){out[k]=u;out[k+1]=v;return;}
    const far=x*p.dir>0;
    let dx=x*(p.cx-1)*foreshorten + z*p.sx;
    // Pitch scales the *current* aperture. Scaling a full-height eye in
    // rest space after its lids have met subtracts more than its remaining
    // height, inverting the sclera for one frame during a pitched blink.
    const localY=isEye||lip ? (v-binding.centerY)/h : y;
    let dy=localY*(p.cy-1)*.45 - (z*p.cx-x*p.sx*.22)*p.sy;
    if(isEye&&p.keys){
      dx+=curve*p.sx*(far ? .40 : .21)*p.key.eye;
      dy+=p.strength*(far ? .014 : -.006)-p.up*.12;
      dx-=p.sx*(far ? .014 : .056);
    }else if(front||back){
      dx+=region*p.sx*(far ? .16 : -.22);
      if(p.keys&&front){
        // Wrap the far lock around the receding temple and uncover the
        // near ear. Fade out before the long strands meet the shoulders.
        dx-=region*p.sx*(far ? .211 : .148)*locks.temple[i];
        if(!far)dx-=p.sx*.39*locks.sweep[i];
      }
      dy*=1-.83*ease(.1,2,y);
    }else if(skin&&p.keys){
      const band=skin.jawBand[i];
      const near=ease(-.12,.76,-x*p.dir);
      dx-=p.sx*(region*.068*p.key.chin+curve*(far ? .07 : .18)*p.key.cheek
                +ease(.05,.57,y)*near*.243*p.key.cheek
                +skin.edge[i]*(far ? .096*ease(.12,.58,y) : .118)
                +skin.ear[i]*(far ? .46 : .24));
      // Keep a single rounded turn from the ear to the menton. Project
      // the far half deeper than the near half, even when speaking.
      const arc=skin.jawArc[i]-.055*(p.key.chin-1)-.14*(p.key.cheek-1)*x*x;
      const jawX=arc*p.sx+x*(p.cx-1)*.62;
      dx+=band*(jawX-dx);
      dy+=p.strength*(curve*(far ? -.028 : .018)+band*(near*.034-.009));
      dy+=p.up*.085*skin.nose[i];
      // Level the point of the chin as its underside becomes visible.
      dy-=(.012*p.strength+.066*p.up)*skin.tip[i];
      if(p.jaw){
        const hinge=p.jaw*skin.mandible[i];
        dy+=hinge*p.cy;
        dx-=hinge*p.sx*.42;
      }
    }else if(lip&&p.keys){
      dx-=p.sx*.087;
      dy-=.048*p.up;
    }
    // The skull rotates above the collar. Keep the crown and hair tips free.
    if(p.keys)dy+=binding.seat[i]*p.up;
    out[k]=u+dx*r;
    out[k+1]=v+dy*h;
  }

  // Bake the overlap of the two registered hair materials once at load.
  // A narrow green matte survives at the cut between fringe and side locks.
  // Match colour only where both original drawings cover the same strand.
  // The silhouette, coverage, ink lines and source files stay unchanged.
  function templeMaterial(layers,images) {
    const idx=layers.findIndex(l=>l.id==='front_hair');
    const locks=layers.map((l,i)=>l.deformType==='front_hair'&&l.side?i:-1).filter(i=>i>=0);
    if(idx<0||!locks.length)return 0;
    const main=layers[idx],img=images[idx];
    const [u,v,r,b]=main.cropped?main.bbox:[0,0,1,1];
    const w=img.width,h=img.height, sx=w/(r-u),sy=h/(b-v);
    const cv=document.createElement('canvas');
    cv.width=w;cv.height=h;
    const ctx=cv.getContext('2d',{willReadFrequently:true});
    for(const i of locks){
      const [x,y]=layers[i].cropped?layers[i].bbox:[0,0];
      ctx.drawImage(images[i],Math.round((x-u)*sx),Math.round((y-v)*sy));
    }
    const lower=ctx.getImageData(0,0,w,h).data;
    ctx.clearRect(0,0,w,h);
    ctx.drawImage(img,0,0);
    const top=ctx.getImageData(0,0,w,h),p=top.data;
    let count=0;
    for(let y=4;y<h-4;y++)for(let x=4;x<w-4;x++){
      const k=4*(y*w+x);
      if(lower[k+3]<250 || p[k+3]<8 || p[k]<102 || lower[k]<130)continue;
      const matte=lower[k]-lower[k+1]-p[k]+p[k+1];
      // At the cut a saturated green key can clamp the two bright
      // channels together. Compare with the ochre lock directly below
      // instead of rejecting these translucent highlights as white hair.
      const keyed=p[k]-p[k+1]<6 && p[k+1]-p[k+2]>41 && matte>29;
      if(matte<9||(!keyed&&(Math.abs(p[k+1]-lower[k+1])>30||Math.abs(p[k]-lower[k])>64)))continue;
      if(Math.min(p[k+3],p[k+3-16],p[k+3+16],p[k+3-16*w],p[k+3+16*w])>135)continue;
      const weight=keyed?1:ease(9,24,matte)*ease(110,160,p[k]);
      for(let j=k;j<k+3;j++)p[j]+=weight*(lower[j]-p[j]);
      count++;
    }
    if(count){
      ctx.putImageData(top,0,0);
      images[idx]=cv;
    }
    return count;
  }

  function mergedEyes(cfg){
    // On hardware without stencil, use the two original registered composites.
    const layers=[];
    for(const l of cfg.layers){
      if(l.deformType==='eye_sclera'){
        const left=l.side==='L';
        layers.push({...l,id:'eye_open_'+l.side,deformType:'eye_open_'+l.side,cropped:false,
          src:'assets/asuna/layers/'+(left?'05_eye_open_L':'06_eye_open_R')+'.png',
          bbox:left?[.38,.25,.49,.34]:[.51,.25,.62,.34]});
      }else if(!['eye_iris','eye_lash'].includes(l.deformType))layers.push(l);
    }
    return layers;
  }

  // Independent bits for the face silhouette and the two eyelid apertures.
  // Transparent fragments are discarded by the texture shader before writing.
  function stencil(gl,l,faceBit,bodyBit=0){
    const type=l.deformType;
    const eyeBit=l.side==='L'?2:4;
    let read=faceBit,write=0;
    switch(type){
      case 'stage':
        if(l.jewel?.startsWith('ear')&&faceBit){
          gl.enable(gl.STENCIL_TEST);
          gl.stencilMask(0);
          gl.stencilFunc(gl.EQUAL,0,faceBit);
          gl.stencilOp(gl.KEEP,gl.KEEP,gl.KEEP);
        }else gl.disable(gl.STENCIL_TEST);
        return;
      case 'head_base': read=0;write=1;break;
      case 'eye_sclera': write=eyeBit;break;
      case 'eye_iris': read|=eyeBit;break;
      case 'neck': read=0;write=8;break;
      case 'body_base':
        gl.enable(gl.STENCIL_TEST);
        // Write only the garment silhouette, clearing the neck bit where
        // the collar covers skin. The separate face and eye bits survive.
        gl.stencilMask(8|bodyBit);
        gl.stencilFunc(gl.ALWAYS,bodyBit,0);
        gl.stencilOp(gl.KEEP,gl.KEEP,gl.REPLACE);
        return;
      case 'front_hair': case 'back_hair':
        gl.disable(gl.STENCIL_TEST);return;
    }
    gl.enable(gl.STENCIL_TEST);
    gl.stencilMask(write);
    gl.stencilFunc(gl.EQUAL,read|write,read);
    gl.stencilOp(gl.KEEP,gl.KEEP,write?gl.REPLACE:gl.KEEP);
  }

  // Invert the same two triangles used by buildMesh. Only needed on pointer
  // events, never in the render loop. Texture UV is separate from canvas UV.
  function pick(mesh,x,y,pin) {
    const {deformedPos:p,baseUV:q,cols,rows}=mesh;
    const stride=2*(cols+1);
    function inside(a,b,c){
      const u=p[b]-p[a], v=p[b+1]-p[a+1], s=p[c]-p[a], t=p[c+1]-p[a+1];
      const dx=x-p[a], dy=y-p[a+1], det=u*t-s*v;
      if(Math.abs(det)<1e-13)return null;
      const b1=(dx*t-dy*s)/det, c1=(u*dy-v*dx)/det, a1=1-b1-c1;
      if(Math.min(a1,b1,c1)<-1e-6)return null;
      if(pin){pin.indices=[a,b,c];pin.weights=[a1,b1,c1];}
      return [a1*q[a]+b1*q[b]+c1*q[c],a1*q[a+1]+b1*q[b+1]+c1*q[c+1]];
    }
    for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
      const a=j*stride+2*i,b=a+2,c=a+stride,d=c+2;
      if(x<Math.min(p[a],p[b],p[c],p[d])||x>Math.max(p[a],p[b],p[c],p[d])||
         y<Math.min(p[a+1],p[b+1],p[c+1],p[d+1])||y>Math.max(p[a+1],p[b+1],p[c+1],p[d+1]))continue;
      const uv=inside(a,b,c)||inside(d,c,b);
      if(uv)return uv;
    }
    return null;
  }

  const api={bind,pose,project,ease,stencil,mergedEyes,pick,templeMaterial};
  if(typeof module!=='undefined')module.exports=api;
  else window.HeadRig=api;
})();
