// Build the wardrobe from the production sheets. No runtime image service or
// access to the user's Google account is needed. Run after pack_stage.cjs.
'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.join(__dirname,'..'),dev=require('node:module').createRequire(path.join(__dirname,'art-tools/package.json'));
const {createCanvas:canvas,Path2D,loadImage}=dev('@napi-rs/canvas');
const assets=path.join(root,'viewer/assets/asuna'),stage=path.join(assets,'stage');
const src=path.join(root,'source/asuna_daily'),dst=path.join(assets,'daily');
const rig=JSON.parse(fs.readFileSync(path.join(root,'source/asuna_stage/rig.json')));
fs.mkdirSync(dst,{recursive:true});
const rows={},parts={},images={};
const hash=buf=>crypto.createHash('sha256').update(buf).digest('hex');
function context(img){return img.getContext('2d');}
function crop(from,x=0,y=0,w=from.width,h=from.height,flip=false) {
  const c=canvas(w,h),g=context(c);
  if(flip){g.translate(w,0);g.scale(-1,1);}
  g.drawImage(from,-x,-y);
  return c;
}
function record(id,c,opts={}) {
  const out=c.toBuffer('image/png');
  fs.writeFileSync(path.join(dst,id+'.png'),out);
  images[id]=c;parts[id]={w:c.width,h:c.height,...opts,hash:hash(out)};
}
function clamp(n,a=0,b=1){return Math.max(a,Math.min(b,n));}
function measure(c){
  const w=c.width,h=c.height,{data}=context(c).getImageData(0,0,w,h);
  const list=[];
  let xmin=w,xmax=0,ymin=h,ymax=0;
  for(let y=0;y<h;y++){
    let l=w,r=-1,n=0;
    for(let x=0;x<w;x++)if(data[(y*w+x)*4+3]>128){l=Math.min(l,x);r=x;n++;}
    if(n>4){
      xmin=Math.min(xmin,l);xmax=Math.max(xmax,r);
      ymin=Math.min(ymin,y);ymax=y;
    }
    list.push([l,r,n]);
  }
  return {list,x:xmin,y:ymin,w:xmax-xmin+1,h:ymax-ymin+1};
}
// Matte clipped from a known 3x2 sprite sheet. Preserve thin brown linework
// at the AA boundary. Suppress only excess green, never teal fabric or gold.
async function sheet(file) {
  const img=await loadImage(path.join(src,file+'.jpg')),w=img.width/3,h=img.height/2;
  if(w!==832||h!==832)throw Error('Recalibrate the cell grid for '+file);
  const cells=[];
  for(let n=0;n<6;n++){
    const block=crop(img,w*(n%3),h*Math.floor(n/3),w,h),g=context(block);
    const d=g.getImageData(0,0,w,h),p=d.data;
    for(let i=0;i<p.length;i+=4){
      const r=p[i],green=p[i+1],b=p[i+2],excess=green-Math.max(r,b);
      if(excess<3)continue;
      const opacity=1-clamp((excess-32)/193);
      if(opacity<.075){p[i+3]=0;continue;}
      p[i+3]=Math.round(opacity*255);
      p[i+1]=Math.min(green,(r+b)*.5+2);
    }
    g.putImageData(d,0,0);
    const {x,y,w:cw,h:ch}=measure(block);
    const c=crop(block,x-2,y-2,cw+4,ch+4),m=measure(c);
    if(cw<70||ch<110)throw Error(file+' missing cell '+n);
    if(process.argv.includes('--inspect')){
      const W=c.width,H=c.height;
      const band=f=>{const [l,r]=m.list[Math.round((H-6)*f)+3];return Math.round(.5*(l+r))+'±'+Math.round(.5*(r-l));};
      console.log(file,n,[x,y,cw,ch].join(','),[.03,.12,.22,.45,.66,.83,.93,.98].map(band).join(' '));
    }
    cells.push({c,file,cell:n,box:[x-2+w*(n%3),y-2+h*Math.floor(n/3),cw+4,ch+4]});
  }
  return cells;
}
if(process.argv.includes('--inspect')) (async()=>{for (const f of process.argv.slice(3)) await sheet(f)})();

