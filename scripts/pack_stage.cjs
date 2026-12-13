// Reproducible texture and PSD export. The original v2 assets remain untouched.
// Install the optional art tools in scripts/art-tools (see docs/stage.md).
const path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..');
const dev=require('node:module').createRequire(path.join(__dirname,'art-tools/package.json'));
const {Arm,frame}=require('../viewer/arm-rig.js');
const {Legs,GROUND,SOLE,UPPER,LOWER}=require('../viewer/leg-rig.js');
const {createCanvas,loadImage,Path2D}=dev('@napi-rs/canvas');
const psd=dev('ag-psd');
const source=path.join(root,'source/asuna_stage'),dest=path.join(root,'viewer/assets/asuna/stage');
const upperRoot=path.join(root,'viewer/assets/asuna/layers/v2');
fs.mkdirSync(dest,{recursive:true});
function fromRegion(img,box,mask,flip){
 const [x,y,r,b]=box,w=r-x,h=b-y;
 const canvas=createCanvas(w,h),g=canvas.getContext('2d');
 if(flip){g.translate(w,0);g.scale(-1,1);}
 g.translate(-x,-y);
 if(mask)g.clip(new Path2D(mask));
 g.drawImage(img,0,0);
 return canvas;
}
const srcCache={},partMap={},sprites={};
const record=(id,canvas,details)=>{
 const buf=canvas.toBuffer('image/png');
 fs.writeFileSync(path.join(dest,id+'.png'),buf);
 partMap[id]={id,w:canvas.width,h:canvas.height,...details,hash:crypto.createHash('sha256').update(buf).digest('hex')};
 sprites[id]=canvas;
};
async function get(file){
 const filePath=file.startsWith('v2/')?path.join(upperRoot,file.slice(3)+'.png'):path.join(source,file+'.png');
 if(!srcCache[file])srcCache[file]=await loadImage(filePath);
 return srcCache[file];
}
const armSide={
 L:{suffix:'left',bounds:[107,648],elbow:[269,1053],wrist:[172,1357],shoulder:[344,707],
  upper:'M0 0H283V404H207 C206 461 120 465 117 405H0Z',
  lower:'M0 406H118 C124 349 206 349 207 405 L283 720 L100 725 L87 719 L72 730 L66 728 L53 741 L46 745 L37 740 L22 753 L0 763Z'},
 R:{suffix:'right',bounds:[634,645],elbow:[760,1053],wrist:[856,1354],shoulder:[685,707],
  upper:'M0 0H285V408H169 C168 465 82 465 81 408H0Z',
  lower:'M0 408H81 C82 349 165 349 169 408H285 L285 769 L249 743 L238 748 L230 742 L218 729 L208 731 L201 721 L186 727 L0 706Z'}
};
const handSpecs=[
 ['relax', [164,26,435,497],[255,466],.431],
 ['open', [558,6,970,497],[743,466],.417],
 ['angle',[1137,13,1407,497],[1210,466],.424],
 ['back',[136,516,407,1009],[260,975],.420],
 ['hold',[613,614,881,1009],[733,972],.427],
 ['point',[1121,516,1364,1009],[1228,974],.413]
];
const segments=[
 ['thigh',[100,143,332,691],[216,154], 'M99 143H332V589H300L270 654Q214 709 161 654L133 589H99Z'],
 ['shin',[130,580,300,1233],[216,638], 'M134 654 Q164 574 216 598 Q275 584 296 656L291 1202Q224 1246 138 1202Z'],
 ['knee',[144,516,286,726],[216,630], 'M152 595 L179 557 L215 529 L255 560 L280 595 L270 640 L276 664 Q252 709 215 717 Q187 711 155 663 L161 640Z'],
 ['shoe',[142,1142,290,1404],[216,1208], 'M153 1194 L181 1171 L216 1151 L266 1184 L289 1190 L289 1404 H142V1194Z'],
 ['tail',[368,558,790,1481],[702,592],null],
 ['skirt',[362,61,975,548],[668,93],null]
];
// Neutral placement is solved by the same joint model as the live figure.
const garmentScale={skirt:[.942,.947],tail:[.94,1.105],tail_R:[.94,1.105],
 thigh:[1.048,.842],shin:[.96,1],knee:[.965,.965],shoe:[.985,.96]};
const rest=new Legs();
rest.step({shift:[0,0],danceWeight:0,body:pt=>pt,viewer:{rigOptions:{cloth:false}}},
 {waistX:0,waistZ:0,pCloth:0},1/60);
