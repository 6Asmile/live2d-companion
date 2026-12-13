// Import a small whitelisted set of clothing/ornament layers from the original
// Celeste demonstration model. The viewer never fetches a model at runtime.
'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const expected='a97c0ba0f6e4c746d11fd527dab717783a7c9a42b44d87f9a66e07327012c267';
const url='https://live2d-forge.pages.dev/stage/oc_celeste.k2d';
const slots={4:'necklace',6:'camisole',7:'detail',8:'bow',9:'skirt',11:'left',12:'right',13:'placket',44:'earL',45:'earR',46:'flower',47:'spray'};
function extract(b){
  if(sha(b)!==expected || b.toString('ascii',0,4)!=='K2D1')throw Error('Use the pinned Celeste stage model. SHA256 mismatch.');
  const start=8+b.readUInt32LE(4),meta=JSON.parse(b.toString('utf8',8,start));
  const folder=path.resolve(__dirname,'../source/asuna_daily/forge');
  fs.mkdirSync(folder,{recursive:true});
  const layers={};
  for(const [id,slot] of Object.entries(slots)){
    const {name,x,y,w,h,len,off,mime}=meta.layers[id];
    const webp=b.subarray(start+off,start+off+len);
    if(mime!=='image/webp'||webp.length!==len||webp.toString('ascii',8,12)!=='WEBP')throw Error('Invalid image '+name);
    layers[slot]={id:Number(id),name,x,y,w,h,sha256:sha(webp)};
    fs.writeFileSync(path.join(folder,slot+'.webp'),webp);
    console.log(slot,name,x,y,w,h,len);
  }
  const provenance={author:'Peng Xiao / Live2D Forge',url,sha256:expected,ref:'67091bb85f9906e5092a591d4e84464489303b4c',layers};
  fs.writeFileSync(path.join(folder,'layers.json'),JSON.stringify(provenance,null,2)+'\n');
}
if(require.main===module)extract(fs.readFileSync(process.argv[2]));
module.exports={extract};
