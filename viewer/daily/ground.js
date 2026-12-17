/* Register a clear point on each floor in source-normalized coordinates.
 * The camera and the shadow use the same 1024-wide skeleton as the viewer.
 * No scene pixels enter the character texture, picking or garment export. */
((root)=>{
  'use strict';
  const sites={
    //                 x      y   scale  projected sunlight  density
    classroom:   [.315,.902,1.41,  -.244,.070,.42],
    atelier:     [.578,.897,1.035,  .203,.052,.39],
    rain_study:  [.575,.907,1.04,   .133,.047,.37],
    observatory: [.548,.888,1.025,  .128,.066,.38],
    conservatory:[.562,.910,1.06,   .213,.067,.40],
    balcony:     [.456,.916,1.08,   .257,.083,.45]
  };
  // Per-channel correction relative to the active window/lantern key.
  // Dark rooms receive less fill, the glasshouse reflects green leaves.
  const bounce={
    classroom:[-.065,-.099,-.127],atelier:[-.091,-.108,-.136],
    rain_study:[-.236,-.260,-.246],observatory:[-.205,-.151,-.074],
    conservatory:[-.128,-.038,-.159],balcony:[.024,-.015,-.103]
  };
  const illumination=(camera,id)=>(camera==='full'||camera==='feet')&&bounce[id];
  // Wall colour is present in every lens. Only the floor contribution
  // falls off to zero when it leaves the shot.
  function room(scene,auto,background,mode){
    if(!auto||background||!(mode>0&&mode<4)||!Object.hasOwn(bounce,scene))return null;
    return bounce[scene];
  }
  const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
  const px=n=>n.toFixed(2)+'px';
  function plate(id,width,height,center,feet,detail=false){
    const [x,y,k]=sites[id],school=id==='classroom';
    const aspect=school?16/9:4/3;
    const scale=detail?1.48:1;
    const h=Math.max(height*k*scale,width/aspect*1.018);
    const w=h*aspect;
    // Keep the classroom aisle under the shoe midpoint. The outer border
    // can fall behind the tool rail in landscape, but never move a desk
    // into the centre to cover the remaining space.
    const top=clamp(feet-y*h,height-h+.75,-.75);
    const sourceY=(feet-top)/h;
    const anchor=school?x+.153*(sourceY-.902):x;
    const left=clamp(center-anchor*w,width-w+.75,school?width*.44:-.75);
    return {w,h,top,left,sourceY,anchor};
  }
  function foot(leg){
    const rise=clamp(leg.lift/225,0,1);
    const heel=clamp(leg.heelLift/39,0,1);
    const x=leg.heel[0]+(leg.toe[0]-leg.heel[0])*(.46+.43*heel);
    return {x,y:leg.floor,rx:123+rise*68-heel*38,ry:32+rise*29-heel*7,
      opacity:(1-.86*rise)*(.69-.16*heel)};
  }
  // Keep the same pixel centres and scale as a full-screen projection.
  // The blurred multiply pass only needs rows close to the two soles.
  // Snap the ends to tiles so ordinary weight shifts reuse the same canvas.
  function shadowRows(floorL,floorR,shift,depth,zoom,y,ratio,rows){
    const low=Math.min(floorL,floorR),high=Math.max(floorL,floorR);
    const reach=depth*(high+Math.abs(shift)+485);
    const first=(y+(low-114)*zoom-10)*ratio;
    const last=(y+(high+Math.max(105,reach+64))*zoom+10)*ratio;
    const start=clamp(Math.floor(first/16)*16,0,rows-1);
    const end=clamp(Math.ceil(last/16)*16,start+1,rows);
    return [start,end];
  }
  // Silhouettes in the original 1280 x 720 classroom. The smaller
  // contours are openings beneath the tabletops and chair backs.
  // Keep the original background visible through the screen mask.
  const desks=[
    [[0,584],[20,567],[332,555],[343,593],[342,605],[325,608],[326,720],
      [297,720],[297,691],[274,692],[274,720],[239,720],[239,692],[136,696],
      [136,720],[82,720],[82,680],[66,680],[66,720],[0,720]],
    [[136,680],[229,672],[237,673],[239,688],[136,693]],
    [[274,656],[297,655],[297,685],[274,685]],
    [[481,487],[675,482],[721,498],[719,505],[713,506],[714,540],
      [814,537],[891,568],[891,580],[882,583],[882,720],[864,720],
      [864,625],[850,625],[850,720],[664,720],[664,686],[611,690],[611,720],
      [598,720],[598,690],[574,691],[571,720],[557,720],[558,692],[542,693],
      [542,711],[535,711],[535,694],[519,695],[519,720],[510,720],[510,695],
      [495,679],[494,704],[486,704],[491,508],[481,493]],
    [[516,546],[558,546],[558,548],[546,548],[546,558],[558,569],[558,582],
      [534,584],[534,593],[537,597],[536,673],[519,675]],
    [[494,650],[506,650],[506,521],[510,521],[510,685],[494,668]],
    [[519,682],[536,681],[536,687],[519,689]],
    [[544,600],[558,611],[558,685],[544,686]],
    [[575,615],[584,617],[597,626],[598,668],[573,670]],
    [[612,639],[664,637],[664,665],[612,668]],
    [[714,647],[799,642],[799,685],[714,687]]
  ];
  function deskMask(q,w,h,ox=0,oy=0){
    const project=([x,y])=>{
      const edge=q.left>0&&x<320?q.left*(1-x/320):0;
      return (ox+q.left+x*q.w/1280-edge).toFixed(2)+' '+(oy+q.top+y*q.h/720).toFixed(2);
    };
    const rings=desks.map(points=>'M'+points.map(project).join('L')+'Z');
    return 'path(evenodd, "M-1 -1H'+(w+1)+'V'+(h+1)+'H-1Z'+rings.join('')+'")';
  }
  let current=null;
  function clear(){
    if(!current)return;
    current.surface.hidden=true;
    delete current.bg.dataset.edge;
    current.canvas.style.removeProperty('--desk-clip');
    current.surface.style.removeProperty('--desk-clip');
    current=null;
  }
  function mount(viewer,id,img){
    clear();
    if(!sites[id]||!viewer?.stage?.daily)return;
    const bg=img.parentNode,surface=document.getElementById('daily-ground');
    current={id,img,bg,surface,canvas:viewer.canvas,g:surface.getContext('2d'),ready:false};
    img.dataset.ground=id;
    fit(viewer,current);
  }
  function fit(v,a){
    const {bg,img,surface,id}=a,box=bg.getBoundingClientRect(),rect=v.canvas.getBoundingClientRect();
    const w=box.width,h=box.height;
    if(w<2||h<2||rect.height<2){a.ready=false;return;}
    const cx=rect.left-box.left+rect.width/2,cy=rect.top-box.top+rect.height/2;
    const detail=v.cameraMode==='feet',target=v.stage.camera(detail?'feet':'full',true);
    const sole=root.LegRig.fit.ground+root.LegRig.SOLE;
    const feet=cy+rect.height*((sole-768)*target.zoom/1536-target.y);
    const q=plate(id,w,h,cx,feet,detail);
    for(const key of ['w','h','top','left'])img.style.setProperty('--floor-'+key,px(q[key]));
    if(q.left>0){
      bg.dataset.edge=id;
      bg.style.setProperty('--floor-edge','url("'+img.src+'")');
      bg.style.setProperty('--floor-seam',px(q.left+q.w/4));
      for(const [key,n] of [['w',q.w+q.left*4],['h',q.h],['y',q.top]])
        bg.style.setProperty('--floor-edge-'+key,px(n));
    }else delete bg.dataset.edge;
    if(id==='classroom'&&v.cameraMode==='full'){
      const clip=deskMask(q,rect.width,rect.height,box.left-rect.left,box.top-rect.top);
      v.canvas.style.setProperty('--desk-clip',clip);
    }
    const ratio=Math.min(.67,1030/w,695/h);
    surface.width=Math.ceil(w*ratio);
    Object.assign(a,{cx,cy,height:rect.height,ratio,w,h,mode:v.cameraMode,
      plate:q,rows:Math.ceil(h*ratio),start:-1,end:-1,
      width:v.canvas.width,pixels:v.canvas.height,ready:true,layout:document.body.className});
    a.last=null;
  }
  function paint(a,v,st){
    const s=v.stage,legs=s.legs.sides,g=a.g,settings=s.performance;
    const zoom=a.height*v.cam.zoom/1536;
    const x=a.cx+(v.cam.x+v.charPos.x)*a.height-512*zoom;
    const y=a.cy-(v.cam.y+v.charPos.y)*a.height-768*zoom;
    const [, , ,sun,depth,alpha]=sites[a.id];
    const lamp=settings.autoLight?sun:settings.light==='moon'?-.12:settings.light==='original'?0:.14;
    const dx=lamp-(settings.spot?.weight||0)*Math.tanh(settings.spot?.x||0)*.06;
    // Avoid redrawing a stationary contact on every eye or lip movement.
    const key=[x,y,zoom*2500,dx*2200,...legs.flatMap(l=>[l.world[0],l.lift,l.floor,l.heelLift,l.toe[0],l.K[0]]),
      ...['L','R'].flatMap(k=>[s.arms[k].W[0],s.arms[k].W[1]]),s.shift[0],s.shift[1],st.faceX*125];
    if(a.last&&key.every((n,i)=>Math.abs(n-a.last[i])*((i<3)?1:zoom)<.6))return;
    a.last=key;
    const [start,end]=shadowRows(legs[0].floor,legs[1].floor,s.shift[1],depth,zoom,y,a.ratio,a.rows);
    if(start!==a.start||end!==a.end){
      const top=start*a.h/a.rows,height=(end-start)*a.h/a.rows;
      a.start=start;a.end=end;
      if(a.surface.height!==end-start)a.surface.height=end-start;
      a.surface.style.top=px(top);a.surface.style.height=px(height);
      if(a.id==='classroom'&&a.mode==='full')
        a.surface.style.setProperty('--desk-clip',deskMask(a.plate,a.w,height,0,-top));
    }
    g.setTransform(1,0,0,1,0,0);g.clearRect(0,0,a.surface.width,a.surface.height);
    g.setTransform(zoom*a.ratio,0,0,zoom*a.ratio,x*a.ratio,y*a.ratio-start);
    const floor=(legs[0].floor+legs[1].floor)/2;
    const project=([u,b],base=floor)=>[u+s.shift[0]+dx*(base-b-s.shift[1]),base+depth*(base-b-s.shift[1])];
    const joint=(p,r)=>{g.moveTo(p[0]+r,p[1]);g.ellipse(...p,r,r*.32,0,0,2*Math.PI);};
    const span=(p,q,u,w)=>{
      g.moveTo(p[0]-u,p[1]);g.lineTo(q[0]-w,q[1]);g.lineTo(q[0]+w,q[1]);
      g.lineTo(p[0]+u,p[1]);g.closePath();
    };
    if(Math.abs(dx)>.015){
      // A single silhouette avoids double-darkening overlapping limbs.
      // The upper part softens as the projection recedes from each foot.
      const tone=g.createLinearGradient(0,floor-26,0,floor+depth*2550+70);
      tone.addColorStop(0,'rgba(48,34,49,.76)');tone.addColorStop(1,'rgba(57,40,65,.18)');
      g.fillStyle=tone;g.beginPath();
      const pelvis=project(s.legs.waist),neck=project(s.body([514,650]));
      for(const l of legs){
        const ankle=project(l.A,l.floor),knee=project(l.K,(l.floor+floor)/2);
        span(ankle,knee,61,54);span(knee,pelvis,54,98);
        joint(ankle,66);
        const arm=s.arms[l.id];
        span(project(arm.S),project(arm.E),48,44);
        span(project(arm.E),project(arm.W),44,36);
      }
      span(pelvis,neck,218,154);
      joint(project([514+st.faceX*74,403]),170);
      g.fill();
    }
    function contact(cx,cy,rx,ry,weight){
      g.save();g.translate(cx,cy);g.scale(rx,ry);
      const dye=g.createRadialGradient(0,0,0,0,0,1);
      dye.addColorStop(0,'rgba(34,20,39,'+weight+')');
      dye.addColorStop(.52,'rgba(54,37,61,'+weight*.46+')');
      dye.addColorStop(1,'rgba(67,44,67,0)');
      g.fillStyle=dye;g.fillRect(-1,-1,2,2);g.restore();
    }
    contact((legs[0].world[0]+legs[1].world[0])/2,floor+3,466,86,.34);
    for(const leg of legs){
      const t=foot(leg);contact(t.x,t.y,t.rx,t.ry,t.opacity);
    }
    a.surface.style.opacity=String(alpha);
  }
  function frame(v,st){
    const a=current;if(!a)return;
    const on=(v.cameraMode==='full'||v.cameraMode==='feet')&&v.lightMode<4&&!v.bgMode;
    if(!on){if(!a.surface.hidden)a.surface.hidden=true;a.mode=null;return;}
    if(!a.ready||v.canvas.width!==a.width||v.canvas.height!==a.pixels||a.mode!==v.cameraMode||
       a.layout!==document.body.className)fit(v,a);
    if(!a.ready||!v.stage.legs.sides[0].world||!v.rigOptions.shadows||
       !v.rigOptions.contactShadows||v.stage.hiddenParts?.has('shadow_L')){
      if(!a.surface.hidden)a.surface.hidden=true;
      return;
    }
    if(a.surface.hidden)a.surface.hidden=false;
    paint(a,v,st);
  }
  const api={sites,plate,foot,frame,mount,clear,illumination,room,shadowRows};
  if(typeof module==='object')module.exports=api;else root.DailyGround=api;
})(globalThis);
