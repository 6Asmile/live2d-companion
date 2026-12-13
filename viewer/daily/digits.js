/* Projected finger joints in the source cels. Index 0 is the thumb.
 * Each entry is [digit, tip u v, base u v, influence radius in art units].
 * The six original cels are registered in the image-left atlas. New cels
 * use the unflipped reference. Follow-through never moves the wrist tab. */
((root)=>{
  'use strict';
  const {sin,cos,exp,atan2,hypot,min,max}=Math;
  const {fade,clamp}=typeof module==='object'?require('./motion.js'):root.DailyMotion;
  const joints={
    hang:[[0,.52,.32,.49,.57,14],[1,.28,.034,.67,.40,13],[2,.10,.063,.34,.385,12]],
    drape:[[0,.09,.32,.19,.59,15],[1,.21,.135,.37,.445,13],[2,.318,.043,.554,.427,14],
           [3,.512,.083,.72,.47,13],[4,.756,.164,.877,.51,12]],
    easy:[[0,.939,.323,.746,.59,16],[1,.64,.061,.732,.438,13],[2,.38,.033,.52,.42,14],
          [3,.219,.126,.302,.473,13],[4,.05,.203,.13,.505,12]],
    gather:[[0,.108,.273,.279,.615,13],[1,.267,.125,.446,.458,13],[2,.429,.049,.631,.43,14],
            [3,.555,.089,.731,.448,13],[4,.725,.151,.863,.485,12]],
    comb:[[1,.695,.049,.275,.361,16],[2,.831,.028,.435,.391,15],[3,.933,.192,.56,.446,15],[4,.955,.31,.594,.53,14]],
    open:[[4,.075,.245,.275,.474,16],[3,.273,.102,.386,.45,16],[2,.438,.033,.457,.407,16],
          [1,.635,.08,.574,.414,17],[0,.911,.42,.658,.626,19]],
    relax:[[1,.602,.027,.087,.402,15],[2,.868,.187,.184,.41,14],[3,.89,.389,.185,.484,15],[0,.925,.45,.505,.738,17]],
    point:[[1,.668,.041,.711,.434,19]],back:[[1,.356,.075,.41,.451,14],[2,.526,.043,.555,.436,14],[3,.671,.109,.719,.448,14]],
    angle:[[1,.694,.103,.224,.519,19],[2,.753,.04,.335,.531,18],[0,.852,.393,.536,.639,15]],
    curled:[[1,.562,.027,.212,.393,15],[2,.859,.176,.343,.386,15],[0,.755,.307,.555,.554,14]],
    edge:[[1,.551,.082,.22,.439,15],[2,.668,.059,.317,.447,13],[0,.843,.356,.777,.522,11]],
    flat:[[1,.412,.083,.409,.463,14],[2,.544,.043,.562,.455,14],[3,.686,.085,.71,.456,14],[4,.845,.188,.861,.483,13]],
    soft:[[1,.336,.081,.43,.461,14],[2,.49,.05,.601,.433,16],[3,.659,.136,.743,.462,14],[0,.093,.355,.214,.615,17]],
    offer:[[4,.067,.313,.185,.509,15],[3,.101,.156,.262,.473,15],[2,.131,.049,.349,.427,15],
           [1,.238,.072,.482,.443,17],[0,.859,.229,.853,.545,20]],
    peace:[[2,.298,.046,.466,.41,14],[1,.794,.073,.674,.429,14]],
    ok:[[2,.458,.06,.553,.421,16],[3,.725,.085,.702,.426,16],[4,.924,.225,.785,.461,14]],
    thumb:[[0,.382,.062,.34,.417,20]],promise:[[4,.941,.053,.827,.461,15]],
    pinch:[[1,.916,.083,.363,.137,15],[0,.923,.202,.644,.467,16]],
    heart:[[1,.76,.049,.328,.314,12]]
  };
  const stiffness=[29,26,23,20,17],gain=[.004,.006,.008,.010,.012];
  function follow(arm,dt,stage,time){
    const d=arm.digits||={prev:arm.gamma,angles:new Float32Array(5),curls:new Float32Array(5)};
    const diff=arm.gamma-d.prev;d.prev=arm.gamma;
    const omega=clamp(atan2(sin(diff),cos(diff))/max(.001,dt),-7,7);
    const extension=clamp(arm.spread-arm.fingers,-.65,.7);
    const still=stage.quiet||stage.settings.hold;
    const animate=still?0:arm.shape==='open'?1:.48;
    const strength=stage.settings.softness||1;
    for(let j=0;j<5;j++){
      const k=1-exp(-dt*stiffness[j]);
      const settle=animate*sin(time*4.2-j*.67)*.011;
      // Angle is signed in view space. Thumb and little finger splay
      // outwards in opposite directions as the palm opens.
      const comb=arm.shape==='comb'?fade(((stage.action?.t||0)/(stage.action?.duration||1)-.33)/.32):0;
      const grip=!!arm.grip?.dragging;
      const sweep=(grip?clamp((arm.control?.angular||0)/8,-1,1)*.024:0)*(j*.33);
      const target=omega*gain[j]*strength+arm.sign*(sweep+comb*.016*j)+arm.sign*((j-2)*extension*.053+settle);
      d.angles[j]+=k*(clamp(target,-.095,.095)-d.angles[j]);
      const curl=clamp(.009*comb*j+(grip?.004*j:0)-extension*.055+Math.abs(omega)*.0026+.008*animate*(1+cos(time*4-j*.5)),0,.064);
      d.curls[j]+=k*(curl-d.curls[j]);
    }
  }
  function bind(layer){
    const spec=joints[layer.pose];
    if(!spec)return null;
    const uv=layer.mesh.baseUV,m=layer.meta,w=m.w*m.scale,h=m.h*m.scale;
    const old=m.atlas==='hands',flip=old&&layer.side==='R';
    const sx=old?(flip?-1:1):layer.mirror||1;
    const points=[],sum=new Float32Array(uv.length/2);
    for(const [id,tx,ty,bx,by,r] of spec){
      const ax=(tx-bx)*w,ay=(ty-by)*h,len=hypot(ax,ay);
      for(let k=0;k<uv.length;k+=2){
        const v=uv[k+1];if(v>=.76)continue;
        const x=((flip?1-uv[k]:uv[k])-bx)*w,y=(v-by)*h;
        const across=Math.abs(x*ay-y*ax)/len;
        const along=(ax*x+ay*y)/(len*len);
        // Smoothly partition the webbing. A hard cut here would fold
        // triangles between fingers when the wrist changes direction.
        const end=max(0,(along-1)*len);
        const mask=exp(-(across*across+end*end)/(1.48*r*r));
        sum[k/2]+=mask;
        if(along<=0)continue;
        const weight=mask*fade(along*1.14)*fade((.76-v)/.17);
        if(weight>.0001)points.push([k,id,weight*x*sx,weight*y]);
      }
    }
    for(const p of points){
      const weight=1/(.125+sum[p[0]/2]);
      p[2]*=weight;p[3]*=weight;
    }
    return {uv,points,result:new Float32Array(uv.length)};
  }
  function offsets(layer,arm){
    if(!arm.digits||!joints[layer.pose])return null;
    if(layer.fingerMap?.uv!==layer.mesh.baseUV)layer.fingerMap=bind(layer);
    const {points,result}=layer.fingerMap, d=arm.digits;
    result.fill(0);
    for(let i=0;i<points.length;i++){
      const p=points[i],k=p[0],j=p[1],x=p[2],y=p[3];
      const a=d.angles[j],c=d.curls[j];
      result[k]+=-a*y-c*x;result[k+1]+=a*x-c*y;
    }
    for(let k=0;k<result.length;k+=2){
      if(!result[k]&&!result[k+1])continue;
      const scale=1/Math.sqrt(1+(result[k]*result[k]+result[k+1]*result[k+1])/49);
      result[k]*=scale;result[k+1]*=scale;
    }
    return result;
  }
  const api={joints,follow,offsets};
  if(typeof module==='object')module.exports=api;else root.DailyDigits=api;
})(globalThis);
