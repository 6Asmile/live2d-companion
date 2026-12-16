// Offline registration of the four original Flow views. Work at native
// resolution until the last sampling step. The same chart is used for
// vertex positions, lighting, skin contact, and the fast alpha picker.
'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {createCanvas,loadImage,Path2D}=require('node:module').createRequire(path.join(__dirname,'art-tools/package.json'))('@napi-rs/canvas');
const keys=require('./art-tools/profile/keys.cjs');
const base=path.resolve(__dirname,'..');
const source=path.join(base,'source/asuna_refined/profiles');
const dest=path.join(base,'viewer/assets/asuna/daily/profile');
global.window={};
require(path.join(dest,'registration.js'));
const {crops}=window.ProfileArt;
const hash=buf=>crypto.createHash('sha256').update(buf).digest('hex');
const clamp=t=>Math.max(0,Math.min(1,t));
const smooth=(x,a,b)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t);};
const native=8/3;
const density=2;
const ids=['P55-L','P55-R','P90-L','P90-R'];
async function readKey(id){
  const bytes=fs.readFileSync(path.join(source,id+'.jpg'));
  const image=await loadImage(bytes);
  if(image.width!==1752||image.height!==2336)throw Error(id+': expected uncropped original 1752 × 2336');
  return {id,image,sha256:hash(bytes),...keys[id]};
}
// Read the keyed reference through its original vector cut. No colour
// outside the image, no resynthesized detail, and no retouching of eyes.
function cut(k,part){
  const {image}=k;
  const c=createCanvas(image.width,image.height),g=c.getContext('2d');
  g.save();g.scale(native,native);
  let outline;
  if(part==='cap')outline=k.fringe+' L '+(k.knot[0]+34)+' 0 L 0 0 L 0 315 Z';
  else if(part==='tail')outline=k.tie;
  if(outline)g.clip(new Path2D(outline),'evenodd');
  if(k.id.endsWith('R')){g.translate(657,0);g.scale(-1,1);}
  g.drawImage(image,0,0,657,876);
  g.restore();
  if(part==='cap'){
    g.save();g.scale(native,native);g.globalCompositeOperation='destination-out';
    g.fill(new Path2D(k.tie));g.restore();
  }
  const d=g.getImageData(0,0,c.width,c.height),pix=d.data;
  for(let i=0;i<pix.length;i+=4){
    if(!pix[i+3])continue;
    // Chroma key only the green excess. Near a JPEG edge, neutralise
    // the spill without greying the warm strokes on the opaque interior.
    const r=pix[i],green=pix[i+1],b=pix[i+2];
    const excess=green-Math.max(r,b),a=1-smooth(excess,0,205);
    pix[i+3]*=a;
    if(excess>0){
      pix[i]=r/Math.max(.42,a);pix[i+2]=b/Math.max(.42,a);
      pix[i+1]=Math.min(green,(pix[i]*.71+pix[i+2]*.29));
    }
  }
  if(part==='cap'){
    separateBrows(k,d);
    keepCrown(d);
  }
  return d;
}
// The tail already has its own mesh. Do not retain a second, detached
// tip on the cap where the curl crosses the boundary of the cut.
function keepCrown({data,width:w,height:h}){
  const seen=new Uint8Array(w*h),q=new Uint32Array(w*h);
  let n=0;
  for(let i=0;i<w*h;i++)if(data[4*i+3]>168){
    q[n++]=i;seen[i]=1;break;
  }
  for(let i=0;i<n;i++){
    const p=q[i];
    for(const j of [p-1,p+1,p-w,p+w]){
      if(!seen[j]&&data[4*j+3]>2){q[n++]=j;seen[j]=1;}
    }
  }
  if(n<64000)throw Error('No connected hair cap');
  for(let i=0;i<w*h;i++)if(!seen[i])data[4*i+3]=0;
}
function interp(x,knots){
  let i=1;
  while(i<knots.length-1&&x>knots[i][0])i++;
  const [l,a]=knots[i-1],[r,b]=knots[i];
  return a+(x-l)*(b-a)/(r-l);
}
// The original brow sometimes crosses a painted bang. Follow the two
// edges of that bang and sample its own adjacent pigment, so the only
// brow left on the model is the one moving with the expression.
function separateBrows(k,{data:p,width:w}){
  const first=Math.round(k.brow[0][0]*native),last=Math.round(k.brow.at(-1)[0]*native);
  const stops=k.brow.map(q=>q[1]);
  const a=Math.floor(Math.min(...stops)*native)-26;
  const b=Math.ceil(Math.max(...stops)*native)+34;
  const rows=new Map();
  for(let y=a;y<=b;y++){
    const runs=[];
    let from=null;
    for(let x=first-40;x<=last+40;x++){
      const i=(y*w+x)*4;
      if(p[i]>235&&p[i+1]>198&&p[i+2]>167&&p[i]-p[i+2]<77)p[i+3]=0;
      if(p[i+3]>128){if(from===null)from=x;}
      else if(from!==null){
        if(x-from>1&&x-from<126)runs.push([from,x-1]);
        from=null;
      }
    }
    rows.set(y,runs);
  }
  const original=p.slice(w*a*4,w*(b+1)*4);
  for(const [y,strips] of rows)for(const [l,r] of strips){
    for(let x=Math.max(first,l);x<=Math.min(last,r);x++){
      const cy=interp(x/native,k.brow)*native,t=(y-cy)/native;
      const f=1-smooth(Math.abs(t),4.5,7.5);
      if(!f)continue;
      const anchors=[];
      for(const step of [-9,9]){
        const h=Math.round(cy+step*native);
        const run=rows.get(h)?.find(([lo,hi])=>lo<=r+4&&hi>=l-4);
        if(run){
          const u=(x-l)/(r-l);
          const col=Math.round(run[0]+u*(run[1]-run[0]));
          anchors.push(((h-a)*w+col)*4);
        }
      }
      const i=(y*w+x)*4;
      if(!anchors.length)continue;
      for(let ch=0;ch<3;ch++){
        const q=original[anchors[0]+ch],s=original[anchors.at(-1)+ch];
        p[i+ch]+=f*(q+(s-q)*(t+9)/18-p[i+ch]);
      }
    }
  }
}
// Register real nose/lip/chin silhouettes against the existing clean
// face. Skip the lash at the far corner of the eye. Sample just inside
// the contour so a change of hair colour behind it cannot move the jaw.
function trace(k){
  const w=k.image.width,h=k.image.height,c=createCanvas(w,h),g=c.getContext('2d');
  if(k.id.endsWith('R')){g.translate(w,0);g.scale(-1,1);}
  g.drawImage(k.image,0,0);
  const raw=g.getImageData(0,0,w,h).data;
  const [top,eye,nose,lip,chin]=k.head;
  const yKeys=[[200,top],[438,eye],[487,nose],[535,lip],[594,chin]];
  const side=k.id.startsWith('P90'),scale=394/(chin-top);
  function edge(y){
    const row=Math.floor((Math.min(y,chin-4))*native);
    for(let x=Math.round((k.nose-10)*native);x<(k.nose+85)*native;x++){
      const i=4*(row*w+x);
      if(raw[i]>229&&raw[i+1]>187&&raw[i+2]>171&&raw[i]-raw[i+2]<66)
        return x/native;
    }
    throw Error('Missing lower contour: '+k.id+' '+row);
  }
  const {start,step,rows}=window.ProfileArt.bridge;
  const offsets=rows.map((_,i)=>{
    const height=start+step*i,y=interp(height,yKeys);
    const sample=Math.max(y,eye+(side?-22:19));
    const x=(edge(sample-1)+2*edge(sample)+edge(sample+1))*.25;
    const offset=(side?166:142)-(x-k.nose-1.4)*scale;
    const brow=(side?6:11)*(1-smooth(height,363,437));
    return +(offset+brow).toFixed(2);
  });
  // Below the lip the envelope can only recede. A strand of highlighted
  // hair can otherwise be mistaken for skin at the chin.
  for(let i=1;i<offsets.length-1;i++){
    if(start+i*step<544)continue;
    const a=offsets[i-1],b=offsets[i+1];
    if(offsets[i]>a+1)offsets[i]=+((a+b)*.5).toFixed(2);
  }
  return offsets;
}
function ribbon(k,v){
  // The narrow dark outline belongs to the lock. The uniform immediately
  // beside it stays in the original. Line up both edges and the parting
  // before interpolating, especially where the tip curls across the collar.
  const row=k.ribbon;
  const y=interp(v,[[357,k.head[1]],[420,k.head[2]],[562,k.head[4]],[1130,row.at(-1)[0]]]);
  const a=interp(y,row),b=interp(y,row.map(([s,,r])=>[s,r]));
  const f=smooth(v,400,900),tip=smooth(v,940,1131);
  const center=310-55*f+23*tip;
  const width=(33-10*f)*(1-.96*tip);
  return {a,b,y,left:center-width,right:center+width};
}
// A point has the same anatomical meaning on all four grids. These are
// longitudinal rows through the crown, orbit, nose, lips and mandible.
// Use the strand's own centre line below the ear. A lock can therefore
// swing without bringing the shoulder, neck, or ear along with its tip.
function chart(k,part){
  const mid=k.id.startsWith('P55');
  const [top,eye,nose,mouth,chin]=k.head;
  const xKeys=[54,mid?131:103,mid?211:190,278,342,358,546,574];
  const xs=xKeys.map((x,i)=>[x,k.hair[i]]);
  xs.splice(6,0,...k.braid);
  const braid=[[333,k.knot[1]],...k.braid.map(([u,,y])=>[u,y]),[546,k.knot[1]]];
  const ys=[[44,top],[271,k.knot[1]],[357,eye],[420,nose],[440,k.ear[1]],[486,mouth],[562,chin],[1135,875]];
  if(part==='tail'){
    const [x,y]=k.knot;
    return (u,v)=>[x+(u-546)*k.tailWidth,interp(v,[[144,y-98],[271,y],[533,k.tailEnd]])];
  }
  return (u,v)=>{
    const delta=(interp(Math.min(546,Math.max(333,u)),braid)-k.knot[1])*
      smooth(v,122,244)*(1-smooth(v,295,357));
    return [interp(u,xs),interp(v,ys)+delta];
  };
}
function sample(src,x,y,d,k,opacity){
  const {data:p,width:w,height:h}=src;
  x=x*native-.5;y=y*native-.5;
  if(x<0||x>=w-1||y<0||y>=h-1||!opacity)return;
  const u=x|0,v=y|0,t=x-u,q=y-v;
  let a=0,r=0,g=0,b=0;
  for(let i=0;i<4;i++){
    const m=4*((v+(i>>1))*w+u+(i&1));
    const f=(i&1?t:1-t)*(i&2?q:1-q)*p[m+3];
    a+=f;r+=f*p[m];g+=f*p[m+1];b+=f*p[m+2];
  }
  if(a<.5)return;
  d[k]=r/a;d[k+1]=g/a;d[k+2]=b/a;d[k+3]=a*opacity;
}
// The existing matte has a calibrated distance field and carries the
// pressure rig. Project the new cheek pigment through it, retaining the
// clean skin beneath the moving brows, eyes and all three vowel shapes.
function face(k,mask,edges,ctx,left,top,w,h){
  const [,y0]=crops.cheek.bounds;
  const [crown,eye,nose,mouth,chin]=k.head;
  const rows=[[200,crown],[438,eye],[487,nose],[535,mouth],[594,chin]];
  const src=cut(k,'cheek'),scale=(chin-crown)/394;
  const side=k.id.startsWith('P90'),reach=side?166:142;
  const {start,step}=window.ProfileArt.bridge;
  const c=createCanvas(w,h),g=c.getContext('2d');
  g.imageSmoothingQuality='high';
  g.drawImage(mask,0,0,w,h);
  const out=g.getImageData(0,0,w,h),d=out.data;
  const rgb=new Uint8ClampedArray(4);
  for(let j=0;j<h;j++){
    const v=y0+(j+.5)/density;
    const height=200+(v-44)*.758;
    const sy=interp(height,rows);
    const n=Math.round((height-start)/step);
    if(n<0||n>=edges.length)continue;
    let first=0;
    while(first<w&&d[(j*w+first)*4+3]<128)first++;
    for(let i=first;i<w;i++){
      const pos=(j*w+i)*4;
      if(!d[pos+3])continue;
      const offset=(i-first)*.758/density;
      const depth=offset+reach-edges[n]+2;
      const sx=k.nose+scale*depth;
      const cheek=smooth(offset,8,27)*(1-smooth(offset,73,103));
      const amount=cheek*smooth(height,466,484)*(1-smooth(height,504,522));
      if(!amount)continue;
      rgb[3]=0;sample(src,sx,sy,rgb,0,1);
      if(rgb[3]<235)continue;
      const skin=rgb[0]>209&&rgb[1]>155&&rgb[2]>127&&rgb[0]-rgb[2]<83;
      // At 55° a strand behind the nose meets the ink of the bridge.
      // The mesh already traces that contour. Keep the clean outline
      // under it and transfer only cheek pigment, never the far lock.
      if(!skin)continue;
      for(let q=0;q<3;q++)d[pos+q]+=(rgb[q]-d[pos+q])*amount;
    }
  }
  ctx.putImageData(out,left,top);
}
function raster(k,part,ctx,left,top,w,h){
  const src=cut(k,part),map=chart(k,part);
  const [x,y]=crops[part].bounds;
  const out=ctx.createImageData(w,h);
  for(let j=0;j<h;j++){
    const v=y+(j+.5)/density;
    let a=1;
    if(part==='cap')a=1-smooth(v,494,630);
    const strip=part==='lock'?ribbon(k,v):null;
    if(strip)a=smooth(v,317,387)*(1-smooth(v,1110,1132));
    for(let i=0;i<w;i++){
      const u=x+(i+.5)/density;
      if(strip){
        const {a:l,b:r,y:sy,left,right}=strip;
        if(u<left||u>right)continue;
        const sx=l+.37+(r-l-.8)*(u-left)/(right-left);
        sample(src,sx,sy,out.data,4*(j*w+i),a*smooth(Math.min(u-left,right-u),0,1.1));
      }else{
        const [sx,sy]=map(u,v);
        sample(src,sx,sy,out.data,4*(j*w+i),a);
      }
    }
  }
  ctx.putImageData(out,left,top);
}
// The silhouettes have slightly different heights at the temples. Match
// the top of each *opaque column* before interpolating the hair pigments.
// Retain a positive vertical tangent and leave the eyes and ear untouched.
function crown(ctx,left,w,h){
  const im=ctx.getImageData(left,0,w,h*2),src=im.data.slice();
  const bottom=Math.floor(h*.435);
  for(let x=0;x<w;x++){
    const edge=[0,h].map(base=>{
      let j=0;
      while(j<bottom&&src[((j+base)*w+x)*4+3]<160)j++;
      return j;
    });
    const a=Math.max(...edge),b=Math.min(...edge);
    if(a===b||a===bottom)continue;
    const delta=(edge[1]-edge[0])*.5*(1-smooth(a,bottom*.70,bottom))*
      (1-smooth(x/w,.82,.925));
    for(let k=0;k<2;k++){
      for(let y=0;y<bottom;y++){
        const e=y+(k?delta:-delta)*(1-smooth(y,(a+b)*.5,bottom));
        const out=((y+h*k)*w+x)*4;
        if(e<0){im.data.fill(0,out,out+4);continue;}
        const i=Math.floor(e),q=e-i,from=((i+h*k)*w+x)*4;
        const u=(1-q)*src[from+3],v=q*src[from+w*4+3];
        im.data[out+3]=u+v;
        if(u+v)for(let c=0;c<3;c++)
          im.data[out+c]=(src[from+c]*u+src[from+w*4+c]*v)/(u+v);
      }
    }
  }
  ctx.putImageData(im,left,0);
}
async function main(){
  const views=await Promise.all(ids.map(readKey));
  // The manifest follows the atlas layout, independent of decode order.
  const files=Object.fromEntries(views.map(k=>[k.id,k.sha256]));
  if(new Set(Object.values(files)).size!==4)throw Error('Each view must have its own Flow original');
  const edges=views.map(trace);
  const layout={files,order:ids,density,tiles:{}};
  const mask=await loadImage(path.join(dest,'cheek.png'));
  // Keep 160 samples across each view for picking. Even row heights keep the
  // two angles separate. Only the small alpha strip is read back at runtime.
  const parts=['cap','lock','tail','cheek'],width=320;
  let height=0;
  for(const part of parts){
    const [x,y,r,b]=crops[part].bounds;
    const rows=2*Math.round(width*.5*(b-y)/(r-x));
    layout.tiles[part]={y:height,rows};
    height+=rows;
  }
  const picks=createCanvas(width,height),pick=picks.getContext('2d');
  pick.imageSmoothingQuality='high';
  for(const part of parts){
    const [x,y,r,b]=crops[part].bounds,w=(r-x)*density,h=(b-y)*density;
    const canvas=createCanvas(w*2,h*2),ctx=canvas.getContext('2d');
    views.forEach((k,i)=>{
      if(part==='cheek')face(k,mask,edges[i],ctx,i%2*w,(i>>1)*h,w,h);
      else raster(k,part,ctx,i%2*w,(i>>1)*h,w,h);
    });
    if(part==='cap')for(const x of [0,w])crown(ctx,x,w,h);
    const png=canvas.toBuffer('image/png'),file=part+'-views.png';
    fs.writeFileSync(path.join(dest,file),png);
    const tile=layout.tiles[part];
    pick.drawImage(canvas,0,tile.y,width,tile.rows);
    Object.assign(tile,{file,sha256:hash(png)});
    console.log(file,canvas.width,canvas.height,png.length);
  }
  pick.globalCompositeOperation='source-in';
  pick.fillStyle='black';
  pick.fillRect(0,0,width,height);
  const bytes=picks.toBuffer('image/png');
  layout.picker={file:'pick.png',width,height,sha256:hash(bytes)};
  fs.writeFileSync(path.join(dest,layout.picker.file),bytes);
  fs.writeFileSync(path.join(dest,'views.js'),'window.ProfileViews='+JSON.stringify(layout,null,2)+';\n'+
    'window.ProfileViews.edges=[\n'+edges.map(row=>'  '+JSON.stringify(row)).join(',\n')+'\n];\n');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
