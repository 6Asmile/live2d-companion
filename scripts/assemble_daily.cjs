'use strict';
const fs=require('node:fs'),path=require('node:path');
const dev=require('node:module').createRequire(path.join(__dirname,'art-tools/package.json'));
const {createCanvas,loadImage}=dev('@napi-rs/canvas');
const psd=dev('ag-psd');psd.initializeCanvas(createCanvas);
const [, ,dir,out]=process.argv,read=file=>path.join(dir,file);
const names={
  celeste_top:'月白吊带',celeste_bow:'缎面领结',celeste_necklace:'蓝宝石项链',celeste_skirt:'藏蓝织纹裙',
  celeste_left:'左前襟',celeste_right:'右前襟',celeste_upperL:'针织上袖',celeste_upperR:'落肩上袖',
  celeste_lowerL:'针织下袖',celeste_lowerR:'针织下袖',celeste_earL:'右耳坠',celeste_earR:'左耳坠',celeste_spray:'花簪',
  thigh:'护腿 · 大腿',shin:'护腿 · 小腿',knee:'膝甲',sock_navy:'长袜',sock_crew:'短袜',sock_thigh:'长裤 · 大腿',
  sock_tights:'长裤 · 小腿',boot_thigh:'大腿甲',base_thigh:'身体 · 大腿',base_shin:'身体 · 小腿',
  base_knee:'身体 · 膝盖',base_foot:'身体 · 脚',base_upper:'身体 · 上臂',base_lower:'身体 · 前臂',
  sock_sun:'金葵蕾丝袜',sock_moon:'夜蝶蕾丝袜',sock_rose:'丁香花边短袜',collar_bridge:'锁骨与肩线',
  amber_top:'金葵蕾丝衫',amber_skirt:'琥珀叠裙',amber_upper:'金葵上袖',amber_lower:'缎面灯笼袖',
  iris_top:'鸢尾盘扣衫',iris_skirt:'鸢尾长裙',iris_upper:'鸢尾上袖',iris_lower:'银蝶喇叭袖',
  satin_top:'蔷薇蕾丝缎衫',satin_skirt:'珍珠双层荷叶裙',jade_top:'玉兰盘扣立领衫',jade_skirt:'青瓷提花流苏裙',
  pearl_top:'杏色绣花内搭',pearl_skirt:'杏色花边裤裙',lilac_top:'丁香针织内搭',lilac_skirt:'丁香蕾丝褶裙',
  base_core:'躯干 · 校准上衣',cover:'校准服 · 腰胯',liner_leg:'校准服 · 贴合短裤',
  training_top:'训练服 · 上衣',practice_shorts:'训练服 · 短裤',practice_turn:'训练袜 · 侧面',
  tail:'后摆',tail_R:'后摆',skirt:'褶裙',body_base:'上衣 · 胸甲',
  sailor_top:'上衣 · 学院',sailor_skirt:'学院裙',sailor_upper:'上袖',sailor_bridge:'长袖连接',sailor_lower:'下袖',
  sport_top:'上衣 · 运动',sport_skirt:'运动短裤',sport_upper:'上袖',sport_lower:'下袖',
  practice_sock:'训练袜 · 脚掌',instep_dark:'深色脚背',instep_white:'浅色脚背',head_base:'脸部底图',neck:'颈部',front_hair:'刘海',
  back_center:'中间后发',mouth_closed:'闭嘴',blush:'脸红',floor:'落地阴影',
};
function label(q){
  if(q.part==='celeste_panels')return (q.id.endsWith('_L')?'左':'右')+'针织侧片  ['+q.id+']';
  let key=q.part||q.id;
  const side=q.side==='L'?'角色右 · ':q.side==='R'?'角色左 · ':'';
  let l=names[key]||key;
  if(key.startsWith('hand_')||key.startsWith('palm_'))l='手 · '+key.split('_').pop();
  if(key.startsWith('shoulder_'))l='肩饰';
  if(key.startsWith('arm_'))l='上臂护甲';
  if(key.startsWith('sleeve_'))l='手套与护臂';
  if(/^(boot|loafer|trainer|mary|butterfly|latte)_/.test(key)&&!key.endsWith('_thigh'))l='鞋 · '+key;
  if(q.id.startsWith('eye_'))l='眼睛 · '+q.id.split('_').pop();
  if(q.id.startsWith('brow_'))l='眉毛';
  if(q.id.startsWith('wisp_'))l='发丝 '+q.id.split('_').pop();
  if(q.id.startsWith('front_side_'))l='侧发';
  return side+l+'  ['+q.id+']';
}
function category(q){
  if(q.slot==='jewel'||q.part==='celeste_necklace')return '发饰与珠宝';
  if(q.id.startsWith('tail_'))return '后摆';
  if(q.slot==='liner'||q.part==='cover')return '贴身内衬';
  if(['thigh','shin','knee','shoe'].includes(q.slot))return q.side==='L'?'右腿与鞋':'左腿与鞋';
  if(['hand','fore','sleeve','cap'].includes(q.slot)||/^(arm|shoulder)_/.test(q.id))return '双臂与手';
  return '上衣与下装';
}
function folder(name,hidden=false){return {name,hidden,opened:false,children:[]};}
function leafNodes(group){return group.children.flatMap(q=>q.children?leafNodes(q):[q]);}
async function assemble(){
  const {width,height,groups,reference}=JSON.parse(fs.readFileSync(read('layers.json')));
  const sheet={width,height,children:[],canvas:createCanvas(width,height)};
  const composite=sheet.canvas.getContext('2d');
  for(const [id,group]of Object.entries(groups)){
    const f=folder(group.name,!['rear','face','knight'].includes(id));
    sheet.children.push(f);
    let sub=null;
    for(const q of group.layers){
      const img=await loadImage(read(q.file)),canvas=createCanvas(img.width,img.height);
      if(q.left<0||q.top<0||q.left+img.width>width||q.top+img.height>height)throw Error(q.id+' outside register');
      canvas.getContext('2d').drawImage(img,0,0);
      let parent=f;
      if(id==='spares'||!['rear','face'].includes(id)&&q.id!=='base_core'){
        const title=id==='spares'?(q.slot==='hand'?'备用手型 · '+(q.side==='L'?'角色右':'角色左'):'备用鞋型和长裤'):category(q);
        if(!sub||sub.name!==title){
          sub=folder(title);
          f.children.push(sub);
        }
        parent=sub;
      }else sub=null;
      parent.children.push({name:label(q),canvas,left:q.left,top:q.top,hidden:id==='spares'});
      if(!f.hidden)composite.drawImage(canvas,q.left,q.top);
    }
    if(!f.children.length)throw Error('empty group '+id);
  }
  const n=leafNodes(sheet).length;
  const r=createCanvas(width,height),g=r.getContext('2d');
  g.drawImage(await loadImage(read('reference.png')),reference.left,reference.top);
  const a=composite.getImageData(0,0,width,height).data,b=g.getImageData(0,0,width,height).data;
  let error=0,alpha=0,different=0;
  for(let i=0;i<a.length;i+=4){
    const opacity=a[i+3],expected=b[i+3];
    if(expected)alpha++;
    let diff=Math.abs(opacity-expected);
    for(let j=0;j<3;j++)diff+=Math.abs(a[i+j]*opacity-b[i+j]*expected)/255;
    if(diff>40)different++;
    error+=diff;
  }
  fs.writeFileSync(read('psd-preview.png'),sheet.canvas.toBuffer('image/png'));
  console.log(n,'layers, visible pixels',alpha,'mean absolute error per channel',error/(4*alpha),'significant differences',different);
  if(!alpha||different/alpha>.004)throw Error('composite mismatch');
  const data=psd.writePsdBuffer(sheet);
  const back=psd.readPsd(data,{skipLayerImageData:true,skipCompositeImageData:true});
  const n2=leafNodes(back).length;
  if(n!==n2||back.width!==width||back.height!==height||back.children.length!==Object.keys(groups).length||
     back.children.some((f,i)=>Boolean(f.hidden)!==sheet.children[i].hidden))throw Error('PSD roundtrip mismatch');
  fs.writeFileSync(out,data);
  fs.writeFileSync(read('report.json'),JSON.stringify({pixels:[width,height],layers:n,groups:back.children.map(f=>({
    name:f.name,visible:!f.hidden,count:leafNodes(f).length})),referencePixels:alpha,
    different,meanAbsoluteError:error/(4*alpha),byteLength:data.length},null,2));
  console.log('PSD roundtrip passed',data.length,'bytes');
}
assemble().catch(e=>{console.error(e);process.exitCode=1;});
