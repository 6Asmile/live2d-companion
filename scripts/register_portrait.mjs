// Copy the original Flow PNGs byte-for-byte. Store their integer crop
// bounds so the runtime can use the pixels without an intermediate resize.
import {copyFileSync,readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
const source=fileURLToPath(new URL('../source/asuna_refined/parts/',import.meta.url));
const dest=fileURLToPath(new URL('../viewer/assets/asuna/daily/portrait/',import.meta.url));
const {canvasW,canvasH,layers}=JSON.parse(readFileSync(join(source,'rig_manifest.json'),'utf8'));
const names={face:'head_base',bangs:'front_hair',side_left:'front_side_L',side_right:'front_side_R'};
const crops={};
mkdirSync(dest,{recursive:true});
for(const {id,file,bbox} of layers){
  if(!Object.hasOwn(names,id)&&!/^(eye_|brow_|mouth_)/.test(id))continue;
  if(file!==id+'.png'||!/^[a-z_]+$/.test(id))throw Error('Unexpected portrait path');
  const [x,y,r,b]=bbox.map((n,i)=>Math.round(n*(i%2?canvasH:canvasW)));
  const png=readFileSync(join(source,file));
  if(png.readUInt32BE(16)!==r-x||png.readUInt32BE(20)!==b-y)throw Error('Invalid registration '+id);
  crops[names[id]||id]=[file,x,y,r,b];
  copyFileSync(join(source,file),join(dest,file));
}
const rows=Object.entries(crops).map(([key,crop])=>
  '    '+JSON.stringify(key)+': ['+crop.map(x=>JSON.stringify(x)).join(', ')+']');
const index='{\n  "canvasW": '+canvasW+',\n  "canvasH": '+canvasH+',\n  "crops": {\n'+rows.join(',\n')+'\n  }\n}';
writeFileSync(join(dest,'registration.js'),'window.PortraitArt='+index+';\n');
