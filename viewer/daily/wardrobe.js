/* Outfit selection only changes the ordered list of live layer bindings.
   All presets share the exact same shoulders, hands, hips and feet. */
((root)=>{
  'use strict';
  const {clamp,fade}=root.DailyMotion;
  const {parts,handSpecs}=root.DailyArt;
  const covers=new WeakMap();
  // Signed distance from the moving sleeve boundary. This is in the
  // same artboard space as the WebGL fragment and the hand picker.
  function covered(pass,x,y){
    const [cx,cy,s,edge]=pass.depthCut;
    if(Math.abs(s)>2)return Math.sign(s)*(x-cx)+.23*(y-cy)<edge;
    if(Math.abs(s)>1)return .5*s*(x-cx)+.64*(cy-y)<edge;
    const along=clamp((y-cy)/650,-.21,1.4);
    return s*(x-cx)<edge+along*(75-38*along);
  }
  const presets={
    knight:{label:'白银骑士',top:'knight',sleeves:'knight',lower:'knight',socks:'knight',shoes:'boot',cape:true,plates:true},
    sailor:{label:'星海学院',top:'sailor',sleeves:'short',lower:'sailor',socks:'navy',shoes:'loafer',cape:false,plates:false},
    sport:{label:'晴空运动',top:'sport',sleeves:'sport',lower:'sport',socks:'crew',shoes:'trainer',cape:false,plates:false},
    amber:{label:'琥珀花庭',top:'amber',sleeves:'amber',lower:'amber',socks:'sun',shoes:'mary',cape:false,plates:false},
    iris:{label:'月下鸢尾',top:'iris',sleeves:'iris',lower:'iris',socks:'moon',shoes:'butterfly',cape:false,plates:false},
    pearl:{label:'杏仁奶霜',top:'pearl',sleeves:'bare',lower:'pearl',socks:'sun',shoes:'latte',cape:false,plates:false,lining:true},
    lilac:{label:'丁香微星',top:'lilac',sleeves:'bare',lower:'lilac',socks:'rose',shoes:'butterfly',cape:false,plates:false,lining:true},
    satin:{label:'珍珠蔷薇',top:'satin',sleeves:'bare',lower:'satin',socks:'rose',shoes:'mary',cape:false,plates:false,lining:true},
    celeste:{label:'月白开衫',top:'celeste',sleeves:'celeste',lower:'celeste',socks:'moon',shoes:'butterfly',cape:false,plates:false},
    silk:{label:'月白吊带',top:'celeste',sleeves:'bare',lower:'celeste',socks:'sun',shoes:'mary',cape:false,plates:false},
    jade:{label:'青瓷玉兰',top:'jade',sleeves:'bare',lower:'jade',socks:'moon',shoes:'butterfly',cape:false,plates:false,lining:true}
  };
  const slots={
    top:['上衣',{knight:'白银胸甲',sailor:'水手衫',sport:'连帽衫',amber:'金葵蕾丝衫',iris:'鸢尾盘扣衫',pearl:'杏色绣花内搭',lilac:'丁香针织内搭',celeste:'月白细肩带',satin:'蔷薇蕾丝缎衫',jade:'玉兰盘扣立领衫',training:'训练背心'}],
    sleeves:['衣袖',{knight:'骑士护臂',short:'泡泡短袖',sailor:'学院长袖',sport:'运动长袖',amber:'琥珀灯笼袖',iris:'银蝶喇叭袖',celeste:'杏色针织开衫',bare:'无袖'}],
    lower:['下装',{knight:'绯红褶裙',sailor:'星扣褶裙',sport:'运动短裤',amber:'琥珀珠链叠裙',iris:'鸢尾刺绣长裙',pearl:'杏色花边裤裙',lilac:'丁香蕾丝褶裙',celeste:'藏蓝织纹褶裙',satin:'珍珠双层荷叶裙',jade:'青瓷提花流苏裙',training:'训练短裤'}],
    socks:['小腿',{knight:'银白护胫',navy:'藏青长袜',crew:'条纹短袜',sun:'奶油蕾丝长袜',moon:'月蝶蕾丝长袜',rose:'丁香花边短袜',tights:'深色裤腿'}],
    shoes:['鞋子',{boot:'银边短靴',loafer:'搭扣皮鞋',trainer:'轻便跑鞋',mary:'酒红高跟玛丽珍',butterfly:'银蝶尖头高跟',latte:'奶咖系带踝靴'}],
    thigh:['大腿',{auto:'跟随小腿',plain:'基础款',knight:'银白腿甲',tights:'深色裤腿'}],
    knee:['膝部',{auto:'跟随小腿',plain:'基础款',knight:'银白护膝'}]
  };
  // Missing segment overrides are legacy outfits. Auto resolves against
  // the current shin pattern, so a v1/v2 look still dresses identically.
  const defaultParts={thigh:'auto',knee:'auto'};
  for(const p of Object.values(presets))Object.assign(p,defaultParts);
  function legParts(gear){
    return {
      thigh:gear.thigh&&gear.thigh!=='auto'?gear.thigh:
        ['knight','tights'].includes(gear.socks)?gear.socks:'plain',
      knee:gear.knee&&gear.knee!=='auto'?gear.knee:gear.socks==='knight'?'knight':'plain'
    };
  }
  const sides=['L','R'],savedKey='live2d.daily.outfit.v1';
  const topBox=[207/1024,577/1536,815/1024,1454/1536];
  function validate(options){
    const result={};
    for(const [name,[,values]] of Object.entries(slots)){
      if(Object.hasOwn(defaultParts,name)&&!Object.hasOwn(options||{},name)){
        result[name]=defaultParts[name];continue;
      }
      if(typeof options?.[name]!=='string'||!Object.hasOwn(values,options[name]))return null;
      result[name]=options[name];
    }
    for(const name of ['cape','plates'])result[name]=options[name]===true;
    return result;
  }
  function current(g){
    return Object.keys(presets).find(id=>Object.keys(g).every(key=>g[key]===presets[id][key]))||'custom';
  }
  function read(){
    try{return validate(JSON.parse(localStorage.getItem(savedKey)))||validate(presets.knight);}
    catch{return validate(presets.knight);}
  }
  function equip(stage,value,save=true){
    const src=typeof value==='string'?presets[value]:{...stage.gear,...value};
    const g=validate(src);if(!g)return false;
    if(stage.pressure)stage.pressure.active=null;
    stage.performance?.reset();
    if(stage.tailoring)stage.tailoring.border=stage.tailoring.source=null;
    stage.gear=g;stage.legwear=legParts(g);stage.outfit=current(g);stage.baseOnly=stage.fitCheck=false;
    if(save){
      if(stage.preview)root.DailyFitting?.finishPreview(stage);
      try{localStorage.setItem(savedKey,JSON.stringify(g));}catch{}
    }
    if(root.document?.body)document.body.dataset.outfit=stage.outfit;
    if(root.dispatchEvent)root.dispatchEvent(new CustomEvent('daily-dressed',{detail:g}));
    return true;
  }
  function descriptors(layers,extra){
    function add(part,side,slot,role=slot,props={}){
      const meta=parts[part],id=part+(side?'_'+side:'');
      if(!meta)throw new Error('Missing part '+part);
      extra.push({id,part,slot,side,meta,role,cols:12,rows:24,bbox:[0,0,1,1],visible:true,
        cropped:true,src:'assets/asuna/daily/'+part+'.png',deformType:'stage',...props});
    }
    for(const set of ['base_core','collar_bridge','training_top','sailor_top','sport_top','amber_top','iris_top','pearl_top','lilac_top','satin_top','jade_top'])add(set,null,'bodice','bodice',
      {material:'torso',bbox:topBox,cols:28,rows:36,deformType:'body_base'});
    const sewn={material:'torso',bbox:topBox,cols:34,rows:44,deformType:'body_base',sewn:true};
    for(const part of ['top','bow','necklace','left','right'])
      add('celeste_'+part,null,'bodice','bodice',sewn);
    // Cut in the empty space between the plackets. One texture and one
    // pressure surface, independent occlusion at each armhole.
    for(const hand of sides)add('celeste_panels',null,'bodice','bodice',{...sewn,
      id:'celeste_panel_'+hand,clipUV:hand==='L'?[0,0,.5,1]:[.5,0,1,1]});
    for(const part of ['spray','earL','earR']){
      add('celeste_'+part,null,'jewel','jewel',{cols:2,rows:3,jewel:part});
    }
    for(const part of ['celeste_skirt','cover','practice_shorts','sailor_skirt','sport_skirt','amber_skirt','iris_skirt','pearl_skirt','lilac_skirt','satin_skirt','jade_skirt']){
      const silk=part==='celeste_skirt'||part==='satin_skirt'||part==='jade_skirt';
      add(part,null,'skirt',part==='cover'?'cover':'hem',silk?{cols:48,rows:32,silk:true}:{cols:32,rows:22});
    }
    for(const side of sides){
      const s=side==='L'?-1:1;
      for(const key of ['thigh','shin','knee','foot','upper','lower']){
        const slot=key==='upper'?'cap':key==='lower'?'fore':key==='foot'?'shoe':key;
        add('base_'+key,side,slot,key,{mirror:s});
      }
      for(const key of ['sailor','sport','amber','iris']){
        add(key+'_upper',side,'cap','upper',{mirror:s});
        add(key+'_lower',side,'fore','forearm',{mirror:-s});
      }
      add('celeste_upper'+side,side,'cap','upper',{id:'celeste_upper_'+side,cols:24,rows:48});
      add('celeste_lower'+side,side,'fore','forearm',{id:'celeste_lower_'+side,cols:24,rows:48});
      add('sailor_bridge',side,'cap','upper',{mirror:s});
      add('practice_sock',side,'shoe','shoe',{mirror:s});
      add('practice_turn',side,'shoe','shoe',{mirror:s});
      add('liner_leg',side,'liner','liner',{mirror:s,cols:18,rows:18});
      add('boot_thigh',side,'thigh');
      add('sock_thigh',side,'thigh');
      for(const sock of ['navy','tights','crew','sun','moon','rose'])add('sock_'+sock,side,'shin','shin',{mirror:['sun','moon','rose'].includes(sock)?s:1});
      for(const fill of ['dark','white'])add('instep_'+fill,side,'shoe','ankle',{mirror:s});
      for(const shoe of Object.keys(slots.shoes[1])){
        const poses=shoe==='boot'?['front','turn','side','profile','flex','push']:['mary','butterfly','latte'].includes(shoe)?['front','turn','side']:['front','side'];
        for(const p of poses)add(shoe+'_'+p,side,'shoe','shoe',{mirror:s,cols:16,rows:14});
      }
      for(const [,,pose,source] of handSpecs){
        const anatomical=side==='L'?'R':'L';
        add('palm_'+pose,side,'hand','hand',{id:'hand_'+side+'_'+pose,pose,mirror:source===anatomical?1:-1,cols:18});
      }
    }
    // The original folded knight sleeves retain canvas UVs for cloth forces.
    for(const l of extra){
      if(l.slot==='hand'){l.cols=24;l.rows=30;}
      if(l.role==='shoe'){
        const matched=root.DailyFootwear.has(l.part);
        l.cols=matched?24:18;l.rows=matched?30:34;
      }
      if(l.slot==='sleeve')l.role='knightSleeve';
      if(l.slot==='tail')l.role='hem';
    }
    return extra;
  }
  function layers(layers){
    return layers.map(l=>{
      if(l.material==='sleeve')return {...l,src:'assets/asuna/daily/glove_'+l.side+'.png',role:'knightUpper'};
      return l;
    });
  }
  function region(l,u,v,side){
    switch(l.role){
      case 'hand':return {part:v>.82?'wrist':'hand',side};
      case 'bodice':
        if((l.part==='collar_bridge'||l.part==='base_core')&&v<.502&&Math.abs(u-.502)>.126)
          return {part:'shoulder',side};
        return {part:v>.69?'belt':v>.592?'waist':'armor',side};
      case 'liner':return {part:'thigh',side};
      case 'cover':case 'hem':return {part:'hem',side:u<.5?'L':'R'};
      case 'lower':case 'forearm':return {part:v>.83?'wrist':v<.20?'elbow':'forearm',side};
      case 'knightUpper':return {part:v>.643?'elbow':'upper',side};
      case 'knightSleeve':return {part:v>.85?'wrist':v<.718?'elbow':'forearm',side};
      case 'upper':return {part:v<.28?'shoulder':v>.84&&l.part!=='sailor_upper'?'elbow':'upper',side};
      case 'foot':case 'shoe':case 'ankle':return {part:'shoe',side};
      case 'thigh':case 'knee':case 'shin':return {part:l.slot,side};
    }
  }
  // The diagnostic outfit is temporary and can never be exported as a preset.
  const training={top:'base',sleeves:'bare',socks:'crew',shoes:'practice',lower:'cover'};
  function order(stage,layers){
    const q=stage.byId,g=stage.baseOnly?training:stage.gear,ordered=[],face=[],body={},front=[],rear=[];
    const near=stage.legs.front;
    const angle=stage.stance?.profile||0;
    // The far temple passes the cheek before its long lock reaches the
    // shoulder. Keep its wisps in the same depth pass throughout.
    const away=Math.abs(angle)>.234?(angle<0?'L':'R'):null;
    const receding=[];
    for(const side of sides)ordered.push(q['shadow_'+side]);
    for(const l of layers){
      if(l.deformType==='back_hair')ordered.push(l);
      else if(l.deformType==='neck'||l.deformType==='body_base')body[l.id]=l;
      else{
        const group=away&&l.deformType==='front_hair'&&l.side===away?receding:face;
        if(stage.viewer.hairRig?.soft&&l.deformType==='front_hair'&&l.side&&l.visible)
          group.push(q['wisp_'+l.side+'_0'],q['wisp_'+l.side+'_1']);
        group.push(l);
        if(stage.stance?.profile&&l.visible&&q.profile_cheek){
          if(l.id==='head_base')face.push(q.profile_cheek);
          if(l.id==='front_hair'){
            // The loose tie grows out from behind the braid. Passing it
            // behind both crown passes avoids a cut across the ear line.
            ordered.push(q.profile_tail,q.profile_nape);
            const fringe=face.findIndex(l=>l.deformType==='front_hair'||l.slot==='wisp');
            face.splice(fringe,0,q.profile_cap);
            const nearHair=stage.stance.profile<0?'front_side_R':'front_side_L';
            if(layers.some(piece=>piece.id===nearHair&&piece.visible))
              face.splice(face.indexOf(l),0,q.profile_lock);
          }
        }
      }
    }
    const decorated=g.top==='celeste'&&!stage.baseOnly&&!stage.hiddenParts?.has('celeste_top');
    const ornaments=!stage.baseOnly&&(stage.performance?.jewels??decorated);
    if(ornaments){
      const skin=face.findIndex(l=>l.id==='head_base'&&l.visible);
      if(skin>=0){
        const lock=Math.abs(angle)>.155?face.indexOf(q.profile_lock):-1;
        const ear=stage.viewer.hasStencil?(lock<0?face.length:lock):skin;
        face.splice(ear,0,q.celeste_earL,q.celeste_earR);
        if(face.some(l=>l.id==='front_hair'&&l.visible))face.push(q.celeste_spray);
      }
    }
    if(g.cape)ordered.push(q.tail_L,q.tail_R);
    const torso=body.body_base.visible;
    // Under an open neckline, the skin is continuous beneath the yoke.
    // Keep straps above it and leave the actual sleeve and hand z-order free.
    const joined=torso&&root.DailyShoulder?.exposed(stage);
    const turn=fade(((stage.stance?.deep||0)-.006)/.74);
    const far=turn>0?(stage.stance.chest>0?'R':'L'):null;
    const behind=[],late=new Set();
    stage.templeBarrier=null;
    const under=ordered.length;
    // The far sleeve and its placket rotate around the same side seam.
    // Paint the opaque reverse pass first. Where the chest covers it,
    // roll the front pass away over the arc, with no new skinning pass.
    function cover(layer,dest,amount,side=far,plane='shoulder'){
      if(amount<=.001){dest.push(layer);return;}
      const temple=plane==='temple',lock=plane==='lock';
      (temple?rear:behind).push(layer);
      if(amount>=.999)return;
      if(temple&&!stage.templeBarrier)stage.templeBarrier=face.find(l=>!stage.hiddenParts?.has(l.id));
      let pass=covers.get(layer);
      if(!pass){
        pass=Object.assign(Object.create(layer),{originalLayer:layer,depthCut:new Float32Array(4)});
        covers.set(layer,pass);
      }
      const arm=stage.arms[side],cut=pass.depthCut,anchor=temple?arm.templeGoal:arm.S;
      cut[0]=anchor[0];cut[1]=anchor[1];cut[2]=arm.sign*(temple?3:lock?2:1);
      cut[3]=temple?-74+amount*202:lock?-340+amount*505:-157+amount*315;
      late.add(layer);
      dest.push(pass);
    }
    if(receding.length){
      // First slip behind the jaw, then travel around the shoulder.
      // During a reversal the head can lead the chest by several frames.
      const above=[],over=fade((Math.abs(angle)-.381)/.271);
      for(const l of receding)cover(l,above,over,away,'lock');
      face.unshift(...above);
    }
    if(joined){
      if(body.arm_left.visible)(far==='L'?behind:ordered).push(q.base_upper_L);
      if(body.arm_right.visible)(far==='R'?behind:ordered).push(q.base_upper_R);
    }
    if(torso){
      const top=stage.baseOnly?'training_top':g.top==='knight'?'body_base':g.top+'_top';
      const uncovered=stage.hiddenParts?.has(top)||stage.fitCheck;
      ordered.push(uncovered?q.base_core:q.collar_bridge);
    }
    const protection=stage.baseOnly?null:stage.legwear;
    for(const side of near==='R'?['L','R']:['R','L']){
      const leg=stage.legs.sides[side==='L'?0:1],part=k=>q[k+'_'+side];
      // Skin passes are continuous beneath independently bound legwear.
      ordered.push(part('base_thigh'),part('base_shin'),part('base_knee'),part('base_foot'));
      if(protection?.thigh==='knight')ordered.push(part('boot_thigh'));
      else if(protection?.thigh==='tights')ordered.push(part('sock_thigh'));
      ordered.push(g.socks==='knight'?part('shin'):part('sock_'+g.socks));
      if(protection?.knee==='knight')ordered.push(part('knee'));
      const shoe=stage.baseOnly?null:root.DailyForms.shoe(leg,g.shoes,part);
      leg.shoeHidden=!shoe||stage.hiddenParts?.has(shoe.id)===true;
      leg.sockVisible=leg.shoeHidden&&!stage.hiddenParts?.has(part('practice_sock').id);
      if(leg.shoeHidden){
        leg.footPose='front';
        if(leg.sockVisible){
          const sock=root.DailyForms.compose(part('practice_sock'),part('practice_turn'),fade((leg.yaw-.13)/.61));
          if(sock.part==='practice_turn')leg.footPose='turn';
          ordered.push(sock);
        }
      }else{
        const dark=['navy','tights','moon'].includes(g.socks);
        shoe.thread=dark?[.196,.205,.323]:g.socks==='rose'?[.771,.633,.723]:g.socks==='sun'?[1,.947,.853]:[.942,.948,1];
        ordered.push(part('instep_'+(dark?'dark':'white')),shoe);
      }
    }
    if(torso){
      ordered.push(...(near==='R'?[q.liner_leg_L,q.liner_leg_R]:[q.liner_leg_R,q.liner_leg_L]),q.cover);
      if(stage.baseOnly&&!stage.fitCheck)ordered.push(q.training_top,q.practice_shorts);
      const lower=g.lower==='knight'?q.skirt_both:g.lower==='training'?q.practice_shorts:q[g.lower+'_skirt'];
      const upper=g.top==='knight'?body.body_base:q[g.top+'_top'];
      ordered.push(body.neck);
      if(!stage.baseOnly){
        if(!['knight','sport'].includes(g.top))ordered.push(upper,lower);
        else ordered.push(lower,upper);
        if(decorated){
          ordered.push(q.celeste_bow);
          if(ornaments)ordered.push(q.celeste_necklace);
        }
      }
    }else ordered.push(body.neck);
    if(torso&&g.sleeves==='celeste'){
      for(const side of sides)cover(q['celeste_panel_'+side],ordered,far===side?turn:0);
    }
    const depth=stage.arms.L.W[2]>stage.arms.R.W[2]?['R','L']:['L','R'];
    if(stage.action?.name==='sleeve'&&stage.action.side!==depth[0])depth.reverse();
    for(const side of depth){
      const arm=stage.arms[side],name=side==='L'?'left':'right',original=body['arm_'+name];
      if(!original?.visible)continue;
      const part=k=>q[k+'_'+side];
      const cap=joined?[]:[part('base_upper')];
      if(joined&&far&&side!==far&&g.sleeves==='bare'&&!stage.hiddenParts?.has(part('base_upper').id)){
        // The deltoid is behind the neckline. From the armpit down the
        // camera-side arm occludes the blouse. Share the skin and mesh.
        const upper=part('base_upper');
        const nearSkin=arm.nearSkin||=Object.assign(Object.create(upper),
          {id:'near_upper_'+side,clipUV:[0,.178,1,1],overBodice:true});
        cap.push(nearSkin);
      }
      if(g.sleeves==='sailor')cap.push(part('sailor_bridge'));
      if(g.sleeves==='knight')cap.push(original);
      else if(g.sleeves!=='bare')cap.push(part((g.sleeves==='short'?'sailor':g.sleeves)+'_upper'));
      const cuff=g.sleeves==='knight'?part('sleeve'):
        ['short','bare'].includes(g.sleeves)?null:part(g.sleeves+'_lower');
      const palm=root.DailyForms.palm(arm,q);
      // A far shoulder disappears behind the yoke. The forearm can
      // still cross in front as its wrist rises towards the face.
      const amount=far===side?turn:0;
      for(const l of cap)cover(l,ordered,amount);
      if(g.plates)cover(body['shoulder_'+name],ordered,amount);
      // A supporting wrist can be low and close to the camera plane even
      // while it reaches across the waist. Bring the entire forearm around
      // the side seam before the hand crosses the bodice. Keep the upper
      // arm behind the far shoulder and reverse the path on release.
      const inward=arm.sign*(arm.E[0]-arm.W[0])/arm.length[1];
      const down=amount&&!arm.grip?amount*fade((173-arm.W[2])/210)*
        fade((arm.W[1]-arm.S[1]-253)/207)*(1-fade((inward-.09)/.29)):0;
      // The tips roll around the far temple first. Keep the same opaque
      // lower arm in front of the torso but behind the moving fringe.
      // The opposite sweep unwinds this cut without swapping a whole hand.
      const tuck=arm.front&&arm.templeGoal&&!arm.grip?fade((angle*arm.sign-.068)/.41):0;
      const dest=arm.front?front:rear;
      for(const layer of [part('base_lower'),palm,cuff]){
        if(!layer)continue;
        if(tuck>.001)cover(layer,front,tuck,side,'temple');
        else cover(layer,dest,down);
      }
    }
    if(torso&&g.sleeves==='celeste'){
      cover(q.celeste_left,ordered,far==='L'?turn:0);
      cover(q.celeste_right,ordered,far==='R'?turn:0);
    }
    if(behind.length)ordered.splice(under,0,...behind);
    ordered.push(...rear,...face,...front);
    const visible=stage.hiddenParts?.size?ordered.filter(l=>!stage.hiddenParts.has(l.id)):ordered;
    stage.paintPasses=late.size?visible:null;
    // Keep exactly one selectable layer, in its dominant visual position.
    stage.drawList=late.size?visible.filter(l=>l.originalLayer?l.depthCut[3]<0:
      !(late.has(l)&&covers.get(l).depthCut[3]<0)).map(l=>l.originalLayer||l):visible;
    return stage.drawList;
  }
  root.DailyWardrobe={slots,presets,legParts,layers,descriptors,read,current,equip,order,region,validate,covered};
})(globalThis);