// Mesh bindings here are expressed in the same art pixels as the head.
// Cropping, row alignment and handedness are recorded separately. A right
// palm and a right dorsum have their thumbs on opposite sides of the cel.
function scaleTo(c,w,h){
  const q=canvas(Math.ceil(w),Math.ceil(h)),g=context(q);
  g.imageSmoothingEnabled=true;g.imageSmoothingQuality='high';
  g.drawImage(c,0,0,q.width,q.height);return q;
}
const handSpecs=[
  // atlas, cell, key, source anatomy, wrist x/y, distance to longest digit
  ['hands',0,'curled','R',113,662,147],['hands',1,'soft','R',239,690,173],
  ['hands',2,'offer','R',320,639,163],['hands',3,'peace','R',170,696,178],
  ['hands',4,'thumb','L',124,650,143],['hands',5,'ok','L',251,687,165],
  ['signs',0,'edge','L',104,689,166],['signs',1,'heart','R',198,573,130],
  ['signs',2,'flat','R',192,690,178],['signs',3,'fist','R',222,548,116],
  ['signs',4,'pinch','R',125,570,133],['signs',5,'promise','L',204,618,145]
];
function hands(sheets){
  for(const [sheet,cell,key,anatomy,x,y,length] of handSpecs) {
    const {c,box}=sheets[sheet][cell], scale=length/y;
    const part=scaleTo(c,c.width*scale*2.55,c.height*scale*2.55);
    const [wl,wr]=measure(c).list[y];
    // The last part of the wrist is an overlap tab. Fade the cut edge over
    // the skin below, including during a small bend of the hand.
    const g=context(part),ramp=g.createLinearGradient(0,part.height*.942,0,part.height*.999);
    ramp.addColorStop(0,'#fff');ramp.addColorStop(1,'#ffffff00');
    g.globalCompositeOperation='destination-in';g.fillStyle=ramp;g.fillRect(0,0,part.width,part.height);
    record('palm_'+key,part,{sheet,box,origin:[x*part.width/c.width,y*part.height/c.height],
      scale:c.height*scale/part.height,anatomy,wrist:(wr-wl)*scale/2});
  }
}
// The equipment sources used to include a baked strip of skin above the boot
// and the glove. Trace only the top edge of the red piping, per column.
async function isolateTrim(file,name,from,to,limits){
  const c=crop(await loadImage(path.join(stage,file+'.png'))),w=c.width,h=c.height;
  const g=context(c),data=g.getImageData(0,0,w,h),p=data.data;
  const guide=limits.sort((a,b)=>a[0]-b[0]);
  for(let x=0;x<w;x++){
    const idx=guide.findIndex(pair=>pair[0]>x);
    let y0=idx<0?guide.at(-1)[1]:guide[Math.max(0,idx-1)][1];
    if(idx>0){
      const [l,a]=guide[idx-1],[r,b]=guide[idx];y0=a+(b-a)*(x-l)/(r-l);
    }
    for(let y=Math.max(from,Math.round(y0)-16);y<Math.min(to,Math.round(y0)+17);y++){
      const i=(y*w+x)*4;
      if(p[i+3]>128&&p[i]>p[i+1]*1.55&&p[i+1]<116&&p[i+2]<132){
        y0=y-2;break;
      }
    }
    for(let y=0;y<Math.round(y0);y++)p[(y*w+x)*4+3]=0;
  }
  g.putImageData(data,0,0);record(name,c,{...pickMeta(file),source:file});
}
function pickMeta(key){
  const {origin,bindScale}=rig.parts[key];return {origin,bindScale};
}
function paint(w,h,ox,oy,fn) {
  const c=canvas(w,h),g=context(c);g.translate(ox,oy);
  g.lineCap=g.lineJoin='round';
  const grad=(x1,y1,x2,y2,...cols)=>{
    const r=g.createLinearGradient(x1,y1,x2,y2);
    for(const [i,v] of cols.entries())r.addColorStop(i/(cols.length-1),v);
    return r;
  };
  function shape(path,fill,stroke,width=3.3){
    const p=new Path2D(path);
    if(fill){g.fillStyle=fill;g.fill(p);}
    if(stroke){g.lineWidth=width;g.strokeStyle=stroke;g.stroke(p);}
    return p;
  }
  const line=(p,col,w)=>shape(p,null,col,w);
  const clip=(p,cb)=>{g.save();g.clip(p);cb();g.restore();};
  fn({shape,grad,line,clip,g});g.resetTransform();return c;
}
// On the right edge (+x) of each leading cel the reflected light is cooler.
// No clothing is baked into the four independent limb meshes.
const skin='#74433b',mid='#ffd8ba',light='#fff0d6',shade='#eeb198';
const cloth='#28253f';
function anatomy(){
  const body=(key,w,h,ox,oy,fn)=>{
    const art=paint(w,h,ox,oy,fn);
    const g=context(art),blend={knee:[[0,0],[.26,.84],[.72,.91],[1,0]],
      lower:[[0,0],[.053,0],[.118,.88],[.153,1],[.902,1],[.928,0],[1,0]],
      shin:[[0,0],[.076,0],[.124,1],[1,1]]}[key];
    // Pigment is tied to the surface. Seed it once per part so it
    // cannot shimmer in motion. Keep the antialiased alpha untouched.
    const grain=g.getImageData(0,0,w,h);
    let rng=0x3cb417+key.charCodeAt(0)*37;
    for(let k=0;k<grain.data.length;k+=4){
      if(grain.data[k+3]<96)continue;
      rng=(Math.imul(1664525,rng)+1013904223)>>>0;
      const value=(rng/4294967296-.5)*6.2;
      grain.data[k]+=value*.79;grain.data[k+1]+=value;grain.data[k+2]+=value*.82;
    }
    g.putImageData(grain,0,0);
    if(blend){
      const ramp=g.createLinearGradient(0,0,0,h);
      for(const [stop,a] of blend)ramp.addColorStop(stop,'rgba(255,255,255,'+a+')');
      g.globalCompositeOperation='destination-in';g.fillStyle=ramp;g.fillRect(0,0,w,h);
    }
    record('base_'+key,art,{origin:[ox,oy]});
  };
  body('upper',164,501,82,81,({shape,line,grad,clip})=>{
    const p=shape('M-55 57 C-61 6 -66 -55 -18 -63 Q34 -72 52 -28 C73 49 48 147 45 218 Q41 292 39 354 C37 411 -34 407 -40 357 Q-51 295 -49 248 C-46 179 -58 137 -55 57Z',
      grad(-59,0,59,0,'#eda98b','#ffcfb0','#ffe4c7','#ffeacf','#ffe3c7','#f6bc9c'),skin,3.4);
    clip(p,()=>{
      shape('M-74 -86 L-31 -65 Q-49 30 -39 87 Q-44 195 -28 272 L-49 399H-92Z','#b66b5737');
      shape('M-27 -39 Q-12 -58 6 -44 Q-23 -29 -27 -39','#fff7e7d8');
      line('M24 107 Q39 125 37 183','#ad55464d',2.3);
      shape('M-64 184 Q-44 243 -16 264 Q-34 260 -51 245Z','#a8544b21');
      shape('M7 38 Q21 29 28 59 C33 101 14 148 16 187 Q5 124 7 38Z',grad(6,53,24,166,'#fffce956','#ffe8c900'));
      line('M-36 21 Q-34 -14 -9 -20 M16 -29 L22 -26','#ffefd69e',2.4);
      line('M-42 260 Q-36 281 -27 288 M24 301 Q35 293 37 278','#ac61442e',2.2);
      shape('M12 306 Q32 334 45 318 L56 373 L-8 397Z','#cb77682b');
    });
  });
  body('lower',138,421,69,60,({shape,grad,line,clip})=>{
    const p=shape('M-37 -12 Q-26 -51 7 -44 Q42 -36 41 6 C53 69 33 163 29 227 Q25 271 23 321 Q-3 339 -22 321 Q-25 273 -30 229 C-40 169 -52 63 -37 -12Z',
      grad(-45,0,44,0,'#df937f','#ffd3af','#ffdec1','#ffebcf','#ffe1c3','#eca487'),skin,3);
    clip(p,()=>{
      shape('M-47 -20 Q10 20 47 -3 L62 -76 H-65Z','#cd6f5c16');
      shape('M-38 -4 Q-25 -7 5 -3 Q28 -3 42 7 L42 63 Q21 57 -5 45 Q-29 44 -48 78Z',
        grad(0,0,6,62,'#dd886563','#f0a57213','#f9d3ac00'));
      shape('M-46 38 C-20 98 -35 133 -18 167 L-29 286 L-55 292Z','#b9685032');
      shape('M10 70 Q29 59 29 87 Q18 151 11 201 Q16 120 10 70Z','#fff9dc59');
      line('M-21 7 Q-7 14 13 12 M15 11 L22 7','#b35d4f59',1.85);
      line('M-15 15 Q0 21 13 17 M33 42 Q40 48 31 62','#fff8e396',2.1);
      line('M-14 227 Q-8 257 -2 282 M9 234 Q5 269 9 289','#b969562b',1.7);
      line('M-17 298 Q-4 305 16 298','#a86f5245',2.1);
      line('M-22 274 Q-11 291 15 288','#bb6e553b',2.3);
    });
  });
  body('thigh',246,590,123,508,({shape,grad,clip,line})=>{
    const p=shape('M-91 -478 Q-105 -315 -76 -165 C-64 -102 -56 -62 -54 1 Q-51 61 -3 63 Q45 62 49 25 Q56 -61 69 -134 C84 -222 105 -361 95 -468 Q-1 -507 -91 -478Z',
      grad(-94,0,94,0,'#da8f7e','#f7bd9e','#ffe1c3','#ffeccc','#ffe2bf','#f9c5a3','#d58979'),skin,3.5);
    clip(p,()=>{
      shape('M-115 -476 L-76 -460 C-88 -369 -54 -146 -24 -54 Q-40 38 0 88 H-121Z','#d8826955');
      shape('M-120 -490H110V-174 Q35 -113 -108 -184Z',grad(0,-430,0,-202,'#7d3f45be','#be775f50','#bc7d6900'));
      shape('M-85 -230 Q-27 -140 -43 -66 Q-37 -25 -20 -8 L-62 -2Z','#d0816d30');
      shape('M14 -275 C44 -248 45 -187 27 -136 Q8 -189 14 -275Z',grad(15,-264,19,-140,'#fff1d400','#ffffe755','#fff6cb0d'));
      line('M17 -247 Q24 -200 18 -164','#fffae68d',4);
      line('M37 -99 Q49 -90 44 -65 M-49 -86 L-42 -54','#b5745b38',2.3);
      shape('M-58 -76 Q0 -122 67 -77 V43 L-60 53Z',grad(0,-88,0,11,'#ffbd8400','#f0a07124','#edac8940'));
    });
  });
  body('shin',168,690,84,67,({shape,grad,clip,line})=>{
    const p=shape('M-51 0 Q-43 -48 4 -57 Q47 -45 50 7 C51 97 75 160 51 261 Q33 364 29 493 L29 583 Q3 614 -30 588 L-29 505 Q-33 389 -55 266 Q-73 198 -63 121Z',
      grad(-63,0,65,0,'#edab91','#ffd5b4','#ffe5c5','#ffebce','#ffdec2','#f3b699','#d28a79'),skin,3.5);
    clip(p,()=>{
      shape('M-89 -15 Q-21 35 -34 87 C-63 196 -21 312 -15 497 L-36 615 H-84Z','#c55e5238');
      shape('M-17 16 Q11 47 6 94 C-1 162 -9 245 -6 365 Q-18 277 -14 213 Q-21 113 -25 56Z','#a9523e21');
      shape('M17 78 Q51 138 22 222 C8 236 21 151 11 105Z',grad(21,74,22,263,'#fff6e100','#fff7da77','#fff8d800'));
      line('M22 115 Q29 152 23 190 M20 195 L19 203','#fff5dac1',4);
      line('M-22 70 Q-19 134 -20 153 M-33 315 L-31 337 M15 364 Q8 412 13 443','#b05f4930',2.1);
      shape('M36 191 Q42 241 31 299 Q13 337 22 413 L55 315 L79 177Z','#d1715330');
      shape('M-67 550 Q-37 542 -6 564 Q21 568 43 541 L49 606 H-70Z','#be5f4a3c');
    });
  });
  body('knee',134,161,67,83,({shape,line,grad,g})=>{
    shape('M-51 -57 Q-4 -82 47 -40 L49 35 Q42 76 5 69 Q-42 65 -50 37Z',
      grad(-56,0,51,0,'#edac90','#ffc3a4','#ffd1b0','#ffdbb7','#fac5aa','#f4ae96'));
    shape('M-41 -36 Q-8 -54 16 -42 Q43 -24 36 9 Q29 35 9 42 Q-27 38 -32 19 Q-43 -4 -41 -36Z',
      grad(-35,-27,21,47,'#f39b7c36','#ffe2be67','#ffdfb967','#d9886947'));
    shape('M-10 33 Q11 38 26 22 Q14 44 4 44 Q-7 42 -10 33Z','#d5785f38');
    line('M-22 -12 Q-19 -26 -8 -26 M0 -27 L7 -26','#fff5dfa4',3.2);
    line('M-38 -4 L-36 11 M26 -29 Q32 -26 34 -16 M-13 48 L-5 49','#a5583e47',2.1);
    line('M-29 28 Q-25 36 -16 38 M10 37 Q20 32 25 21 M26 -6 L29 6','#b5584732',2.2);
    g.globalCompositeOperation='destination-in';
    g.fillStyle=grad(-54,0,51,0,'#ffffff00','#ffffffd0','#fff','#ffffffeb','#ffffff00');
    g.fillRect(-67,-83,134,161);
  });
  body('foot',139,228,69,49,({shape,line,grad})=>{
    shape('M-29 -22 Q-1 -37 28 -22 Q38 41 46 80 Q58 122 43 149 Q32 166 0 168 Q-58 164 -49 111 Q-46 71 -29 -22Z',
      grad(-50,0,50,0,'#eda791','#ffd4af','#ffe1bf','#ffeacc','#f6c4a5','#e29687'),skin,3);
    line('M-17 13 Q4 27 24 11 M-43 121 Q-15 111 18 126 M-29 74 Q-17 57 -20 29 M25 76 Q18 53 18 33','#b9685757',2.2);
    shape('M-41 130 Q0 119 44 127 Q33 162 10 163 Q-36 164 -41 130Z','#edaa8c5c');
    line('M-17 144 L-13 160 M2 147 L5 162 M20 143 L24 157 M34 136 L38 148','#ae615194',2);
    line('M-29 143 L-25 144 M-7 146 H-3 M11 145 H14','#fffae3c5',3);
  });
  require('./training-art.cjs')({paint,record});
}

