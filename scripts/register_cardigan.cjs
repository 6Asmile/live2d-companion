// Place the two Flow side pieces on the existing 608 × 877 sewing chart.
// Keep the knitted rows continuous and use a single transparency atlas.
// Anchors are [source y, artboard y, inside seam x, outside seam x].
'use strict';
const path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const left=[[126,661,385,345],[267,706,376,313],[840,827,371,256],[1224,946,372,266],
  [1530,1065,363,259],[1840,1189,329,239],[2070,1260,295,226],[2238,1311,277,216]];
const right=[[126,749,662,709],[267,789,649,749],[840,851,645,769],[1224,965,644,747],
  [1530,1065,658,754],[1840,1187,664,766],[2070,1272,675,771],[2238,1326,702,773]];
module.exports=async function cardigan({canvas,loadImage,src,record}){
  const dir=path.join(src,'flow'),source=JSON.parse(fs.readFileSync(path.join(dir,'cardigan.json')));
  const bytes=fs.readFileSync(path.join(dir,source.file));
  if(hash(bytes)!==source.sha256)throw Error('Cardigan source changed. Check the armhole and hem registration.');
  const im=await loadImage(bytes),w=im.width,h=im.height;
  if(w!==1752||h!==2336)throw Error('Expected the 2K Flow original.');
  const plate=canvas(w,h),g=plate.getContext('2d');
  g.drawImage(im,0,0);
  const raw=g.getImageData(0,0,w,h),p=raw.data;
  for(let i=0;i<p.length;i+=4){
    const r=p[i],v=p[i+1],b=p[i+2];
    // Neutralise chroma spill on the antialiased JPEG boundary. The
    // shoulder is warmer and a little darker than the raw green-screen knit.
    const f=Math.min(1,Math.max(0,(v-r-6)/180));
    p[i+3]=255*(1-f*f*(3-2*f));
    if(f===1)continue;
    p[i]=(r-217)*1.09+210;
    p[i+1]=(Math.min(v,.58*r+.42*b)-182)*1.08+169;
    p[i+2]=(b-148)*1.06+130;
  }
  g.putImageData(raw,0,0);
  const density=1.5,image=canvas(608*density,Math.round(877*density));
  const ctx=image.getContext('2d');
  ctx.imageSmoothingQuality='high';
  // The shoulder opening is narrower than the underarm. Keep the original
  // curved silhouette instead of stretching every occupied line to a box.
  for(const anchors of [left,right]){
    const start=anchors===left?121:963;
    for(let i=0,j=1;i<image.height;i++){
      const y=577+(i+.5)/density;
      if(y<anchors[0][1]||y>=anchors.at(-1)[1])continue;
      while(y>anchors[j][1])j++;
      const a=anchors[j-1],b=anchors[j],t=(y-a[1])/(b[1]-a[1]);
      const mix=k=>a[k]+(b[k]-a[k])*t;
      const span=(b[0]-a[0])/(b[1]-a[1])/density;
      const x=Math.min(mix(2),mix(3)),width=Math.abs(mix(3)-mix(2));
      ctx.drawImage(plate,start,mix(0)-span/2,668,span,(x-207)*density,i,width*density,1);
    }
  }
  record('celeste_panels',image,{sheet:'flow/'+source.file,sourceHash:source.sha256,seams:{left,right}});
};
