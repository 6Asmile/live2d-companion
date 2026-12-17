/* Registered view changes. Shoes use corresponding seam guides in
 * ankle space, with contour sections as a fallback for future styles.
 * The fragment pass interpolates premultiplied texels on one surface, including the heel and the translucent edge.
 * A view change never adds a second hit target or a second depth pass.
 */
((root)=>{
  'use strict';
  const {clamp,fade,mix}=root.DailyMotion;
  const turnKeys=[['front',.14],['turn',.37],['side',.65],['profile',.94]];
  const dressKeys=[['front',.08],['turn',.456],['side',.88]];
  const sideKeys=[['front',.11],['side',.80]];
  const active=l=>l.slot==='hand'||l.role==='shoe';
  // Define station planes perpendicular to the toe axis. The arch and
  // heel then stay on the same side of a section even in the profile cel.
  // The extent comes from the actual cut, including user-created shoes.
  const toeAxes={boot_turn:.34,boot_side:.48,boot_profile:.64,boot_flex:.83,
    boot_push:.36,trainer_side:.65,loafer_side:.72,practice_turn:.59};
  // Some poses already include a wrist bend in their illustration.
  // Lay out the stations in palm space, measured before side mirroring.
  const handAxes={hang:.055,drape:.047,easy:.065,gather:.175,comb:.295,pep:-.028,curled:-.45,relax:.48,edge:-.085,soft:.16,offer:.41,flat:-.06,
    pinch:-.46,heart:-.25,angle:.34,point:-.09};
  function sections(map,rows,key,layer=null){
    const {w,h,alpha}=map;
    const hand=layer?.slot==='hand';
    const flip=hand&&layer.meta.atlas==='hands'&&layer.side==='L'?-1:1;
    const angle=hand?flip*(handAxes[layer.pose]||0):toeAxes[key]||0;
    const c=Math.cos(angle),s=Math.sin(angle);
    const d=Math.ceil(Math.hypot(w,h))+1,offset=Math.ceil(w*Math.max(-s,0));
    const left=new Float32Array(d).fill(d),right=new Float32Array(d).fill(-d);
    let top=d,bottom=-1;
    for(let y=0;y<h;y++){
      for(let x=0;x<w;x++){
        if(alpha[y*w+x]<=16)continue;
        const v=Math.floor((x+.5)*s+(y+.5)*c)+offset,u=(x+.5)*c-(y+.5)*s;
        top=Math.min(top,v);bottom=Math.max(bottom,v);
        left[v]=Math.min(left[v],u);right[v]=Math.max(right[v],u);
      }
    }
    const result=[],raw=[];
    if(top>bottom)throw Error('衣片缺少不透明的轮廓');
    top-=4;bottom+=5;
    for(let r=0;r<=rows;r++){
      const v=mix(top,bottom,r/rows);
      const half=Math.ceil((bottom-top)/rows*.83);
      let a=d,b=-d;
      for(let j=Math.floor(v)-half;j<=Math.floor(v)+half;j++){
        if(j<0||j>=d)continue;
        a=Math.min(a,left[j]);b=Math.max(b,right[j]);
      }
      if(a>b){a=-h*s;b=w*c;}
      a-=4;b+=4;
      raw.push([a,b,v-offset]);
    }
    for(let r=0;r<=rows;r++){
      const row=raw[r];
      let [a,b,v]=row;
      if(hand){
        // A conservative envelope over the tips stops the row width from
        // oscillating as individual fingers start and end. The wrist cuff
        // is much shorter than the fingers and needs a tighter fit.
        const f=r/rows,span=1+fade((.74-f)/.31)*2.6;
        let lo=0,hi=0,count=0;
        for(let j=0;j<=rows;j++){
          const wt=Math.exp(-.5*((j-r)/span)**2);
          lo+=raw[j][0]*wt;hi+=raw[j][1]*wt;count+=wt;
        }
        a=Math.min(a,lo/count-w*.049);b=Math.max(b,hi/count+w*.049);
      }
      result.push([(a*c+v*s)/w, (v*c-a*s)/h,(b*c+v*s)/w,(v*c-b*s)/h]);
    }
    return result;
  }
  // Shared signed distance in drawing units, built once per material.
  // The two chamfer scans include subpixel edges. Either side may reuse
  // the same hand or shoe texture without repeating the work.
  function contourField(gl,map,meta){
    if(map.contourField)return;
    const {alpha,w,h}=map;
    const d=new Float32Array(w*h),bytes=new Uint8Array(d.length);
    for(let i=0;i<d.length;i++){
      const a=alpha[i],x=i%w;
      const edge=(x>0&&(alpha[i-1]<128)!==(a<128))||(x<w-1&&(alpha[i+1]<128)!==(a<128))||
        (i>=w&&(alpha[i-w]<128)!==(a<128))||(i+w<d.length&&(alpha[i+w]<128)!==(a<128));
      d[i]=edge||a>16&&a<239?Math.abs(a/255-.5):1e4;
    }
    for(const step of [1,-1]){
      let i=step>0?0:d.length-1;
      for(let j=0;j<d.length;j++,i+=step){
        const x=j%w,prev=i-w*step;
        let f=d[i];
        if(x)f=Math.min(f,1+d[i-step]);
        if(j>=w){
          f=Math.min(f,1+d[prev]);
          if(x)f=Math.min(f,Math.SQRT2+d[prev-step]);
          if(x<w-1)f=Math.min(f,Math.SQRT2+d[prev+step]);
        }
        d[i]=f;
      }
    }
    const scale=meta.w*(meta.scale??meta.bindScale?.[0]??1)/w;
    for(let i=0;i<d.length;i++){
      const f=d[i]*scale;
      bytes[i]=Math.round(127.5+(alpha[i]<128?-1:1)*127.5*f/(6+f));
    }
    map.signedEdge=bytes;
    map.contourField=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,map.contourField);
    let data=bytes;
    // The second channel follows the actual stocking inside the shoe.
    // Keeping it in the contour texture leaves the brass, straps and
    // lining intact, and lets the same turn mesh carry any sock colour.
    if(meta.stocking){
      const tile=document.createElement('canvas');
      tile.width=w;tile.height=h;
      const ctx=tile.getContext('2d'),[x,y,r,b]=meta.box;
      ctx.scale(w/(r-x),h/(b-y));ctx.translate(-x,-y);
      ctx.fill(new Path2D(meta.stocking));
      const mask=ctx.getImageData(0,0,w,h).data;
      data=new Uint8Array(2*d.length);
      for(let i=0;i<d.length;i++){
        data[2*i]=bytes[i];data[2*i+1]=mask[i*4+3];
      }
    }
    const align=gl.getParameter(gl.UNPACK_ALIGNMENT);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
    gl.texImage2D(gl.TEXTURE_2D,0,meta.stocking?gl.RG8:gl.R8,w,h,0,
      meta.stocking?gl.RG:gl.RED,gl.UNSIGNED_BYTE,data);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,align);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  }
  // Correspond the index and middle fingers in a wave and a V sign. A
  // generic silhouette map would stretch one extended finger across two
  // others. Knots are in the same wrist space as the drawing, right view.
  function digitSections(pose,depth){
    const open=pose==='open';
    const t=clamp((-depth-100)/65);
    return open?[-99,-38-7*t,-14-4*t,8+2*t,33+11*t,88]:
      [-53,-33-10*t,-9-2*t,16+11*t,34,52];
  }
  // The two back-of-hand drawings for the hair brush need the same
  // finger columns. Whole-hand cross sections close the wrong web spaces
  // as the tips change direction. At each station follow thumb, index,
  // middle, ring and little finger in the unmirrored source image.
  const webs={
    drape:[
      [0,-16,21, 16,17, 54,-8, 98,-15, 152,-4, 213,23],
      [4,-6,78, 20,78, 66,69, 119,69, 164,69, 217,78],
      [8,-6,127, 31,127, 93,127, 146,127, 187,127, 241,127],
      [11,-6,181, 53,181, 105,181, 151,181, 197,181, 242,181],
      [15,-6,246, 57,246, 110,246, 155,246, 196,246, 237,246],
      [20,14,330, 56,330, 97,330, 133,330, 170,330, 210,330],
      [25,54,402, 81,402, 108,402, 136,402, 160,402, 191,402],
      [30,59,474, 80,474, 109,474, 137,474, 161,474, 190,474]
    ],
    comb:[
      [0,94,-9, 152,-9, 198,-10, 237,-16, 277,12, 306,52],
      [4,52,70, 81,70, 137,70, 202,86, 246,122, 300,146],
      [8,6,132, 54,132, 99,132, 155,132, 214,168, 276,196],
      [11,-6,183, 33,183, 81,183, 132,183, 183,207, 236,227],
      [15,-7,249, 25,249, 70,249, 113,249, 165,249, 222,266],
      [20,12,330, 42,330, 86,330, 112,330, 151,330, 195,330],
      [25,17,413, 46,413, 71,413, 97,413, 126,413, 162,413],
      [30,21,479, 45,479, 73,479, 97,479, 125,479, 156,479]
    ]
  };
  function registerWebs(layer,cols,rows){
    const keys=webs[layer.pose];
    if(!keys)return null;
    const grid=new Float32Array(2*(cols+1)*(rows+1));
    const mirror=layer.mirror<0,{w,h}=layer.meta;
    let next=1;
    for(let j=0,k=0;j<=rows;j++){
      const row=30*j/rows;
      while(row>keys[next][0])next++;
      const a=keys[next-1],b=keys[next],v=(row-a[0])/(b[0]-a[0]);
      for(let i=0;i<=cols;i++){
        const d=24*(mirror?cols-i:i)/cols;
        const n=d<=4?0:d<=9?1:d<=14?2:d<=19?3:4;
        const u=n?(d+1-5*n)/5:d/4;
        for(let axis=1;axis<=2;axis++){
          const l=axis+2*n;
          grid[k++]=mix(mix(a[l],a[l+2],u),mix(b[l],b[l+2],u),v)/(axis===1?w:h);
        }
      }
    }
    return grid;
  }
  function register(gl,l,mesh,alpha){
    if(!active(l))return;
    const {cols,rows,baseUV:uv}=mesh,m=l.meta,hand=l.slot==='hand';
    contourField(gl,alpha,m);
    const mirror=l.mirror||1;
    const [sx,sy]=hand?[m.scale,m.scale]:m.bindScale||[1,1];
    const [ox,oy]=m.origin;
    const chart=hand?registerWebs(l,cols,rows):root.DailyFootwear.grid(l.part,cols,rows);
    const edge=chart?null:sections(alpha,rows,l.part,l);
    const xy=mesh.jointXY=new Float32Array(uv.length);
    if(hand&&l.pose==='open')mesh.fold=new Float32Array(uv.length);
    for(let row=0,k=0;row<=rows;row++){
      const [x1,y1,x2,y2]=edge?edge[row]:[0,0,1,0];
      const paired=hand&&(l.pose==='open'||l.pose==='peace');
      const yDrawing=(y1*m.h-oy)*sy;
      const knots=paired?digitSections(l.pose,yDrawing):null;
      const sign=l.side==='L'?-1:1;
      for(let col=0;col<=cols;col++,k+=2){
        const t=(hand&&mirror<0)?1-col/cols:col/cols;
        let u=chart?chart[k]:mix(x1,x2,t);
        const v=chart?chart[k+1]:mix(y1,y2,t);
        if(paired){
          const j=(sign<0?cols-col:col)*24/cols;
          const n=j<=5?0:j<=9?1:j<=13?2:j<=17?3:4;
          const lo=n?1+n*4:0,hi=n===4?24:5+n*4;
          const mapped=mix(knots[n],knots[n+1],(j-lo)/(hi-lo));
          u=mix(u,(mapped*sign/(sx*mirror)+ox)/m.w,fade((-yDrawing-50)/41));
        }
        uv[k]=u;uv[k+1]=v;
        let x=(u*m.w-ox)*sx*mirror,y=(v*m.h-oy)*sy;
        if(hand){
          const wrist=fade((v-.68)/.213);
          if(l.pose==='edge')x*=1+.14*(1-wrist);
          if(m.wrist)x*=mix(1,22.4/m.wrist,wrist);
        }
        if(mesh.fold){
          // Roll the outer two fingers towards the palm before they
          // disappear. The two extended fingers and metacarpus stay put.
          const right=x*sign;
          const outside=fade((right-5)/13);
          const curl=outside*clamp((-y-82)/84);
          const thumb=fade((-right-38)/32)*fade((-y-24)/72);
          mesh.fold[k]=sign*(-(right-7)*.36*curl+22*thumb);
          mesh.fold[k+1]=curl*57+thumb*25;
        }
        xy[k]=x;xy[k+1]=y;
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER,mesh.uvBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER,0,uv);
  }
  function compose(a,b,w,c=null,z=0){
    // Surface A is the dominant sample. Other views share its hit triangle.
    let t=(1-z)*(1-w),u=(1-z)*w;
    if(u>t){[a,b]=[b,a];[t,u]=[u,t];}
    if(z>t){[a,c]=[c,a];[t,z]=[z,t];}
    if(u<.00001&&z<.00001){a.mix=null;return a;}
    const m=a.mix||={};
    m.b=u>.00001?b:a;m.c=z>.00001?c:a;
    m.w=u;m.z=z;
    return a;
  }
  // Only the pair worn at startup needs turning contours immediately.
  // The mirrored mesh on the other foot shares the expensive map.
  function prepareShoes(stage){
    if(stage.quiet||stage.settings.planted||stage.baseOnly)return;
    for(const view of ['turn','side']){
      const part=stage.gear.shoes+'_'+view+'_';
      for(const side of ['L','R'])stage.byId[part+side]?.prepare?.();
    }
  }
  // A shoe selected later, or a released foot lock, still has a few
  // frontal frames before the lead toe turns. Load one new view per frame.
  function prepareStep(stage){
    const turn=stage.locomotion?.pivot;
    if(!turn?.request||turn.age>.14||stage.baseOnly)return;
    const lead=turn.request<0?'L':'R';
    const shoe=stage.gear.shoes;
    for(const view of ['turn','side']){
      const layer=stage.byId[shoe+'_'+view+'_'+lead];
      if(layer?.prepare){
        layer.prepare();
        break;
      }
    }
  }
  function shoe(leg,set,part){
    const boot=set==='boot',keys=boot?turnKeys:['mary','butterfly','latte'].includes(set)?dressKeys:sideKeys;
    const yaw=clamp(leg.yaw+(!boot?.19*fade((-leg.tip-.18)/.67):0));
    let i=0;
    while(i<keys.length-2&&yaw>keys[i+1][1])i++;
    const [lo,start]=keys[i],[hi,stop]=keys[i+1];
    const t=fade((yaw-start)/(stop-start));
    const flex=leg.tip<0;
    const pressure=boot?fade((Math.abs(leg.tip)-.15)/.76)*fade((yaw-.10)/.41):0;
    const layer=compose(part(set+'_'+lo),part(set+'_'+hi),t,
      pressure>0?part(flex?'boot_flex':'boot_push'):null,pressure);
    leg.footPose=layer.part.slice(set.length+1);
    return layer;
  }
  function advance(arm,dt){
    let shape=arm.shape;
    const state=arm.view||={from:shape,to:shape,t:1};
    if(state.t===1){
      const wide=pose=>pose==='open'||pose==='peace'||pose==='comb';
      if((shape==='offer'&&wide(state.to))||(state.to==='offer'&&wide(shape)))shape='easy';
      // A wrist rotating from its back to its palm passes through the
      // thumb-side drawing, keeping one silhouette during supination.
      if(arm.grip&&((shape==='easy'&&state.to==='drape')||(shape==='drape'&&state.to==='easy')))
        shape='hang';
    }
    if(shape!==state.to){
      if(shape===state.from){
        state.from=state.to;state.t=1-state.t;
        state.to=shape;
      }else if(state.t===1){
        state.from=state.to;state.to=shape;state.t=0;
      }
      // For a third target finish the in-flight pair. On the next frame
      // sample the latest requested shape, never discard a visible sample.
    }
    const opening=state.from==='open'||state.to==='open';
    state.t=clamp(state.t+dt/(opening?.183:.134));
    if(state.t===1)state.from=state.to;
  }
  function palm(arm,q){
    const fetch=name=>q['hand_'+arm.side+'_'+name]||q['hand_'+arm.side+'_edge'];
    const key=arm.view;
    if(!key)return fetch(arm.shape);
    return compose(fetch(key.from),fetch(key.to),fade(key.t));
  }
  // Sample the same triangle on all views. A pick against just the
  // dominant cel would let the pointer go straight through a changing
  // fingertip (or catch the invisible tip from the outgoing pose).
  function bilinear(map,u,v,plane=map.alpha){
    const {w,h}=map;
    const x=clamp(w*u-.5,0,w-1),y=clamp(h*v-.5,0,h-1);
    const i=Math.floor(x),j=Math.floor(y),a=j*w+i;
    const b=i<w-1?a+1:a,next=j<h-1?w:0;
    return mix(mix(plane[a],plane[b],x-i),mix(plane[a+next],plane[b+next],x-i),y-j)/255;
  }
  function atPin(item,pin,signed=false){
    const q=item.mesh.baseUV,m=item.alphaMap;
    const [a,b,c]=pin.indices,[w1,w2,w3]=pin.weights;
    const u=w1*q[a]+w2*q[b]+w3*q[c],v=w1*q[a+1]+w2*q[b+1]+w3*q[c+1];
    return bilinear(m,u,v,signed?m.signedEdge:m.alpha);
  }
  function coverage(layer,u,v,pin){
    const map=layer.alphaMap,m=layer.mix;
    const alpha=bilinear(map,u,v);
    if(!m)return u<0||u>1||v<0||v>1?0:alpha;
    const turn=atPin(m.b,pin);
    if(layer.slot==='hand'){
      const t=m.w;
      const d=mix(bilinear(map,u,v,map.signedEdge),atPin(m.b,pin,true),t);
      // The GPU uses derivatives for antialiasing. Use a narrow, fixed
      // edge tolerance for pointer events, independent of frame rate.
      const visible=fade((d-.465)/.07)*fade((mix(alpha,turn,t)-.021)/.129);
      return mix(alpha,visible,fade((t-.006)/.119));
    }
    const a=1-m.w-m.z,w=a**1.7,y=m.w**1.7,z=m.z**1.7;
    const ink=(alpha*w+turn*y+(z?atPin(m.c,pin)*z:0))/(w+y+z);
    const edge=a*bilinear(map,u,v,map.signedEdge)+m.w*atPin(m.b,pin,true)+
      (m.z?m.z*atPin(m.c,pin,true):0);
    let cuff=1;
    if(layer.part.startsWith('practice_')){
      const q=m.b.mesh.baseUV,ix=pin.indices,wt=pin.weights;
      const other=q[ix[0]+1]*wt[0]+q[ix[1]+1]*wt[1]+q[ix[2]+1]*wt[2];
      cuff=fade((mix(v,other,m.w)-.19)/.17);
    }
    return mix(ink,fade((edge-.47)/.06)*fade((ink-.028)/.141),cuff*fade((1-a-.008)/.15));
  }
  function bind(gl,uniform,layer){
    const m=layer.mix;
    if(layer.meta?.stocking&&layer.thread){
      gl.uniform3fv(uniform.thread,layer.thread);
      if(!m){
        gl.activeTexture(gl.TEXTURE3);
        gl.bindTexture(gl.TEXTURE_2D,layer.alphaMap.contourField);
        gl.activeTexture(gl.TEXTURE0);
      }
    }else gl.uniform3f(uniform.thread,0,0,0);
    if(!m){
      gl.uniform3f(uniform.poseMix,0,0,0);
      return;
    }
    const vao=layer.mesh;
    const fingers=layer.slot==='hand';
    // The front and side of a low shoe reveal different side panels.
    // Encode which of the two samples owns that panel through a reorder.
    const low=layer.part?.startsWith('trainer_')||layer.part?.startsWith('loafer_');
    const mode=fingers?1:low?(layer.part.endsWith('_side')?-2:-1):layer.part.startsWith('practice_')?-3:0;
    gl.uniform3f(uniform.poseMix,m.w,m.z,mode);
    gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D,layer.alphaMap.contourField);
    gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D,m.b.alphaMap.contourField);
    if(!fingers){
      gl.activeTexture(gl.TEXTURE5);gl.bindTexture(gl.TEXTURE_2D,m.c.alphaMap.contourField);
    }
    for(let j=0;j<2;j++){
      const item=j===0?m.b:m.c;
      const loc=j+2;
      const key=j===0?'otherUV':'thirdUV';
      if(vao[key]!==item.mesh.uvBuf){
        vao[key]=item.mesh.uvBuf;
        gl.bindBuffer(gl.ARRAY_BUFFER,vao[key]);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc,2,gl.FLOAT,false,0,0);
      }
      gl.activeTexture(gl.TEXTURE1+j);
      gl.bindTexture(gl.TEXTURE_2D,item.texture);
    }
    gl.activeTexture(gl.TEXTURE0);
  }
  root.DailyForms={active,register,prepareShoes,prepareStep,shoe,advance,palm,bind,compose,sections,coverage};
})(globalThis);
