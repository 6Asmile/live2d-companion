/* Local fittings. Only PNGs for the registered, clothed parts can be
   decoded. Portable looks are data, never resource paths or active code. */
((root)=>{
  'use strict';
  const patterns=root.DailyPatterns,wardrobe=root.DailyWardrobe;
  const MiB=1024*1024,maxBytes=24*MiB,maxFile=8*MiB;
  const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
  const check=(ok,message='衣片数据有误')=>{if(!ok)throw Error(message);};
  const validName=text=>typeof text==='string'&&text.trim().length>0&&text.length<=18&&!/[\x00-\x1f]/.test(text);
  function inspectPNG(key,buffer){
    check(own(patterns,key),'找不到这个版型，请保留模板文件名');
    const d=new DataView(buffer),rule=patterns[key];
    check(d.byteLength>=33&&d.byteLength<=maxFile&&d.getUint32(0)===0x89504e47&&
          d.getUint32(4)===0x0d0a1a0a&&d.getUint32(8)===13&&d.getUint32(12)===0x49484452,
          '请选择小于 8 MB 的透明 PNG');
    check(d.getUint32(16)===rule.width&&d.getUint32(20)===rule.height,
      key+' 需要 '+rule.width+' × '+rule.height+' 像素');
    return rule;
  }
  function plan(keys,original){
    const changes={},families=new Set(),seen=new Set();
    check(keys.length&&keys.length<=Object.keys(patterns).length,'请至少选择一张衣片');
    for(const key of keys){
      check(own(patterns,key),'衣片名与模板不符');
      check(!seen.has(key),'同名衣片只能选一张');seen.add(key);
      const {slot,value,family}=patterns[key];
      families.add(family);
      if(slot==='lining')continue;
      if(slot==='sleeves'&&['short','sailor'].includes(value)&&['short','sailor'].includes(changes[slot])){
        changes[slot]='sailor';continue;
      }
      check(!own(changes,slot)||changes[slot]===value,'同一个部位请只选一个系列');
      changes[slot]=value;
    }
    if(changes.thigh&&changes.thigh===changes.socks)changes.thigh='auto';
    if(changes.knee&&changes.knee===changes.socks)changes.knee='auto';
    // The Celeste sheet has an optional cardigan and reuses existing shoes.
    // A top-only replacement still keeps the rest of the current outfit.
    const set=changes.top==='celeste'&&changes.lower==='celeste';
    const base=set&&!changes.sleeves?wardrobe.presets.silk:wardrobe.presets[changes.top];
    if(families.size===1&&base&&changes.top===changes.lower&&(changes.shoes||base.lining||set)){
      return wardrobe.validate({...base,...changes});
    }
    return wardrobe.validate({...original,...changes});
  }
  function serialize(buffer){
    const data=new Uint8Array(buffer);let s='';
    for(let i=0;i<data.length;i+=24576)s+=btoa(String.fromCharCode(...data.subarray(i,i+24576)));
    return s;
  }
  function parseLook(obj){
    const wear=wardrobe.validate(obj?.wear);
    check(wear&&[1,2].includes(obj.version),'请选择本页导出的搭配 JSON');
    if(obj.version===1)return {wear};
    check(validName(obj.name)&&obj.pieces&&typeof obj.pieces==='object');
    const pieces={},keys=Object.keys(obj.pieces);
    plan(keys,wear);
    let total=0;
    for(const key of keys){
      const value=obj.pieces[key];
      check(typeof value==='string'&&value.length<=Math.ceil(maxFile/3)*4&&/^[0-9A-Za-z+/]+={0,2}$/.test(value));
      const raw=atob(value),data=new Uint8Array(raw.length);
      check((total+=data.length)<=maxBytes,'衣片包过大');
      for(let i=0;i<data.length;i++)data[i]=raw.charCodeAt(i);
      inspectPNG(key,data.buffer);pieces[key]=data.buffer;
    }
    return {wear,name:obj.name.trim(),pieces};
  }
  if(typeof module==='object'){module.exports={inspectPNG,plan,parseLook,serialize};return;}
  const $=id=>document.getElementById(id);
  const note=msg=>$('dress-msg').textContent=msg;
  let active=null,records=new Map(),db=null,rev=0,removeArmed=false;
  const memory='companion.daily.fitting.v1';
  const remember=id=>{try{if(id)localStorage.setItem(memory,id);else localStorage.removeItem(memory);}catch{}};
  const fetchDB=()=>new Promise((resolve,reject)=>{
    const open=indexedDB.open('companion.daily.garments',1);
    open.onupgradeneeded=()=>open.result.createObjectStore('cuts',{keyPath:'id'});
    open.onsuccess=()=>resolve(open.result);open.onerror=reject;open.onblocked=reject;
  });
  const io=(op,key)=>new Promise((resolve,reject)=>{
    const tx=db.transaction('cuts',op==='getAll'?'readonly':'readwrite');
    const bucket=tx.objectStore('cuts'),r=op==='getAll'?bucket.getAll():bucket[op](key);
    tx.oncomplete=()=>resolve(r.result);tx.onerror=reject;tx.onabort=reject;
  });
  const ready=(async()=>{
    try{
      db=await fetchDB();
      for(const set of await io('getAll')){
        if(set?.id&&validName(set.name)&&wardrobe.validate(set.wear))records.set(set.id,set);
      }
    }catch{db=null;}
  })();
  const store=async set=>{
    records.set(set.id,set);
    if(db)try{await io('put',set);return true;}catch{}
    return false;
  };
  function refresh(){
    const box=$('pieces-select');
    box.replaceChildren(new Option('内置衣片',''));
    for(const item of records.values())box.add(new Option(item.name,item.id));
    box.value=active?.id||'';
    $('pieces-name').value=active?.name||'';
    $('pieces-editor').hidden=!active;
    $('pieces-library').hidden=!records.size;
    $('pieces-remove').textContent='移除';removeArmed=false;
    document.body.classList.toggle('has-fitted-clothes',Boolean(active));
    $('pieces-demo').setAttribute('aria-pressed',String(active?.id==='sample-tartan'));
  }
  function reset(){
    rev++;root.avatar?.restoreGarments();active=null;remember('');refresh();
  }
  async function apply(set,wear,rememberIt=true){
    const viewer=root.avatar,stage=viewer.stage,ticket=++rev,images=new Map();
    check(stage?.daily,'请先切回日常版角色');
    plan(Object.keys(set.pieces),wear);
    for(const [id,data] of Object.entries(set.pieces)){
      inspectPNG(id,data);
      const img=new Image(),url=URL.createObjectURL(new Blob([data],{type:'image/png'}));
      try{img.src=url;await img.decode();}
      catch{throw Error('无法解码 '+id+'.png');}
      finally{URL.revokeObjectURL(url);}
      if(ticket!==rev||stage!==viewer.stage)return false;
      images.set(id,img);
    }
    viewer.replaceGarments(images);
    active=set;
    stage.equip(wardrobe.validate(wear),rememberIt);
    remember(set.id);refresh();
    return true;
  }
  async function restore(stage,look=null){
    const ticket=++rev;
    active=null;
    // A fitting link is a one-time preview. Loading it must leave a saved
    // custom atlas and its selected pieces intact, including on reload.
    const trial=own(wardrobe.presets,look)&&stage.equip(look,false);
    if(trial){
      const url=new URL(location.href);
      url.searchParams.delete('look');
      history.replaceState(history.state,'',url);
      stage.preview=true;
    }
    await ready;
    if(ticket!==rev||root.avatar.stage!==stage)return;
    refresh();
    if(trial)return;
    let id;
    try{id=localStorage.getItem(memory);}catch{}
    if(!id||!records.has(id))return;
    try{await apply(records.get(id),stage.gear,false);}
    catch{remember('');note('上次的衣片载入失败，已使用内置图');}
  }
  async function add(data){
    if(!data.pieces){reset();root.avatar.stage.equip(data.wear);note('已换上这套搭配');return;}
    await ready;
    check(records.size<10,'衣片库已满，请先导出并移除一套');
    const item={...data,id:crypto.randomUUID()};
    if(!await apply(item,data.wear))return;
    const ok=await store(item);refresh();
    if(active===item)note(ok?'已载入 '+Object.keys(item.pieces).length+' 张衣片，保存在本机':'本次有效，请导出搭配备份');
  }
  function run(task){
    return async e=>{
      const node=e.currentTarget;
      node.disabled=true;
      try{note('');await task(e);}
      catch(error){note(error?.message||'衣片载入失败，原搭配已保留');refresh();}
      finally{node.disabled=false;}
    };
  }
  $('pieces-demo').onclick=run(async()=>{
    await ready;
    const saved=records.get('sample-tartan');
    if(saved){await apply(saved,saved.wear);return;}
    check(records.size<10,'衣片库已满，请先导出并移除一套');
    const res=await fetch('assets/asuna/daily/Tartan.json');
    check(res.ok,'示例衣片暂时无法载入');
    const item={...parseLook(await res.json()),id:'sample-tartan'};
    if(await apply(item,item.wear)){
      const ok=await store(item);refresh();
      note(ok?'已加入本机衣片库，可继续搭配':'本次有效，请导出搭配备份');
    }
  });
  $('pieces-add').onclick=()=>$('pieces-files').click();
  $('pieces-files').onchange=run(async e=>{
    const files=Array.from(e.target.files);e.target.value='';
    if(!files.length)return;
    const keys=files.map(f=>f.name.replace(/\.png$/i,''));
    const wear=plan(keys,root.avatar.stage.gear);
    check(files.every(f=>f.size<=maxFile)&&files.reduce((n,f)=>n+f.size,0)<=maxBytes,'每张最多 8 MB，合计最多 24 MB');
    const parts={};
    for(const [i,key] of keys.entries()){
      const data=await files[i].arrayBuffer();
      inspectPNG(key,data);parts[key]=data;
    }
    const family=patterns[keys[0]].family;
    let n=1;
    const prefix=family+'改款 ';
    while([...records.values()].some(x=>x.name===prefix+n))n++;
    await add({wear,pieces:parts,name:prefix+n});
  });
  $('pieces-select').onchange=run(async e=>{
    const item=records.get(e.target.value);
    if(item)await apply(item,item.wear);else reset();
  });
  $('pieces-name-save').onclick=run(async()=>{
    const name=$('pieces-name').value.trim();
    check(active&&validName(name),'请填写 1 至 18 个字');
    active.name=name;active.wear={...root.avatar.stage.gear};
    refresh();note(await store(active)?'已更新衣片名称和搭配':'本次有效，请导出搭配备份');
  });
  $('pieces-remove').onclick=run(async()=>{
    if(!active)return;
    if(!removeArmed){
      removeArmed=true;$('pieces-remove').textContent='确认移除';
      note('再次点按将从本机移除这套衣片');
      const ticket=rev;
      setTimeout(()=>{if(ticket===rev&&removeArmed){refresh();note('');}},5100);
      return;
    }
    const id=active.id;
    if(db)await io('delete',id);
    records.delete(id);if(active?.id===id)reset();else refresh();
    note('已从本机移除');
  });
  $('outfit-save').onclick=run(async()=>{
    const wear=root.avatar.stage?.gear;if(!wear)return;
    const data={version:1,wear};
    if(active){
      data.version=2;data.name=active.name;
      data.pieces=Object.fromEntries(Object.entries(active.pieces).map(([k,v])=>[k,serialize(v)]));
    }
    const url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download='Live2D-look.json';a.click();
    setTimeout(()=>URL.revokeObjectURL(url),3000);
    note(active?'已导出搭配和衣片':'已导出搭配');
  });
  $('outfit-load').onclick=()=>$('daily-import').click();
  $('daily-import').onchange=run(async e=>{
    const file=e.target.files[0];e.target.value='';if(!file)return;
    check(file.size<34*MiB,'搭配文件过大');
    let result;
    try{result=parseLook(JSON.parse(await file.text()));}
    catch{throw Error('请选本页导出的完整搭配 JSON 文件');}
    await add(result);
  });
  function finishPreview(stage){
    stage.preview=false;
    if(!active)remember('');
  }
  root.DailyFitting={reset,restore,finishPreview,inspectPNG,plan,get active(){return active?.id||null;}};
})(globalThis);