function fabric(){
  const make=(id,w,h,ox,oy,fn)=>{
    const art=paint(w,h,ox,oy,fn);
    if(id.startsWith('practice_')||id.startsWith('instep_')){
      // Hide the registration tab inside the stocking instead of drawing
      // a second open cuff on top of it when the ankle flexes.
      const g=context(art),ramp=g.createLinearGradient(0,oy-20,0,oy+13);
      ramp.addColorStop(0,'#ffffff00');ramp.addColorStop(1,'#fff');
      g.globalCompositeOperation='destination-in';g.fillStyle=ramp;g.fillRect(0,0,w,h);
    }
    record(id,art,{origin:[ox,oy]});
  };
  const dark=['#191d31','#383b54','#47485d','#34384f','#171a30'];
  const cream=['#bebed1','#e1e1ef','#fffdf5','#f2f1fa','#c7c8db'];
  const trim='#dcb364';
  // Socks stop at the ankle. A separate instep moves with the current shoe
  // rather than rotating the entire calf when the player pushes off.
  for(const [name,top,palette,outline] of [['navy',82,dark,'#1e1c31'],['crew',416,cream,'#5a5567'],['tights',-50,dark,'#1a192d']]){
    make('sock_'+name,168,700,84,68,({shape,grad,clip,line,g})=>{
      g.save();g.beginPath();g.rect(-88,top,176,706);g.clip();
      const cap=name==='tights'?'M-58 -39 Q-35 -13 0 -18 Q35 -26 56 -44 C55 31 66 92 64 180':
        'M-53 -52 L50 -55 C51 27 66 92 64 180';
      const p=shape(cap+' Q60 268 44 334 C40 373 35 417 36 461 Q31 519 39 546 L42 588 Q8 622 -42 591 Q-34 545 -38 480 C-45 364 -65 250 -68 195 Q-72 110 '+(name==='tights'?'-58 -39Z':'-53 -52Z'),
       grad(-60,0,60,0,...palette),name==='tights'?'#212338b4':outline,3.8);
      clip(p,()=>{
        const band=(y,c,w)=>line('M-80 '+y+' Q0 '+(y+17)+' 80 '+y,c,w);
        if(top>0){
          band(top-4,outline,20);band(top+7,name==='navy'?'#535872':'#e4e6f4',10);
          band(top+16,name==='navy'?trim:'#48889f',name==='navy'?3:10);
          band(top+30,name==='navy'?'#9296b3':'#dd8665',4);
        }
        if(name==='tights'){
          // The calf overlaps the thigh with a curved reinforced knee panel.
          // Extend the transverse value gradient into the seam, then fade
          // into the narrower calf shading below the crease.
          shape('M-59 -38 Q-32 0 16 -16 Q45 -24 57 -43 L56 -23 Q30 -3 -13 -4 Q-42 -5 -58 -27Z','#252843b3');
          shape('M-58 -15 C-35 -3 -28 5 -6 2 Q-31 12 -56 1Z','#12162c55');
          shape('M61 12 Q39 36 5 38 Q39 38 63 28Z','#1a1b354a');
          line('M-54 -31 Q-27 -6 -3 -10 Q28 -13 53 -34','#b9b6d343',2.5);
          line('M-51 30 Q-29 48 14 46 M25 58 Q47 48 54 37','#1a1c3299',2.7);
          line('M-24 32 Q-7 36 13 31 M-52 72 Q-32 78 -20 90','#d6d7ec26',3.4);
          line('M47 91 Q56 168 48 237 T26 421','#908fa129',2.5);
        }
        line('M-47 485 Q-19 509 21 494 M41 535 Q14 557 -15 545 M-19 496 Q-3 482 28 489','#14173446',3.6);
        line('M-25 513 Q5 508 32 520 M12 530 L30 530','#ffffff4d',3.4);
      });g.restore();
    });
  }
  make('sock_thigh',246,594,123,508,({shape,grad,line})=>{
    shape('M-98 -478 Q-111 -323 -81 -166 Q-58 -55 -56 11 Q-52 74 3 68 Q50 61 53 18 Q66 -107 85 -209 Q107 -367 98 -479 Q5 -488 -98 -478Z',grad(-100,0,100,0,...dark),cloth,4);
    line('M-59 -21 Q-15 0 49 -17','#25243b',3);
    line('M-60 -70 Q-37 -56 -12 -54 M23 -43 Q36 -42 57 -57','#181b354f',3);
    line('M56 -46 Q66 -113 72 -172 T85 -341','#9397bb3d',2.7);
    line('M-34 -232 Q-27 -301 -40 -390','#9b99c322',4.2);
  });
  for(const [name,palette] of [['dark',dark],['white',cream]]){
    make('instep_'+name,143,222,71,55,({shape,grad,line})=>{
      shape('M-34 -37 Q-2 -30 34 -38 Q31 13 39 49 L44 120 L-48 117 Q-34 41 -34 -37Z',grad(-41,0,38,0,...palette),name==='dark'?cloth:'#786e7a',3.4);
      line('M-23 -9 Q12 11 37 -11','#13122b26',3);
    });
  }
  // Opaque training socks in the layer check. The cuff follows the shin
  // and the heel and toe of the sock pivot from the ankle.
  make('practice_sock',166,242,83,57,({shape,line,grad})=>{
    const seam='#847985';
    shape('M-36 -28 Q-4 -20 36 -29 L39 20 C42 73 48 91 53 114 C60 141 52 161 30 169 Q-3 184 -35 163 Q-50 155 -49 125 Q-46 97 -37 42Z',
      grad(-51,0,52,0,'#ada7b4','#e3dfe6','#fcf9ef','#f9f7ef','#ded7db','#b3adbb'),seam,3);
    shape('M-47 123 Q-20 113 7 124 Q33 131 55 121 Q57 152 37 164 Q1 185 -34 162 Q-52 154 -47 123Z',
      grad(-51,121,52,144,'#8598a5','#bbcccf','#e0ded4','#a8bdc5','#798f9c'),seam,2);
    line('M-35 2 Q-18 13 8 11 M-25 37 Q8 28 26 40 M-18 98 Q-3 101 22 92','#79768568',3);
    line('M-15 135 Q18 142 38 131','#fffefed4',3);
  });
  make('practice_turn',242,245,75,60,({shape,line,grad,clip})=>{
    const p=shape('M-36 -28 Q-4 -17 36 -27 C33 36 66 67 115 93 Q154 109 150 137 Q148 163 110 169 Q68 184 27 142 Q12 126 -28 117 Q-56 109 -51 74 Q-36 24 -36 -28Z',
      grad(-46,24,122,150,'#afa7b3','#fffaf0','#e1dddf','#faf8ee','#efeae5','#b5aebb'),'#7a6e7b',3);
    clip(p,()=>{
      shape('M-66 57 Q-20 49 -12 122 Q-37 119 -75 97Z','#a3b9bf','#6c8895',2);
      shape('M122 89 Q80 101 65 171 L125 194 L182 141 L165 88Z',grad(116,99,118,168,'#e8e2d9','#b8c7c8','#96acb5'),'#758e95',2.4);
      line('M-39 23 Q2 41 28 18 M-13 66 Q18 57 43 64 M31 97 Q69 92 83 79','#9d8e967a',3);
      line('M-38 96 Q-24 107 7 110 C65 136 67 174 153 145','#866f803c',6);
      line('M82 151 Q90 123 111 110 M-38 65 Q-32 83 -32 94','#fffcf0ae',3);
    });
  });
}
// Register independent clothing cutouts to the standing pose. A sleeve is
// straightened along its seam once here, then bent live from the elbow.
function garment(set,key,{c,box,file},w,h,ox,oy,axis=null) {
  let result=scaleTo(c,w*1.5,h*1.5),origin=[ox*1.5,oy*1.5];
  if(axis){
    result=canvas(Math.ceil(w*2.25),Math.ceil(h*1.5));
    const g=context(result);origin[0]=result.width/2;
    const source=scaleTo(c,Math.round(w*1.5),result.height);
    for(let y=0;y<result.height;y++){
      const f=clamp(y/(result.height-1))*(axis.length-1);
      const frac=axis[Math.floor(f)]+(axis[Math.ceil(f)]-axis[Math.floor(f)])*(f%1);
      g.drawImage(source,0,y,source.width,1,Math.round(origin[0]-frac*source.width),y,source.width,1);
    }
  }
  // Only the front lip of a cuff is visible when worn. Paint the elbow
  // return and follow the front piping of the two separate upper sleeves.
  const g=context(result);
  if(key==='lower'){
    const w=result.width,h=result.height;
    g.save();
    const edge=h-42;
    g.globalCompositeOperation='destination-in';
    const clip=new Path2D('M0 58 Q'+w/2+' -61 '+w+' 90 L'+w+' '+(edge+61)+' Q'+w/2+' '+(edge+7)+' 0 '+(edge-6)+'Z');
    g.fill(clip);g.restore();
    const fillet=paint(w,92,0,0,({shape,grad,line})=>{
      const form=set==='sailor';
      const colors=form?['#bca690','#efdeca','#fff3dd','#fcf0dd','#e8d4bd','#c6af98']:
        ['#346d85','#40819b','#67bdd0','#76cbd9','#60b2c6','#407994'];
      const x=w/2;
      shape('M'+(x-83)+' 74 C'+(x-89)+' -10 '+(x+76)+' -22 '+(x+84)+' 68 L'+(x+79)+' 81 Q'+x+' 70 '+(x-83)+' 80Z',grad(x-85,0,x+85,0,...colors),null);
      line('M'+(x-83)+' 74 C'+(x-89)+' -10 '+(x+76)+' -22 '+(x+84)+' 68',form?'#624f40':'#2c4453',3);
      line('M'+(x-72)+' 43 Q'+(x-38)+' 56 '+(x-9)+' 60',form?'#bea88d':'#397991',3);
    });
    g.drawImage(fillet,0,0);
    const a=set==='sailor'?'#1d2439':'#715c4e';
    g.save();g.globalCompositeOperation='destination-out';
    g.fill(new Path2D('M-10 '+(h-77)+' Q'+(w*.53)+' '+(h-51)+' '+(w+10)+' '+(h+5)+' L'+(w+10)+' '+(h+8)+' H-10Z'));
    g.restore();
    g.save();g.globalCompositeOperation='source-atop';
    g.strokeStyle=a;g.lineWidth=4;
    g.stroke(new Path2D('M-10 '+(h-77)+' Q'+(w*.53)+' '+(h-51)+' '+(w+10)+' '+(h+5)));g.restore();
  }else if(key==='skirt'&&set==='sailor'){
    // Remove the far half of the illustrated waistband. The shirt ends
    // behind its near lip, even on imported fabrics using the same UVs.
    const w=result.width;
    g.save();g.globalCompositeOperation='destination-out';
    g.fill(new Path2D('M0 -6H'+w+'V17H626 Q426 79 226 17H0Z'));
    g.restore();
  }else if(key==='upper'&&set==='sport'){
    const w=result.width,h=result.height;
    g.save();g.globalCompositeOperation='destination-out';
    g.fill(new Path2D('M-10 '+(h-8)+' Q'+(w*.48)+' '+(h-58)+' '+(w+10)+' '+(h-94)+' L'+(w+10)+' '+(h+8)+' H-10Z'));
    g.restore();
  }
  record(set+'_'+key,result,{sheet:file,box,origin,bindScale:[2/3,2/3]});
}
function clothing(sheets){
  for(const set of ['sailor','sport']){
    const [top,skirt,cap,cuff]=sheets[set],formal=set==='sailor';
    const torso=canvas(608,877),g=context(torso);
    g.imageSmoothingEnabled=true;g.imageSmoothingQuality='high';
    // The neck ends at 676, shoulders at 707 and the waist seam at 1120.
    if(formal){
      // The sailor's modesty panel must meet the collar. A second crew
      // neck would otherwise show through the neckline when looking down.
      const bib=paint(608,877,0,0,({shape,grad,line})=>{
        shape('M205 59 Q297 153 408 62 L392 160 Q313 201 228 162Z',
          grad(228,100,393,126,'#c7b3a2','#f9ebd0','#fff7e1','#ebd5bc','#b89483'),'#684f47',3);
        line('M230 98 Q301 154 381 100','#c0925c',3);
      });
      g.drawImage(bib,0,0);g.drawImage(top.c,93,25,428,569);
    }else{
      g.drawImage(top.c,80,50,454,578);
      // Open the hood at the ribbed collar, leaving the zipper and the
      // outer seam intact, to let the neck actually sit in the garment.
      g.save();g.globalCompositeOperation='destination-out';
      g.fill(new Path2D('M197 47H416 Q403 58 382 68 Q382 86 365 105 Q301 134 245 105 Q224 76 226 69Z'));
      g.restore();
      const collar=paint(608,877,0,0,({shape,grad,line})=>{
        shape('M239 98 Q301 124 370 98 L360 116 Q305 140 246 115Z',
          grad(236,102,368,108,'#2d6275','#508ca0','#69aab4','#37718d'),'#28425b',2.6);
        line('M247 104 Q303 129 364 104','#93d4d6',2.4);
      });
      g.drawImage(collar,0,0);
    }
    record(set+'_top',torso,{sheet:set,box:top.box});
    garment(set,'skirt',skirt,formal?568:523,formal?457:360,formal?284:261.5,formal?31:21);
    if(formal){
      garment(set,'upper',cap,171,267,85,62,[.39,.40,.47,.53,.53]);
      // The button cuff can be worn with a full blouse sleeve.
      record('sailor_bridge',paint(164,300,82,-130,({shape,grad,line})=>{
        shape('M-64 149 Q-45 228 -51 270 Q-67 295 -48 321 Q-55 392 -17 406 Q29 420 49 383 Q66 345 49 302 Q60 260 53 230 L58 141Z',grad(-59,0,60,0,'#c9b5a3','#ffefd4','#fff6e2','#e9decd','#b9a091'),'#635043',3.5);
        line('M-50 272 Q-43 255 -14 249 M-53 297 Q-26 326 11 328 M54 237 Q42 251 35 267','#ad887098',3);
      }),{origin:[82,-130]});
      garment(set,'lower',cuff,158,375,79,51,[.64,.62,.48,.35,.25]);
    }else{
      garment(set,'upper',cap,178,479,89,79,[.34,.40,.48,.55,.62]);
      garment(set,'lower',cuff,166,377,83,54,[.64,.59,.46,.32,.27]);
    }
  }
}
// Positive x points towards the outstep for the shoe on screen right.
// Lift and toe pivot are computed per-frame, measured from the same sole.
function footwear(sheets){
  const register=(set,pose,item,ankle,span,height,opening)=>{
    const {c,file,box}=item,shoe=crop(c);
    if(opening){
      const g=context(shoe);g.globalCompositeOperation='destination-out';
      g.fill(new Path2D(opening));
    }
    const f=span/c.width,fy=height/c.height;
    const tex=scaleTo(shoe,span*2,height*2);
    record(set+'_'+pose,tex,{sheet:file,box,bindScale:[.5,.5],origin:[ankle*f*2,tex.height-350],pose});
  };
  const foot=[
    ['front',171,121,221,'M-8 -8H350V22 Q174 102 -8 23Z'],
    ['turn',151,170,217,'M-8 -8H296V39 Q146 80 -8 16Z'],
    ['side',165,205,213,'M-8 -8H320V44 Q162 77 -8 15Z'],
    ['profile',180,244,205,'M-8 -8H342V23 Q173 67 -8 26Z'],
    ['push',249,209,229,'M-8 -8H462V160 Q151 75 102 -7Z'],
    ['flex',155,226,208,'M-8 -8H334V2 Q117 68 -8 125Z']
  ];
  for(const [n,[pose,...a]] of foot.entries())register('boot',pose,sheets.boots[n],...a);
  register('loafer','front',sheets.sailor[4],140,116,163,'M-6 -4H286V79 Q140 134 -6 70Z');
  register('loafer','side',sheets.sailor[5],130,205,154,'M-6 -4H258V97 Q86 81 -6 -3Z');
  register('trainer','front',sheets.sport[4],165,134,188,'M-5 -3H325V77 Q162 136 -5 69Z');
  register('trainer','side',sheets.sport[5],178,209,184,'M-5 -4H324V54 Q92 137 -5 -3Z');
}
async function build(){
  const sheets={};
  for(const key of ['hands','signs','boots','sailor','sport'])sheets[key]=await sheet(key);
  hands(sheets);anatomy();fabric();clothing(sheets);footwear(sheets);
  await isolateTrim('thigh','boot_thigh',60,134,[[21,75],[73,89],[115,114],[165,87],[212,75]]);
  await isolateTrim('upper_L','glove_L',172,315,[[162,181],[175,195],[195,248],[220,270],[237,309],[265,320]]);
  const r=await loadImage(path.join(stage,'upper_R.png')),arm=canvas(r.width,r.height),g=context(arm);
  g.clip(new Path2D('M56 315 Q79 282 86 255 Q62 244 65 224 Q74 202 85 196 Q70 152 86 157 Q73 116 96 127 L109 87 H189 V500 H0 V324Z'));
  g.drawImage(r,0,0);record('glove_R',arm,{source:'upper_R'});
  await require('./atelier.cjs')({canvas,loadImage,src,record,scaleTo,measure,handSpecs,Path2D,images,paint});
  await require('./forge-art.cjs')({canvas,src,loadImage,record,Path2D});
  await require('./register_cardigan.cjs')({canvas,src,loadImage,record});
  const manifest={version:1,space:rig.space,handSpecs,parts};
  fs.writeFileSync(path.join(src,'bindings.json'),JSON.stringify(manifest,null,2)+'\n');
  fs.writeFileSync(path.join(dst,'bindings.js'),'window.DailyArt='+JSON.stringify(manifest)+';\n');
  console.log('Registered '+Object.keys(parts).length+' reusable body, gesture and outfit parts.');
}
if(!process.argv.includes('--inspect'))build().catch(e=>{console.error(e);process.exitCode=1;});
