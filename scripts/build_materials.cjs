// Build a data atlas from the *registered* sprite coordinates. Each part gets
// a local volume prior plus a shallow, low-pass relief of the painted folds.
// No channel from a portrait of a different body or pose is projected here.
'use strict';
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
const dev=require('node:module').createRequire(path.join(__dirname,'art-tools/package.json'));
const {createCanvas,loadImage}=dev('@napi-rs/canvas');
const root=path.resolve(__dirname,'../viewer'),dir=path.join(root,'assets/asuna/daily');
const A=2048,gap=5;
const rgba=Buffer.alloc(4*A*A),maps={};
global.window={CHARACTERS:[]};
require('../viewer/asuna.js');
require('../viewer/assets/asuna/daily/bindings.js');
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
const gauss=(x,y)=>Math.exp(-x*x-y*y);
function smooth(a,w,h,rad){
  const t=new Float32Array(a.length),out=new Float32Array(a.length),r=1/(2*rad+1);
  for(let y=0;y<h;y++){
    let sum=0;
    for(let j=-rad;j<=rad;j++)sum+=a[y*w+clamp(j,0,w-1)];
    for(let x=0;x<w;x++){
      t[y*w+x]=sum*r;
      sum+=a[y*w+Math.min(w-1,x+rad+1)]-a[y*w+Math.max(0,x-rad)];
    }
  }
  for(let x=0;x<w;x++){
    let sum=0;
    for(let j=-rad;j<=rad;j++)sum+=t[clamp(j,0,h-1)*w+x];
    for(let y=0;y<h;y++){
      out[y*w+x]=sum*r;
      sum+=t[Math.min(h-1,y+rad+1)*w+x]-t[Math.max(0,y-rad)*w+x];
    }
  }
  return out;
}
function classify(key){
  if(key==='head_base')return ['face',.74,1];
  if(/^front_|^back_/.test(key))return ['hair',.41,.42];
  if(/ear[LR]|necklace|spray/.test(key))return ['gem',.23,1];
  if(/^(base_|neck|collar)/.test(key))return ['skin',.78,.34];
  if(/celeste_/.test(key)){
    if(/skirt/.test(key))return ['brocade',.59,.64];
    if(/bow|top/.test(key))return ['silk',.35,.75];
    return ['wool',.86,.56];
  }
  if(/^body_|^shoulder/.test(key))return ['plate',.36,.38];
  if(/iris|satin|jade/.test(key))return ['silk',.42,.4];
  return ['cloth',.66,.32];
}
function data(layer,im){
  const {w,h,kind,key,rough,x0,y0}=layer;
  const c=createCanvas(w,h),g=c.getContext('2d');
  g.imageSmoothingQuality='high';g.drawImage(im,0,0,w,h);
  const pixels=g.getImageData(0,0,w,h).data;
  const Y=new Float32Array(w*h),alpha=new Float32Array(w*h),z=new Float32Array(w*h);
  const edge=new Float32Array(w);
  const face=kind==='face',hair=kind==='hair',gem=kind==='gem',skin=kind==='skin';
  for(let i=0;i<w*h;i++){
    alpha[i]=pixels[i*4+3]/255;
    Y[i]=(.208*pixels[i*4]+.72*pixels[i*4+1]+.072*pixels[i*4+2])*alpha[i]/255;
    if(face&&alpha[i]>.1)edge[i%w]=Math.floor(i/w)+alpha[i];
  }
  // Smooth only the jaw trace, never the painted lips, eyes, or skin color.
  const jaw=face?smooth(smooth(edge,w,1,2),w,1,2):null;
  const lum=smooth(Y,w,h,1),weight=smooth(alpha,w,h,1);
  const slab=smooth(smooth(alpha,w,h,4),w,h,3);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x,u=(x+.5)/w,v=(y+.5)/h;
    const a=2*u-1,b=2*v-1;
    let volume;
    if(face){
      const hx=a,hy=(v-.54)*2.3;
      volume=.32+.57*Math.sqrt(Math.max(.015,1-.885*hx*hx-.56*hy*hy));
      volume+=.063*gauss(hx/.14,(hy-.28)/.24)+.04*gauss(hx/.10,(hy-.41)/.09)
        -.039*gauss((Math.abs(hx)-.40)/.22,(hy+.025)/.20);
    }else if(hair){
      volume=.35+.35*slab[i]+.14*(1-a*a)+.035*Math.sin(u*16);
    }else if(gem){
      volume=.21+.45*slab[i]+.23*(1-a*a);
    }else if(key.endsWith('_top')||key==='collar_bridge'){
      volume=.35+.20*slab[i]+.28*gauss(a/.66,(v-.26)/.29);
    }else if(key.endsWith('_skirt')){
      volume=.32+.18*slab[i]+.22*(1-a*a)-v*.043;
    }else volume=.27+.34*slab[i]+.14*(1-a*a);
    const y0=lum[i]/Math.max(.08,weight[i]);
    z[i]=volume+(y0-.53)*(face||skin?.008:gem?.32:hair?.068:.124);
  }
  const blur=smooth(z,w,h,1);
  if(!blur.every(Number.isFinite)||jaw&&!jaw.every(Number.isFinite))throw Error('Non-finite surface '+key);
  for(let y=-gap;y<h+gap;y++)for(let x=-gap;x<w+gap;x++){
    const xx=clamp(x,0,w-1),yy=clamp(y,0,h-1),i=yy*w+xx;
    const p=(y+y0)*A*4+(x+x0)*4;
    const factor=face?94:skin?5.2:gem?6:hair?9.2:10.8;
    const nx=(blur[i-(xx>0)]-blur[i+(xx<w-1)])*factor;
    const ny=(blur[i-(yy>0?w:0)]-blur[i+(yy<h-1?w:0)])*factor;
    const norm=Math.sqrt(nx*nx+ny*ny+1);
    rgba[p]=Math.round(127.5+127.5*nx/norm);
    rgba[p+1]=Math.round(127.5+127.5*ny/norm);
    rgba[p+2]=Math.round(255*clamp(z[i]));
    // Faces use constant roughness. Their free byte stores signed distance
    // to the chin, in source texels, instead of another copy of that constant.
    const grain=rough+(1-lum[i]/Math.max(.02,weight[i])-.47)*(gem?.27:.19);
    rgba[p+3]=Math.round(255*clamp(face?(jaw[xx]-yy-.5+16)/48:grain,.018,1));
  }
}
function uint(n){const b=Buffer.alloc(4);b.writeUInt32BE(n);return b;}
function chunk(name,bytes){
  const raw=Buffer.concat([Buffer.from(name),bytes]);
  return Buffer.concat([uint(bytes.length),raw,uint(zlib.crc32(raw))]);
}
function writePNG(){
  // Data texture: avoid premultiplication or sRGB profiles in canvas encoders.
  const stride=A*4+1,raw=Buffer.alloc(stride*A);
  for(let y=0;y<A;y++)rgba.copy(raw,y*stride+1,y*4*A,(y+1)*4*A);
  const png=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),
    chunk('IHDR',Buffer.concat([uint(A),uint(A),Buffer.from([8,6,0,0,0])])),
    chunk('IDAT',zlib.deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
  fs.writeFileSync(path.join(dir,'relief.png'),png);
  return png.length;
}
async function main(){
  const plan=[];
  for(const l of window.CHARACTERS[0].layers){
    if(l.src&&/^(back_|front_|head_base|neck|body_base|shoulder)/.test(l.id))plan.push([l.id,l.id==='body_base'?'assets/asuna/stage/tunic.png':l.src]);
  }
  for(const key of Object.keys(window.DailyArt.parts)){
    if(/^celeste_|^base_|^collar_bridge|_(top|skirt|upper|lower)$|^sock_/.test(key))
      plan.push([key,'assets/asuna/daily/'+key+'.png']);
  }
  const entries=[];
  for(const [key,src] of plan){
    const [kind,rough,scale]=classify(key),im=await loadImage(path.join(root,src));
    const f=Math.min(scale,(key.startsWith('celeste_')?536:key==='head_base'?500:298)/Math.max(im.width,im.height));
    let u=0,v=0,s=1,t=1,bmp=im;
    if(key.startsWith('celeste_')&&im.width===912){
      const dims={celeste_top:[128,72,652,804],celeste_bow:[340,206,236,244],celeste_necklace:[289,50,340,196],
        celeste_left:[5,65,328,1140],celeste_right:[572,181,330,1016]};
      const [x,y,w,h]=dims[key];
      u=x/im.width;v=y/im.height;s=w/im.width;t=h/im.height;
      bmp=createCanvas(w,h);
      bmp.getContext('2d').drawImage(im,x,y,w,h,0,0,w,h);
    }
    entries.push({key,src,kind,rough,im:bmp,u,v,s,t,w:Math.max(8,Math.round(bmp.width*f)),h:Math.max(8,Math.round(bmp.height*f))});
  }
  let x=gap,y=gap,depth=0;
  for(const l of entries.sort((a,b)=>b.h-a.h)){
    if(x+l.w+gap>A){x=gap;y+=depth+2*gap;depth=0;}
    if(y+l.h+gap>A)throw Error('Material atlas full at '+l.key+' row '+y);
    l.x0=x;l.y0=y;data(l,l.im);
    const dw=l.w/l.s,dh=l.h/l.t;
    maps[l.src]={kind:l.kind,rect:[(x-dw*l.u)/A,(y-dh*l.v)/A,dw/A,dh/A]};
    depth=Math.max(depth,l.h);x+=l.w+2*gap;
  }
  fs.writeFileSync(path.join(dir,'relief.js'),'window.DailyRelief='+JSON.stringify(maps)+';\n');
  console.log('Atlas',entries.length,'surfaces',y+depth+gap,'rows',writePNG(),'bytes');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
