// A reproducible fabric example for the local pattern importer. Solid
// piping follows the source UV. Tartan converges toward the waist seam.
'use strict';
const fs=require('node:fs'),path=require('node:path');
const dev=require('node:module').createRequire(path.join(__dirname,'art-tools/package.json'));
const {loadImage,createCanvas}=dev('@napi-rs/canvas');
const root=path.resolve(__dirname,'..');
const dest=path.join(root,'viewer/assets/asuna/daily');
const clamp=(x,l=0,h=1)=>Math.max(l,Math.min(h,x));
function stripe(t,repeat,width){
  const d=Math.abs(t-repeat*Math.round(t/repeat));
  return clamp((width+.9-d)/1.2);
}
const mix=(a,b,t)=>a+(b-a)*t;
function dye(data,index,x,y,cut){
  let [r,g,b,alpha]=data.subarray(index,index+4);
  if(!alpha)return;
  const v=.28*r+.54*g+.18*b;
  const replace=(rgb,a)=>{r=mix(r,rgb[0],a);g=mix(g,rgb[1],a);b=mix(b,rgb[2],a);};
  const indigo=b-r>5&&b>g+3;
  const ribbon=r-g>23&&g<100&&r-b>29&&b+15>g;
  if(indigo||cut==='sailor_skirt'&&v<148&&b>r){
    replace([v*.63,v*1.26+3,v*1.18],.93);
    if(cut==='sailor_skirt'&&y>97&&y<592&&(y<558||Math.abs(x-426)<314)){
      const h=(y-97)/484,dx=(x-426)/(1+.67*h),dy=y+dx*dx*h*.00037;
      const opaque=clamp((v-18)/39);
      const light=stripe(dx,92,17),cross=stripe(dy,122,18);
      replace([v*.59,1.84*v,1.58*v],(.34*light+.29*cross)*opaque);
      replace([v*.29,v*.76,v*.60],(.41*stripe(dx-37,92,10)+.38*stripe(dy-39,122,10))*opaque);
      const pin=Math.max(stripe(dx-26,92,1.5),stripe(dy-32,122,1.7));
      replace([v*2.64,v*2.33,v*1.62],.6*pin*opaque);
      replace([v*1.63,v*2.0,v*1.86],Math.max(stripe(dx-47,92,1),stripe(dy-59,122,1))*.61*opaque);
    }
  }else if(ribbon&&cut==='sailor_top'){
    replace([v*1.87,v*1.21+.6,v*.52],.96);
  }else if(r-b>3&&v>135){
    replace([v*1.037,v*1.013,v*.975],.57);
  }
  data[index]=r;data[index+1]=g;data[index+2]=b;
}
function embroidery(c){
  const g=c.getContext('2d');
  g.save();
  g.globalCompositeOperation='source-atop';
  g.translate(446,323);
  g.lineCap='round';g.lineWidth=3;g.strokeStyle='#856747';
  const path=(p,f)=>{
    g.beginPath();p();
    if(f){g.fillStyle=f;g.fill();}else g.stroke();
  };
  for(const sign of [-1,1]){
    g.save();g.scale(sign,1);
    path(()=>{g.moveTo(-4,43);g.quadraticCurveTo(33,30,29,2);});
    for(let n=0;n<4;n++){
      g.save();g.translate(8+Math.sin(n/3*Math.PI*.5)*21,39-8.7*n);g.rotate(.54-.3*n);
      path(()=>{g.moveTo(0,0);g.quadraticCurveTo(-13,-3,-12,-16);g.quadraticCurveTo(0,-11,0,0);},'#2c6258');
      path(()=>{g.moveTo(0,0);g.quadraticCurveTo(11,-1,14,-12);g.quadraticCurveTo(3,-11,0,0);},'#618679');
      g.restore();
    }
    g.restore();
  }
  path(()=>{for(let k=0;k<8;k++){
    const r=k%2?6:20;g.lineTo(Math.sin(k*Math.PI/4)*r,10+Math.cos(k*Math.PI/4)*r);
  }g.closePath();},'#b48041');
  g.restore();
}
async function run(){
  fs.mkdirSync(dest,{recursive:true});
  const pieces={};
  for(const key of ['sailor_top','sailor_upper','sailor_lower','sailor_bridge','sailor_skirt','sock_navy','instep_dark']){
    const img=await loadImage(path.join(root,'viewer/assets/asuna/daily/'+key+'.png'));
    const c=createCanvas(img.width,img.height),g=c.getContext('2d');
    g.drawImage(img,0,0);
    const pix=g.getImageData(0,0,img.width,img.height);
    for(let y=0;y<img.height;y++)for(let x=0;x<img.width;x++)dye(pix.data,(y*img.width+x)*4,x,y,key);
    g.putImageData(pix,0,0);
    if(key==='sailor_top')embroidery(c);
    pieces[key]=c.toBuffer('image/png').toString('base64');
  }
  const result={version:2,name:'松石格纹',wear:{top:'sailor',sleeves:'sailor',lower:'sailor',socks:'navy',
    shoes:'loafer',cape:false,plates:false},pieces};
  const file=path.join(dest,'Tartan.json');
  fs.writeFileSync(file,JSON.stringify(result));
  console.log(path.basename(file),fs.statSync(file).size,'bytes');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