function manifest(){
 const legs={},hands={};
 for(const leg of rest.sides){
  const side=leg.id,arm=new Arm(side,armSide[side]);
  legs[side]={hip:leg.H,knee:leg.K,ankle:leg.A,ball:leg.ball,toe:leg.toe,heel:leg.heel,
    chain:['pelvis','hip','knee','ankle','shoe'],length:[UPPER,LOWER]};
  const poses=Object.fromEntries(handSpecs.map(([id])=>[id,'hand_'+side+'_'+id]));
  hands[side]={chain:['torso','shoulder','elbow','wrist','palm'],length:arm.length,poses,
    upper:'upper_'+side,lower:'sleeve_'+side};
 }
 return {version:1,width:1024,height:1536,arms:armSide,parts:partMap,
   space:{x:'right',y:'down',z:'towards camera',units:'art pixels',sides:'screen',
     psd:[2130,3000],psdOffset:[550,95],floor:GROUND+SOLE},
   joints:{legs,hands,skirt:[514,1120],tail_L:[359,1160],tail_R:[669,1160]},
   drawingOrder:['contact shadows','back hair','tails','legs far to near','skirt','neck','tunic',
    'rear forearms and hands','upper arms, plates, head and side hair','front forearms and hands']};
}
async function build(){
 const art=await get('outfit'),hands=await get('hands');
 if(art.width!==1024||art.height!==1536||hands.width!==1536||hands.height!==1024)throw Error('Sprite sheet size changed. Check cut guides.');
 for(const [id,box,joint,mask] of segments){
  const canvas=fromRegion(art,box,mask);
  record(id,canvas,{atlas:'outfit',box,mask,origin:[joint[0]-box[0],joint[1]-box[1]]});
 }
 for(const [id,box,pivot,scale] of handSpecs){
  for(const side of ['L','R']){
   // The frontal figure's right arm is on screen left. The atlas shows a
   // right palm but a left dorsum, both with their thumb on the right.
   const flip=(side==='R')!==(id==='back'),canvas=fromRegion(hands,box,null,flip);
   // Hide the flat ink stroke at the cut line. The remaining wrist tab
   // blends into the visible forearm when a short sleeve is selected.
   const g=canvas.getContext('2d'),y=pivot[1]-box[1],w=canvas.width;
   g.resetTransform();
   const band=g.getImageData(0,y,w,1).data;
   let left=w,right=0;
   for(let x=0;x<w;x++)if(band[x*4+3]>120){left=Math.min(left,x);right=x;}
   const wrist=(right-left+1)*scale*.5;
   const mask=g.createLinearGradient(0,y-1.5/scale,0,y+6.5/scale);
   mask.addColorStop(0,'#fff');mask.addColorStop(1,'#ffffff00');
   g.globalCompositeOperation='destination-in';g.fillStyle=mask;g.fillRect(0,0,w,canvas.height);
   record('hand_'+side+'_'+id,canvas,{atlas:'hands',box,flip,scale,wrist,origin:[flip?box[2]-pivot[0]:pivot[0]-box[0],pivot[1]-box[1]]});
  }
 }
 const tail=partMap.tail;
 record('tail_R',fromRegion(art,tail.box,tail.mask,true),{atlas:'outfit',box:tail.box,mask:tail.mask,flip:true,origin:[tail.w-tail.origin[0],tail.origin[1]]});
 const body=await get('v2/body_base');
 // Follow the dark piping at the lower edge of the three tabard flaps.
 const trim='M0 0H608V711L560 792L467 699L434 747L399 698L399 738L372 763L368 780L307 820L244 780L241 763L216 739L216 699L183 746L146 698L92 760L58 708L0 703Z';
 record('tunic',fromRegion(body,[0,0,body.width,body.height],trim),{atlas:'v2/body_base',mask:trim});
 for(const [side,s] of Object.entries(armSide)){
  const img=await get('v2/arm_'+s.suffix),box=[0,0,img.width,img.height];
  record('upper_'+side,fromRegion(img,box,s.upper),{atlas:'v2/arm_'+s.suffix,mask:s.upper});
  record('sleeve_'+side,fromRegion(img,box,s.lower),{atlas:'v2/arm_'+s.suffix,mask:s.lower});
 }
 for(const [id,s] of Object.entries(garmentScale))partMap[id].bindScale=s;
 partMap.thigh.origin=[116,487]; // K is the articulated origin for both sides.
 const data=manifest();
 fs.writeFileSync(path.join(source,'rig.json'),JSON.stringify(data,null,2)+'\n');
 fs.writeFileSync(path.join(dest,'parts.js'),'window.AsunaStageParts='+JSON.stringify(data)+';\n');
 console.log('Packed '+Object.keys(partMap).length+' registered regions');
 await savePSD(data);
}
async function savePSD(data){
 // Editable art sources. Each symmetrical region has a separate placement.
 psd.initializeCanvas(createCanvas);
 const sheet={width:2130,height:3000,children:[]};
 const merged=createCanvas(sheet.width,sheet.height);
 const context=merged.getContext('2d');
 function layer(name,img,x,y,scaleX=1,scaleY=scaleX,hidden=false) {
  let w=Math.max(1,Math.round(img.width*Math.abs(scaleX))),h=Math.max(1,Math.round(img.height*Math.abs(scaleY)));
  const canvas=createCanvas(w,h),g=canvas.getContext('2d');
  if(scaleX<0){g.translate(w,0);g.scale(-1,1);}
  if(scaleY<0){g.translate(0,h);g.scale(1,-1);}
  g.drawImage(img,0,0,w,h);
  const left=Math.round(x+550),top=Math.round(y+95);
  sheet.children.push({name,left,top,canvas,hidden});
  if(!hidden)context.drawImage(canvas,left,top);
 }
 function part(name,id,m,hidden=false){
  const img=sprites[id],q=partMap[id],[ox,oy]=q.origin;
  const [sx,sy]=q.bindScale||[q.scale,q.scale];
  const [a,b,c,d]=[m[2]*sx,m[4]*sx,m[3]*sy,m[5]*sy];
  const x=m[0]-ox*a-oy*c,y=m[1]-ox*b-oy*d;
  const xx=[0,a*img.width,c*img.height,a*img.width+c*img.height];
  const yy=[0,b*img.width,d*img.height,b*img.width+d*img.height];
  const l=Math.floor(x+Math.min(...xx))-1,t=Math.floor(y+Math.min(...yy))-1;
  const tile=createCanvas(Math.ceil(x+Math.max(...xx))-l+1,Math.ceil(y+Math.max(...yy))-t+1);
  const g=tile.getContext('2d');g.setTransform(a,b,c,d,x-l,y-t);g.drawImage(img,0,0);
  layer(name,tile,l,t,1,1,hidden);
 }
 global.window={CHARACTERS:[]};require('../viewer/asuna.js');
 const cfg=window.CHARACTERS[0];
 async function v2(id,override){
  const q=cfg.layers.find(l=>l.id===id);
  const img=override||await get('v2/'+id);
  layer(id,img,q.bbox[0]*1024,q.bbox[1]*1536);
 }
 for(const id of ['back_left','back_center','back_right'])await v2(id);
 for(const {id} of rest.sides){
  part('长摆 '+id,id==='L'?'tail':'tail_R',frame(data.joints['tail_'+id],0,0,1));
 }
 for(const leg of rest.sides){
  for(const [name,id] of [['大腿','thigh'],['小腿','shin'],['护膝','knee'],['鞋','shoe']]){
   part(name+' '+leg.id,id,leg[id]);
  }
 }
 part('裙褶','skirt',frame(data.joints.skirt,0,0,1));
 await v2('neck');await v2('body_base',sprites.tunic);
 for(const side of ['L','R']){
  const s=armSide[side];
  await v2('arm_'+s.suffix,sprites['upper_'+side]);
  for(const id of ['relax','angle','hold','point','open','back']){
   const arm=new Arm(side,s);
   const m=frame(s.wrist,arm.beta-arm.sign*5*Math.PI/180,Math.PI,1);
   part(side+' '+id,'hand_'+side+'_'+id,m,id!=='back');
  }
  layer('袖 '+side,sprites['sleeve_'+side],...s.bounds);
  await v2('shoulder_'+s.suffix);
 }
 for(const q of cfg.layers.slice(cfg.layers.findIndex(l=>l.id==='head_base'))){
  if(q.procedural)continue;
  const hidden=q.id.includes('_closed')&&!q.id.startsWith('mouth')||q.id.startsWith('mouth_')&&q.id!=='mouth_closed';
  layer(q.id,await get('v2/'+q.id),q.bbox[0]*1024,q.bbox[1]*1536,1,1,hidden);
 }
 sheet.canvas=merged;
 const file=path.join(source,'stage-layers.psd');
 fs.writeFileSync(file,psd.writePsdBuffer(sheet));
 const read=psd.readPsd(fs.readFileSync(file),{skipLayerImageData:true,skipCompositeImageData:true});
 if(read.children.length!==sheet.children.length)throw Error('PSD roundtrip');
 console.log('PSD layers',read.children.length);
}
build().catch(e=>{console.error(e);process.exitCode=1;});

