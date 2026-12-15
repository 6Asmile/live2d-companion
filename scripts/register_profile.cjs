/* Fixed masks on the profile in the user's 2720 x 1530 turnaround sheet.
 * The coordinate grid is 3x the native crop (1870,300). Only the supplied
 * sheet and the already registered clean Flow face are sampled. No fonts,
 * paint strokes, online tools or generated fill. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const dev = require('node:module').createRequire(path.join(__dirname,'art-tools/package.json'));
const { createCanvas, Path2D, loadImage } = dev('@napi-rs/canvas');
const base = path.resolve(__dirname,'..');
const source = path.join(base,'source/asuna_refined');
const dest = path.join(base,'viewer/assets/asuna/daily/profile');
const ref = fs.readFileSync(path.join(source,'source/reference.png'));
const skin = fs.readFileSync(path.join(source,'parts/face.png'));
const hash=data=>crypto.createHash('sha256').update(data).digest('hex');
const cut={
  cheek: [[92,132,375,570],`M140 367 Q100 264 132 166 L310 145 L367 313 L348 431
    C325 490 291 531 246 545 C222 551 197 561 177 561 Q165 561 162 549
    Q157 526 146 514 Q141 508 140 495 Q140 492 131 488 Q124 485 125 469
    C124 456 110 439 104 425 Q101 420 106 418 C128 407 139 397 140 367 Z`],
  cap: [[54,35,574,642],`M64 338 C58 229 103 116 167 93 C234 61 276 39 347 44
    C448 49 536 112 551 250 L557 310 L553 399 L556 503 L572 636
    L408 637 L361 443 Q342 447 316 428 L303 376 L276 385
    Q257 435 226 459 Q264 405 257 338 L249 284 L241 320 L209 229
    Q219 264 207 322 Q199 248 174 196 L151 201
    Q126 266 144 365 Q116 345 102 302 Q102 347 114 371
    Q87 347 81 273 Z`],
  tail: [[526,135,708,538],`M538 257 Q609 200 575 144 Q620 197 573 245
    C604 244 636 274 642 324 Q652 391 696 410 Q659 411 636 380
    Q644 456 622 489 Q640 528 661 523 Q631 529 617 499
    Q605 523 585 531 Q613 501 582 426 Q576 472 554 494
    Q581 442 548 371 L529 305 Z`],
  lock: [[164,268,366,1135],`M263 296 Q277 325 274 416 C280 506 270 602 252 665
    C235 722 211 782 197 847 C179 938 197 1056 266 1127
    C213 1036 222 901 258 786 C287 690 342 557 348 341 L335 274 Z`]
};
const clamp=t=>Math.min(1,Math.max(0,t));
function ramp(start,end,n){
  const t=clamp((n-start)/(end-start));
  return t*t*(3-2*t);
}
// The two skin plates do not share a mesh. Pair their horizontal
// silhouettes in the same space, from the temples to the chin. A turn
// can then cross between them without exposing either underlying jaw.
function correspond(clean,side){
  const canvas=createCanvas(clean.width,clean.height),g=canvas.getContext('2d');
  g.drawImage(clean,0,0);
  const front=g.getImageData(0,0,clean.width,clean.height);
  const pixels=side.getImageData(0,0,side.canvas.width,side.canvas.height);
  const scale=1024/1752;
  function pair(im,row){
    let left=im.width,right=-1;
    for(let x=0;x<im.width;x++){
      if(im.data[(row*im.width+x)*4+3]<128)continue;
      left=Math.min(left,x);right=x;
    }
    if(right<left)throw new Error('No registered cheek on row '+row);
    return [left,right+1];
  }
  const rows=[];
  for(let y=312;y<=594;y+=2){
    const [left,right]=pair(front,Math.min(604,Math.floor((y-85)*1752/1024-265)));
    // Remove only the ear sitting outside the traced facial contour.
    const edge=y>433&&y<525?119.4-.34*(y-444):200;
    const x0=Math.min(edge,513-(633+left)*scale);
    const x1=Math.min(edge,(633+right)*scale-513);
    const [nose,ear]=pair(pixels,Math.min(428,Math.floor((y-200-1.62*ramp(516,593,y))/.758-88)));
    rows.push([x0,x1,nose+92,ear+92].map(n=>Math.round(n*100)/100));
  }
  return {start:312,step:2,rows};
}
// Take the contour from the ink on the reference. The original line is
// subpixel at the source resolution, so sample both sides of its centre
// and register the pigment inside the matte, away from the grey paper.
function faceSurface(g,clean,w,h,x,y){
  const src=g.getImageData(0,0,w,h).data;
  g.drawImage(clean,100,198,184,222,0,0,w,h);
  const dst=g.getImageData(0,0,w,h),rgba=dst.data;
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const k=4*(j*w+i);
    rgba[k+3]=src[k+3];
    if(!src[k+3]||j+y<354||i+x>280)continue;
    let sample=k,dist=5;
    for(let b=-4;b<=4;b++)for(let a=-4;a<=4;a++){
      const m=k+4*(b*w+a);
      if(src[m+3]<128)dist=Math.min(dist,Math.hypot(a,b));
      else if(src[m]<src[sample])sample=m;
    }
    const weight=(1-ramp(1.05,4.2,dist))*(1-ramp(118,199,src[sample]))*
      (1-ramp(245,276,i+x));
    for(let c=0;c<3;c++)rgba[k+c]+=(src[sample+c]-rgba[k+c])*weight;
  }
  g.putImageData(dst,0,0);
}
async function register(){
  const [art,clean]=await Promise.all([loadImage(ref),loadImage(skin)]);
  if(art.width!==2720||art.height!==1530||clean.width!==492||clean.height!==614)
    throw Error('Profile registration requires the original sheet and clean face');
  fs.mkdirSync(dest,{recursive:true});
  const crops={};let bridge;
  for(const [id,[bounds,shape]] of Object.entries(cut)){
    const [x,y,r,b]=bounds,w=r-x,h=b-y;
    const cv=createCanvas(w,h),g=cv.getContext('2d');
    g.imageSmoothingEnabled=true;
    g.imageSmoothingQuality='high';
    g.translate(-x,-y);
    g.save();g.clip(new Path2D(shape));
    g.drawImage(art,1870,300,292,402,0,0,876,1206);
    g.restore();g.resetTransform();
    if(id==='cheek')faceSurface(g,clean,w,h,x,y);
    const pixels=g.getImageData(0,0,w,h),rgba=pixels.data,copy=rgba.slice();
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
      const k=(j*w+i)*4;
      if(!copy[k+3])continue;
      const Y=j+y,X=i+x;
      if(id==='cap')rgba[k+3]*=1-ramp(502,630,Y);
      if(id==='lock')rgba[k+3]*=ramp(274,363,Y);
      // Undo the contribution from the pale backing at the outside
      // edges of the hair. Preserve the warm interior highlights.
      const red=copy[k],green=copy[k+1],blue=copy[k+2];
      const exterior=id==='tail'||id==='lock'&&Y>552||
        id==='cap'&&(X>516||X<122||Y<112);
      const matte=exterior?1-ramp(113,214,red)*(1-ramp(6,46,red-blue)):1;
      rgba[k+3]*=matte;
      if(id==='lock'&&Y>552){
        rgba[k+3]*=ramp(-2,12,green-blue)*(1-ramp(1.78,2.31,red/Math.max(1,green))*ramp(84,151,red));
      }
      const edge=Math.min(copy[k-1]||0,copy[k+7]||0,copy[k+3-4*w]||0,copy[k+3+4*w]||0);
      for(let c=0;c<3;c++){
        if(matte<.999){
          const paper=[237,240,244][c];
          rgba[k+c]=paper+(copy[k+c]-paper)/Math.max(.20,matte);
          continue;
        }
        if(edge<100)continue;
        const mid=copy[k+c];
        const avg=(copy[k+c-4]+copy[k+c+4]+copy[k+c-4*w]+copy[k+c+4*w])*.25;
        rgba[k+c]=mid+Math.max(-21,Math.min(19,(mid-avg)*1.35));
      }
    }
    g.putImageData(pixels,0,0);
    if(id==='cheek')bridge=correspond(clean,g);
    const data=cv.toBuffer('image/png');
    fs.writeFileSync(path.join(dest,id+'.png'),data);
    crops[id]={bounds,sha256:hash(data)};
  }
  const manifest={reference:hash(ref),clean:hash(skin),origin:[1870,300],scale:3,crops};
  fs.writeFileSync(path.join(dest,'registration.js'),'window.ProfileArt='+JSON.stringify(manifest,null,2)+
    ';\nwindow.ProfileArt.bridge='+JSON.stringify(bridge)+';\n');
}
register().catch(err=>{console.error(err);process.exitCode=1;});
